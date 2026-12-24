import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IngestDocumentJob } from '@finsmartdoc/core';
import { documents, eq, type Db } from '@finsmartdoc/db';
import { documentObjectKey, type ObjectStorage } from '@finsmartdoc/storage';
import { detectFileType } from '../file-type.js';
import { DEMO_OWNER_ID, SAMPLES_PRINCIPAL } from './config.js';

/**
 * A mix of Finnish and English, PDF and DOCX: invoices, contracts, reports, a spec.
 * Each path is a literal `new URL(…, import.meta.url)` on purpose: that is how Vercel's
 * file tracing finds the files and ships them with the function.
 */
export const SAMPLES: { file: string; title: string; url: URL }[] = [
  {
    file: 'lasku-2026-01-fi.pdf',
    title: 'Lasku tammikuu 2026 (FI)',
    url: new URL('../../../../packages/eval/corpus/files/lasku-2026-01-fi.pdf', import.meta.url),
  },
  {
    file: 'invoice-northwind-2026-02-en.pdf',
    title: 'Northwind invoice, February 2026',
    url: new URL(
      '../../../../packages/eval/corpus/files/invoice-northwind-2026-02-en.pdf',
      import.meta.url,
    ),
  },
  {
    file: 'msa-northwind-en.pdf',
    title: 'Northwind master services agreement',
    url: new URL('../../../../packages/eval/corpus/files/msa-northwind-en.pdf', import.meta.url),
  },
  {
    file: 'sopimus-yllapito-fi.docx',
    title: 'Ylläpitosopimus (FI)',
    url: new URL(
      '../../../../packages/eval/corpus/files/sopimus-yllapito-fi.docx',
      import.meta.url,
    ),
  },
  {
    file: 'osavuosikatsaus-q1-2026-fi.pdf',
    title: 'Osavuosikatsaus Q1 2026 (FI)',
    url: new URL(
      '../../../../packages/eval/corpus/files/osavuosikatsaus-q1-2026-fi.pdf',
      import.meta.url,
    ),
  },
  {
    file: 'security-guidelines-en.docx',
    title: 'Information security guidelines',
    url: new URL(
      '../../../../packages/eval/corpus/files/security-guidelines-en.docx',
      import.meta.url,
    ),
  },
  {
    file: 'status-phoenix-2026-11-en.pdf',
    title: 'Project Phoenix status, November 2026',
    url: new URL(
      '../../../../packages/eval/corpus/files/status-phoenix-2026-11-en.pdf',
      import.meta.url,
    ),
  },
  {
    file: 'salassapitosopimus-fi.docx',
    title: 'Salassapitosopimus (FI)',
    url: new URL(
      '../../../../packages/eval/corpus/files/salassapitosopimus-fi.docx',
      import.meta.url,
    ),
  },
];

export interface SampleLibraryDeps {
  db: Db;
  storage: ObjectStorage;
  enqueue: (job: IngestDocumentJob) => Promise<void>;
}

/**
 * Brings the shared sample library up to date: adds the samples that are missing and
 * queues failed ones again. The samples belong to `system:demo` and every account can
 * read them. Safe to run repeatedly. Returns the files it queued.
 */
export async function loadSampleLibrary(deps: SampleLibraryDeps): Promise<string[]> {
  const { db, storage } = deps;
  const existing = await db
    .select({ id: documents.id, sha256: documents.sha256, status: documents.status })
    .from(documents)
    .where(eq(documents.ownerId, DEMO_OWNER_ID));
  const bySha = new Map(existing.map((doc) => [doc.sha256, doc]));

  const enqueue = async (documentId: string) => {
    try {
      await deps.enqueue({ documentId });
    } catch (err) {
      // Marked failed, so the next run queues it again.
      await db
        .update(documents)
        .set({ status: 'failed', error: 'Could not queue the document for processing' })
        .where(eq(documents.id, documentId));
      throw err;
    }
  };

  const queued: string[] = [];
  for (const sample of SAMPLES) {
    const bytes = await readFile(sample.url);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const known = bySha.get(sha256);
    if (known) {
      if (known.status !== 'failed') continue;
      await db
        .update(documents)
        .set({ status: 'queued', error: null })
        .where(eq(documents.id, known.id));
      await enqueue(known.id);
      queued.push(sample.file);
      continue;
    }

    const mimeType = detectFileType(bytes, sample.file, 'application/octet-stream');
    if (!mimeType) throw new Error(`${sample.file} is not a supported file type`);
    const id = randomUUID();
    const storageKey = documentObjectKey(DEMO_OWNER_ID, id, sample.file);
    await storage.put(storageKey, bytes, mimeType);
    const inserted = await db
      .insert(documents)
      .values({
        id,
        ownerId: DEMO_OWNER_ID,
        aclPrincipals: [SAMPLES_PRINCIPAL],
        title: sample.title,
        filename: sample.file,
        mimeType,
        sizeBytes: bytes.byteLength,
        sha256,
        storageKey,
      })
      .onConflictDoNothing({ target: [documents.ownerId, documents.sha256] })
      .returning({ id: documents.id });
    if (!inserted.length) {
      // Another run added the same sample first; its copy stays.
      await storage.delete(storageKey);
      continue;
    }
    await enqueue(id);
    queued.push(sample.file);
  }
  return queued;
}
