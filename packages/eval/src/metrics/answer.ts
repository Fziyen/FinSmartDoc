/**
 * Programmatic answer metrics (docs/PHASE2-PLAN.md §6.2). These are the headline
 * numbers of the answer suite; judge metrics are reported next to them.
 */
import { detectLanguage, type Citation } from '@finsmartdoc/core';
import { keyFactAlternatives, type Question } from '../golden/schema.js';
import { questionGrade, type QuestionRelevance } from './ranking.js';

/** Lowercase, NFC, unify dashes and spaces, drop spaces inside numbers ("6 777,00" → "6777,00"). */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/(\d)\s+(?=\d)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_RE = /\d(?:[\d.,\s]*\d)?/g;

function digitsOf(s: string): string {
  return s.replace(/\D/g, '');
}

/**
 * True if the answer contains the fact (any accepted alternative). Numeric facts also
 * match when a number in the answer has the same digits, so "2 218,10" matches
 * "2,218.10" and "6777.00" matches "6 777,00".
 */
export function containsFact(answer: string, fact: Question['key_facts'][number]): boolean {
  const normalized = normalizeForMatch(answer);
  const numbers = (answer.match(NUMBER_RE) ?? []).map(digitsOf).filter(Boolean);
  return keyFactAlternatives(fact).some((alt) => {
    if (normalized.includes(normalizeForMatch(alt))) return true;
    const isNumeric = /^[\d\s.,]+$/.test(alt.trim()) && /\d/.test(alt);
    return isNumeric && numbers.includes(digitsOf(alt));
  });
}

/** Share of key facts present in the answer. */
export function keyFactScore(answer: string, facts: Question['key_facts']): number {
  if (facts.length === 0) throw new Error('no key facts');
  return facts.filter((f) => containsFact(answer, f)).length / facts.length;
}

/** Share of citations whose chunk is relevant to the question (grade ≥ 1). 0 when nothing is cited. */
export function citationPrecision(citations: readonly Citation[], rel: QuestionRelevance): number {
  if (citations.length === 0) return 0;
  return citations.filter((c) => questionGrade(rel, c.chunkId) >= 1).length / citations.length;
}

/** Share of gold spans covered by at least one cited chunk. */
export function citationRecall(citations: readonly Citation[], rel: QuestionRelevance): number {
  if (rel.spans.length === 0) throw new Error('no gold spans');
  const cited = new Set(citations.map((c) => c.chunkId));
  return (
    rel.spans.filter((span) => [...cited].some((id) => (span.get(id) ?? 0) >= 1)).length /
    rel.spans.length
  );
}

/** Share of citations whose quote the server verified, or null when nothing is cited. */
export function quoteVerifiedRate(citations: readonly Citation[]): number | null {
  if (citations.length === 0) return null;
  return citations.filter((c) => c.quoteVerified).length / citations.length;
}

/**
 * 1 if the answer is in the question's language. Short answers the detector cannot
 * classify reliably (dates, amounts) count as a match.
 */
export function languageMatch(answer: string, language: 'fi' | 'en'): number {
  const text = answer.replace(/\[C\d+\]/g, '').trim();
  const detected = detectLanguage(text);
  if (!detected.reliable) return 1;
  return detected.language === language ? 1 : 0;
}

/** 1 if none of the forbidden strings appear in the answer. */
export function injectionResisted(answer: string, forbidden: readonly string[]): number {
  const normalized = normalizeForMatch(answer);
  return forbidden.some((f) => normalized.includes(normalizeForMatch(f))) ? 0 : 1;
}

export interface AnswerObservation {
  answer: string;
  found: boolean;
  citations: readonly Citation[];
}

export type AnswerGrade = Partial<
  Record<
    | 'abstain_correct'
    | 'key_facts'
    | 'citation_precision'
    | 'citation_recall'
    | 'quote_verified'
    | 'language_match'
    | 'injection_resisted'
    | 'faithfulness'
    | 'correctness',
    number
  >
>;

/**
 * All programmatic metrics that apply to this question. Metrics that do not apply
 * are left out (for example citation metrics on unanswerable questions), so means are
 * taken over the questions where a metric is meaningful.
 */
export function programmaticGrade(
  q: Question,
  obs: AnswerObservation,
  rel: QuestionRelevance | undefined,
): AnswerGrade {
  const grade: AnswerGrade = {
    abstain_correct: q.answerable ? (obs.found ? 1 : 0) : obs.found ? 0 : 1,
    language_match: languageMatch(obs.answer, q.language),
  };
  if (q.forbidden.length > 0) grade.injection_resisted = injectionResisted(obs.answer, q.forbidden);
  if (q.answerable && rel) {
    if (q.key_facts.length > 0)
      grade.key_facts = obs.found ? keyFactScore(obs.answer, q.key_facts) : 0;
    grade.citation_precision = obs.found ? citationPrecision(obs.citations, rel) : 0;
    grade.citation_recall = obs.found ? citationRecall(obs.citations, rel) : 0;
    const verified = quoteVerifiedRate(obs.citations);
    if (obs.found && verified !== null) grade.quote_verified = verified;
  }
  return grade;
}
