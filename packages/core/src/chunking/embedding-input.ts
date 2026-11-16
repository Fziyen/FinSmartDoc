import type { ChunkDraft } from './chunker.js';

/**
 * Text sent to the embedding model for a chunk. A short contextual header helps
 * short chunks (invoice lines, table rows) match questions that name the document
 * or section. The stored chunk content and offsets are NOT changed.
 * Controlled by CHUNK_CONTEXT_HEADER so phase 3 can measure its effect.
 */
export function embeddingInput(
  chunk: Pick<ChunkDraft, 'content' | 'pageNumber' | 'sectionHeading'>,
  documentTitle: string,
  withHeader: boolean,
): string {
  if (!withHeader) return chunk.content;
  const location =
    chunk.pageNumber !== null
      ? `Page ${chunk.pageNumber}`
      : chunk.sectionHeading
        ? `Section: ${chunk.sectionHeading}`
        : null;
  const header = location
    ? `Document: ${documentTitle} · ${location}`
    : `Document: ${documentTitle}`;
  return `${header}\n\n${chunk.content}`;
}
