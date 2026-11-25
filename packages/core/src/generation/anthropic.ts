import { Anthropic } from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ANSWER_SYSTEM_PROMPT, buildUserMessage } from './prompt.js';
import {
  LlmError,
  LlmRefusalError,
  StructuredAnswerSchema,
  type AnswerPromptInput,
  type LlmAnswerResult,
  type LlmProvider,
} from './provider.js';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AnthropicConfig {
  apiKey: string;
  /** e.g. "claude-haiku-5-5". */
  model: string;
  /** Set explicitly: Claude Haiku 5.5 defaults to "medium". */
  effort: Effort;
  maxTokens: number;
}

/**
 * Answer generation with Claude via the official SDK.
 *  - structured outputs (`output_config.format`) guarantee the JSON shape
 *  - adaptive thinking is on by default for current models; depth is set with `effort`
 *  - `stop_reason` is checked before reading the output (refusal, max_tokens)
 */
export class AnthropicLlmProvider implements LlmProvider {
  readonly model: string;
  readonly #client: Anthropic;
  readonly #effort: Effort;
  readonly #maxTokens: number;

  constructor(config: AnthropicConfig) {
    this.model = config.model;
    this.#effort = config.effort;
    this.#maxTokens = config.maxTokens;
    // The SDK retries 408/409/429/5xx and connection errors (2 retries by default).
    this.#client = new Anthropic({ apiKey: config.apiKey, timeout: 60_000 });
  }

  async generateAnswer(input: AnswerPromptInput): Promise<LlmAnswerResult> {
    let response;
    try {
      response = await this.#client.messages.parse({
        model: this.model,
        max_tokens: this.#maxTokens,
        system: ANSWER_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildUserMessage(input) }],
        output_config: {
          format: zodOutputFormat(StructuredAnswerSchema),
          effort: this.#effort,
        },
      });
    } catch (err) {
      throw toLlmError(err);
    }

    if (response.stop_reason === 'refusal') {
      throw new LlmRefusalError(response.stop_details?.category ?? null);
    }
    if (response.stop_reason === 'max_tokens') {
      throw new LlmError(`Answer exceeded max_tokens (${this.#maxTokens})`, false);
    }
    if (!response.parsed_output) {
      throw new LlmError('Model output did not match the answer schema', false);
    }

    return {
      answer: response.parsed_output,
      model: response.model,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
      },
    };
  }
}

function toLlmError(err: unknown): LlmError {
  if (err instanceof Anthropic.RateLimitError) {
    return new LlmError('LLM rate limit reached', true, { cause: err });
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new LlmError('Could not reach the LLM API', true, { cause: err });
  }
  if (err instanceof Anthropic.APIError) {
    // APIError's status is generic; narrow it explicitly.
    const status: number = typeof err.status === 'number' ? err.status : 0;
    return new LlmError(`LLM request failed (HTTP ${status || 'n/a'})`, status >= 500, {
      cause: err,
    });
  }
  return new LlmError('LLM request failed', false, { cause: err });
}
