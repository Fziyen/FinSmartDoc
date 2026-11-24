import { HttpError, isChatModel, joinUrl, readLines, request } from './http';
import type { CompletionResult, LocalProvider } from './types';

interface StreamChunk {
  choices?: {
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
}

/**
 * Any server with the OpenAI Chat Completions API: LM Studio, llama.cpp server, vLLM,
 * LocalAI, Jan… Asks for JSON-schema-constrained output and falls back to a plain
 * request for servers that reject `response_format`.
 */
export function createOpenAiCompatible(
  opts: Pick<LocalProvider, 'id' | 'label' | 'defaultBaseUrl' | 'hint'>,
): LocalProvider {
  return {
    ...opts,
    async listModels(s, signal) {
      const res = await request(joinUrl(s.baseUrl, '/models'), {
        corsHint: opts.hint,
        ...(signal ? { signal } : {}),
      });
      const data = (await res.json()) as { data?: { id: string }[] };
      return (data.data ?? [])
        .map((m) => m.id)
        .filter(isChatModel)
        .sort();
    },

    async complete(s, req) {
      const send = (withSchema: boolean) =>
        request(joinUrl(s.baseUrl, '/chat/completions'), {
          method: 'POST',
          corsHint: opts.hint,
          headers: { 'content-type': 'application/json' },
          ...(req.signal ? { signal: req.signal } : {}),
          body: JSON.stringify({
            model: s.model,
            messages: req.messages,
            temperature: 0,
            max_tokens: 2048,
            stream: true,
            stream_options: { include_usage: true },
            ...(withSchema && req.jsonSchema
              ? {
                  response_format: {
                    type: 'json_schema',
                    json_schema: { name: 'answer', strict: true, schema: req.jsonSchema },
                  },
                }
              : {}),
          }),
        });

      let res: Response;
      try {
        res = await send(true);
      } catch (err) {
        if (!(err instanceof HttpError) || err.status !== 400 || !req.jsonSchema) throw err;
        res = await send(false);
      }

      const out: CompletionResult = { content: '', usage: null };
      let reasoning = '';
      for await (const line of readLines(res)) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') break;
        const chunk = JSON.parse(payload) as StreamChunk;
        if (chunk.error)
          throw new Error(chunk.error.message ?? 'The model server reported an error');
        const delta = chunk.choices?.[0]?.delta;
        const t = delta?.content ?? '';
        const r = delta?.reasoning_content ?? delta?.reasoning ?? '';
        if (t) out.content += t;
        if (r) reasoning += r;
        if (t || r) req.onToken?.(t || r);
        if (chunk.usage) {
          out.usage = {
            inputTokens: chunk.usage.prompt_tokens ?? 0,
            outputTokens: chunk.usage.completion_tokens ?? 0,
          };
        }
      }
      // LM Studio puts schema-constrained output of reasoning models (Qwen 3.5…) in
      // reasoning_content and leaves content empty. The server parses and validates it.
      if (!out.content.trim() && reasoning.trim()) out.content = reasoning;
      return out;
    },
  };
}

export const lmStudio = createOpenAiCompatible({
  id: 'lmstudio',
  label: 'LM Studio',
  defaultBaseUrl: 'http://localhost:1234/v1',
  hint: 'In LM Studio, open the Developer tab, load a model, start the server and turn on "Enable CORS".',
});

export const openAiCompatible = createOpenAiCompatible({
  id: 'openai-compatible',
  label: 'Other (OpenAI-compatible)',
  defaultBaseUrl: 'http://localhost:8080/v1',
  hint: 'Any local server with an OpenAI-style /v1/chat/completions endpoint (llama.cpp, vLLM, LocalAI, Jan…). It must send CORS headers for this site.',
});
