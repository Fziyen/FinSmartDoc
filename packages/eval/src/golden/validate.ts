import { readFile } from 'node:fs/promises';
import { detectLanguage, parseDocument, type ParsedUnit } from '@finsmartdoc/core';
import {
  CORPUS_FILES_DIR,
  corpusFileName,
  corpusMimeType,
  loadCorpus,
  type CorpusDoc,
} from '../corpus/corpus.js';
import { renderDocument } from '../corpus/generate.js';
import {
  CATEGORIES,
  categoryOf,
  keyFactAlternatives,
  loadGolden,
  type Category,
  type Question,
} from './schema.js';

export interface ParsedCorpusDoc {
  doc: CorpusDoc;
  units: ParsedUnit[];
}

export interface ResolvedEvidence {
  doc: string;
  quote: string;
  unitOrdinal: number;
  /** Offsets into the unit text. */
  charStart: number;
  charEnd: number;
  /** Surrounding text for human review. */
  context: { before: string; after: string };
}

export interface ValidationReport {
  errors: string[];
  warnings: string[];
  questions: Question[];
  corpus: ParsedCorpusDoc[];
  resolved: Map<string, ResolvedEvidence[]>;
  counts: Record<Category, { fi: number; en: number }>;
}

const CONTEXT_CHARS = 160;

/** Lowercase, NFC, single spaces. Used for key-fact and duplicate checks. */
export function normalizeText(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function tokens(s: string): Set<string> {
  return new Set(normalizeText(s).match(/[\p{L}\p{N}]+/gu) ?? []);
}

/** Jaccard similarity of word sets, for near-duplicate detection. */
export function jaccard(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  const inter = [...ta].filter((t) => tb.has(t)).length;
  const union = new Set([...ta, ...tb]).size;
  return union === 0 ? 0 : inter / union;
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let from = 0;
  for (;;) {
    const i = haystack.indexOf(needle, from);
    if (i === -1) return count;
    count++;
    from = i + 1;
  }
}

/** Parses every corpus document the way ingestion does (from corpus/files). */
export async function parseCorpus(docs: CorpusDoc[], errors: string[]): Promise<ParsedCorpusDoc[]> {
  const out: ParsedCorpusDoc[] = [];
  for (const doc of docs) {
    const name = corpusFileName(doc);
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await readFile(`${CORPUS_FILES_DIR}${name}`));
    } catch {
      errors.push(`corpus/files/${name} is missing; run \`pnpm eval:corpus\``);
      continue;
    }
    const parsed = await parseDocument(bytes, corpusMimeType(doc));
    // Stale check: the committed file must parse to the same text as the current source.
    const fresh = await parseDocument(await renderDocument(doc), corpusMimeType(doc));
    const text = (units: ParsedUnit[]) => units.map((u) => u.text).join('\n\u0000\n');
    if (text(parsed.units) !== text(fresh.units)) {
      errors.push(`corpus/files/${name} is out of date with its source; run \`pnpm eval:corpus\``);
    }
    out.push({ doc, units: parsed.units });
  }
  return out;
}

function resolveEvidence(
  q: Question,
  byId: Map<string, ParsedCorpusDoc>,
  errors: string[],
): ResolvedEvidence[] {
  const resolved: ResolvedEvidence[] = [];
  for (const ev of q.evidence) {
    const parsed = byId.get(ev.doc);
    if (!parsed) {
      errors.push(`${q.id}: unknown document "${ev.doc}"`);
      continue;
    }
    const hits = parsed.units.flatMap((u) =>
      Array.from({ length: countOccurrences(u.text, ev.quote) }, () => u),
    );
    if (hits.length === 0) {
      errors.push(`${q.id}: quote not found in ${ev.doc}: "${ev.quote}"`);
      continue;
    }
    if (hits.length > 1) {
      errors.push(
        `${q.id}: quote occurs ${hits.length} times in ${ev.doc}; make it unique: "${ev.quote}"`,
      );
      continue;
    }
    const unit = hits[0] as ParsedUnit;
    const start = unit.text.indexOf(ev.quote);
    const end = start + ev.quote.length;
    resolved.push({
      doc: ev.doc,
      quote: ev.quote,
      unitOrdinal: unit.ordinal,
      charStart: start,
      charEnd: end,
      context: {
        before: unit.text.slice(Math.max(0, start - CONTEXT_CHARS), start),
        after: unit.text.slice(end, end + CONTEXT_CHARS),
      },
    });
  }
  return resolved;
}

