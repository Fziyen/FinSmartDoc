import { AnthropicLlmProvider, type Effort } from './anthropic.js';
import { FakeLlmProvider } from './fake.js';
import { OllamaLlmProvider } from './ollama.js';
import type { LlmProvider } from './provider.js';

export type LlmProviderConfig =
  | { provider: 'anthropic'; apiKey: string; model: string; effort: Effort; maxTokens: number }
  | { provider: 'ollama'; host: string; model: string; numCtx: number }
  | { provider: 'fake' };

export function createLlmProvider(config: LlmProviderConfig): LlmProvider {
  switch (config.provider) {
    case 'anthropic':
      return new AnthropicLlmProvider(config);
    case 'ollama':
      return new OllamaLlmProvider(config);
    case 'fake':
      return new FakeLlmProvider();
  }
}
