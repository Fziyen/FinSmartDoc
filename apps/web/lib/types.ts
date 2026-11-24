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

export interface DocumentUnit {
  id: string;
  kind: 'page' | 'section';
  ordinal: number;
  pageNumber: number | null;
  headingPath: string[] | null;
  text: string;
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
    charStart: number;
    charEnd: number;
    content: string;
  };
  unit: {
    id: string;
    kind: 'page' | 'section';
    pageNumber: number | null;
    headingPath: string[] | null;
    text: string;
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
