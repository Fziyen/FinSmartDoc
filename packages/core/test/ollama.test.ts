import { describe, expect, it } from 'vitest';
import { toLlmConfig, llmEnvSchema } from '../src/config.js';
import { createLlmProvider } from '../src/generation/factory.js';
import { OllamaLlmProvider } from '../src/generation/ollama.js';
import { LlmError } from '../src/generation/provider.js';

const input = {
  question: 'Mikä on eräpäivä?',
  chunks: [
    { alias: 'C1', documentTitle: 'Lasku', location: 'p. 1', content: 'Eräpäivä: 14.12.2026.' },
  ],
};

interface Captured {
  url: string;
  body: Record<string, unknown>;
}

/** Fake fetch that records the request and answers like Ollama's /api/chat. */
function fakeFetch(
  reply: { status?: number; body: unknown } | Error,
  captured: Captured[] = [],
): typeof fetch {
  return (url, init) => {
    const href = url instanceof Request ? url.url : url instanceof URL ? url.href : url;
    const body = typeof init?.body === 'string' ? init.body : '{}';
    captured.push({ url: href, body: JSON.parse(body) as Record<string, unknown> });
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve(
      new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };
}

function chatReply(content: string, doneReason = 'stop') {
  return {
    body: {
      model: 'qwen3:4b',
      created_at: new Date().toISOString(),
      message: { role: 'assistant', content },
      done: true,
      done_reason: doneReason,
      total_duration: 1,
      load_duration: 1,
      prompt_eval_count: 812,
      prompt_eval_duration: 1,
      eval_count: 64,
      eval_duration: 1,
    },
  };
}

const provider = (fetch: typeof globalThis.fetch) =>
  new OllamaLlmProvider({
    host: 'http://ollama.test:11434',
    model: 'qwen3:4b',
    numCtx: 8192,
    fetch,
  });

describe('OllamaLlmProvider', () => {
  it('sends the answer prompt with a JSON schema format and parses the reply', async () => {
    const captured: Captured[] = [];
    const answer = {
      found: true,
      answer: 'Eräpäivä on 14.12.2026 [C1].',
      citations: [{ chunk: 'C1', quote: 'Eräpäivä: 14.12.2026.' }],
    };
    const result = await provider(
      fakeFetch(chatReply(JSON.stringify(answer)), captured),
    ).generateAnswer(input);

    expect(result).toEqual({
      answer,
      model: 'qwen3:4b',
      usage: { inputTokens: 812, outputTokens: 64, cacheReadTokens: 0 },
    });

    const req = captured[0];
    expect(req?.url).toBe('http://ollama.test:11434/api/chat');
    expect(req?.body).toMatchObject({
      model: 'qwen3:4b',
      stream: false,
      think: false,
      options: { temperature: 0, num_ctx: 8192 },
      format: {
        type: 'object',
        required: expect.arrayContaining(['found', 'answer', 'citations']) as string[],
      },
    });
    const messages = req?.body.messages as { role: string; content: string }[];
    expect(messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(messages[1]?.content).toContain('<excerpt id="C1"');
  });

  it('rejects output that is not valid JSON or does not match the schema', async () => {
    await expect(provider(fakeFetch(chatReply('not json'))).generateAnswer(input)).rejects.toThrow(
      'did not return valid JSON',
    );
    await expect(
      provider(fakeFetch(chatReply('{"answer": "x"}'))).generateAnswer(input),
    ).rejects.toThrow('did not match the answer schema');
  });

  it('reports a truncated answer', async () => {
    await expect(
      provider(fakeFetch(chatReply('{"found":', 'length'))).generateAnswer(input),
    ).rejects.toThrow('context window');
  });

  it('tells the user to pull a missing model (not retryable)', async () => {
    const err = await provider(
      fakeFetch({ status: 404, body: { error: "model 'qwen3:4b' not found" } }),
    )
      .generateAnswer(input)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).message).toBe(
      'Ollama model "qwen3:4b" is not available. Run: ollama pull qwen3:4b',
    );
    expect((err as LlmError).retryable).toBe(false);
  });

  it('reports an unreachable Ollama as retryable', async () => {
    const err = await provider(fakeFetch(new TypeError('fetch failed')))
      .generateAnswer(input)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).message).toContain('Cannot reach Ollama at http://ollama.test:11434');
    expect((err as LlmError).retryable).toBe(true);
  });
});

describe('LLM provider config', () => {
  it('builds an Ollama provider from env with sensible defaults', () => {
    const env = llmEnvSchema.parse({ LLM_PROVIDER: 'ollama' });
    expect(toLlmConfig(env)).toEqual({
      provider: 'ollama',
      host: 'http://127.0.0.1:11434',
      model: 'qwen3:4b',
      numCtx: 8192,
    });
    expect(createLlmProvider(toLlmConfig(env)).model).toBe('qwen3:4b');
  });

  it('keeps Claude Haiku 5.5 as the default and requires its key', () => {
    const env = llmEnvSchema.parse({});
    expect(env.LLM_PROVIDER).toBe('anthropic');
    expect(env.LLM_MODEL).toBe('claude-haiku-5-5');
    expect(() => toLlmConfig(env)).toThrow('ANTHROPIC_API_KEY is required');
  });
});
