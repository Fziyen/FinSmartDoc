/**
 * End-to-end smoke check against a running stack (API + worker + Postgres + S3).
 * Uses whatever providers the stack is configured with (real or fake).
 *
 *   pnpm smoke                          # API at http://127.0.0.1:4000
 *   SMOKE_API_URL=http://host:port pnpm smoke
 *
 * Steps: health → upload a Finnish PDF and an English DOCX → wait until ready →
 * ask one question per language → open the first citation's source.
 * Exits non-zero on the first failure.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const API = process.env.SMOKE_API_URL ?? 'http://127.0.0.1:4000';
const USER = process.env.SMOKE_USER_ID ?? 'smoke-test';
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
  headers.set('x-user-id', USER);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { ...init, headers });
  } catch {
    fail(`cannot reach the API at ${API}. Is it running (pnpm dev)?`);
  }
  return { status: res.status, body: (await res.json()) as T };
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

async function ask(question: string, documentIds: string[]): Promise<Citation> {
  const { status, body } = await call<{
    answer: string;
    found: boolean;
    citations: Citation[];
    timings: { totalMs: number };
  }>('/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, documentIds }),
  });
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
  console.log(`Smoke test against ${API} as user "${USER}"\n`);

  const health = await call<{ status: string; checks: Record<string, boolean> }>('/health');
  if (health.status !== 200) fail(`health check failed: ${JSON.stringify(health.body)}`);
  step('health ok (database, storage)');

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

  console.log('\n✓ smoke test passed');
}

await main();
