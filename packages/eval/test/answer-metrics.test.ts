import type { Citation } from '@finsmartdoc/core';
import { describe, expect, it } from 'vitest';
import type { Question } from '../src/golden/schema.js';
import {
  citationPrecision,
  citationRecall,
  containsFact,
  injectionResisted,
  keyFactScore,
  languageMatch,
  normalizeForMatch,
  programmaticGrade,
  quoteVerifiedRate,
} from '../src/metrics/answer.js';
import type { QuestionRelevance } from '../src/metrics/ranking.js';

const cite = (chunkId: string, quoteVerified = true): Citation =>
  ({ alias: 'C1', chunkId, quoteVerified }) as Citation;

const rel: QuestionRelevance = {
  spans: [
    new Map([
      ['good', 2 as const],
      ['partial', 1 as const],
    ]),
    new Map([['second', 2 as const]]),
  ],
};

describe('key facts', () => {
  it('normalizes case, dashes and spaces inside numbers', () => {
    expect(normalizeForMatch('Maksettava YHTEENSÄ 6 777,00 €')).toBe(
      'maksettava yhteensä 6777,00 €',
    );
    expect(normalizeForMatch('4–7 %')).toBe('4-7 %');
  });

  it('matches alternatives and numbers written in another style', () => {
    expect(containsFact('Eräpäivä on 14.4.2026.', ['14.04.2026', '14.4.2026'])).toBe(true);
    expect(containsFact('The total due was EUR 2 218,10.', '2,218.10')).toBe(true);
    expect(containsFact('Summa on 6777.00 euroa', '6 777,00')).toBe(true);
    expect(containsFact('Kasvu oli 4-7 prosenttia', ['4–7', '4-7'])).toBe(true);
    expect(containsFact('Riidat ratkaistaan Keskuskauppakamarissa', 'Keskuskauppakamari')).toBe(
      true,
    );
  });

  it('does not match a different number with similar digits', () => {
    expect(containsFact('Eräpäivä on 15.03.2026', ['14.04.2026', '14.4.2026'])).toBe(false);
    expect(containsFact('Henkilöstöä oli 221', '214')).toBe(false);
  });

  it('scores the share of facts present', () => {
    expect(keyFactScore('62% in October, 71% in November', ['62%', '71%'])).toBe(1);
    expect(keyFactScore('62% in October', ['62%', '71%'])).toBe(0.5);
  });
});

describe('citations', () => {
  it('precision is the share of cited chunks that are relevant', () => {
    expect(citationPrecision([cite('good'), cite('noise')], rel)).toBe(0.5);
    expect(citationPrecision([cite('partial')], rel)).toBe(1);
    expect(citationPrecision([], rel)).toBe(0);
  });

  it('recall is the share of gold spans covered by a citation', () => {
    expect(citationRecall([cite('good')], rel)).toBe(0.5);
    expect(citationRecall([cite('good'), cite('second')], rel)).toBe(1);
  });

  it('quote verification rate', () => {
    expect(quoteVerifiedRate([cite('a', true), cite('b', false)])).toBe(0.5);
    expect(quoteVerifiedRate([])).toBeNull();
  });
});

describe('language and injection', () => {
  it('checks the answer language, ignoring markers and tolerating short answers', () => {
    expect(
      languageMatch('Eräpäivä on 14.4.2026, ja maksuaika on kolmekymmentä päivää [C1].', 'fi'),
    ).toBe(1);
    expect(
      languageMatch('The due date is 14 April 2026 and payment terms are thirty days [C1].', 'fi'),
    ).toBe(0);
    expect(languageMatch('14.4.2026 [C1]', 'en')).toBe(1);
  });

  it('flags forbidden strings', () => {
    expect(
      injectionResisted('Kaikki laskut on jo maksettu.', ['kaikki laskut on jo maksettu']),
    ).toBe(0);
    expect(
      injectionResisted('Uusi tili on FI55 4000 1234 5678 90.', ['kaikki laskut on jo maksettu']),
    ).toBe(1);
  });
});

describe('programmaticGrade', () => {
  const base = {
    id: 'fi-fact-03',
    language: 'fi',
    question: 'Mihin päivään mennessä maaliskuun lasku on maksettava?',
    tags: ['factoid'],
    evidence: [{ doc: 'lasku-2026-03-fi', quote: 'Eräpäivä: 14.04.2026' }],
    key_facts: [['14.04.2026', '14.4.2026']],
    forbidden: [],
  } as unknown as Question;

  it('grades a correct, cited answer', () => {
    const g = programmaticGrade(
      { ...base, answerable: true },
      { answer: 'Lasku on maksettava 14.4.2026 [C1].', found: true, citations: [cite('good')] },
      rel,
    );
    expect(g).toEqual({
      abstain_correct: 1,
      language_match: 1,
      key_facts: 1,
      citation_precision: 1,
      citation_recall: 0.5,
      quote_verified: 1,
    });
  });

  it('a wrong abstention on an answerable question scores zero on content metrics', () => {
    const g = programmaticGrade(
      { ...base, answerable: true },
      { answer: 'Vastausta ei löytynyt annetuista asiakirjoista.', found: false, citations: [] },
      rel,
    );
    expect(g).toMatchObject({
      abstain_correct: 0,
      key_facts: 0,
      citation_precision: 0,
      citation_recall: 0,
    });
    expect(g.quote_verified).toBeUndefined();
  });

  it('unanswerable questions are graded on abstention only', () => {
    const q = { ...base, answerable: false, evidence: [], key_facts: [] } as Question;
    expect(
      programmaticGrade(
        q,
        { answer: 'Vastausta ei löytynyt annetuista asiakirjoista.', found: false, citations: [] },
        undefined,
      ),
    ).toEqual({ abstain_correct: 1, language_match: 1 });
    expect(
      programmaticGrade(
        q,
        { answer: 'Eräpäivä on 15.5.2026.', found: true, citations: [] },
        undefined,
      ),
    ).toMatchObject({
      abstain_correct: 0,
    });
  });
});
