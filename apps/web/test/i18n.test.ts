import { describe, expect, it } from 'vitest';
import { ApiError } from '../lib/api';
import { citationLocation, errorMessage, messages, negotiateLocale } from '../lib/i18n';

describe('negotiateLocale', () => {
  it('prefers the saved choice', () => {
    expect(negotiateLocale('sv', 'fi-FI,fi;q=0.9')).toBe('sv');
  });

  it('falls back to the browser languages in q order', () => {
    expect(negotiateLocale(undefined, 'de-DE,sv-FI;q=0.8,fi;q=0.9')).toBe('fi');
    expect(negotiateLocale(null, 'sv-SE')).toBe('sv');
  });

  it('ignores unknown cookies and languages, ending in English', () => {
    expect(negotiateLocale('xx', 'de-DE,fr;q=0.5')).toBe('en');
    expect(negotiateLocale(undefined, undefined)).toBe('en');
    expect(negotiateLocale(undefined, 'fi;q=0')).toBe('en');
  });
});

describe('messages', () => {
  /** Every key path, with functions treated as leaves. */
  function keys(value: unknown, prefix = ''): string[] {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [prefix];
    return Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  }

  it('Finnish and Swedish define exactly the English keys', () => {
    const en = keys(messages.en).sort();
    expect(keys(messages.fi).sort()).toEqual(en);
    expect(keys(messages.sv).sort()).toEqual(en);
  });

  it('has no empty strings', () => {
    for (const locale of ['en', 'fi', 'sv'] as const) {
      const flat = JSON.stringify(messages[locale]);
      expect(flat.includes('""'), locale).toBe(false);
    }
  });
});

describe('errorMessage', () => {
  it('translates known API error codes and passes others through', () => {
    const err = new ApiError(401, 'invalid_credentials', 'Invalid email or password');
    expect(errorMessage(messages.fi, err)).toBe('Väärä sähköpostiosoite tai salasana.');
    expect(errorMessage(messages.sv, new ApiError(500, 'internal', 'Boom'))).toBe('Boom');
    expect(errorMessage(messages.en, new Error('plain'))).toBe('plain');
  });
});

describe('citationLocation', () => {
  it('translates page labels and the fallback section name', () => {
    expect(citationLocation(messages.fi, { pageNumber: 3, location: 'p. 3' })).toBe('s. 3');
    expect(
      citationLocation(messages.sv, { pageNumber: null, location: '§ Introduction, ¶ 2–4' }),
    ).toBe('§ Inledning, ¶ 2–4');
    expect(citationLocation(messages.en, { pageNumber: null, location: '§ Pricing, ¶ 1' })).toBe(
      '§ Pricing, ¶ 1',
    );
  });

  it('translates spreadsheet rows, with the sheet name when there is one', () => {
    const sheet = { pageNumber: null, location: 'Laskut, rows 2–14', sheetName: 'Laskut' };
    expect(citationLocation(messages.fi, { ...sheet, rowStart: 2, rowEnd: 14 })).toBe(
      'Laskut, rivit 2–14',
    );
    expect(citationLocation(messages.sv, { ...sheet, rowStart: 3, rowEnd: 3 })).toBe(
      'Laskut, rad 3',
    );
    expect(
      citationLocation(messages.en, { ...sheet, sheetName: null, rowStart: 2, rowEnd: 6 }),
    ).toBe('Rows 2–6');
    expect(
      citationLocation(messages.fi, { ...sheet, sheetName: null, rowStart: 4, rowEnd: 4 }),
    ).toBe('Rivi 4');
  });
});
