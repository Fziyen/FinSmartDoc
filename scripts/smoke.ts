/**
 * End-to-end smoke check against a running stack (API + worker + Postgres + S3).
 * Uses whatever providers the stack is configured with (real or fake).
 *
 *   pnpm smoke                          # API at http://127.0.0.1:4000
 *   SMOKE_API_URL=http://host:port pnpm smoke
 *
 * Steps: health → protected routes refuse anonymous calls → sign up a throwaway
 * account → upload a Finnish PDF and an English DOCX → wait until ready → ask one
 * question per language with a local model (the browser's flow: prepare on the
 * server, generate on this machine, complete on the server) → open the first
 * citation's source → sign out and check the old session cookie no longer works.
 *
 *   SMOKE_LOCAL_PROVIDER=lmstudio|ollama|openai-compatible   (default lmstudio)
 *   SMOKE_LOCAL_URL=...      (default: the provider's usual localhost URL)
 *   SMOKE_LOCAL_MODEL=...    (default: the first model the server lists)
 * Exits non-zero on the first failure.
 */
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { getLocalProvider, LocalAiError, type LocalSettings } from '@finsmartdoc/local-ai';
import { fileURLToPath } from 'node:url';

const API = process.env.SMOKE_API_URL ?? 'http://127.0.0.1:4000';
// Must be one of the API's APP_ORIGINS: state-changing requests are checked for it.
const ORIGIN = process.env.SMOKE_ORIGIN ?? 'http://localhost:3000';
const EMAIL = `smoke-${randomBytes(4).toString('hex')}@example.test`;
let sessionCookie: string | null = null;
const FIXTURES = new URL('../packages/core/test/fixtures/', import.meta.url);
const TIMEOUT_MS = 120_000;

const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

interface Citation {
  chunkId: string;
  documentTitle: string;
  location: string;
  snippet: string;
  quoteVerified: boolean;
  highlight: { charStart: number; charEnd: number };
}

function step(message: string): void {
  console.log(`• ${message}`);
}

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

// T is the expected JSON shape; the script asserts on it at each call site.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
async function call<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const headers = new Headers(init.headers);
  headers.set('origin', ORIGIN);
  if (sessionCookie) headers.set('cookie', sessionCookie);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { ...init, headers });
  } catch {
    fail(`cannot reach the API at ${API}. Is it running (pnpm dev)?`);
  }
  const setCookie = res.headers.getSetCookie().find((c) => c.includes('fsd_session='));
  if (setCookie) sessionCookie = setCookie.split(';')[0] ?? null;
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

async function upload(filename: string, mime: string): Promise<string> {
  const bytes = await readFile(fileURLToPath(new URL(filename, FIXTURES)));
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), filename);
  const res = await call<{ id?: string; error?: { code: string; documentId?: string } }>(
    '/documents',
    { method: 'POST', body: form },
  );
  if (res.status === 201 && res.body.id) return res.body.id;
  if (res.status === 409 && res.body.error?.documentId) return res.body.error.documentId; // re-run
  fail(`upload ${filename} failed: HTTP ${res.status} ${JSON.stringify(res.body)}`);
}

