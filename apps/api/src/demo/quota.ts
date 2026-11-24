import { and, count, documents, eq, sql, usageEvents, type Db } from '@finsmartdoc/db';
import { AppError } from '../errors.js';
import type { DemoLimits, TierLimits } from './config.js';

/** Serializes quota checks so concurrent requests cannot both take the last slot. */
const QUOTA_LOCK = 7_210_001;
/** A reservation older than this no longer blocks the account (crashed request). */
const IN_FLIGHT_MS = 2 * 60_000;

export type UserKind = 'member' | 'guest';

export interface QuotaDeps {
  db: Db;
  limits: DemoLimits;
  now: () => Date;
}

export interface Actor {
  id: string;
  kind: UserKind;
  ip: string | null;
}

export function tierLimits(limits: DemoLimits, kind: UserKind): TierLimits {
  return kind === 'guest' ? limits.guest : limits.member;
}

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function nextUtcMidnight(now: Date): Date {
  return new Date(startOfUtcDay(now).getTime() + 24 * 3_600_000);
}

export type QuotaScope = 'user' | 'ip' | 'global' | 'tokens' | 'burst' | 'in_flight';

const MESSAGES: Record<QuotaScope, string> = {
  user: 'You have used all of today’s cloud-model answers. The local model has no daily limit.',
  ip: 'Today’s cloud-model answers for your network are used up. The local model has no daily limit.',
  global: 'The demo’s cloud-model budget for today is used up. The local model still works.',
  tokens: 'The demo’s cloud-model budget for today is used up. The local model still works.',
  burst: 'Too many cloud-model questions in a minute. Wait a moment and try again.',
  in_flight: 'Wait for your previous cloud-model answer to finish.',
};

export function quotaExceeded(scope: QuotaScope, resetsAt: Date): AppError {
  return new AppError(429, 'quota_exceeded', MESSAGES[scope], {
    scope,
    resetsAt: resetsAt.toISOString(),
  });
}

interface Counters {
  userDay: number;
  ipDay: number;
  globalDay: number;
  tokensDay: number;
  userMinute: number;
  userInFlight: number;
}

async function cloudCounters(db: Pick<Db, 'select'>, actor: Actor, now: Date): Promise<Counters> {
  const minuteAgo = new Date(now.getTime() - 60_000);
  const inFlightSince = new Date(now.getTime() - IN_FLIGHT_MS);
  const [row] = await db
    .select({
      userDay: sql<number>`count(*) filter (where ${usageEvents.userId} = ${actor.id})::int`,
      ipDay: sql<number>`count(*) filter (where ${usageEvents.ip} = ${actor.ip ?? ''})::int`,
      globalDay: sql<number>`count(*)::int`,
      tokensDay: sql<string>`coalesce(sum(coalesce(${usageEvents.inputTokens}, 0) + coalesce(${usageEvents.outputTokens}, 0)), 0)::bigint`,
      userMinute: sql<number>`count(*) filter (where ${usageEvents.userId} = ${actor.id} and ${usageEvents.createdAt} > ${minuteAgo})::int`,
      userInFlight: sql<number>`count(*) filter (where ${usageEvents.userId} = ${actor.id} and ${usageEvents.status} = 'reserved' and ${usageEvents.createdAt} > ${inFlightSince})::int`,
    })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.kind, 'cloud_answer'),
        sql`${usageEvents.status} <> 'failed'`,
        sql`${usageEvents.createdAt} >= ${startOfUtcDay(now)}`,
      ),
    );
  return {
    userDay: row?.userDay ?? 0,
    ipDay: row?.ipDay ?? 0,
    globalDay: row?.globalDay ?? 0,
    tokensDay: Number(row?.tokensDay ?? 0),
    userMinute: row?.userMinute ?? 0,
    userInFlight: row?.userInFlight ?? 0,
  };
}

function firstExceeded(c: Counters, actor: Actor, limits: DemoLimits): QuotaScope | null {
  if (c.globalDay >= limits.cloud.globalPerDay) return 'global';
  if (c.tokensDay >= limits.cloud.globalTokensPerDay) return 'tokens';
  if (c.userDay >= tierLimits(limits, actor.kind).cloudPerDay) return 'user';
  if (actor.ip !== null && c.ipDay >= limits.cloud.perIpPerDay) return 'ip';
  if (c.userInFlight > 0) return 'in_flight';
  if (c.userMinute >= limits.cloud.perUserPerMinute) return 'burst';
  return null;
}

