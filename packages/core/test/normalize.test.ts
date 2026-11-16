import { describe, expect, it } from 'vitest';
import { joinLines, joinParagraphs, normalizeInline } from '../src/parsing/normalize.js';

describe('normalizeInline', () => {
  it('expands ligatures and composes Finnish letters (NFC)', () => {
    // "a" + combining diaeresis → "ä"
    expect(normalizeInline('\uFB01nanssi \uFB02ow e\uFB03cient a\u0308lyka\u0308s')).toBe(
      'finanssi flow efficient älykäs',
    );
  });

  it('removes soft hyphens and zero-width characters, normalizes spaces', () => {
    expect(normalizeInline('tieto\u00ADjärjestelmä\u200B  on\u00A0valmis\t ')).toBe(
      'tietojärjestelmä on valmis',
    );
  });
});

describe('joinLines', () => {
  it('joins a word split by a line-end hyphen when both sides are lowercase', () => {
    expect(joinLines(['asiakkaan tieto-', 'järjestelmän kautta'])).toBe(
      'asiakkaan tietojärjestelmän kautta',
    );
  });

  it('keeps the hyphen after an uppercase abbreviation', () => {
    expect(joinLines(['EU-', 'maiden alueella'])).toBe('EU-maiden alueella');
  });

  it('keeps the hyphen when the same vowel meets (Finnish orthography)', () => {
    expect(joinLines(['keski-', 'ikä'])).toBe('keski-ikä');
  });

  it('joins ordinary lines with a single space and skips blank lines', () => {
    expect(joinLines(['first line ', '', '  second line'])).toBe('first line second line');
  });
});

describe('joinParagraphs', () => {
  it('returns paragraph start offsets that index into the joined text', () => {
    const { text, offsets } = joinParagraphs(['Yksi.', '', 'Kaksi.', 'Kolme.']);
    expect(text).toBe('Yksi.\n\nKaksi.\n\nKolme.');
    expect(offsets).toEqual([0, 7, 15]);
    expect(offsets.map((o) => text.slice(o, o + 5))).toEqual(['Yksi.', 'Kaksi', 'Kolme']);
  });
});
