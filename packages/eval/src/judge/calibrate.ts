import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { z } from 'zod';
import type { AnswerRow } from '../suites/answer.js';

const LabelSchema = z.object({
  id: z.string(),
  rep: z.number().int(),
  label_correct: z.enum(['correct', 'partial', 'incorrect']).nullable(),
  label_faithful: z.enum(['yes', 'partly', 'no']).nullable(),
});
export type CalibrationLabel = z.infer<typeof LabelSchema>;

export interface Agreement {
  /** Pairs where both the human and the judge gave a verdict. */
  n: number;
  /** Exact agreement over all pairs. */
  agreement: number;
  /** Agreement on clear cases only (human said correct/incorrect, or yes/no). */
  clearN: number;
  clearAgreement: number;
  disagreements: { id: string; rep: number; human: string; judge: string }[];
}

export interface CalibrationReport {
  labelled: number;
  correctness: Agreement;
  faithfulness: Agreement;
  /** True when both judge checks reach the target on clear cases. */
  trusted: boolean;
}

export const CALIBRATION_TARGET = 0.9;

function correctnessVerdict(score: number): string {
  return score >= 1 ? 'correct' : score <= 0 ? 'incorrect' : 'partial';
}

/** Faithfulness score bucketed the way a human labels it. */
function faithfulnessVerdict(score: number): string {
  return score >= 0.75 ? 'yes' : score <= 0.25 ? 'no' : 'partly';
}

function agreement(
  pairs: { id: string; rep: number; human: string; judge: string; clear: boolean }[],
): Agreement {
  const agree = pairs.filter((p) => p.human === p.judge);
  const clear = pairs.filter((p) => p.clear);
  return {
    n: pairs.length,
    agreement: pairs.length === 0 ? Number.NaN : agree.length / pairs.length,
    clearN: clear.length,
    clearAgreement:
      clear.length === 0
        ? Number.NaN
        : clear.filter((p) => p.human === p.judge).length / clear.length,
    disagreements: pairs
      .filter((p) => p.human !== p.judge)
      .map(({ id, rep, human, judge }) => ({ id, rep, human, judge })),
  };
}

export function compareLabels(
  labels: readonly CalibrationLabel[],
  rows: readonly AnswerRow[],
): CalibrationReport {
  const byKey = new Map(rows.map((r) => [`${r.prompt_id}#${r.rep}`, r]));
  const correctness: Parameters<typeof agreement>[0] = [];
  const faithfulness: Parameters<typeof agreement>[0] = [];
  let labelled = 0;
  for (const l of labels) {
    const row = byKey.get(`${l.id}#${l.rep}`);
    if (!row || (l.label_correct === null && l.label_faithful === null)) continue;
    labelled++;
    const c = row.grade.correctness;
    if (l.label_correct !== null && c !== undefined) {
      correctness.push({
        id: l.id,
        rep: l.rep,
        human: l.label_correct,
        judge: correctnessVerdict(c),
        clear: l.label_correct !== 'partial',
      });
    }
    const f = row.grade.faithfulness;
    if (l.label_faithful !== null && f !== undefined) {
      faithfulness.push({
        id: l.id,
        rep: l.rep,
        human: l.label_faithful,
        judge: faithfulnessVerdict(f),
        clear: l.label_faithful !== 'partly',
      });
    }
  }
  const c = agreement(correctness);
  const f = agreement(faithfulness);
  return {
    labelled,
    correctness: c,
    faithfulness: f,
    trusted: c.clearAgreement >= CALIBRATION_TARGET && f.clearAgreement >= CALIBRATION_TARGET,
  };
}

export async function loadLabels(path: string): Promise<CalibrationLabel[]> {
  const raw: unknown = parse(await readFile(path, 'utf8'));
  return z.array(LabelSchema.loose()).parse(raw);
}

export async function loadRows(resultsPath: string): Promise<AnswerRow[]> {
  const text = await readFile(resultsPath, 'utf8');
  return text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as AnswerRow);
}
