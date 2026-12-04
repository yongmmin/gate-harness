#!/usr/bin/env node
// Checks that every TC in qa.md has the tests its Verify value calls for, and that every [TC ID] in a test exists in qa.md.
// For the test side it asks the runner instead of reading source.
//   unit: the Vitest JSON report left by `npm run test` (the tests that actually ran, with their status)
//   e2e:  by default `playwright test --list` (the collected list; no browser is launched)
//         with --e2e-report <file>, real run results are used (skips decided at run time become visible too)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';

import {
  findCoverageErrors,
  parseQaMarkdown,
  refsFromPlaywrightReport,
  refsFromVitestReport,
} from './tcCoverage.mjs';

const root = process.cwd();
const config = JSON.parse(readFileSync(join(root, 'tc.config.json'), 'utf8'));
// Unknown arguments and arguments missing a value are rejected: one typo must not silently turn a run-result check into list mode.
let e2eReportPath = null;
try {
  const { values } = parseArgs({ options: { 'e2e-report': { type: 'string' } }, strict: true, allowPositionals: false });
  e2eReportPath = values['e2e-report'] ?? null;
  if (e2eReportPath === '') throw new Error('--e2e-report has an empty value');
} catch (error) {
  console.error(`usage: node scripts/checkTcCoverage.mjs [--e2e-report <file>]\n${error.message}`);
  process.exit(2);
}

const fail = (message) => {
  console.error(`check:tc failed\n\n  ✗ ${message}`);
  process.exit(1);
};
const readJson = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return fail(`could not read ${label}: ${error.message}`);
  }
};

const SKIPPED_DIRS = new Set(['node_modules', '.next', '.git', '.stryker-tmp', 'reports']);
const walk = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : walk(join(dir, entry.name));
    return [join(dir, entry.name)];
  });
};
// Deleting or moving a file leaves the other files' mtime alone and changes only the directory's. So directories are checked too.
const walkWithDirs = (dir) => [
  dir,
  ...readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : walkWithDirs(join(dir, entry.name));
    return [join(dir, entry.name)];
  }),
];
const toPosix = (file) => relative(root, file).split(sep).join('/');

// --- unit: Vitest report
// Three checks that the report came from the current source: is it newer than the input files, does its file list match
// the test files on disk, and did the run finish without failures.
const reportPath = join(root, config.unitReport);
if (!existsSync(reportPath)) fail(`${config.unitReport} is missing. Run npm run test first`);
const reportTime = statSync(reportPath).mtimeMs;
const unitInputs = config.unitInputs.flatMap((input) => {
  const path = join(root, input);
  if (!existsSync(path)) return fail(`${input}, listed under unitInputs in tc.config.json, does not exist`);
  return statSync(path).isDirectory() ? walkWithDirs(path) : [path];
});
const newerInput = unitInputs.find((file) => statSync(file).mtimeMs > reportTime);
if (newerInput) {
  fail(`${toPosix(newerInput)} is newer than ${config.unitReport}. Run npm run test again`);
}
const report = readJson(reportPath, config.unitReport);
if (report.success !== true) {
  fail(`${config.unitReport} is the report of a failed run. Make the unit tests pass, then run again`);
}
const posixRoot = root.split(sep).join('/');
const reported = new Set(
  report.testResults.map((suite) =>
    suite.name.startsWith(`${posixRoot}/`) ? suite.name.slice(posixRoot.length + 1) : suite.name,
  ),
);
const onDisk = new Set(
  config.unitTestDirs
    .flatMap((dir) => walk(join(root, dir)))
    .filter((file) => /\.test\.(ts|tsx|mjs)$/.test(file))
    .map(toPosix),
);
const neverRan = [...onDisk].filter((file) => !reported.has(file));
const gone = [...reported].filter((file) => !onDisk.has(file));
if (neverRan.length > 0) {
  fail(`${neverRan[0]} is not in ${config.unitReport}. The runner did not run this file (check the vitest include/exclude)`);
}
if (gone.length > 0) {
  fail(`${gone[0]}, listed in ${config.unitReport}, is not on disk. Run npm run test again`);
}
const unitRefs = refsFromVitestReport(report, posixRoot);

// --- e2e: Playwright listing or run results
const listE2e = () => {
  // The JSON goes to a file so it does not mix with whatever the specs print to stdout.
  const output = join(root, dirname(config.unitReport), 'e2eList.json');
  mkdirSync(dirname(output), { recursive: true });
  rmSync(output, { force: true });
  let failure = null;
  try {
    execFileSync(join(root, 'node_modules/.bin/playwright'), ['test', '--list', '--reporter=json'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: output },
    });
  } catch (error) {
    failure = error;
  }
  if (!existsSync(output)) {
    const reason = failure ? String(failure.stderr || failure.message).trim().split('\n')[0] : 'no report was produced';
    return fail(`playwright test --list failed: ${reason}`);
  }
  const listed = readJson(output, 'the playwright listing');
  // A repo with no specs at all is not an error. A TC that needs e2e is caught by the comparison below.
  const errors = (listed.errors ?? []).filter((error) => !/^Error: No tests found/.test(error.message));
  if (errors.length > 0) fail(`could not load the e2e specs: ${errors[0].message.split('\n')[0]}`);
  return listed;
};
const e2eSource = e2eReportPath ? readJson(resolve(root, e2eReportPath), e2eReportPath) : listE2e();
const e2eRefs = refsFromPlaywrightReport(e2eSource, config.e2eDir);

// --- qa.md
const qaFiles = walk(join(root, config.qaDir)).filter(
  (file) => file.split(sep).at(-1) === config.qaFileName,
);
const parsed = qaFiles.map((file) => {
  const result = parseQaMarkdown(readFileSync(file, 'utf8'), toPosix(file));
  // A file whose table is broken so badly that no TC was read must not look like a pass.
  if (result.cases.length === 0 && result.errors.length === 0) {
    result.errors.push(`${toPosix(file)} no TC could be read`);
  }
  return result;
});
const cases = parsed.flatMap((result) => result.cases);

const errors = [
  ...parsed.flatMap((result) => result.errors),
  ...findCoverageErrors({ cases, unitRefs, e2eRefs }),
];
if (qaFiles.length === 0) errors.push(`no ${config.qaFileName} under ${config.qaDir}/`);

if (errors.length > 0) {
  console.error(`check:tc failed (${errors.length})\n`);
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}

console.log(
  `check:tc passed: ${cases.length} TCs, ${unitRefs.length} unit tests and ${e2eRefs.length} e2e tests linked to a TC` +
    (e2eReportPath ? ' (e2e from run results)' : ''),
);
