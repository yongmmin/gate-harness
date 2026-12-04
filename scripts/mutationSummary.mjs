#!/usr/bin/env node
// Summarizes the Stryker JSON report, so surviving mutants are visible without opening the log.
// Usage: node scripts/mutationSummary.mjs [--min-score N]
// With --min-score, it fails when the score is below that or the report is missing. The score is used only as a floor.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import process from 'node:process';

const REPORT = 'reports/mutation/mutation.json';
const flag = process.argv.indexOf('--min-score');
const minScore = flag === -1 ? null : Number(process.argv[flag + 1]);
if (minScore !== null && !(minScore >= 0 && minScore <= 100)) {
  console.error('--min-score must be between 0 and 100');
  process.exit(2);
}

if (!existsSync(REPORT)) {
  console.error(`${REPORT} is missing`);
  process.exit(minScore === null ? 0 : 1);
}

const report = JSON.parse(readFileSync(REPORT, 'utf8'));
const undetected = [];
let detected = 0;
for (const [file, { mutants, source }] of Object.entries(report.files)) {
  const sourceLines = source.split('\n');
  for (const mutant of mutants) {
    if (mutant.status === 'Killed' || mutant.status === 'Timeout') detected += 1;
    if (mutant.status === 'Survived' || mutant.status === 'NoCoverage') {
      const line = mutant.location.start.line;
      undetected.push(
        // A backtick in the source line would break the code span, so it is written as a single quote.
        `- \`${file}:${line}\` ${mutant.status} ${mutant.mutatorName}: \`${(sourceLines[line - 1] ?? '').trim().replaceAll('`', "'")}\``,
      );
    }
  }
}
const total = detected + undetected.length;
const score = total === 0 ? 100 : (detected / total) * 100;
const summary = [
  `### Mutation score ${score.toFixed(2)}% (${detected}/${total})`,
  '',
  undetected.length === 0 ? 'No surviving mutants.' : 'Surviving mutants. Read each one and decide whether it is a real gap or an equivalent mutant.',
  '',
  ...undetected,
  '',
].join('\n');

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);

if (minScore !== null && score < minScore) {
  console.error(`mutation score ${score.toFixed(2)}% is below the required ${minScore}%`);
  process.exit(1);
}
