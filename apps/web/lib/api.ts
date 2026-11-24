import { loginUrl } from './auth-redirect';
import type {
  AuthUser,
  ChunkSource,
  DocumentDetail,
  DocumentSummary,
  DocumentUnit,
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
const NO_REDIRECT = new Set(['/auth/login', '/auth/signup', '/auth/me', '/auth/logout']);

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

export function uploadDocument(file: File): Promise<{ id: string; status: 'queued' }> {
  const form = new FormData();
  form.append('file', file);
  return request('/documents', { method: 'POST', body: form });
}

export function askQuestion(question: string, documentIds?: string[]): Promise<QueryResult> {
  return request('/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      question,
      ...(documentIds && documentIds.length > 0 ? { documentIds } : {}),
    }),
  });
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

export function logIn(input: { email: string; password: string }): Promise<{ user: AuthUser }> {
  return request('/auth/login', json(input));
}

export function logOut(): Promise<void> {
  return request('/auth/logout', { method: 'POST' });
}

/** Ends every session of this user, on all devices. */
export function logOutEverywhere(): Promise<void> {
  return request('/auth/logout-all', { method: 'POST' });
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
