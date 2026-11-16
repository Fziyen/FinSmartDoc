export type SegmentKind = 'plain' | 'chunk' | 'quote';

export interface Segment {
  kind: SegmentKind;
  text: string;
}

/**
 * Splits a page/section text into plain text, the cited chunk, and the quoted
 * passage inside it, so the viewer can shade the chunk and mark the quote.
 * Offsets are clamped, so bad input never throws.
 */
export function segmentSource(
  text: string,
  chunk: { charStart: number; charEnd: number },
  quote: { charStart: number; charEnd: number },
): Segment[] {
  const clamp = (n: number) => Math.min(Math.max(n, 0), text.length);
  const cs = clamp(chunk.charStart);
  const ce = Math.max(cs, clamp(chunk.charEnd));
  const qs = Math.min(Math.max(clamp(quote.charStart), cs), ce);
  const qe = Math.min(Math.max(clamp(quote.charEnd), qs), ce);

  const parts: Segment[] = [
    { kind: 'plain', text: text.slice(0, cs) },
    { kind: 'chunk', text: text.slice(cs, qs) },
    { kind: 'quote', text: text.slice(qs, qe) },
    { kind: 'chunk', text: text.slice(qe, ce) },
    { kind: 'plain', text: text.slice(ce) },
  ];
  return parts.filter((p) => p.text.length > 0);
}

export type AnswerPart = { type: 'text'; text: string } | { type: 'cite'; alias: string };

/** Splits an answer into text and [C#] citation markers. */
export function parseAnswer(answer: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let last = 0;
  for (const m of answer.matchAll(/\[(C\d+)\]/g)) {
    if (m.index > last) parts.push({ type: 'text', text: answer.slice(last, m.index) });
    parts.push({ type: 'cite', alias: m[1] ?? '' });
    last = m.index + m[0].length;
  }
  if (last < answer.length) parts.push({ type: 'text', text: answer.slice(last) });
  return parts;
}
