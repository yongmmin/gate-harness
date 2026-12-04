#!/usr/bin/env node
// Finds the IDs of the TCs this branch touched relative to base and prints them as a Playwright --grep pattern.
// Usage: node scripts/changedTcIds.mjs <base-ref> [--max N]
//
// Touched TCs = (1) TCs whose ID appears on an added line of the diff
//             + (2) TCs in changed test files
//             + (3) TCs in the test file next to a changed source file (x.ts → x.test.ts)
// A change that only touches files with no test next to them is missed. The full post-deploy e2e covers that case.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';

import { extractChangedTcIds, parseQaMarkdown, scanSourceForTcIds, toGrepPattern } from './tcCoverage.mjs';

const [base, ...rest] = process.argv.slice(2);
if (!base) {
  console.error('usage: node scripts/changedTcIds.mjs <base-ref> [--max N]');
  process.exit(2);
}
const maxFlag = rest.indexOf('--max');
const max = maxFlag === -1 ? Infinity : Number(rest[maxFlag + 1]);
if (!(max > 0)) {
  console.error('--max must be a positive number');
  process.exit(2);
}

// Pathspecs and file paths are relative to cwd, so run from the repo root no matter where this is called from.
process.chdir(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim());
const config = JSON.parse(readFileSync('tc.config.json', 'utf8'));

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const lines = (text) => text.split('\n').filter(Boolean);

let diff;
let changedFiles;
try {
  diff = git(['diff', '--unified=0', `${base}...HEAD`, '--', config.qaDir, 'src', 'e2e']);
  changedFiles = lines(git(['diff', '--name-only', '--diff-filter=AMR', `${base}...HEAD`, '--', 'src', 'e2e']));
} catch {
  console.error(`git diff failed: check base ref "${base}" (a shallow clone needs fetch-depth: 0)`);
  process.exit(2);
}

const isTestFile = (file) => /\.(test|spec)\.(ts|tsx)$/.test(file);
const testFiles = new Set();
for (const file of changedFiles) {
  if (isTestFile(file)) {
    testFiles.add(file);
    continue;
  }
  const stem = file.replace(/\.(ts|tsx)$/, '');
  for (const sibling of [`${stem}.test.ts`, `${stem}.test.tsx`]) {
    if (existsSync(sibling)) testFiles.add(sibling);
  }
}
const idsFromFiles = [...testFiles].flatMap((file) => scanSourceForTcIds(readFileSync(file, 'utf8')));

// Keep only IDs that really exist in qa.md, so a look-alike string in a comment cannot take up a --max slot.
const known = new Set(
  lines(git(['ls-files', config.qaDir]))
    .filter((file) => file.split('/').at(-1) === config.qaFileName)
    .flatMap((file) => parseQaMarkdown(readFileSync(file, 'utf8'), file).cases.map((testCase) => testCase.id)),
);
const ids = [...new Set([...extractChangedTcIds(diff), ...idsFromFiles])].filter((id) => known.has(id));

if (ids.length > max) {
  console.error(`${ids.length} TCs changed, only the first ${max} are checked. Left out: ${ids.slice(max).join(', ')}`);
}
process.stdout.write(toGrepPattern(ids.slice(0, max)));
