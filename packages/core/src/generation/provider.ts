import { z } from 'zod';

/** One retrieved chunk as shown to the model, under a short alias (C1, C2, …). */
export interface AnswerContextChunk {
  alias: string;
  documentTitle: string;
  /** Human-readable location, e.g. "p. 2" or "§ 3.2 Viivästyskorko, ¶ 1–2". */
  location: string;
  content: string;
}

export interface AnswerPromptInput {
  question: string;
  chunks: readonly AnswerContextChunk[];
}

/** What the model must return (enforced with structured outputs, then zod-validated). */
export const StructuredAnswerSchema = z.object({
  found: z
    .boolean()
    .describe('false when the excerpts do not contain enough information to answer'),
  answer: z
    .string()
    .describe('The answer in the language of the question, with [C#] markers after each claim'),
  citations: z
    .array(
      z.object({
        chunk: z.string().describe('Excerpt id, e.g. "C3"'),
        quote: z
          .string()
          .describe('A short passage copied verbatim from that excerpt that supports the answer'),
      }),
    )
    .describe('One entry per supporting excerpt; empty when found is false'),
});
export type StructuredAnswer = z.infer<typeof StructuredAnswerSchema>;

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

export interface LlmAnswerResult {
  answer: StructuredAnswer;
  usage: LlmUsage;
  model: string;
}

/** LLM provider interface; the model name comes from LLM_MODEL. */
export interface LlmProvider {
  readonly model: string;
  generateAnswer(input: AnswerPromptInput): Promise<LlmAnswerResult>;
}

export class LlmError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LlmError';
    this.retryable = retryable;
  }
}

/** The model declined to answer (stop_reason "refusal"). */
export class LlmRefusalError extends LlmError {
  constructor(readonly category: string | null) {
    super(`The model declined to answer${category ? ` (${category})` : ''}`, false);
    this.name = 'LlmRefusalError';
  }
}
