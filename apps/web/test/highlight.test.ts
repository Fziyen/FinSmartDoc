import { describe, expect, it } from 'vitest';
import { parseAnswer, segmentSource } from '../lib/highlight';

describe('segmentSource', () => {
  const text = 'Alku. Maksuaika on 30 päivää netto. Loppu.';
  const chunk = { charStart: 6, charEnd: 35 };

  it('splits text into plain, chunk and quote segments that rebuild the original', () => {
    const quote = { charStart: 6, charEnd: 15 };
    const segments = segmentSource(text, chunk, quote);
    expect(segments).toEqual([
      { kind: 'plain', text: 'Alku. ' },
      { kind: 'quote', text: 'Maksuaika' },
      { kind: 'chunk', text: ' on 30 päivää netto.' },
      { kind: 'plain', text: ' Loppu.' },
    ]);
    expect(segments.map((s) => s.text).join('')).toBe(text);
  });

  it('clamps the quote into the chunk and offsets into the text', () => {
    const segments = segmentSource(
      text,
      { charStart: -5, charEnd: 999 },
      { charStart: 30, charEnd: 2000 },
    );
    expect(segments.map((s) => s.text).join('')).toBe(text);
    expect(segments.at(-1)).toEqual({ kind: 'quote', text: text.slice(30) });
  });
});

describe('parseAnswer', () => {
  it('splits text and citation markers', () => {
    expect(parseAnswer('Eräpäivä on 14.12.2026 [C1][C3].')).toEqual([
      { type: 'text', text: 'Eräpäivä on 14.12.2026 ' },
      { type: 'cite', alias: 'C1' },
      { type: 'cite', alias: 'C3' },
      { type: 'text', text: '.' },
    ]);
  });

  it('returns plain text when there are no markers', () => {
    expect(parseAnswer('Ei löytynyt.')).toEqual([{ type: 'text', text: 'Ei löytynyt.' }]);
  });
});
