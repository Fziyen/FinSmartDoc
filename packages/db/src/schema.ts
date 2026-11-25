import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';
import { regconfig, tsvector } from './custom-types.js';

/**
 * Vector size is fixed because HNSW indexes need a fixed-size column.
 * Every embedding model we benchmark must be able to output this many dimensions.
 */
export const EMBEDDING_DIMENSIONS = 1024;

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// documents
// ---------------------------------------------------------------------------

export const documentStatus = pgEnum('document_status', [
  'queued',
  'processing',
  'ready',
  'failed',
]);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Uploading user. Access check: owner_id = user OR acl_principals && principals. */
    ownerId: text('owner_id').notNull(),
    /** Extra users/groups allowed to read. Filled in by phase 4 (auth). */
    aclPrincipals: text('acl_principals')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    title: text('title').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    status: documentStatus('status').notNull().default('queued'),
    error: text('error'),
    /** Dominant language: 'fi' | 'en' | 'sv' | 'other'. */
    language: text('language'),
    pageCount: integer('page_count'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('documents_owner_id_idx').on(t.ownerId),
    index('documents_acl_principals_idx').using('gin', t.aclPrincipals),
    uniqueIndex('documents_owner_sha256_uq').on(t.ownerId, t.sha256),
  ],
);

// ---------------------------------------------------------------------------
// document_units: the citable source text (a PDF page, a DOCX section or a sheet)
// ---------------------------------------------------------------------------

export const unitKind = pgEnum('unit_kind', ['page', 'section', 'sheet']);

/** Cell values of a sheet unit's rows, aligned with `sheet_columns` (table viewer). */
export type SheetCells = string[][];

