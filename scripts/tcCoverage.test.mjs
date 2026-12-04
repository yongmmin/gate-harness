// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  extractChangedTcIds,
  findCoverageErrors,
  parseQaMarkdown,
  parseVerify,
  refsFromPlaywrightReport,
  refsFromVitestReport,
  scanSourceForTcIds,
  toGrepPattern,
} from './tcCoverage.mjs';

const qa = (rows) =>
  ['# QA', '', '| TC ID | Test Case | Verify | Result |', '| --- | --- | --- | --- |', ...rows].join('\n');

describe('parseVerify', () => {
  it('reads comma separated kinds', () => {
    expect(parseVerify('unit, e2e')).toEqual({ kinds: ['unit', 'e2e'], problems: [] });
  });

  it('keeps commas inside a manual reason', () => {
    expect(parseVerify('unit, manual (needs a real device, no emulator)')).toEqual({
      kinds: ['unit', 'manual'],
      problems: [],
    });
  });

  it('rejects an empty cell, unknown kinds and duplicates', () => {
    expect(parseVerify('  ').problems).toEqual(['Verify cell is empty']);
    expect(parseVerify('unit, visual').problems).toEqual([
      'unknown Verify value "visual" (allowed: unit, e2e, smoke, agent, manual)',
    ]);
    expect(parseVerify('unit, unit')).toEqual({ kinds: ['unit'], problems: ['duplicate Verify value "unit"'] });
    expect(parseVerify('Unit').kinds).toEqual([]);
  });

  it('matches the whole token, not a kind somewhere inside it', () => {
    expect(parseVerify('!unit')).toEqual({ kinds: [], problems: ['unknown Verify value "!unit" (allowed: unit, e2e, smoke, agent, manual)'] });
    expect(parseVerify('unit!').kinds).toEqual([]);
    expect(parseVerify('manual(no hardware)\t')).toEqual({ kinds: ['manual'], problems: [] });
    expect(parseVerify('manual   (no hardware)').problems).toEqual([]);
  });

  it('requires a reason for manual and only for manual', () => {
    expect(parseVerify('manual').problems).toEqual(['manual needs a reason it cannot be automated: manual (reason)']);
    expect(parseVerify('manual ( )').problems).toEqual(['manual needs a reason it cannot be automated: manual (reason)']);
    expect(parseVerify('agent (3D)').problems).toEqual(['"agent" does not take a reason in parentheses']);
    expect(parseVerify('unit ()').problems).toEqual(['"unit" does not take a reason in parentheses']);
  });
});

