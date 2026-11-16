import mammoth from 'mammoth';
import { joinParagraphs, normalizeInline } from './normalize.js';
import { DocumentParseError, type ParsedDocument, type ParsedUnit } from './types.js';

/**
 * Parses DOCX with mammoth (design rule 1). DOCX has no reliable page numbers,
 * so the document is split into *sections* at every heading, and citations use
 * the heading path plus the paragraph index within the section.
 *
 * mammoth's documented API returns semantic HTML (h1–h6, p, ul/ol/li, table/tr/td),
 * which we walk with a tiny tokenizer. Its output is simple and well-formed, so a
 * DOM library is not needed.
 */
export async function parseDocx(bytes: Uint8Array): Promise<ParsedDocument> {
  let html: string;
  const warnings: string[] = [];
  try {
    const result = await mammoth.convertToHtml(
      { buffer: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) },
      { ignoreEmptyParagraphs: true },
    );
    html = result.value;
    for (const m of result.messages) warnings.push(`mammoth ${m.type}: ${m.message}`);
  } catch (err) {
    throw new DocumentParseError('Could not read DOCX', { cause: err });
  }

  const sections = htmlToSections(html);
  const units: ParsedUnit[] = sections
    .filter((s) => s.paragraphs.length > 0)
    .map((s, ordinal) => {
      const { text, offsets } = joinParagraphs(s.paragraphs);
      return {
        kind: 'section',
        ordinal,
        headingPath: s.headingPath,
        text,
        paragraphOffsets: offsets,
      };
    });

  if (units.length === 0) throw new DocumentParseError('DOCX contains no text');
  return { units, warnings };
}

interface Section {
  headingPath: string[];
  paragraphs: string[];
}

const TOKEN_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>|([^<]+)/g;
const HEADING_RE = /^h([1-6])$/;

/** Exported for tests. */
export function htmlToSections(html: string): Section[] {
  const sections: Section[] = [{ headingPath: [], paragraphs: [] }];
  let headingStack: string[] = [];
  let buffer: string | null = null; // text of the block being read
  let tableDepth = 0;
  let row: string[] | null = null;
  let cell: string | null = null;

  const current = () => sections[sections.length - 1] as Section;
  const flush = () => {
    if (buffer === null) return;
    const text = normalizeInline(buffer);
    if (text) current().paragraphs.push(text);
    buffer = null;
  };
  const appendText = (text: string) => {
    if (cell !== null) cell += text;
    else if (buffer !== null) buffer += text;
    else if (text.trim()) buffer = text; // stray inline text: becomes its own paragraph
  };

  for (const match of html.matchAll(TOKEN_RE)) {
    const [, closing, rawTag, selfClosing, text] = match;
    if (text !== undefined) {
      appendText(decodeEntities(text));
      continue;
    }
    const tag = (rawTag ?? '').toLowerCase();
    const isClose = closing === '/';

    if (tag === 'br' || selfClosing === '/') {
      if (tag === 'br') appendText(' ');
      continue;
    }

    if (tag === 'table') {
      if (!isClose) flush();
      tableDepth += isClose ? -1 : 1;
      continue;
    }

    if (tableDepth > 0) {
      // Each table row becomes one paragraph: "cell 1 | cell 2 | …".
      if (tag === 'tr') {
        if (!isClose) row = [];
        else if (row) {
          const line = row.filter(Boolean).join(' | ');
          if (line) current().paragraphs.push(line);
          row = null;
        }
      } else if (tag === 'td' || tag === 'th') {
        if (!isClose) cell = '';
        else if (cell !== null) {
          row?.push(normalizeInline(cell));
          cell = null;
        }
      } else if (tag === 'p' && isClose && cell !== null) {
        cell += ' '; // separate multiple paragraphs inside one cell
      }
      continue;
    }

    const heading = HEADING_RE.exec(tag);
    if (heading) {
      if (!isClose) {
        flush();
        buffer = '';
      } else {
        const title = normalizeInline(buffer ?? '');
        buffer = null;
        if (title) {
          const level = Number(heading[1]);
          headingStack = [...headingStack.slice(0, level - 1), title];
          sections.push({ headingPath: headingStack, paragraphs: [] });
        }
      }
      continue;
    }

    if (tag === 'p' || tag === 'li') {
      // Opening a nested <li> ends the parent item's own text.
      flush();
      if (!isClose) buffer = '';
      continue;
    }
    // Inline tags (strong, em, a, sup, …) are ignored; their text is kept.
  }
  flush();
  return sections;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x')) return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    return NAMED_ENTITIES[body] ?? whole;
  });
}
