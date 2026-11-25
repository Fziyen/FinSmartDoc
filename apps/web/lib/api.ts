import { loginUrl } from './auth-redirect';
import type {
  AuthUser,
  ChunkSource,
  DocumentDetail,
  DocumentSummary,
  DocumentUnit,
  ModelOption,
  QueryResult,
} from './types';

/** Browser calls go to /api/*, which Next rewrites to the Fastify API (no CORS). */
const BASE = '/api';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Auth endpoints answer 401 for bad credentials; only other 401s mean "signed out". */
const NO_REDIRECT = new Set([
  '/auth/login',
  '/auth/login/2fa',
  '/auth/signup',
  '/auth/guest',
  '/auth/me',
  '/auth/logout',
  '/auth/2fa/setup',
  '/auth/2fa/enable',
  '/auth/2fa/disable',
  '/auth/2fa/recovery-codes',
]);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, init);
  } catch {
    throw new ApiError(0, 'network_error', 'Cannot reach the API. Is it running?');
  }
  if (res.status === 401 && !NO_REDIRECT.has(path)) {
    // The session expired or was revoked: send the user to sign in, then back here.
    window.location.assign(loginUrl(window.location.pathname + window.location.search));
    throw new ApiError(401, 'unauthorized', 'Your session has ended. Sign in again.');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string } & Record<string, unknown>;
    } | null;
    throw new ApiError(
      res.status,
      body?.error?.code ?? 'error',
      body?.error?.message ?? `Request failed (HTTP ${res.status})`,
      body?.error ?? {},
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function listDocuments(): Promise<{ documents: DocumentSummary[] }> {
  return request('/documents');
}

export function getDocument(id: string): Promise<DocumentDetail> {
  return request(`/documents/${id}`);
}

interface UploadTicket {
  documentId: string;
  pathname: string;
  contentType: string;
  token: string;
}

/** Files above this go to the store in parts, uploaded in parallel and retried. */
const MULTIPART_FROM_BYTES = 8 * 1024 * 1024;

/** Whether the API offers direct uploads; learned from the first upload. */
let directUploads: boolean | null = null;

/**
 * Uploads a file. On a serverless deployment (Vercel Blob, ADR 0012) the browser
 * sends it straight to the store with a one-time token, then registers it; elsewhere
 * it goes to the API as multipart form data.
 */
export async function uploadDocument(file: File): Promise<{ id: string; status: 'queued' }> {
  if (directUploads !== false) {
    let ticket: UploadTicket;
    try {
      ticket = await request<UploadTicket>('/documents/uploads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: file.name, sizeBytes: file.size }),
      });
      directUploads = true;
    } catch (err) {
      // 404: this API stores files itself.
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      directUploads = false;
      return uploadMultipart(file);
    }
    try {
      const { put } = await import('@vercel/blob/client');
      await put(ticket.pathname, file, {
        access: 'private',
        token: ticket.token,
        contentType: ticket.contentType,
        multipart: file.size > MULTIPART_FROM_BYTES,
      });
    } catch {
      throw new ApiError(0, 'upload_failed', 'The file could not be uploaded. Try again.');
    }
    return request(`/documents/uploads/${ticket.documentId}/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filename: file.name }),
    });
  }
  return uploadMultipart(file);
}

function uploadMultipart(file: File): Promise<{ id: string; status: 'queued' }> {
  const form = new FormData();
  form.append('file', file);
  return request('/documents', { method: 'POST', body: form });
}

/** Cloud tier: the server retrieves and calls the metered cloud model. */
export function askCloud(
  question: string,
  documentIds: string[] | undefined,
): Promise<QueryResult> {
  return request('/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      question,
      model: 'cloud',
      ...(documentIds && documentIds.length > 0 ? { documentIds } : {}),
    }),
  });
}

export type PreparedLocal =
  | { status: 'answered'; result: QueryResult }
  | {
      status: 'prompt';
      queryId: string;
      messages: { role: 'system' | 'user'; content: string }[];
      jsonSchema: Record<string, unknown>;
      expiresAt: string;
    };

/** Local tier, step 1: the server retrieves and returns the prompt for the user's model. */
export function prepareLocal(input: {
  question: string;
  documentIds: string[] | undefined;
  provider: string;
  model: string;
}): Promise<PreparedLocal> {
  const { documentIds, ...rest } = input;
  return request(
    '/query/local/prepare',
    json({ ...rest, ...(documentIds && documentIds.length > 0 ? { documentIds } : {}) }),
  );
}

/** Local tier, step 3: the server validates the model's output and its citations. */
export function completeLocal(
  queryId: string,
  input: {
    output: string;
    model: string;
    generateMs: number;
    usage: { inputTokens: number; outputTokens: number } | null;
  },
): Promise<QueryResult> {
  return request(`/query/local/${queryId}/complete`, json(input));
}

export function failLocal(queryId: string, input: { error: string; model: string }): Promise<void> {
  return request(`/query/local/${queryId}/fail`, json(input));
}

/** Both model tiers and this account's cloud quota. */
export function listModels(): Promise<{ models: ModelOption[] }> {
  return request('/models');
}

export function getChunk(chunkId: string): Promise<ChunkSource> {
  return request(`/chunks/${chunkId}`);
}

export function deleteDocument(id: string): Promise<void> {
  return request(`/documents/${id}`, { method: 'DELETE' });
}

export function listUnits(id: string): Promise<{ units: DocumentUnit[] }> {
  return request(`/documents/${id}/units`);
}

/** Same-origin URL of the original file, served inline (PDFs open in the browser viewer). */
export function documentFileUrl(id: string, page?: number | null): string {
  return `${BASE}/documents/${id}/file${page ? `#page=${page}` : ''}`;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export function signUp(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ user: AuthUser }> {
  return request('/auth/signup', json(input));
}

export function logIn(input: {
  email: string;
  password: string;
}): Promise<{ mfaRequired: false; user: AuthUser } | { mfaRequired: true }> {
  return request('/auth/login', json(input));
}

/** Second sign-in step: a 6-digit authenticator code or a recovery code. */
export function completeLogin(
  input: { code: string } | { recoveryCode: string },
): Promise<{ user: AuthUser }> {
  return request('/auth/login/2fa', json(input));
}

export interface MfaStatus {
  available: boolean;
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
}

export function getMfaStatus(): Promise<MfaStatus> {
  return request('/auth/2fa');
}

export function startMfaSetup(
  password: string,
): Promise<{ secret: string; otpauthUri: string; qrDataUrl: string }> {
  return request('/auth/2fa/setup', json({ password }));
}

export function enableMfa(code: string): Promise<{ recoveryCodes: string[] }> {
  return request('/auth/2fa/enable', json({ code }));
}

export function disableMfa(password: string, code: string): Promise<void> {
  return request('/auth/2fa/disable', json({ password, code }));
}

export function regenerateRecoveryCodes(
  password: string,
  code: string,
): Promise<{ recoveryCodes: string[] }> {
  return request('/auth/2fa/recovery-codes', json({ password, code }));
}

export function logOut(): Promise<void> {
  return request('/auth/logout', { method: 'POST' });
}

/** Ends every session of this user, on all devices. */
export function logOutEverywhere(): Promise<void> {
  return request('/auth/logout-all', { method: 'POST' });
}

/** A temporary demo account: no credentials, deleted with its documents after 24 h. */
export function startGuestSession(): Promise<{ user: AuthUser }> {
  return request('/auth/guest', { method: 'POST' });
}

/** The signed-in user, or null when there is no valid session. */
export async function getMe(): Promise<AuthUser | null> {
  try {
    const { user } = await request<{ user: AuthUser }>('/auth/me');
    return user;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}
