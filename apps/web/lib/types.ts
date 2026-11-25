/** Response shapes of the Fastify API (apps/api). Kept minimal: only what the UI reads. */

export type DocumentStatus = 'queued' | 'processing' | 'ready' | 'failed';

export interface DocumentSummary {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  language: string | null;
  pageCount: number | null;
  createdAt: string;
  processedAt: string | null;
  chunkCount: number;
  isOwner: boolean;
  /** Shared demo sample, read-only for everyone. */
  isSample: boolean;
}

export interface IngestionRun {
  status: 'running' | 'succeeded' | 'failed';
  parseMs: number | null;
  chunkMs: number | null;
  embedMs: number | null;
  totalMs: number | null;
  embeddingModel: string | null;
  embeddingTokens: number | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface DocumentDetail extends DocumentSummary {
  unitCount: number;
  latestRun: IngestionRun | null;
}

export type UnitKind = 'page' | 'section' | 'sheet';

/** The table of a sheet unit (an XLSX sheet or a CSV file). */
export interface SheetTable {
  /** XLSX sheet name; null for CSV. */
  name: string | null;
  columns: string[];
  /** Spreadsheet row number (1-based) of each row. */
  rowNumbers: number[];
  /** Start offset of each row's line in the unit text. */
  rowOffsets: number[];
  /** Cell values per row, aligned with `columns`. */
  rows: string[][];
}

export interface DocumentUnit {
  id: string;
  kind: UnitKind;
  ordinal: number;
  pageNumber: number | null;
  headingPath: string[] | null;
  text: string;
  sheet: SheetTable | null;
}

export interface Citation {
  alias: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  filename: string;
  pageNumber: number | null;
  headingPath: string[] | null;
  sectionHeading: string | null;
  sheetName: string | null;
  rowStart: number | null;
  rowEnd: number | null;
  location: string;
  snippet: string;
  quoteVerified: boolean;
  highlight: { charStart: number; charEnd: number };
}

export type ModelTier = 'local' | 'cloud';

export interface CloudQuota {
  limit: number;
  used: number;
  remaining: number;
  resetsAt: string;
  /** A network-wide or server-wide limit that blocks even with quota left. */
  blockedBy: string | null;
}

export interface ModelOption {
  tier: ModelTier;
  name: string;
  available: boolean;
  quota: CloudQuota | null;
}

export interface QueryResult {
  model: { tier: ModelTier; name: string; provider: string | null };
  quota: CloudQuota | null;
  queryId: string;
  answer: string;
  found: boolean;
  citations: Citation[];
  timings: { embedMs: number; retrieveMs: number; generateMs: number; totalMs: number };
}

export interface ChunkSource {
  chunk: {
    id: string;
    documentId: string;
    documentTitle: string;
    filename: string;
    pageNumber: number | null;
    sectionHeading: string | null;
    sheetName: string | null;
    rowStart: number | null;
    rowEnd: number | null;
    charStart: number;
    charEnd: number;
    content: string;
  };
  unit: {
    id: string;
    kind: UnitKind;
    pageNumber: number | null;
    headingPath: string[] | null;
    text: string;
    sheet: SheetTable | null;
  };
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  kind: 'member' | 'guest';
  /** Guests: when the temporary account and its documents are deleted. */
  expiresAt: string | null;
}
