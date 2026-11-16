/**
 * Text normalization shared by the PDF and DOCX parsers.
 * Everything downstream (offsets, chunks, citations) refers to normalized text,
 * so these functions must be deterministic.
 */

// A Map (not an object literal) so the keys stay as readable \u escapes after formatting.
const LIGATURES = new Map<string, string>([
  ['\uFB00', 'ff'],
  ['\uFB01', 'fi'],
  ['\uFB02', 'fl'],
  ['\uFB03', 'ffi'],
  ['\uFB04', 'ffl'],
  ['\uFB05', 'st'],
  ['\uFB06', 'st'],
]);
const LIGATURE_RE = /[\uFB00-\uFB06]/g;
// NBSP, narrow NBSP, thin/hair/figure spaces and other Zs-like spaces → regular space.
const SPACES_RE = /[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g;
// Soft hyphen, zero-width space/joiners, BOM.
const INVISIBLE_RE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;

/** Normalizes a single line or inline text run (no newlines in the output). */
export function normalizeInline(text: string): string {
  return text
    .normalize('NFC')
    .replace(LIGATURE_RE, (c) => LIGATURES.get(c) ?? c)
    .replace(INVISIBLE_RE, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(SPACES_RE, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/**
 * Joins the visual lines of one paragraph into a single line.
 *
 * Line-end hyphens are handled conservatively because Finnish uses real hyphens
 * in compounds:
 *  - "tieto-" + "järjestelmän" → "tietojärjestelmän" (lowercase on both sides)
 *  - "EU-" + "maiden"          → "EU-maiden"         (uppercase before the hyphen)
 *  - "keski-" + "ikä"          → "keski-ikä"         (same vowel meets: Finnish keeps the hyphen)
 */
export function joinLines(lines: readonly string[]): string {
  let out = '';
  for (const raw of lines) {
    const line = normalizeInline(raw);
    if (!line) continue;
    if (!out) {
      out = line;
      continue;
    }
    if (out.endsWith('-')) {
      const before = out.at(-2) ?? '';
      const after = line[0] ?? '';
      const isSoftBreak =
        /\p{Ll}/u.test(before) &&
        /\p{Ll}/u.test(after) &&
        before.toLowerCase() !== after.toLowerCase();
      out = isSoftBreak ? out.slice(0, -1) + line : out + line;
    } else {
      out = `${out} ${line}`;
    }
  }
  return out;
}

/** Joins paragraphs with the canonical separator, dropping empty ones. */
export function joinParagraphs(paragraphs: readonly string[]): {
  text: string;
  offsets: number[];
} {
  const offsets: number[] = [];
  let text = '';
  for (const paragraph of paragraphs) {
    if (!paragraph) continue;
    if (text) text += '\n\n';
    offsets.push(text.length);
    text += paragraph;
  }
  return { text, offsets };
}
