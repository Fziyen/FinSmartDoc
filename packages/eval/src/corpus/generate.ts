import { mkdir, writeFile } from 'node:fs/promises';
import { makeDocx, makePdf } from './builders.js';
import { CORPUS_FILES_DIR, corpusFileName, loadCorpus, type CorpusDoc } from './corpus.js';

export async function renderDocument(doc: CorpusDoc): Promise<Uint8Array> {
  return doc.format === 'pdf' ? makePdf(doc.title, doc.pages) : makeDocx(doc.title, doc.blocks);
}

/** Renders every corpus source to corpus/files/<id>.<format>. */
export async function generateCorpus(outDir: string = CORPUS_FILES_DIR): Promise<string[]> {
  await mkdir(outDir, { recursive: true });
  const written: string[] = [];
  for (const doc of await loadCorpus()) {
    const name = corpusFileName(doc);
    await writeFile(`${outDir}${name}`, await renderDocument(doc));
    written.push(name);
  }
  return written;
}