describe('parseQaMarkdown', () => {
  it('reads id, kinds and line of each row', () => {
    const { cases, errors } = parseQaMarkdown(qa(['| TC-a-one | first | unit, e2e | - |', '| TC-a-two | second | agent | - |']), 'docs/a/qa.md');
    expect(errors).toEqual([]);
    expect(cases).toEqual([
      { id: 'TC-a-one', kinds: ['unit', 'e2e'], file: 'docs/a/qa.md', line: 5 },
      { id: 'TC-a-two', kinds: ['agent'], file: 'docs/a/qa.md', line: 6 },
    ]);
  });

  it('finds columns by header name, in any order and case, with CRLF and alignment colons', () => {
    const markdown = ['| verify | Note | tc id |', '|:---|:---:|---:|', '| unit | a \\| b | TC-a-one |'].join('\r\n');
    expect(parseQaMarkdown(markdown, 'qa.md')).toEqual({
      cases: [{ id: 'TC-a-one', kinds: ['unit'], file: 'qa.md', line: 3 }],
      errors: [],
    });
  });

  it('ignores tables without a TC ID column and starts over after a blank line', () => {
    const markdown = ['| Value | Meaning |', '| --- | --- |', '| unit | Vitest |', '', '| TC ID | Verify |', '| --- | --- |', '| TC-a-one | unit |'].join('\n');
    expect(parseQaMarkdown(markdown, 'qa.md')).toEqual({
      cases: [{ id: 'TC-a-one', kinds: ['unit'], file: 'qa.md', line: 7 }],
      errors: [],
    });
  });

  it('reads indented rows and rows without a closing pipe, and ends the table at a prose line', () => {
    const markdown = ['  | TC ID | Verify', '  | --- | ---', '  | TC-a-one | unit', 'see a | b |', '| TC-a-two | unit |'].join('\n');
    expect(parseQaMarkdown(markdown, 'qa.md')).toEqual({
      cases: [{ id: 'TC-a-one', kinds: ['unit'], file: 'qa.md', line: 3 }],
      errors: [`qa.md:5 ${DROPPED}`],
    });
  });

  const DROPPED = 'looks like a TC row but is not part of a TC table, so it is not checked (look for a blank line inside the table or a missing leading |)';

  it('reports rows cut off from their table by a blank line, whichever cell holds the id', () => {
    const first = parseQaMarkdown(qa(['| TC-a-one | x | unit | - |', '', '| TC-a-two | x | unit | - |', '| `TC-a-three` | x | unit | - |', '| not a tc row | x | unit | - |']), 'qa.md');
    expect(first.cases.map((testCase) => testCase.id)).toEqual(['TC-a-one']);
    expect(first.errors).toEqual([`qa.md:7 ${DROPPED}`, `qa.md:8 ${DROPPED}`]);

    const later = parseQaMarkdown(['| No | TC ID | Verify |', '| - | - | - |', '| 1 | TC-a-one | unit |', '', '| 2 | **TC-a-two** | unit |'].join('\n'), 'qa.md');
    expect(later.cases.map((testCase) => testCase.id)).toEqual(['TC-a-one']);
    expect(later.errors).toEqual([`qa.md:5 ${DROPPED}`]);
  });

  it('reports rows of a table written without leading pipes', () => {
    expect(parseQaMarkdown(['TC ID | Verify', '--- | ---', 'TC-a-one | unit', '  `TC-a-two` | unit'].join('\n'), 'qa.md')).toEqual({
      cases: [],
      errors: [`qa.md:3 ${DROPPED}`, `qa.md:4 ${DROPPED}`],
    });
  });

  it('reports a misspelled TC ID header once instead of silently skipping the table', () => {
    for (const header of ['TC-ID', 'TCID', 'tc_id', '**TC ID**']) {
      expect(parseQaMarkdown([`| ${header} | Verify |`, '| --- | --- |', '| TC-a-one | unit |'].join('\n'), 'qa.md')).toEqual({
        cases: [],
        errors: ['qa.md:1 the header of a TC table must be written "TC ID"'],
      });
    }
  });

  it('leaves other tables and prose alone, even when they mention an id', () => {
    const markdown = [
      'TC-a-one is in the table below. Do not write it like `TC-a-one | TC-a-two`.',
      '| Date | TC | Change |',
      '| --- | --- | --- |',
      '| 2030-01-02 | TC-a-one | expected result fixed |',
      '',
      '| x \\| TC-a-one | y |',
    ].join('\n');
    expect(parseQaMarkdown(markdown, 'qa.md')).toEqual({ cases: [], errors: [] });
  });

  it('does not repeat the dropped-row error under a table already reported for a missing Verify column', () => {
    const markdown = ['| TC ID | Test Case |', '| --- | --- |', '| TC-a-one | first |'].join('\n');
    expect(parseQaMarkdown(markdown, 'qa.md').errors).toHaveLength(1);
  });

  it('reads tables inside code fences too, so an unclosed fence cannot hide the TCs after it', () => {
    const markdown = ['```npm run dev:mock``` starts the app.', '', '```md', '| TC ID | Verify |', '|-|-|', '| TC-a-one | unit |'].join('\n');
    expect(parseQaMarkdown(markdown, 'qa.md')).toEqual({
      cases: [{ id: 'TC-a-one', kinds: ['unit'], file: 'qa.md', line: 6 }],
      errors: [],
    });
  });

  it('requires a slug after the domain', () => {
    expect(parseQaMarkdown(qa(['| TC-conjunction | x | unit | - |']), 'qa.md')).toEqual({
      cases: [],
      errors: ['qa.md:5 invalid TC ID "TC-conjunction" (expected TC-{domain}-{feature-slug})'],
    });
  });

  it('only skips a row as a separator when every cell is dashes', () => {
    const { errors } = parseQaMarkdown(qa(['| --- | x | unit | - |', '| ---x | --- | --- | --- |']), 'qa.md');
    expect(errors).toEqual([
      'qa.md:5 invalid TC ID "---" (expected TC-{domain}-{feature-slug})',
      'qa.md:6 invalid TC ID "---x" (expected TC-{domain}-{feature-slug})',
    ]);
  });

  it('reports a TC table without a Verify column once and reads no rows from it', () => {
    const markdown = ['| TC ID | Test Case |', '| --- | --- |', '| TC-a-one | first |'].join('\n');
    expect(parseQaMarkdown(markdown, 'qa.md')).toEqual({ cases: [], errors: ['qa.md:1 TC table has no Verify column'] });
  });

  it('reports malformed ids and verify problems with file and line', () => {
    const { cases, errors } = parseQaMarkdown(qa(['| TC-001 one | x | unit | - |', '|  | x | unit | - |', '| TC-a-two | x | visual | - |']), 'qa.md');
    expect(errors).toEqual([
      'qa.md:5 invalid TC ID "TC-001 one" (expected TC-{domain}-{feature-slug})',
      'qa.md:6 invalid TC ID "" (expected TC-{domain}-{feature-slug})',
      'qa.md:7 TC-a-two: unknown Verify value "visual" (allowed: unit, e2e, smoke, agent, manual)',
    ]);
    expect(cases).toEqual([{ id: 'TC-a-two', kinds: [], file: 'qa.md', line: 7 }]);
  });

  it('treats a row with too few cells as an empty Verify', () => {
    expect(parseQaMarkdown(qa(['| TC-a-one |']), 'qa.md').errors).toEqual(['qa.md:5 TC-a-one: Verify cell is empty']);
  });
});