/**
 * Takes one cloud-answer slot or throws 429. Runs under a transaction-scoped advisory
 * lock, so the check and the reservation are atomic across concurrent requests.
 */
export async function reserveCloudAnswer(
  deps: QuotaDeps,
  actor: Actor,
  model: string,
): Promise<string> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${QUOTA_LOCK})`);
    const counters = await cloudCounters(tx, actor, now);
    const scope = firstExceeded(counters, actor, deps.limits);
    if (scope) {
      const resetsAt =
        scope === 'burst' || scope === 'in_flight'
          ? new Date(now.getTime() + 60_000)
          : nextUtcMidnight(now);
      throw quotaExceeded(scope, resetsAt);
    }
    const [row] = await tx
      .insert(usageEvents)
      .values({ kind: 'cloud_answer', userId: actor.id, ip: actor.ip, model, createdAt: now })
      .returning({ id: usageEvents.id });
    if (!row) throw new Error('usage reservation failed');
    return row.id;
  });
}

export async function settleUsage(
  db: Db,
  id: string,
  outcome: { ok: boolean; inputTokens?: number; outputTokens?: number },
): Promise<void> {
  await db
    .update(usageEvents)
    .set({
      status: outcome.ok ? 'succeeded' : 'failed',
      inputTokens: outcome.inputTokens ?? null,
      outputTokens: outcome.outputTokens ?? null,
    })
    .where(eq(usageEvents.id, id));
}

export interface CloudQuota {
  limit: number;
  used: number;
  remaining: number;
  resetsAt: string;
  /** Set when a server-wide or network limit, not the account's own, is what blocks. */
  blockedBy: QuotaScope | null;
}

export async function cloudQuota(deps: QuotaDeps, actor: Actor): Promise<CloudQuota> {
  const now = deps.now();
  const c = await cloudCounters(deps.db, actor, now);
  const limit = tierLimits(deps.limits, actor.kind).cloudPerDay;
  const scope = firstExceeded(c, actor, deps.limits);
  return {
    limit,
    used: c.userDay,
    remaining: Math.max(0, limit - c.userDay),
    resetsAt: nextUtcMidnight(now).toISOString(),
    blockedBy: scope === 'burst' || scope === 'in_flight' ? null : scope,
  };
}

/** Checks the upload limits for this account; throws 403, 413 or 429. */
export async function checkUploadAllowed(
  deps: QuotaDeps,
  actor: Actor,
  sizeBytes: number,
): Promise<void> {
  const tier = tierLimits(deps.limits, actor.kind);
  if (sizeBytes > tier.maxUploadBytes) {
    throw new AppError(
      413,
      'payload_too_large',
      `${actor.kind === 'guest' ? 'Guest uploads' : 'Uploads'} are limited to ${String(Math.round(tier.maxUploadBytes / 1024 / 1024))} MB.`,
    );
  }
  const [owned] = await deps.db
    .select({ n: count() })
    .from(documents)
    .where(eq(documents.ownerId, actor.id));
  if ((owned?.n ?? 0) >= tier.maxDocuments) {
    throw new AppError(
      403,
      'document_limit',
      `You can keep up to ${String(tier.maxDocuments)} documents${actor.kind === 'guest' ? ' as a guest' : ''}. Delete one to upload another.`,
    );
  }
  const now = deps.now();
  const [today] = await deps.db
    .select({ n: count() })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.kind, 'upload'),
        eq(usageEvents.userId, actor.id),
        sql`${usageEvents.createdAt} >= ${startOfUtcDay(now)}`,
      ),
    );
  if ((today?.n ?? 0) >= tier.uploadsPerDay) {
    throw new AppError(429, 'quota_exceeded', 'You have reached today’s upload limit.', {
      scope: 'user',
      resetsAt: nextUtcMidnight(now).toISOString(),
    });
  }
}

export async function recordUpload(db: Db, actor: Actor, now: Date): Promise<void> {
  await db.insert(usageEvents).values({
    kind: 'upload',
    status: 'succeeded',
    userId: actor.id,
    ip: actor.ip,
    createdAt: now,
  });
}
