# 0011: Spreadsheets as sheet units cited by row range

**Status:** Accepted

## Context
Business questions are often answered by a spreadsheet (invoice ledgers, budgets, cost
reports), so XLSX and CSV uploads should be searchable and citable like PDF and DOCX.
A spreadsheet has no pages or headings; its natural location is a sheet and a row.
A row on its own ("2026-0142 | 6224.8 | FALSE") means little without the header row,
but the header is usually far from the rows a chunk contains, and the stored chunk must
stay an exact slice of its unit's text (ADR 0002).

## Decision
- **One unit per sheet** (`kind = 'sheet'`); a CSV is one unnamed sheet. Empty sheets are
  skipped.
- **Each non-empty data row becomes one line that repeats the column labels**:
  `Laskunumero: 2026-0142 | Asiakas: Kuvitteellinen Kauppa Oy | Summa (€): 6224.8`.
  This keeps `unit.text.slice(char_start, char_end) === content` while every chunk can
  be read, embedded and full-text searched by column name on its own. The first
  non-empty row is the header when it holds only distinct text labels. Without a header,
  columns are labelled with letters (A, B, …). Columns that are empty in every row are dropped.
- **Chunks pack whole rows** up to the target size, without overlap (each row is a
  self-contained record). A row longer than the maximum is hard-split.
- Units store the sheet name, column labels, the spreadsheet row number of each line
  (gaps for empty rows are kept, so numbers match Excel), each line's start offset, and
  the cell values for the table viewer. Chunks store `sheet_name`, `row_start`, `row_end`.
  Citations read "Laskut, rows 2–14" (CSV: "Rows 2–6").
- Parsers are pure JS: `read-excel-file` (XLSX, cached formula values, dates as
  `YYYY-MM-DD`) and `csv-parse` (delimiter sniffed from `, ; \t |`, UTF-8 with a
  Windows-1252 fallback for Nordic Excel exports). The fixtures are written with
  `write-excel-file`.
- At most 10,000 data rows per document (`MAX_SHEET_ROWS`); the rest is dropped with an
  ingestion warning, which bounds embedding cost.
- Upload detection: XLSX and DOCX are both ZIP files and are told apart by the
  `xl/workbook.xml` / `word/document.xml` entry names. CSV has no signature, so it needs a
  `.csv` name or a CSV content type, and bytes without NUL characters.

## Consequences
- Repeating labels makes the stored text and token counts larger than the raw sheet
  (1.7–2.1× the comma-separated size on the fixtures). This was accepted in exchange for self-contained chunks.
- Numbers are stored as their values, not their Excel display format (`6224.8`, not
  `6 224,80 €`). Questions that quote the formatted value still match on the
  vector side, but not always in full-text search.
- Aggregate questions ("total of all unpaid invoices") need many rows; retrieval only
  returns the top chunks, so the answer may be partial. That needs a separate tool
  (computing over the table) and is out of scope.
- The migration adds the enum value and compares `kind::text` in the check constraint,
  because a new enum value cannot be used as an enum literal in the same transaction.
