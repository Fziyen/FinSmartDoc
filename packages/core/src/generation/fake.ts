import { NOT_FOUND_MESSAGES } from './prompt.js';
import type {
  AnswerPromptInput,
  LlmAnswerResult,
  LlmProvider,
  StructuredAnswer,
} from './provider.js';

type Responder = (input: AnswerPromptInput) => StructuredAnswer | Promise<StructuredAnswer>;

/**
 * Offline LLM for tests and key-less local runs (LLM_PROVIDER=fake).
 * By default it answers "extractively": the first sentence of the top excerpt,
 * cited. Tests can pass a responder to script any output, including bad citations.
 */
export class FakeLlmProvider implements LlmProvider {
  readonly model: string;
  readonly calls: AnswerPromptInput[] = [];
  readonly #respond: Responder;

  constructor(options: { model?: string; respond?: Responder } = {}) {
    this.model = options.model ?? 'fake-extractive-v1';
    this.#respond = options.respond ?? extractiveAnswer;
  }

  async generateAnswer(input: AnswerPromptInput): Promise<LlmAnswerResult> {
    this.calls.push(input);
    const answer = await this.#respond(input);
    return {
      answer,
      model: this.model,
      usage: {
        inputTokens: approxTokens(input),
        outputTokens: answer.answer.length,
        cacheReadTokens: 0,
      },
    };
  }
}

function extractiveAnswer(input: AnswerPromptInput): StructuredAnswer {
  const top = input.chunks[0];
  if (!top)
    return {
      found: false,
      answer: NOT_FOUND_MESSAGES.en,
      citations: [],
    };
  // First sentence-like segment of reasonable length (skips fragments such as "3.").
  const segments = top.content.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim());
  const sentence = (segments.find((x) => x.length >= 25) ?? top.content).slice(0, 200);
  return {
    found: true,
    answer: `${sentence} [${top.alias}]`,
    citations: [{ chunk: top.alias, quote: sentence }],
  };
}

function approxTokens(input: AnswerPromptInput): number {
  return Math.ceil(
    (input.question.length + input.chunks.reduce((n, c) => n + c.content.length, 0)) / 4,
  );
}
