import { eld as baseEld } from 'eld/small';

/** Languages we have Postgres text search configs for; everything else is 'other'. */
export type Language = 'fi' | 'en' | 'sv' | 'other';
export type TsConfigName = 'finnish' | 'english' | 'swedish' | 'simple';

export const TS_CONFIG_BY_LANGUAGE: Record<Language, TsConfigName> = {
  fi: 'finnish',
  en: 'english',
  sv: 'swedish',
  other: 'simple',
};

// Own instance so settings never leak into other users of the library.
const eld = baseEld.newInstance();

export interface DetectionResult {
  language: Language;
  /** True when the detector is confident (enough n-grams and a clear winner). */
  reliable: boolean;
}

/** Detects fi / en / sv / other. Short or ambiguous strings come back unreliable. */
export function detectLanguage(text: string): DetectionResult {
  const result = eld.detect(text);
  const language: Language = isSupported(result.language) ? result.language : 'other';
  return { language, reliable: result.language !== '' && result.isReliable() };
}

const SUPPORTED: ReadonlySet<string> = new Set<Language>(['fi', 'en', 'sv']);

function isSupported(code: string): code is Exclude<Language, 'other'> {
  return SUPPORTED.has(code);
}

/**
 * Language for a piece of text, falling back to `fallback` (usually the
 * document's dominant language) when detection is unreliable.
 */
export function resolveLanguage(text: string, fallback: Language): Language {
  const { language, reliable } = detectLanguage(text);
  return reliable ? language : fallback;
}

/** Dominant language of a document, estimated from (up to) the first ~20k characters. */
export function detectDocumentLanguage(texts: readonly string[]): Language {
  const sample = texts.join('\n').slice(0, 20_000);
  if (!sample.trim()) return 'other';
  const { language, reliable } = detectLanguage(sample);
  return reliable ? language : 'other';
}
