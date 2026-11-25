/**
 * The interface languages: Finland's two official languages plus English. Pure and
 * framework-free so negotiation is unit-tested.
 */
export const LOCALES = ['en', 'fi', 'sv'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/** Remembers the choice; read by the root layout so the first render is already right. */
export const LOCALE_COOKIE = 'fsd_locale';

/** Each language named in itself, as language pickers conventionally do. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  fi: 'Suomi',
  sv: 'Svenska',
};

/** BCP 47 tags for Intl formatting: British English, Finnish and Finland Swedish. */
export const INTL_LOCALE: Record<Locale, string> = {
  en: 'en-GB',
  fi: 'fi-FI',
  sv: 'sv-FI',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * The saved choice wins; otherwise the first supported language in the browser's
 * Accept-Language list (ordered by q-value); otherwise English.
 */
export function negotiateLocale(
  cookie: string | null | undefined,
  acceptLanguage: string | null | undefined,
): Locale {
  if (isLocale(cookie)) return cookie;
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { lang: tag.toLowerCase().split('-')[0] ?? '', q: q ? Number(q.slice(2)) : 1, index };
    })
    .filter((x) => x.lang && Number.isFinite(x.q) && x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { lang } of ranked) {
    if (isLocale(lang)) return lang;
  }
  return DEFAULT_LOCALE;
}
