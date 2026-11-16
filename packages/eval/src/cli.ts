/**
 * Evaluation CLI.
 *   corpus    render corpus/source/*.yaml to corpus/files/
 *   validate  check corpus + golden set (exit 1 on errors)
 *   review    validate and write golden/REVIEW.md
 */
import { writeFile } from 'node:fs/promises';
import { generateCorpus } from './corpus/generate.js';
import { renderReview } from './golden/review.js';
import { REVIEW_PATH } from './golden/schema.js';
import { validateGolden, type ValidationReport } from './golden/validate.js';

function printReport(report: ValidationReport): void {
  const total = report.questions.length;
  const answerable = report.questions.filter((q) => q.answerable).length;
  console.log(
    `${total} questions (${answerable} answerable) over ${report.corpus.length} documents`,
  );
  for (const [category, n] of Object.entries(report.counts)) {
    console.log(
      `  ${category.padEnd(14)} fi ${String(n.fi).padStart(2)}  en ${String(n.en).padStart(2)}`,
    );
  }
  for (const w of report.warnings) console.log(`warning: ${w}`);
  for (const e of report.errors) console.error(`error:   ${e}`);
  console.log(
    report.errors.length === 0 ? '✓ golden set is valid' : `✗ ${report.errors.length} errors`,
  );
}

async function main(command: string | undefined): Promise<number> {
  switch (command) {
    case 'corpus': {
      const files = await generateCorpus();
      console.log(`wrote ${files.length} corpus files`);
      return 0;
    }
    case 'validate': {
      const report = await validateGolden();
      printReport(report);
      return report.errors.length === 0 ? 0 : 1;
    }
    case 'review': {
      const report = await validateGolden();
      printReport(report);
      await writeFile(REVIEW_PATH, renderReview(report));
      console.log(`wrote ${REVIEW_PATH}`);
      return report.errors.length === 0 ? 0 : 1;
    }
    default:
      console.error('usage: tsx src/cli.ts <corpus|validate|review>');
      return 2;
  }
}

process.exitCode = await main(process.argv[2]);
