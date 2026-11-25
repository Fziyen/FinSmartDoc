/**
 * Loads the shared sample library for the demo: a handful of the invented eval-corpus
 * documents, owned by `system:demo` and readable by every account. Idempotent: files
 * already in the library are skipped. The worker ingests them like any upload.
 *
 *   pnpm demo:seed
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { and, createDb, documents, eq } from '@finsmartdoc/db';
import { createStorage, documentObjectKey, toStorageConfig } from '@finsmartdoc/storage';
import { DEMO_OWNER_ID, SAMPLES_PRINCIPAL } from '../demo/config.js';
import { loadEnv } from '../env.js';
import { detectFileType } from '../file-type.js';
import { createPgBossIngestQueue } from '../queue.js';

const CORPUS = new URL('../../../../packages/eval/corpus/files/', import.meta.url);

/** A mix of Finnish and English, PDF and DOCX: invoices, contracts, reports, a spec. */
export const SAMPLES: { file: string; title: string }[] = [
  { file: 'lasku-2026-01-fi.pdf', title: 'Lasku tammikuu 2026 (FI)' },
  { file: 'invoice-northwind-2026-02-en.pdf', title: 'Northwind invoice, February 2026' },
  { file: 'msa-northwind-en.pdf', title: 'Northwind master services agreement' },
  { file: 'sopimus-yllapito-fi.docx', title: 'Ylläpitosopimus (FI)' },
  { file: 'osavuosikatsaus-q1-2026-fi.pdf', title: 'Osavuosikatsaus Q1 2026 (FI)' },
  { file: 'security-guidelines-en.docx', title: 'Information security guidelines' },
  { file: 'status-phoenix-2026-11-en.pdf', title: 'Project Phoenix status, November 2026' },
  { file: 'salassapitosopimus-fi.docx', title: 'Salassapitosopimus (FI)' },
];

const env = loadEnv();
const handle = createDb({ connectionString: env.DATABASE_URL });
const storage = createStorage(toStorageConfig(env));
await storage.ensureBucket();
const queue = await createPgBossIngestQueue(env.DATABASE_URL, (err) => {
  console.error('pg-boss error', err);
});

let added = 0;
try {
  for (const sample of SAMPLES) {
    const bytes = await readFile(fileURLToPath(new URL(sample.file, CORPUS)));
    const mimeType = detectFileType(bytes, sample.file, 'application/octet-stream');
    if (!mimeType) throw new Error(`${sample.file} is not a supported file type`);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const [existing] = await handle.db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.ownerId, DEMO_OWNER_ID), eq(documents.sha256, sha256)));
    if (existing) {
      console.log(`• ${sample.file} already in the library`);
      continue;
    }
    const id = randomUUID();
    const storageKey = documentObjectKey(DEMO_OWNER_ID, id, sample.file);
    await storage.put(storageKey, bytes, mimeType);
    await handle.db.insert(documents).values({
      id,
      ownerId: DEMO_OWNER_ID,
      aclPrincipals: [SAMPLES_PRINCIPAL],
      title: sample.title,
      filename: sample.file,
      mimeType,
      sizeBytes: bytes.byteLength,
      sha256,
      storageKey,
    });
    await queue.enqueueIngest({ documentId: id });
    added++;
    console.log(`• ${sample.file} added and queued`);
  }
  console.log(`\n✓ ${String(added)} sample document(s) queued; the worker indexes them.`);
} finally {
  await queue.stop();
  await handle.close();
}
