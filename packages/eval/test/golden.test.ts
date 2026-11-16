import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chunkDocument } from '@finsmartdoc/core';
import { stringify } from 'yaml';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderReview } from '../src/golden/review.js';
import { loadGolden, type Question } from '../src/golden/schema.js';
import {
  jaccard,
  normalizeText,
  validateGolden,
  type ValidationReport,
} from '../src/golden/validate.js';

let report: ValidationReport;

beforeAll(async () => {
  report = await validateGolden();
});

describe('the committed golden set', () => {
  it('validates without errors', () => {
    expect(report.errors).toEqual([]);
  });

  it('has the planned size and balance', () => {
    expect(report.questions.length).toBeGreaterThanOrEqual(80);
    expect(report.corpus).toHaveLength(20);
    const byLang = (lang: 'fi' | 'en') =>
      report.questions.filter((q) => q.language === lang).length;
    expect(Math.abs(byLang('fi') - byLang('en'))).toBeLessThanOrEqual(6);
    expect(report.questions.filter((q) => !q.answerable).length).toBeGreaterThanOrEqual(10);
  });

  it('resolves every evidence quote to exact offsets in a parsed unit', () => {
    for (const q of report.questions) {
      const evidence = report.resolved.get(q.id) ?? [];
      expect(evidence).toHaveLength(q.evidence.length);
      for (const ev of evidence) {
        const unit = report.corpus
          .find((c) => c.doc.id === ev.doc)
          ?.units.find((u) => u.ordinal === ev.unitOrdinal);
        expect(unit?.text.slice(ev.charStart, ev.charEnd)).toBe(ev.quote);
      }
    }
  });

  it('has more than 60 chunks, so top-10 retrieval is not trivial', () => {
    const chunks = report.corpus.reduce((n, c) => n + chunkDocument(c.units).chunks.length, 0);
    expect(chunks).toBeGreaterThan(60);
  });

  it('renders a review file with every question and no unclosed fences', () => {
    const md = renderReview(report);
    for (const q of report.questions) expect(md).toContain(`### ${q.id}`);
    expect((md.match(/^```+/gm) ?? []).length % 2).toBe(0);
  });
});

describe('validator catches broken data', () => {
  async function validateWith(mutate: (qs: Question[]) => Question[]): Promise<string[]> {
    const questions = mutate(structuredClone(await loadGolden()));
    const dir = await mkdtemp(join(tmpdir(), 'golden-'));
    const path = join(dir, 'questions.yaml');
    await writeFile(path, stringify(questions));
    return (await validateGolden({ goldenPath: path })).errors;
  }

  const first = (qs: Question[]) => qs[0] as Question;

  it('a quote that is not in the document', async () => {
    const errors = await validateWith((qs) => {
      const ev = first(qs).evidence[0];
      if (ev) ev.quote = 'Tätä lausetta ei ole missään asiakirjassa';
      return qs;
    });
    expect(errors.some((e) => e.includes('quote not found'))).toBe(true);
  });

  it('a quote that is ambiguous within its document', async () => {
    const errors = await validateWith((qs) => {
      const ev = first(qs).evidence[0];
      if (ev) ev.quote = '2026';
      return qs;
    });
    expect(errors.some((e) => e.includes('occurs'))).toBe(true);
  });

  it('a key fact that the evidence does not contain', async () => {
    const errors = await validateWith((qs) => {
      first(qs).key_facts = ['2099-9999'];
      return qs;
    });
    expect(errors.some((e) => e.includes('key fact "2099-9999"'))).toBe(true);
  });

  it('duplicate ids, unknown documents and inconsistent answerability', async () => {
    const errors = await validateWith((qs) => {
      const a = first(qs);
      const dup = { ...structuredClone(a), evidence: [{ doc: 'no-such-doc', quote: 'abc' }] };
      const unanswerableWithEvidence = {
        ...structuredClone(a),
        id: 'fi-fact-99',
        answerable: false,
      };
      return [...qs, dup, unanswerableWithEvidence];
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('duplicate id'),
        expect.stringContaining('unknown document "no-such-doc"'),
        expect.stringContaining('fi-fact-99: unanswerable questions must not have evidence'),
      ]),
    );
  });

  it('cross-lingual questions whose evidence is in the same language', async () => {
    const errors = await validateWith((qs) => {
      const q = qs.find((x) => x.id === 'fi-fact-01');
      if (q) q.tags = ['cross-lingual', ...q.tags.slice(1)];
      return qs;
    });
    expect(errors.some((e) => e.includes('fi-fact-01: cross-lingual'))).toBe(true);
  });
});

describe('helpers', () => {
  it('normalizes text for comparisons', () => {
    expect(normalizeText('  Eräpäivä:\n14.04.2026 ')).toBe('eräpäivä: 14.04.2026');
  });

  it('measures word overlap', () => {
    expect(jaccard('Mikä on laskun eräpäivä?', 'mikä on laskun eräpäivä')).toBe(1);
    expect(jaccard('Mikä on laskun eräpäivä?', 'What is the rate limit?')).toBe(0);
  });
});
