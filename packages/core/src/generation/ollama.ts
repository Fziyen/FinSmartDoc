import { Ollama, type ChatResponse } from 'ollama';
import { z } from 'zod';
import { ANSWER_SYSTEM_PROMPT, buildUserMessage } from './prompt.js';
import {
  LlmError,
  StructuredAnswerSchema,
  type AnswerPromptInput,
  type LlmAnswerResult,
  type LlmProvider,
} from './provider.js';

export interface OllamaConfig {
  /** e.g. "http://127.0.0.1:11434". */
  host: string;
  /** A pulled model tag, e.g. "qwen3:4b" or "gemma4:e4b". */
  model: string;
  /**
   * Context window in tokens. Ollama's default is small; 8 excerpts plus the
   * system prompt need roughly 4–5k tokens, so 8192 leaves room for the answer.
   */
  numCtx: number;
  /** Lets tests inject a fake fetch. */
  fetch?: typeof fetch;
}

/**
 * Local, zero-cost LLM via Ollama: a cheap demo alternative to Claude.
 * Same prompt and schema as the Claude provider; Ollama's `format` constrains
 * decoding to the JSON schema, and the result is validated with zod again.
 * Small models follow the citation rules less reliably, which the server-side
 * citation checks absorb (unknown ids dropped, unverified quotes flagged).
 */
export class OllamaLlmProvider implements LlmProvider {
  readonly model: string;
  readonly #client: Ollama;
  readonly #host: string;
  readonly #numCtx: number;
  readonly #schema = z.toJSONSchema(StructuredAnswerSchema);

  constructor(config: OllamaConfig) {
    this.model = config.model;
    this.#host = config.host;
    this.#numCtx = config.numCtx;
    this.#client = new Ollama({
      host: config.host,
      ...(config.fetch ? { fetch: config.fetch } : {}),
    });
  }

  async generateAnswer(input: AnswerPromptInput): Promise<LlmAnswerResult> {
    let response: ChatResponse;
    try {
      response = await this.#client.chat({
        model: this.model,
        stream: false,
        // Thinking makes small models much slower and adds little for extraction.
        think: false,
        format: this.#schema,
        options: { temperature: 0, num_ctx: this.#numCtx },
        messages: [
          { role: 'system', content: ANSWER_SYSTEM_PROMPT },
          { role: 'user', content: buildUserMessage(input) },
        ],
      });
    } catch (err) {
      throw this.#toLlmError(err);
    }

    if (response.done_reason === 'length') {
      throw new LlmError(`Answer exceeded the context window (num_ctx ${this.#numCtx})`, false);
    }

    let json: unknown;
    try {
      json = JSON.parse(response.message.content);
    } catch {
      throw new LlmError('Local model did not return valid JSON', false);
    }
    const parsed = StructuredAnswerSchema.safeParse(json);
    if (!parsed.success) {
      throw new LlmError('Local model output did not match the answer schema', false);
    }

    return {
      answer: parsed.data,
      model: this.model,
      usage: {
        inputTokens: response.prompt_eval_count,
        outputTokens: response.eval_count,
        cacheReadTokens: 0,
      },
    };
  }

  #toLlmError(err: unknown): LlmError {
    const status =
      typeof err === 'object' && err !== null && 'status_code' in err
        ? Number(err.status_code)
        : null;
    if (status === 404) {
      return new LlmError(
        `Ollama model "${this.model}" is not available. Run: ollama pull ${this.model}`,
        false,
        { cause: err },
      );
    }
    if (status !== null && status >= 500) {
      return new LlmError(`Ollama request failed (HTTP ${status})`, true, { cause: err });
    }
    if (status !== null) {
      return new LlmError(`Ollama request failed (HTTP ${status})`, false, { cause: err });
    }
    // fetch rejects with a TypeError when nothing listens on the host.
    return new LlmError(`Cannot reach Ollama at ${this.#host}. Is it running?`, true, {
      cause: err,
    });
  }
}
