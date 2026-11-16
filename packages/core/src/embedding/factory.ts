import { FakeEmbeddingProvider } from './fake.js';
import type { EmbeddingProvider } from './provider.js';
import { VoyageEmbeddingProvider } from './voyage.js';

export type EmbeddingProviderConfig =
  | { provider: 'voyage'; apiKey: string; model: string; dimensions: number; batchSize: number }
  | { provider: 'fake'; dimensions: number; model?: string };

export function createEmbeddingProvider(config: EmbeddingProviderConfig): EmbeddingProvider {
  switch (config.provider) {
    case 'voyage':
      return new VoyageEmbeddingProvider(config);
    case 'fake':
      return new FakeEmbeddingProvider(config);
  }
}