describe('refsFromVitestReport', () => {
  const report = (assertionResults) => ({ testResults: [{ name: '/repo/src/a.test.ts', assertionResults }] });

  it('reads ids from the full name, with a path relative to the root', () => {
    expect(refsFromVitestReport(report([{ fullName: 'suite [TC-a-one] works', status: 'passed' }]), '/repo')).toEqual([
      { id: 'TC-a-one', smoke: false, skipped: false, file: 'src/a.test.ts', title: 'suite [TC-a-one] works' },
    ]);
  });

  it('keeps an absolute name that is outside the root', () => {
    expect(refsFromVitestReport(report([{ fullName: '[TC-a-one] x', status: 'passed' }]), '/other')[0].file).toBe('/repo/src/a.test.ts');
    expect(refsFromVitestReport(report([{ fullName: '[TC-a-one] x', status: 'passed' }]), '/rep')[0].file).toBe('/repo/src/a.test.ts');
  });

  it('counts passed and failed tests as live, everything else as skipped', () => {
    const statuses = ['passed', 'failed', 'skipped', 'pending', 'todo'];
    const refs = refsFromVitestReport(report(statuses.map((status) => ({ fullName: `[TC-a-${status}] x`, status }))), '/repo');
    expect(refs.map((ref) => [ref.id, ref.skipped])).toEqual([
      ['TC-a-passed', false],
      ['TC-a-failed', false],
      ['TC-a-skipped', true],
      ['TC-a-pending', true],
      ['TC-a-todo', true],
    ]);
  });

  it('ignores tests without an id and reads every id in a title', () => {
    const refs = refsFromVitestReport(report([{ fullName: 'no id here', status: 'passed' }, { fullName: '[TC-a-one][TC-a-two] both', status: 'passed' }]), '/repo');
    expect(refs.map((ref) => ref.id)).toEqual(['TC-a-one', 'TC-a-two']);
  });
});

