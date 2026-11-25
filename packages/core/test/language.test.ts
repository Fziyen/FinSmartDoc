import { describe, expect, it } from 'vitest';
import {
  TS_CONFIG_BY_LANGUAGE,
  detectDocumentLanguage,
  detectLanguage,
  resolveLanguage,
} from '../src/language/detect.js';

describe('language detection', () => {
  it('detects Finnish and English sentences reliably', () => {
    expect(detectLanguage('Laskun eräpäivä on kolmekymmentä päivää laskun päiväyksestä.')).toEqual({
      language: 'fi',
      reliable: true,
    });
    expect(detectLanguage('The invoice is due thirty days after the invoice date.')).toEqual({
      language: 'en',
      reliable: true,
    });
  });

  it('detects Swedish sentences and questions reliably', () => {
    expect(detectLanguage('Fakturan förfaller till betalning inom trettio dagar.')).toEqual({
      language: 'sv',
      reliable: true,
    });
    expect(detectLanguage('Hur lång är uppsägningstiden i avtalet?')).toEqual({
      language: 'sv',
      reliable: true,
    });
  });

  it('maps other languages to "other"', () => {
    // Danish is close to Swedish but has no text search config of its own here.
    expect(detectLanguage('Hvornår forfalder fakturaen til betaling?').language).toBe('other');
  });

  it('falls back to the document language for short, unreliable text', () => {
    expect(resolveLanguage('Net 30', 'fi')).toBe('fi');
    expect(resolveLanguage('3 200 € / 14.12.2026', 'en')).toBe('en');
  });

  it('detects the dominant document language', () => {
    expect(
      detectDocumentLanguage([
        'Sopimus tulee voimaan allekirjoituksella.',
        'Maksuaika on 30 päivää.',
      ]),
    ).toBe('fi');
    expect(
      detectDocumentLanguage([
        'Avtalet träder i kraft när det har undertecknats av båda parter.',
        'Betalningsvillkoret är 30 dagar netto.',
      ]),
    ).toBe('sv');
    expect(detectDocumentLanguage(['', '   '])).toBe('other');
  });

  it('maps languages to Postgres text search configs', () => {
    expect(TS_CONFIG_BY_LANGUAGE).toEqual({
      fi: 'finnish',
      en: 'english',
      sv: 'swedish',
      other: 'simple',
    });
  });
});
