import { isChatModel, joinUrl, readLines, request } from './http';
import type { CompletionResult, LocalProvider } from './types';

// The page's origin in a browser; works without DOM typings (Node scripts reuse this file).
const origin = (globalThis as { location?: { origin?: string } }).location?.origin ?? '*';

export const ollama: LocalProvider = {
  id: 'ollama',
  label: 'Ollama',
  defaultBaseUrl: 'http://localhost:11434',
  hint: `Run "ollama serve" and pull a model (for example "ollama pull qwen3:4b"). If requests are blocked, restart it with OLLAMA_ORIGINS="${origin}" ollama serve.`,

  async listModels(s, signal) {
    const res = await request(joinUrl(s.baseUrl, '/api/tags'), {
      corsHint: this.hint,
      ...(signal ? { signal } : {}),
    });
    const data = (await res.json()) as { models?: { name: string }[] };
    return (data.models ?? [])
      .map((m) => m.name)
      .filter(isChatModel)
      .sort();
  },

  async complete(s, req) {
    const res = await request(joinUrl(s.baseUrl, '/api/chat'), {
      method: 'POST',
      corsHint: this.hint,
      headers: { 'content-type': 'application/json' },
      ...(req.signal ? { signal: req.signal } : {}),
      body: JSON.stringify({
        model: s.model,
        messages: req.messages,
        stream: true,
        ...(req.jsonSchema ? { format: req.jsonSchema } : {}),
        // Thinking makes small models much slower and adds little for extraction.
        think: false,
        // Ollama's default context is small; 6–8 excerpts need about 5k tokens.
        options: { temperature: 0, num_ctx: 8192 },
      }),
    });
    const out: CompletionResult = { content: '', usage: null };
    for await (const line of readLines(res)) {
      const chunk = JSON.parse(line) as {
        message?: { content?: string };
        error?: string;
        done?: boolean;
        prompt_eval_count?: number;
        eval_count?: number;
      };
      if (chunk.error) throw new Error(chunk.error);
      const t = chunk.message?.content ?? '';
      if (t) {
        out.content += t;
        req.onToken?.(t);
      }
      if (chunk.done) {
        out.usage = {
          inputTokens: chunk.prompt_eval_count ?? 0,
          outputTokens: chunk.eval_count ?? 0,
        };
        break;
      }
    }
    return out;
  },
};