describe('refsFromPlaywrightReport', () => {
  const spec = (title, line, tags, statuses) => ({ title, file: 'a.spec.ts', line, tags, tests: statuses.map((expectedStatus) => ({ expectedStatus })) });

  it('reads specs from nested suites, joining describe titles but not the file name', () => {
    const list = {
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          specs: [spec('[TC-a-one] @smoke loads', 3, ['smoke'], ['passed'])],
          suites: [{ title: 'filters', file: 'a.spec.ts', line: 9, specs: [spec('[TC-a-two] narrows', 10, [], ['passed'])] }],
        },
      ],
    };
    expect(refsFromPlaywrightReport(list, 'e2e')).toEqual([
      { id: 'TC-a-one', smoke: true, skipped: false, file: 'e2e/a.spec.ts:3', title: '[TC-a-one] @smoke loads' },
      { id: 'TC-a-two', smoke: false, skipped: false, file: 'e2e/a.spec.ts:10', title: 'filters [TC-a-two] narrows' },
    ]);
  });

  it('reads an id written on a describe', () => {
    const list = { suites: [{ title: 'a.spec.ts', file: 'a.spec.ts', suites: [{ title: '[TC-a-one] group', file: 'a.spec.ts', line: 2, specs: [spec('case', 3, [], ['passed'])] }] }] };
    expect(refsFromPlaywrightReport(list, 'e2e').map((ref) => [ref.id, ref.title])).toEqual([['TC-a-one', '[TC-a-one] group case']]);
  });

  it('marks a spec skipped only when every project skips it, or when it has no tests', () => {
    const list = {
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          specs: [
            spec('[TC-a-one] x', 1, [], ['skipped', 'skipped']),
            spec('[TC-a-two] x', 2, [], ['skipped', 'passed']),
            spec('[TC-a-three] x', 3, [], []),
          ],
        },
      ],
    };
    expect(refsFromPlaywrightReport(list, 'e2e').map((ref) => ref.skipped)).toEqual([true, false, true]);
  });

  it('returns nothing for an empty listing and tolerates a spec without tags', () => {
    expect(refsFromPlaywrightReport({}, 'e2e')).toEqual([]);
  });

  it('reads run results: a test skipped at run time or marked test.fail is not live', () => {
    const spec = (title, tests) => ({ title, file: 'a.spec.ts', line: 1, tags: [], tests });
    const run = {
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          specs: [
            spec('[TC-a-one] skipped in a hook', [{ expectedStatus: 'skipped', results: [{ status: 'skipped' }] }]),
            spec('[TC-a-two] skipped by a describe-level condition', [{ expectedStatus: 'passed', results: [{ status: 'skipped' }] }]),
            spec('[TC-a-three] expected to fail', [{ expectedStatus: 'failed', results: [{ status: 'failed' }] }]),
            spec('[TC-a-four] ran', [{ expectedStatus: 'passed', results: [{ status: 'passed' }] }]),
            spec('[TC-a-five] failed for real', [{ expectedStatus: 'passed', results: [{ status: 'failed' }] }]),
            spec('[TC-a-six] ran in one of two repeats', [
              { expectedStatus: 'passed', results: [{ status: 'skipped' }] },
              { expectedStatus: 'passed', results: [{ status: 'skipped' }, { status: 'passed' }] },
            ]),
            spec('[TC-a-seven] listed only', [{ expectedStatus: 'passed', results: [] }]),
            spec('[TC-a-eight] listed without results', [{ expectedStatus: 'passed' }]),
          ],
        },
      ],
    };
    expect(refsFromPlaywrightReport(run, 'e2e').map((ref) => ref.skipped)).toEqual([true, true, true, false, false, false, false, false]);
    const list = { suites: [{ title: 'a.spec.ts', file: 'a.spec.ts', specs: [{ title: '[TC-a-one] x', file: 'a.spec.ts', line: 1, tests: [{ expectedStatus: 'passed' }] }] }] };
    expect(refsFromPlaywrightReport(list, 'e2e')[0].smoke).toBe(false);
  });
});

describe('scanSourceForTcIds', () => {
  it('returns each bracketed id once, in first-seen order', () => {
    expect(scanSourceForTcIds("it('[TC-a-two] x')\nit('[TC-a-one] y')\nit('[TC-a-two] z')\nTC-a-three")).toEqual(['TC-a-two', 'TC-a-one']);
  });
});

