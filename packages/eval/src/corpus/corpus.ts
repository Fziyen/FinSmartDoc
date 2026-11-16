import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DOCX_MIME, PDF_MIME } from '@finsmartdoc/core';
import { parse } from 'yaml';
import { z } from 'zod';

export const CORPUS_SOURCE_DIR = fileURLToPath(new URL('../../corpus/source/', import.meta.url));
export const CORPUS_FILES_DIR = fileURLToPath(new URL('../../corpus/files/', import.meta.url));

const DocxBlockSchema = z.union([
  z.object({ p: z.string().min(1) }).strict(),
  z.object({ h1: z.string().min(1) }).strict(),
  z.object({ h2: z.string().min(1) }).strict(),
  z.object({ h3: z.string().min(1) }).strict(),
  z.object({ bullets: z.array(z.string().min(1)).min(1) }).strict(),
  z.object({ table: z.array(z.array(z.string())).min(1) }).strict(),
]);

const Base = {
  id: z.string().regex(/^[a-z0-9-]+$/, 'ids are lowercase kebab-case'),
  title: z.string().min(1),
  language: z.enum(['fi', 'en']),
  kind: z.enum(['invoice', 'contract', 'spec', 'report', 'notice']),
};

export const CorpusDocSchema = z.discriminatedUnion('format', [
  z
    .object({ ...Base, format: z.literal('pdf'), pages: z.array(z.array(z.string())).min(1) })
    .strict(),
  z
    .object({ ...Base, format: z.literal('docx'), blocks: z.array(DocxBlockSchema).min(1) })
    .strict(),
]);
export type CorpusDoc = z.infer<typeof CorpusDocSchema>;

export function corpusFileName(doc: Pick<CorpusDoc, 'id' | 'format'>): string {
  return `${doc.id}.${doc.format}`;
}

export function corpusMimeType(doc: Pick<CorpusDoc, 'format'>): string {
  return doc.format === 'pdf' ? PDF_MIME : DOCX_MIME;
}

/** Loads and validates every corpus source file. The file name must match the id. */
export async function loadCorpus(dir: string = CORPUS_SOURCE_DIR): Promise<CorpusDoc[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.yaml')).sort();
  const docs: CorpusDoc[] = [];
  for (const file of files) {
    const raw: unknown = parse(await readFile(`${dir}${file}`, 'utf8'));
    const result = CorpusDocSchema.safeParse(raw);
    if (!result.success) {
      throw new Error(`${file}: ${z.prettifyError(result.error)}`);
    }
    if (`${result.data.id}.yaml` !== file) {
      throw new Error(`${file}: id "${result.data.id}" does not match the file name`);
    }
    docs.push(result.data);
  }
  return docs;
}