export const documentUnits = pgTable(
  'document_units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    kind: unitKind('kind').notNull(),
    /** 0-based order within the document. */
    ordinal: integer('ordinal').notNull(),
    /** 1-based; PDF pages only. */
    pageNumber: integer('page_number'),
    /** DOCX only, e.g. {'3 Maksuehdot','3.2 Viivästyskorko'}. */
    headingPath: text('heading_path').array(),
    /** Normalized text; all chunk offsets point into this. */
    text: text('text').notNull(),
    /** DOCX: start offset of each paragraph in `text`. Sheets: of each row line. */
    paragraphOffsets: integer('paragraph_offsets').array(),
    /** XLSX sheet name; null for CSV and for PDF/DOCX units. */
    sheetName: text('sheet_name'),
    /** Sheets: column labels (header row, or column letters without one). */
    sheetColumns: text('sheet_columns').array(),
    /** Sheets: 1-based spreadsheet row number of each row line. */
    rowNumbers: integer('row_numbers').array(),
    /** Sheets: cell values per row line. */
    sheetCells: jsonb('sheet_cells').$type<SheetCells>(),
  },
  (t) => [
    uniqueIndex('document_units_document_ordinal_uq').on(t.documentId, t.ordinal),
    check(
      'document_units_kind_location_ck',
      // Compared as text: a new enum value cannot be used as an enum literal in the
      // transaction that adds it, and migrations run in one transaction.
      sql`(${t.kind}::text = 'page' AND ${t.pageNumber} IS NOT NULL) OR (${t.kind}::text = 'section' AND ${t.pageNumber} IS NULL) OR (${t.kind}::text = 'sheet' AND ${t.pageNumber} IS NULL AND ${t.rowNumbers} IS NOT NULL)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// chunks
// ---------------------------------------------------------------------------

export const chunks = pgTable(
  'chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => documentUnits.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    /** Copied from the unit (PDF). */
    pageNumber: integer('page_number'),
    /** Last element of the unit's heading path (DOCX). */
    sectionHeading: text('section_heading'),
    /** DOCX paragraph index range within the section, inclusive. */
    paragraphStart: integer('paragraph_start'),
    paragraphEnd: integer('paragraph_end'),
    /** Copied from the unit (XLSX). */
    sheetName: text('sheet_name'),
    /** Sheets: spreadsheet row range, 1-based and inclusive. */
    rowStart: integer('row_start'),
    rowEnd: integer('row_end'),
    /** Half-open [char_start, char_end) into document_units.text. */
    charStart: integer('char_start').notNull(),
    charEnd: integer('char_end').notNull(),
    /** 'fi' | 'en' | 'sv' | 'other'. */
    language: text('language').notNull(),
    tsConfig: regconfig('ts_config').notNull(),
    content: text('content').notNull(),
    tokenEstimate: integer('token_estimate').notNull(),
    contentTsv: tsvector('content_tsv')
      .notNull()
      .generatedAlwaysAs(sql`to_tsvector(ts_config, content)`),
  },
  (t) => [
    index('chunks_document_id_idx').on(t.documentId),
    uniqueIndex('chunks_document_chunk_index_uq').on(t.documentId, t.chunkIndex),
    index('chunks_content_tsv_idx').using('gin', t.contentTsv),
    index('chunks_ts_config_idx').on(t.tsConfig),
    check('chunks_offsets_ck', sql`${t.charStart} >= 0 AND ${t.charEnd} > ${t.charStart}`),
    check('chunks_rows_ck', sql`${t.rowStart} IS NULL OR ${t.rowEnd} >= ${t.rowStart}`),
    check('chunks_language_ck', sql`${t.language} IN ('fi', 'en', 'sv', 'other')`),
    check(
      'chunks_ts_config_ck',
      sql`${t.tsConfig} IN ('finnish'::regconfig, 'english'::regconfig, 'swedish'::regconfig, 'simple'::regconfig)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// chunk_embeddings: one row per (chunk, model) so models can be compared side by side
// ---------------------------------------------------------------------------

export const chunkEmbeddings = pgTable(
  'chunk_embeddings',
  {
    chunkId: uuid('chunk_id')
      .notNull()
      .references(() => chunks.id, { onDelete: 'cascade' }),
    model: text('model').notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.chunkId, t.model] }),
    index('chunk_embeddings_embedding_hnsw_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ],
);

// ---------------------------------------------------------------------------
// ingestion_runs: one row per worker attempt (design rule 6, ingestion side)
// ---------------------------------------------------------------------------

export const ingestionRunStatus = pgEnum('ingestion_run_status', [
  'running',
  'succeeded',
  'failed',
]);

export const ingestionRuns = pgTable(
  'ingestion_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    status: ingestionRunStatus('status').notNull().default('running'),
    parseMs: integer('parse_ms'),
    chunkMs: integer('chunk_ms'),
    embedMs: integer('embed_ms'),
    totalMs: integer('total_ms'),
    unitCount: integer('unit_count'),
    chunkCount: integer('chunk_count'),
    embeddingModel: text('embedding_model'),
    embeddingTokens: integer('embedding_tokens'),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('ingestion_runs_document_id_idx').on(t.documentId)],
);

// ---------------------------------------------------------------------------
// query_logs: one row per /query (design rule 6, query side)
// ---------------------------------------------------------------------------

export interface RetrievedChunkLog {
  chunkId: string;
  rank: number;
  vectorRank: number | null;
  textRank: number | null;
  score: number;
}

export interface CitationLog {
  chunkId: string;
  quote: string;
  quoteVerified: boolean;
}

export const queryLogs = pgTable(
  'query_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id').notNull(),
    question: text('question').notNull(),
    queryLanguage: text('query_language'),
    topK: integer('top_k').notNull(),
    embeddingModel: text('embedding_model').notNull(),
    llmModel: text('llm_model'),
    embedMs: integer('embed_ms'),
    retrieveMs: integer('retrieve_ms'),
    generateMs: integer('generate_ms'),
    totalMs: integer('total_ms'),
    embeddingTokens: integer('embedding_tokens'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cacheReadTokens: integer('cache_read_tokens'),
    retrieved: jsonb('retrieved').$type<RetrievedChunkLog[]>().notNull().default([]),
    answer: text('answer'),
    citations: jsonb('citations').$type<CitationLog[]>().notNull().default([]),
    abstained: boolean('abstained').notNull().default(false),
    error: text('error'),
    /** 'cloud' (server calls the provider) or 'local' (the user's browser does). */
    llmTier: text('llm_tier'),
    /** Local tier: which kind of server, e.g. 'lmstudio', 'ollama'. */
    llmProvider: text('llm_provider'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Null while a local answer is pending: retrieval done, browser generating. */
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    index('query_logs_created_at_idx').on(t.createdAt),
    index('query_logs_user_id_idx').on(t.userId),
  ],
);

