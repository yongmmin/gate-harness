// Pure functions that match the TCs in qa.md against the [TC ID] in test titles. File system access lives in checkTcCoverage.mjs.

export const VERIFY_KINDS = ['unit', 'e2e', 'smoke', 'agent', 'manual'];

// TC-{domain}-{feature-slug}: at least one slug segment must follow the domain.
const TC_ID = 'TC-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+';
const BRACKETED_ID = new RegExp(`\\[(${TC_ID})\\]`, 'g');
const BARE_ID = new RegExp(`\\b${TC_ID}\\b`, 'g');
const VALID_ID = new RegExp(`^${TC_ID}$`);
// A table row with a cell that holds nothing but a TC ID, in any column. Backticks or bold markers around it count too.
const LONE_ID_CELL = new RegExp(`^[\`*]*${TC_ID}[\`*]*$`);
// A table row missing its leading |: the first cell is a TC ID.
const STARTS_WITH_ID_CELL = new RegExp(`^\\s*[\`*]*${TC_ID}[\`*]*\\s*(?<!\\\\)\\|`);
const isTcIdHeader = (cell) => cell.toLowerCase().replace(/[^a-z]/g, '') === 'tcid';

/** `| a | b \| c |` → ['a', 'b | c'] */
const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));

const isTableRow = (line) => line.trim().startsWith('|');
const isSeparatorRow = (cells) => cells.every((cell) => /^:?-+:?$/.test(cell));

/**
 * Reads `unit, e2e` or `manual (reason)`. A comma inside parentheses is not a separator.
 * @returns {{ kinds: string[], problems: string[] }}
 */
export const parseVerify = (cell) => {
  const kinds = [];
  const problems = [];
  const tokens = cell
    .split(/,(?![^(]*\))/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) problems.push('Verify cell is empty');
  for (const token of tokens) {
    const match = /^([a-z0-9]+)(?:\s*\((.*)\))?$/.exec(token);
    const kind = match?.[1];
    if (!match || !VERIFY_KINDS.includes(kind)) {
      problems.push(`unknown Verify value "${token}" (allowed: ${VERIFY_KINDS.join(', ')})`);
      continue;
    }
    const reason = match[2]?.trim();
    if (kind === 'manual' && !reason) {
      problems.push('manual needs a reason it cannot be automated: manual (reason)');
    }
    if (kind !== 'manual' && match[2] !== undefined) {
      problems.push(`"${kind}" does not take a reason in parentheses`);
    }
    if (kinds.includes(kind)) problems.push(`duplicate Verify value "${kind}"`);
    else kinds.push(kind);
  }
  return { kinds, problems };
};

/**
 * Reads the TC rows of one qa.md file. Only tables with a `TC ID` column are read.
 * A line that looks like a TC row but was not read as part of a TC table is reported as an error, never dropped silently.
 * Code fences get no special handling: skipping them would silently drop every TC after an unclosed fence.
 * So example tables inside qa.md must not use the real TC ID format.
 * @returns {{ cases: { id: string, kinds: string[], file: string, line: number }[], errors: string[] }}
 */
export const parseQaMarkdown = (markdown, file) => {
  const cases = [];
  const errors = [];
  const lines = markdown.split(/\r?\n/);
  let columns = null;

  lines.forEach((line, index) => {
    const where = `${file}:${index + 1}`;
    const reportDropped = () =>
      errors.push(
        `${where} looks like a TC row but is not part of a TC table, so it is not checked (look for a blank line inside the table or a missing leading |)`,
      );
    if (!isTableRow(line)) {
      columns = null;
      if (STARTS_WITH_ID_CELL.test(line)) reportDropped();
      return;
    }
    const cells = splitRow(line);
    if (columns === null) {
      const headers = cells.map((cell) => cell.toLowerCase());
      const id = headers.indexOf('tc id');
      if (id === -1) {
        // A TC row sits where a header should be: the table was split, for example by a blank line. Report the rows that follow as well.
        const orphan = cells.some((cell) => LONE_ID_CELL.test(cell));
        if (orphan) reportDropped();
        // Headers like "TC-ID" or "TCID" are treated as typos. Other tables (a change log, for example) are left alone.
        if (cells.some(isTcIdHeader)) errors.push(`${where} the header of a TC table must be written "TC ID"`);
        columns = { skip: true, orphan };
        return;
      }
      const verify = headers.indexOf('verify');
      if (verify === -1) errors.push(`${where} TC table has no Verify column`);
      columns = { id, verify, skip: verify === -1 };
      return;
    }
    if (columns.skip) {
      if (columns.orphan && cells.some((cell) => LONE_ID_CELL.test(cell))) reportDropped();
      return;
    }
    if (isSeparatorRow(cells)) return;

    const id = cells[columns.id] ?? '';
    if (!VALID_ID.test(id)) {
      errors.push(`${where} invalid TC ID "${id}" (expected TC-{domain}-{feature-slug})`);
      return;
    }
    const { kinds, problems } = parseVerify(cells[columns.verify] ?? '');
    for (const problem of problems) errors.push(`${where} ${id}: ${problem}`);
    cases.push({ id, kinds, file, line: index + 1 });
  });

  return { cases, errors };
};

const idsIn = (text) => [...text.matchAll(BRACKETED_ID)].map((match) => match[1]);

/**
 * Reads the tests whose title holds a `[TC ID]` from a Vitest JSON report (`vitest run --reporter=json`).
 * It looks at the tests the runner actually collected and their status, not at source text. So IDs in comments or
 * strings do not count, and it.skip, it.todo, describe.skip, it.skip.each and a skip inside a loop all show up as skipped.
 * @returns {{ id: string, smoke: boolean, skipped: boolean, file: string, title: string }[]}
 */
