/**
 * Clients for AI servers running on the user's own computer. They run in the browser
 * (or any fetch-capable runtime), never on the FinSmartDoc server: the server prepares
 * the prompt and validates the answer, the user's machine generates it.
 * No dependencies and no Node APIs, so the web app can bundle it. Relative imports have
 * no extension: Next (Turbopack) bundles this TypeScript source and does not map .js to .ts.
 */
export type LocalProviderId = 'lmstudio' | 'ollama' | 'openai-compatible';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LocalSettings {
  baseUrl: string;
  model: string;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  /** JSON Schema to constrain decoding to, when the server supports it. */
  jsonSchema?: Record<string, unknown>;
  signal?: AbortSignal;
  /** Called for each streamed piece of output. */
  onToken?: (chunk: string) => void;
}

export interface CompletionResult {
  content: string;
  usage: { inputTokens: number; outputTokens: number } | null;
}

export interface LocalProvider {
  id: LocalProviderId;
  label: string;
  defaultBaseUrl: string;
  /** Setup steps shown next to the settings. */
  hint: string;
  listModels(settings: LocalSettings, signal?: AbortSignal): Promise<string[]>;
  complete(settings: LocalSettings, request: CompletionRequest): Promise<CompletionResult>;
}

export class LocalAiError extends Error {
  constructor(
    message: string,
    /** What the user can do about it. */
    readonly hint?: string,
    /** Machine-readable reason, so the UI can show its own wording. */
    readonly code?: 'unreachable' | 'bad_url',
  ) {
    super(message);
    this.name = 'LocalAiError';
  }
}
