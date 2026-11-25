import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Sets globalThis.pdfjsWorker, which pdf.js uses instead of importing the worker by
// path at run time. A static import lets Vercel's file tracing include it (ADR 0012).
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api.js';
import { joinLines, joinParagraphs } from './normalize.js';
import { DocumentParseError, type ParsedDocument, type ParsedUnit } from './types.js';

/**
 * Extracts text per page with pdf.js (design rule 1).
 *
 * Layout reconstruction, deliberately simple and predictable:
 *  - items are taken in content-stream order and grouped into visual lines by baseline
 *  - a horizontal gap between items becomes a space
 *  - a vertical gap larger than PARAGRAPH_GAP_FACTOR × font size starts a new paragraph
 *  - lines in a paragraph are joined (with conservative de-hyphenation), paragraphs by "\n\n"
 */
const PARAGRAPH_GAP_FACTOR = 1.5;
const SAME_LINE_FACTOR = 0.5;
const WORD_GAP_FACTOR = 0.15;

interface Line {
  text: string;
  y: number;
  fontSize: number;
}

export async function parsePdf(bytes: Uint8Array): Promise<ParsedDocument> {
  const loadingTask = getDocument({
    // pdf.js may transfer (detach) the buffer it is given, so pass a copy.
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  });
  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    await loadingTask.destroy();
    throw new DocumentParseError('Could not open PDF', { cause: err });
  }

  try {
    const units: ParsedUnit[] = [];
    const warnings: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = pageText(content.items);
      if (!text) warnings.push(`Page ${pageNumber} has no extractable text (scanned image?)`);
      units.push({ kind: 'page', ordinal: pageNumber - 1, pageNumber, text });
      page.cleanup();
    }
    if (units.every((u) => !u.text)) {
      throw new DocumentParseError('PDF contains no extractable text (OCR is not supported yet)');
    }
    return { units, pageCount: pdf.numPages, warnings };
  } finally {
    await loadingTask.destroy();
  }
}

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return 'str' in item;
}

function pageText(items: readonly (TextItem | TextMarkedContent)[]): string {
  const lines = groupLines(items.filter(isTextItem));

  const paragraphs: string[] = [];
  let current: string[] = [];
  let prev: Line | undefined;
  for (const line of lines) {
    if (prev) {
      const dy = prev.y - line.y; // PDF y grows upwards
      const fontSize = Math.max(prev.fontSize, line.fontSize, 1);
      if (dy < 0 || dy > fontSize * PARAGRAPH_GAP_FACTOR) {
        paragraphs.push(joinLines(current));
        current = [];
      }
    }
    current.push(line.text);
    prev = line;
  }
  if (current.length) paragraphs.push(joinLines(current));

  return joinParagraphs(paragraphs).text;
}

function groupLines(items: readonly TextItem[]): Line[] {
  const lines: Line[] = [];
  let line: (Line & { endX: number }) | undefined;

  for (const item of items) {
    const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform as number[];
    const fontSize = Math.hypot(c, d) || Math.hypot(a, b) || item.height || 1;

    if (item.str) {
      if (line && Math.abs(line.y - y) <= fontSize * SAME_LINE_FACTOR) {
        const gap = x - line.endX;
        const needsSpace =
          gap > fontSize * WORD_GAP_FACTOR && !line.text.endsWith(' ') && !item.str.startsWith(' ');
        line.text += (needsSpace ? ' ' : '') + item.str;
        line.endX = x + item.width;
        line.fontSize = Math.max(line.fontSize, fontSize);
      } else {
        if (line) lines.push(line);
        line = { text: item.str, y, fontSize, endX: x + item.width };
      }
    }

    if (item.hasEOL && line) {
      lines.push(line);
      line = undefined;
    }
  }
  if (line) lines.push(line);
  return lines.filter((l) => l.text.trim() !== '');
}
