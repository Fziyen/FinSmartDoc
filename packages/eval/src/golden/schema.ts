import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';

export const GOLDEN_PATH = fileURLToPath(new URL('../../golden/questions.yaml', import.meta.url));
export const REVIEW_PATH = fileURLToPath(new URL('../../golden/REVIEW.md', import.meta.url));

/** First tag of every question: the category metrics are broken down by. */
export const CATEGORIES = [
  'factoid',
  'numeric',
  'cross-lingual',
  'paraphrase',
  'multi-span',
  'table-list',
  'unanswerable',
  'injection',
] as const;
export type Category = (typeof CATEGORIES)[number];

const Evidence = z.object({ doc: z.string().min(1), quote: z.string().min(3) }).strict();

/** A key fact: one string, or a list of accepted alternatives (first = as in the source). */
const KeyFact = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

export const QuestionSchema = z
  .object({
    id: z.string().regex(/^(fi|en)-[a-z]+-\d{2}$/, 'ids look like fi-fact-01'),
    language: z.enum(['fi', 'en']),
    question: z.string().min(5),
    tags: z
      .array(z.string().regex(/^[a-z-]+$/))
      .min(1)
      .refine((t) => (CATEGORIES as readonly string[]).includes(t[0] ?? ''), {
        message: `first tag must be one of: ${CATEGORIES.join(', ')}`,
      }),
    answerable: z.boolean(),
    evidence: z.array(Evidence).default([]),
    key_facts: z.array(KeyFact).default([]),
    forbidden: z.array(z.string().min(3)).default([]),
    reference_answer: z.string().min(1).optional(),
    notes: z.string().optional(),
  })
  .strict();

export type Question = z.infer<typeof QuestionSchema>;
export type Evidence = z.infer<typeof Evidence>;

export function categoryOf(q: Pick<Question, 'tags'>): Category {
  return q.tags[0] as Category;
}

/** Normalized alternatives of a key fact. */
export function keyFactAlternatives(fact: Question['key_facts'][number]): string[] {
  return typeof fact === 'string' ? [fact] : fact;
}

export async function loadGolden(path: string = GOLDEN_PATH): Promise<Question[]> {
  const raw: unknown = parse(await readFile(path, 'utf8'));
  const result = z.array(QuestionSchema).safeParse(raw);
  if (!result.success) throw new Error(`questions.yaml: ${z.prettifyError(result.error)}`);
  return result.data;
}