export const refsFromVitestReport = (report, root) =>
  report.testResults.flatMap((suite) => {
    const file = suite.name.startsWith(`${root}/`) ? suite.name.slice(root.length + 1) : suite.name;
    return suite.assertionResults.flatMap((test) =>
      idsIn(test.fullName).map((id) => ({
        id,
        smoke: false,
        skipped: test.status !== 'passed' && test.status !== 'failed',
        file,
        title: test.fullName,
      })),
    );
  });

// With run results, use their status; without them (a listing), use the declared expected status.
// A test marked test.fail passes only when it fails, so it is no evidence that the TC works.
const playwrightTestIsLive = (test) => {
  if (test.expectedStatus === 'skipped' || test.expectedStatus === 'failed') return false;
  const results = test.results ?? [];
  return results.length === 0 || results.some((result) => result.status !== 'skipped');
};

/**
 * Reads the same from a Playwright JSON report. It accepts two kinds of input.
 * - A listing (`playwright test --list`): no browser is launched. Only skips fixed at declaration time are visible
 *   (test.skip('title', …), test.fixme, test.describe.skip, a file-level test.skip(true)).
 *   Skips decided at run time (test.skip in a hook, a describe-level condition callback, test.skip in the body) are not.
 * - Run results (`playwright test`): every test that was actually skipped, and every test.fail, is visible. Nightly uses this.
 * smoke accepts both `@smoke` in the title and `{ tag: '@smoke' }` (the runner reports both as the same tags).
 * @returns {{ id: string, smoke: boolean, skipped: boolean, file: string, title: string }[]}
 */
export const refsFromPlaywrightReport = (report, dir) => {
  const refs = [];
  const walk = (suite, parents) => {
    for (const spec of suite.specs ?? []) {
      const title = [...parents, spec.title].join(' ');
      for (const id of idsIn(title)) {
        refs.push({
          id,
          smoke: (spec.tags ?? []).includes('smoke'),
          skipped: !spec.tests.some(playwrightTestIsLive),
          file: `${dir}/${spec.file}:${spec.line}`,
          title,
        });
      }
    }
    // A file-level suite's title is the file name, so it is left out of the test title.
    for (const child of suite.suites ?? []) walk(child, child.file && !child.line ? parents : [...parents, child.title]);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return refs;
};

/**
 * Scans a test file's source for `[TC ID]`. Only changedTcIds uses it, to pick which TCs a file touches.
 * What counts as a TC's test is decided by the runner reports above, not by this function.
 * @returns {string[]}
 */
export const scanSourceForTcIds = (source) => [...new Set(idsIn(source))];

/**
 * @param {{ cases: { id: string, kinds: string[], file: string, line: number }[],
 *           unitRefs: { id: string, skipped: boolean, file: string, title: string }[],
 *           e2eRefs: { id: string, smoke: boolean, skipped: boolean, file: string, title: string }[] }} input
 * @returns {string[]} Human-readable errors. Empty means pass.
 */
export const findCoverageErrors = ({ cases, unitRefs, e2eRefs }) => {
  const errors = [];
  const byId = new Map();

  for (const testCase of cases) {
    const first = byId.get(testCase.id);
    if (first) {
      errors.push(
        `${testCase.file}:${testCase.line} ${testCase.id}: duplicate ID, already at ${first.file}:${first.line}`,
      );
      continue;
    }
    byId.set(testCase.id, testCase);
  }

  const live = (refs) => refs.filter((ref) => !ref.skipped);
  const unitIds = new Set(live(unitRefs).map((ref) => ref.id));
  const e2eIds = new Set(live(e2eRefs).map((ref) => ref.id));
  const smokeIds = new Set(live(e2eRefs).filter((ref) => ref.smoke).map((ref) => ref.id));

  for (const testCase of byId.values()) {
    const where = `${testCase.file}:${testCase.line} ${testCase.id}`;
    if (testCase.kinds.includes('unit') && !unitIds.has(testCase.id)) {
      errors.push(`${where}: Verify lists unit but no unit test has this ID`);
    }
    if (testCase.kinds.includes('e2e') && !e2eIds.has(testCase.id)) {
      errors.push(`${where}: Verify lists e2e but no e2e test has this ID`);
    }
    if (testCase.kinds.includes('smoke') && !smokeIds.has(testCase.id)) {
      errors.push(`${where}: Verify lists smoke but no e2e test tagged @smoke has this ID`);
    }
  }

  for (const ref of [...unitRefs, ...e2eRefs]) {
    if (ref.skipped) {
      errors.push(`${ref.file} ${ref.id}: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("${ref.title}")`);
    }
    if (!byId.has(ref.id)) {
      errors.push(`${ref.file} ${ref.id}: the ID in the test title is not in qa.md ("${ref.title}")`);
    }
  }

  return errors;
};

/**
 * Collects the TC IDs on added or changed lines of `git diff --unified=0` output, in order of first appearance.
 * @returns {string[]}
 */
export const extractChangedTcIds = (diff) => {
  const ids = new Set();
  for (const line of diff.split(/\r?\n/)) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    for (const match of line.matchAll(BARE_ID)) ids.add(match[0]);
  }
  return [...ids];
};

/** A regex for Playwright `--grep`. An empty string when there are no IDs. */
export const toGrepPattern = (ids) => (ids.length === 0 ? '' : `\\[(${ids.join('|')})\\]`);
