import { ollama } from './ollama';
import { lmStudio, openAiCompatible } from './openai-compatible';
import type { LocalProvider, LocalProviderId, LocalSettings } from './types';

export * from './types';
export { checkLocalUrl, localUrlProblem, type LocalUrlProblem } from './http';
export { createOpenAiCompatible, lmStudio, openAiCompatible } from './openai-compatible';
export { ollama } from './ollama';

/** LM Studio first: it is the default. */
export const localProviders: readonly LocalProvider[] = [lmStudio, ollama, openAiCompatible];

export function getLocalProvider(id: string): LocalProvider {
  return localProviders.find((p) => p.id === id) ?? lmStudio;
}

export interface LocalAiSettings {
  providerId: LocalProviderId;
  /** Remembered per provider, so switching back keeps the URL and model. */
  byProvider: Record<LocalProviderId, LocalSettings>;
}

export function defaultLocalAiSettings(): LocalAiSettings {
  return {
    providerId: 'lmstudio',
    byProvider: {
      lmstudio: { baseUrl: lmStudio.defaultBaseUrl, model: '' },
      ollama: { baseUrl: ollama.defaultBaseUrl, model: '' },
      'openai-compatible': { baseUrl: openAiCompatible.defaultBaseUrl, model: '' },
    },
  };
}

/** Reads saved settings defensively: anything malformed falls back to the defaults. */
export function parseLocalAiSettings(raw: string | null): LocalAiSettings {
  const defaults = defaultLocalAiSettings();
  if (!raw) return defaults;
  try {
    const value = JSON.parse(raw) as Partial<LocalAiSettings>;
    const providerId = localProviders.some((p) => p.id === value.providerId)
      ? (value.providerId as LocalProviderId)
      : defaults.providerId;
    const byProvider = { ...defaults.byProvider };
    for (const p of localProviders) {
      const saved = value.byProvider?.[p.id];
      if (saved && typeof saved.baseUrl === 'string' && typeof saved.model === 'string') {
        byProvider[p.id] = {
          baseUrl: saved.baseUrl.slice(0, 200),
          model: saved.model.slice(0, 200),
        };
      }
    }
    return { providerId, byProvider };
  } catch {
    return defaults;
  }
}