async function waitUntilReady(id: string, filename: string): Promise<void> {
  const started = Date.now();
  for (;;) {
    const { body } = await call<{ status: string; error: string | null; chunkCount: number }>(
      `/documents/${id}`,
    );
    if (body.status === 'ready') {
      step(`${filename} ready (${body.chunkCount} chunks)`);
      return;
    }
    if (body.status === 'failed') fail(`${filename} failed to ingest: ${body.error ?? 'unknown'}`);
    if (Date.now() - started > TIMEOUT_MS)
      fail(`${filename} not ready after ${TIMEOUT_MS} ms (is the worker running?)`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const provider = getLocalProvider(process.env.SMOKE_LOCAL_PROVIDER ?? 'lmstudio');
const local: LocalSettings = {
  baseUrl: process.env.SMOKE_LOCAL_URL ?? provider.defaultBaseUrl,
  model: process.env.SMOKE_LOCAL_MODEL ?? '',
};

async function pickLocalModel(): Promise<void> {
  try {
    const models = await provider.listModels(local);
    if (!local.model) local.model = models[0] ?? '';
    if (!local.model) fail(`${provider.label} at ${local.baseUrl} has no models loaded`);
    if (!models.includes(local.model)) fail(`${provider.label} has no model "${local.model}"`);
  } catch (err) {
    const hint = err instanceof LocalAiError && err.hint ? ` ${err.hint}` : '';
    fail(`cannot use ${provider.label} at ${local.baseUrl}: ${String(err)}.${hint}`);
  }
  step(`local model: ${provider.label} · ${local.model}`);
}

async function ask(question: string, documentIds: string[]): Promise<Citation> {
  type Answer = {
    answer: string;
    found: boolean;
    citations: Citation[];
    timings: { totalMs: number };
  };
  const prep = await call<
    | { status: 'answered'; result: Answer }
    | {
        status: 'prompt';
        queryId: string;
        messages: { role: 'system' | 'user'; content: string }[];
        jsonSchema: Record<string, unknown>;
      }
  >('/query/local/prepare', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, documentIds, provider: provider.id, model: local.model }),
  });
  if (prep.status !== 200) fail(`prepare failed: HTTP ${prep.status} ${JSON.stringify(prep.body)}`);
  let status = 200;
  let body: Answer;
  if (prep.body.status === 'answered') {
    body = prep.body.result;
  } else {
    const started = performance.now();
    const out = await provider.complete(local, {
      messages: prep.body.messages,
      jsonSchema: prep.body.jsonSchema,
    });
    const done = await call<Answer>(`/query/local/${prep.body.queryId}/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        output: out.content,
        model: local.model,
        generateMs: Math.round(performance.now() - started),
        usage: out.usage,
      }),
    });
    status = done.status;
    body = done.body;
  }
  if (status !== 200) fail(`query failed: HTTP ${status} ${JSON.stringify(body)}`);
  if (!body.found) fail(`no answer found for "${question}": ${body.answer}`);
  const [first] = body.citations;
  if (!first) fail(`answer to "${question}" has no citations`);
  step(
    `"${question}" → ${body.answer.slice(0, 90).replace(/\s+/g, ' ')}${body.answer.length > 90 ? '…' : ''}`,
  );
  step(
    `  cites ${first.documentTitle} · ${first.location} (quote verified: ${first.quoteVerified}, ${body.timings.totalMs} ms)`,
  );
  return first;
}

async function main(): Promise<void> {
  console.log(`Smoke test against ${API} as ${EMAIL}\n`);

  const health = await call<{ status: string; checks: Record<string, boolean> }>('/health');
  if (health.status !== 200) fail(`health check failed: ${JSON.stringify(health.body)}`);
  step('health ok (database, storage)');

  const anonymous = await call('/documents');
  if (anonymous.status !== 401) fail(`anonymous GET /documents returned ${anonymous.status}`);
  step('anonymous requests are refused (401)');

  const signup = await call<{ user?: { id: string } }>('/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: EMAIL,
      displayName: 'Smoke Test',
      password: randomBytes(18).toString('base64url'),
    }),
  });
  if (signup.status !== 201 || !sessionCookie)
    fail(`sign-up failed: HTTP ${signup.status} ${JSON.stringify(signup.body)}`);
  step('signed up and received a session cookie');

  await pickLocalModel();

  const docs = [
    { file: 'lasku_fi.pdf', mime: MIME.pdf },
    { file: 'tech_spec_en.docx', mime: MIME.docx },
  ];
  const ids: string[] = [];
  for (const d of docs) {
    const id = await upload(d.file, d.mime);
    ids.push(id);
    await waitUntilReady(id, d.file);
  }

  await ask('Mikä on laskun eräpäivä?', [ids[0] ?? '']);
  const citation = await ask('How are uploads sent to the ingestion service?', [ids[1] ?? '']);

  const source = await call<{
    chunk: { content: string; charStart: number; charEnd: number };
    unit: { text: string };
  }>(`/chunks/${citation.chunkId}`);
  if (source.status !== 200) fail(`citation source failed: HTTP ${source.status}`);
  const { unit, chunk } = source.body;
  if (unit.text.slice(chunk.charStart, chunk.charEnd) !== chunk.content) {
    fail('chunk offsets do not match the stored unit text');
  }
  if (
    citation.quoteVerified &&
    unit.text.slice(citation.highlight.charStart, citation.highlight.charEnd) !== citation.snippet
  ) {
    fail('citation highlight does not point at the snippet');
  }
  step('citation source opens and offsets match');

  const oldCookie = sessionCookie;
  const logout = await call('/auth/logout', { method: 'POST' });
  if (logout.status !== 204) fail(`logout failed: HTTP ${logout.status}`);
  sessionCookie = oldCookie; // replay the old cookie on purpose
  const replay = await call('/auth/me');
  if (replay.status !== 401) fail(`old session still works after logout (HTTP ${replay.status})`);
  step('signed out; the old session cookie is rejected');

  console.log('\n✓ smoke test passed');
}

await main();