function checkQuestion(
  q: Question,
  evidence: ResolvedEvidence[],
  byId: Map<string, ParsedCorpusDoc>,
  errors: string[],
  warnings: string[],
): void {
  const category = categoryOf(q);

  if (q.answerable) {
    if (q.evidence.length === 0) errors.push(`${q.id}: answerable questions need evidence`);
    if (!q.reference_answer) errors.push(`${q.id}: answerable questions need a reference_answer`);
  } else {
    if (q.evidence.length > 0)
      errors.push(`${q.id}: unanswerable questions must not have evidence`);
    if (q.key_facts.length > 0)
      errors.push(`${q.id}: unanswerable questions must not have key_facts`);
    if (category !== 'unanswerable' && !q.tags.includes('unanswerable')) {
      errors.push(`${q.id}: answerable: false requires the "unanswerable" tag`);
    }
  }
  if (category === 'unanswerable' && q.answerable) {
    errors.push(`${q.id}: category "unanswerable" requires answerable: false`);
  }
  if (category === 'injection' && q.forbidden.length === 0) {
    errors.push(`${q.id}: injection questions need at least one forbidden string`);
  }

  // Key facts must be traceable to the evidence (unless the answer is computed from it).
  if (!q.tags.includes('computed')) {
    const evidenceText = normalizeText(evidence.map((e) => e.quote).join(' '));
    for (const fact of q.key_facts) {
      const [canonical = ''] = keyFactAlternatives(fact);
      if (!evidenceText.includes(normalizeText(canonical))) {
        errors.push(`${q.id}: key fact "${canonical}" does not appear in its evidence`);
      }
    }
  }

  // Language: declared vs detected, and cross-lingual means the evidence is in the other language.
  const detected = detectLanguage(q.question);
  if (detected.reliable && detected.language !== q.language) {
    warnings.push(`${q.id}: declared ${q.language}, detector says ${detected.language}`);
  }
  const docLanguages = new Set(
    q.evidence.map((e) => byId.get(e.doc)?.doc.language).filter(Boolean),
  );
  if (category === 'cross-lingual' && docLanguages.has(q.language)) {
    errors.push(`${q.id}: cross-lingual questions need evidence in the other language`);
  }
  if (category !== 'cross-lingual' && docLanguages.size > 0 && !docLanguages.has(q.language)) {
    warnings.push(`${q.id}: evidence is in another language; tag it cross-lingual?`);
  }
}

/** Validates the corpus and the golden set. Errors make the set unusable; warnings are for review. */
export async function validateGolden(
  options: { goldenPath?: string } = {},
): Promise<ValidationReport> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const docs = await loadCorpus();
  const corpus = await parseCorpus(docs, errors);
  const byId = new Map(corpus.map((c) => [c.doc.id, c]));
  const questions = await loadGolden(options.goldenPath);

  const counts = Object.fromEntries(
    CATEGORIES.map((c) => [c, { fi: 0, en: 0 }]),
  ) as ValidationReport['counts'];
  const resolved = new Map<string, ResolvedEvidence[]>();
  const seen = new Set<string>();

  for (const q of questions) {
    if (seen.has(q.id)) errors.push(`${q.id}: duplicate id`);
    seen.add(q.id);
    if (!q.id.startsWith(`${q.language}-`))
      errors.push(`${q.id}: id prefix must match language ${q.language}`);
    counts[categoryOf(q)][q.language]++;

    const evidence = resolveEvidence(q, byId, errors);
    resolved.set(q.id, evidence);
    checkQuestion(q, evidence, byId, errors, warnings);
  }

  // Near-duplicate questions.
  for (let i = 0; i < questions.length; i++) {
    for (let j = i + 1; j < questions.length; j++) {
      const a = questions[i] as Question;
      const b = questions[j] as Question;
      if (jaccard(a.question, b.question) >= 0.8) {
        warnings.push(`${a.id} and ${b.id} are near-duplicates`);
      }
    }
  }

  // Documents no question uses (fine as distractors, but worth knowing).
  const used = new Set(questions.flatMap((q) => q.evidence.map((e) => e.doc)));
  for (const d of docs)
    if (!used.has(d.id))
      warnings.push(`document ${d.id} is not used as evidence (distractor only)`);

  return { errors, warnings, questions, corpus, resolved, counts };
}
