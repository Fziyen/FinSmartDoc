import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkLocalUrl,
  getLocalProvider,
  lmStudio,
  ollama,
  parseLocalAiSettings,
  LocalAiError,
} from '../src/index';

/** The JSON body a mocked fetch call was made with. */
function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
}

function stream(lines: string[], status = 200): Response {
  return new Response(lines.join('\n'), { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checkLocalUrl', () => {
  it('allows only this computer', () => {
    expect(checkLocalUrl('http://localhost:1234/v1')).toBeNull();
    expect(checkLocalUrl('http://127.0.0.1:11434')).toBeNull();
    expect(checkLocalUrl('http://[::1]:8080/v1')).toBeNull();
    expect(checkLocalUrl('https://api.example.com/v1')).toMatch(/this computer/);
    expect(checkLocalUrl('http://192.168.1.5:1234')).toMatch(/this computer/);
    expect(checkLocalUrl('file:///etc/passwd')).toMatch(/http/);
    expect(checkLocalUrl('not a url')).toMatch(/full URL/);
  });
});

describe('LM Studio (OpenAI-compatible)', () => {
  it('lists models and streams a schema-constrained answer with usage', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          data: [
            { id: 'qwen3-4b' },
            { id: 'text-embedding-nomic-embed-text-v1.5' },
            { id: 'gemma-3-4b' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        stream([
          'data: {"choices":[{"delta":{"content":"{\\"found\\":"}}]}',
          'data: {"choices":[{"delta":{"content":"false}"}}]}',
          'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":7}}',
          'data: [DONE]',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);
    const s = { baseUrl: 'http://localhost:1234/v1/', model: 'qwen3-4b' };
    expect(await lmStudio.listModels(s)).toEqual(['gemma-3-4b', 'qwen3-4b']);

    const tokens: string[] = [];
    const out = await lmStudio.complete(s, {
      messages: [{ role: 'user', content: 'hi' }],
      jsonSchema: { type: 'object' },
      onToken: (t) => tokens.push(t),
    });
    expect(out).toEqual({
      content: '{"found":false}',
      usage: { inputTokens: 120, outputTokens: 7 },
    });
    expect(tokens).toHaveLength(2);
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe('http://localhost:1234/v1/chat/completions');
    const body = bodyOf(init);
    expect(body).toMatchObject({ model: 'qwen3-4b', temperature: 0, stream: true });
    expect(body.response_format).toMatchObject({ type: 'json_schema' });
  });

  it('retries without response_format when the server rejects it', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ error: { message: 'response_format unsupported' } }, { status: 400 }),
      )
      .mockResolvedValueOnce(
        stream(['data: {"choices":[{"delta":{"content":"{}"}}]}', 'data: [DONE]']),
      );
    vi.stubGlobal('fetch', fetchMock);
    const out = await lmStudio.complete(
      { baseUrl: 'http://localhost:8080/v1', model: 'm' },
      { messages: [], jsonSchema: { type: 'object' } },
    );
    expect(out.content).toBe('{}');
    const retryBody = bodyOf(fetchMock.mock.calls[1]?.[1]);
    expect(retryBody.response_format).toBeUndefined();
  });

  it('uses reasoning_content when a reasoning model leaves content empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          stream([
            'data: {"choices":[{"delta":{"reasoning_content":"{\\"found\\":"}}]}',
            'data: {"choices":[{"delta":{"reasoning_content":"true}"}}]}',
            'data: [DONE]',
          ]),
        ),
    );
    const out = await lmStudio.complete(
      { baseUrl: 'http://localhost:1234/v1', model: 'qwen' },
      { messages: [] },
    );
    expect(out.content).toBe('{"found":true}');
  });

  it('explains how to fix an unreachable server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    const err = await lmStudio
      .listModels({ baseUrl: 'http://localhost:1234/v1', model: '' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LocalAiError);
    expect((err as LocalAiError).hint).toMatch(/Enable CORS/);
  });

  it('refuses servers that are not on this computer', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      lmStudio.listModels({ baseUrl: 'https://evil.example/v1', model: '' }),
    ).rejects.toThrow(/this computer/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Ollama', () => {
  it('uses /api/tags and streams NDJSON with the schema as format', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ models: [{ name: 'qwen3:4b' }, { name: 'nomic-embed-text:latest' }] }),
      )
      .mockResolvedValueOnce(
        stream([
          '{"message":{"content":"{\\"a\\":"}}',
          '{"message":{"content":"1}"}}',
          '{"done":true,"prompt_eval_count":50,"eval_count":4}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);
    const s = { baseUrl: 'http://localhost:11434', model: 'qwen3:4b' };
    expect(await ollama.listModels(s)).toEqual(['qwen3:4b']);
    const out = await ollama.complete(s, { messages: [], jsonSchema: { type: 'object' } });
    expect(out).toEqual({ content: '{"a":1}', usage: { inputTokens: 50, outputTokens: 4 } });
    const body = bodyOf(fetchMock.mock.calls[1]?.[1]);
    expect(body).toMatchObject({
      think: false,
      format: { type: 'object' },
      options: { num_ctx: 8192 },
    });
  });
});

describe('settings', () => {
  it('defaults to LM Studio and survives malformed saved data', () => {
    expect(parseLocalAiSettings(null).providerId).toBe('lmstudio');
    expect(parseLocalAiSettings('{not json').providerId).toBe('lmstudio');
    const saved = parseLocalAiSettings(
      JSON.stringify({
        providerId: 'ollama',
        byProvider: {
          ollama: { baseUrl: 'http://localhost:11434', model: 'gemma3' },
          lmstudio: { baseUrl: 5 },
        },
      }),
    );
    expect(saved.providerId).toBe('ollama');
    expect(saved.byProvider.ollama.model).toBe('gemma3');
    expect(saved.byProvider.lmstudio.baseUrl).toBe('http://localhost:1234/v1');
    expect(getLocalProvider('nope').id).toBe('lmstudio');
  });
});
