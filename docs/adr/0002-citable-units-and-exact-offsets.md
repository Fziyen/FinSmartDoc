# 0002: Citable units with exact character offsets

**Status:** Accepted (phase 1)

## Context
Answers must cite the source document and its page, and a citation should open the
exact passage. PDFs have pages; DOCX files have no reliable page numbers, because pages
only exist once Word lays the document out.

## Decision
- Parsers produce **units**: one per PDF page (pdf.js), one per DOCX section, split at
  headings (mammoth), stored in `document_units` as normalized text. DOCX sections keep
  their heading path and the start offset of each paragraph.
- **Chunks never cross a unit.** Each chunk stores `document_id`, page number or section
  heading + paragraph range, `char_start`/`char_end` into its unit's text, and language.
- Invariant, tested on every fixture: `unit.text.slice(char_start, char_end) === content`.

## Consequences
- Every citation has exactly one location ("p. 2" or "§ 3.2 Viivästyskorko, ¶ 1–2"), and
  the viewer can highlight the exact quote inside the full page or section.
- Chunks on short pages can be small; the chunker merges short tails and adds a
  contextual header to the embedding input (not to the stored text) to compensate.
- Normalization (NFC, ligatures, conservative de-hyphenation for Finnish compounds)
  must stay deterministic, since every stored offset depends on it.