// ---------------------------------------------------------------------------
// users, sessions, auth_events (phase 4: authentication). See docs/adr/0008.
// ---------------------------------------------------------------------------

/** Guests are temporary demo accounts with stricter limits, deleted when they expire. */
export const userKind = pgEnum('user_kind', ['member', 'guest']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** As typed at sign-up, for display. */
    email: text('email').notNull(),
    /** Lower-cased and trimmed; the unique login key. */
    emailNormalized: text('email_normalized').notNull(),
    displayName: text('display_name').notNull(),
    kind: userKind('kind').notNull().default('member'),
    /** Guests only: when the account and its documents are deleted. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** Argon2id PHC string. Null for accounts that only sign in through SSO (later). */
    passwordHash: text('password_hash'),
    /** Consecutive failed password attempts; reset on success. */
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    /** AES-256-GCM ciphertext of the TOTP secret, set once 2FA is enabled. */
    totpSecretEnc: text('totp_secret_enc'),
    /** Secret shown during enrollment, before the first code confirms it. */
    totpPendingSecretEnc: text('totp_pending_secret_enc'),
    totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
    /** Last accepted 30-second step, so a code cannot be replayed. */
    totpLastStep: bigint('totp_last_step', { mode: 'number' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('users_email_normalized_uq').on(t.emailNormalized),
    index('users_expires_at_idx').on(t.expiresAt),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** sha256 of the cookie token. The token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Sliding idle timeout is measured from here. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** Absolute lifetime; never extended. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uq').on(t.tokenHash),
    index('sessions_user_id_idx').on(t.userId),
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

/** One-time 2FA recovery codes. Only a keyed HMAC of each code is stored. */
export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('recovery_codes_code_hash_uq').on(t.codeHash)],
);

/**
 * The step between a correct password and a correct 2FA code. Short-lived, with a
 * capped number of attempts; a new challenge needs the password again.
 */
export const loginChallenges = pgTable(
  'login_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('login_challenges_token_hash_uq').on(t.tokenHash)],
);

export const authEventType = pgEnum('auth_event_type', [
  'signup',
  'login_success',
  'login_failure',
  'login_locked',
  'logout',
  'logout_all',
  'mfa_enabled',
  'mfa_disabled',
  'mfa_failure',
  'recovery_code_used',
  'recovery_codes_regenerated',
  'guest_created',
]);

/** Append-only audit trail of authentication events. Never stores passwords or tokens. */
export const authEvents = pgTable(
  'auth_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: authEventType('type').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Normalized email that was attempted (useful for failures on unknown accounts). */
    email: text('email'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('auth_events_user_id_idx').on(t.userId),
    index('auth_events_created_at_idx').on(t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// usage_events: metered actions for demo quotas (cloud answers, uploads)
// ---------------------------------------------------------------------------

export const usageKind = pgEnum('usage_kind', ['cloud_answer', 'upload']);
export const usageStatus = pgEnum('usage_status', ['reserved', 'succeeded', 'failed']);

/**
 * One row per metered action. A cloud answer is reserved before the provider is
 * called (so concurrent requests cannot overshoot a quota) and settled afterwards with
 * its token usage. Rows outlive the user, so global daily budgets still count them.
 */
export const usageEvents = pgTable(
  'usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: usageKind('kind').notNull(),
    status: usageStatus('status').notNull().default('reserved'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    ip: text('ip'),
    model: text('model'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('usage_events_kind_created_at_idx').on(t.kind, t.createdAt),
    index('usage_events_user_id_created_at_idx').on(t.userId, t.createdAt),
    index('usage_events_ip_created_at_idx').on(t.ip, t.createdAt),
  ],
);