describe('findCoverageErrors', () => {
  const tc = (id, kinds, line = 1) => ({ id, kinds, file: 'qa.md', line });
  const ref = (id, smoke = false) => ({ id, smoke, skipped: false, file: 't.ts', title: `[${id}] x` });

  it('passes when every declared kind has a test and every test has a TC', () => {
    expect(
      findCoverageErrors({
        cases: [tc('TC-a-one', ['unit', 'e2e', 'smoke']), tc('TC-a-two', ['agent']), tc('TC-a-three', ['manual'])],
        unitRefs: [ref('TC-a-one')],
        e2eRefs: [ref('TC-a-one', true)],
      }),
    ).toEqual([]);
  });

  it('reports a missing unit test and a missing e2e test separately', () => {
    expect(findCoverageErrors({ cases: [tc('TC-a-one', ['unit', 'e2e'], 5)], unitRefs: [], e2eRefs: [] })).toEqual([
      'qa.md:5 TC-a-one: Verify lists unit but no unit test has this ID',
      'qa.md:5 TC-a-one: Verify lists e2e but no e2e test has this ID',
    ]);
  });

  it('does not accept a unit test for e2e, or an e2e test for unit', () => {
    expect(findCoverageErrors({ cases: [tc('TC-a-one', ['e2e'])], unitRefs: [ref('TC-a-one')], e2eRefs: [] })).toHaveLength(1);
    expect(findCoverageErrors({ cases: [tc('TC-a-one', ['unit'])], unitRefs: [], e2eRefs: [ref('TC-a-one')] })).toHaveLength(1);
  });

  it('requires the @smoke tag for smoke, an untagged e2e test is not enough', () => {
    expect(findCoverageErrors({ cases: [tc('TC-a-one', ['smoke'])], unitRefs: [], e2eRefs: [ref('TC-a-one')] })).toEqual([
      'qa.md:1 TC-a-one: Verify lists smoke but no e2e test tagged @smoke has this ID',
    ]);
    expect(findCoverageErrors({ cases: [tc('TC-a-one', ['smoke'])], unitRefs: [ref('TC-a-one', true)], e2eRefs: [] })).toHaveLength(1);
  });

  it('does not count a skipped test, and reports it', () => {
    const skipped = { ...ref('TC-a-one', true), skipped: true };
    expect(findCoverageErrors({ cases: [tc('TC-a-one', ['unit', 'e2e', 'smoke'], 5)], unitRefs: [skipped], e2eRefs: [skipped] })).toEqual([
      'qa.md:5 TC-a-one: Verify lists unit but no unit test has this ID',
      'qa.md:5 TC-a-one: Verify lists e2e but no e2e test has this ID',
      'qa.md:5 TC-a-one: Verify lists smoke but no e2e test tagged @smoke has this ID',
      't.ts TC-a-one: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("[TC-a-one] x")',
      't.ts TC-a-one: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("[TC-a-one] x")',
    ]);
  });

  it('reports a duplicated id once, pointing at the first occurrence', () => {
    expect(
      findCoverageErrors({ cases: [tc('TC-a-one', ['agent'], 5), { ...tc('TC-a-one', ['unit'], 2), file: 'other/qa.md' }], unitRefs: [], e2eRefs: [] }),
    ).toEqual(['other/qa.md:2 TC-a-one: duplicate ID, already at qa.md:5']);
  });

  it('reports test ids that are not in qa.md, from unit and e2e files', () => {
    expect(findCoverageErrors({ cases: [], unitRefs: [ref('TC-a-gone')], e2eRefs: [ref('TC-a-typo')] })).toEqual([
      't.ts TC-a-gone: the ID in the test title is not in qa.md ("[TC-a-gone] x")',
      't.ts TC-a-typo: the ID in the test title is not in qa.md ("[TC-a-typo] x")',
    ]);
  });
});

describe('extractChangedTcIds', () => {
  it('collects ids from added lines only, deduplicated in first-seen order', () => {
    const diff = [
      'diff --git a/docs/a/qa.md b/docs/a/qa.md',
      '--- a/docs/a/qa.md',
      '+++ b/docs/a/TC-not-a-change.md',
      '+// see RFC TC-39 for background',
      '@@ -3 +3 @@',
      '-| TC-a-removed | old | unit | - |',
      '+| TC-a-two | new | unit, e2e | - |',
      "+it('[TC-a-one] added test', () => {})",
      "+it('[TC-a-two] another', () => {})",
      ' | TC-a-context | untouched | unit | - |',
    ].join('\r\n');
    expect(extractChangedTcIds(diff)).toEqual(['TC-a-two', 'TC-a-one']);
  });

  it('reads LF diffs line by line', () => {
    expect(extractChangedTcIds('-| TC-a-removed |\n+| TC-a-added |')).toEqual(['TC-a-added']);
  });

  it('returns nothing for an empty diff', () => {
    expect(extractChangedTcIds('')).toEqual([]);
  });
});

describe('toGrepPattern', () => {
  it('builds an alternation that matches only the bracketed ids', () => {
    const pattern = new RegExp(toGrepPattern(['TC-a-one', 'TC-a-two']));
    expect(toGrepPattern(['TC-a-one', 'TC-a-two'])).toBe('\\[(TC-a-one|TC-a-two)\\]');
    expect(pattern.test('[TC-a-two] x')).toBe(true);
    expect(pattern.test('[TC-a-one-more] x')).toBe(false);
    expect(pattern.test('TC-a-one x')).toBe(false);
  });

  it('is empty when there are no ids, so the caller can skip the run', () => {
    expect(toGrepPattern([])).toBe('');
  });
});
