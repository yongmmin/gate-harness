// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { gradeRisk, parseNumstat, readRiskConfig } from './risk.mjs';

const risk = {
  sensitive: ['src/**/auth/**', '.github/**', 'package.json'],
  low: ['docs/**', '**/*.test.ts', '**/*.md', '**/*.css'],
  maxLines: 100,
};
const file = (path, lines = 1) => ({ path, lines });

describe('gradeRisk', () => {
  it('grades docs, tests and styles only as low', () => {
    expect(gradeRisk([file('docs/order/qa.md'), file('src/a.test.ts'), file('src/a.css')], risk)).toEqual({
      grade: 'low',
      reasons: ['docs, tests or styles only'],
    });
  });

  it('grades an empty diff as low', () => {
    expect(gradeRisk([], risk)).toEqual({ grade: 'low', reasons: ['no changed files'] });
  });

  it('grades any file outside the low list as medium, and counts those files', () => {
    expect(gradeRisk([file('docs/a.md'), file('src/a.ts'), file('src/b.tsx')], risk)).toEqual({
      grade: 'medium',
      reasons: ['behaviour or config: 2 file(s)'],
    });
  });

  it('grades a sensitive path as high and names it, even when it also matches the low list', () => {
    const result = gradeRisk([file('src/a.ts'), file('src/features/auth/login.test.ts'), file('package.json')], risk);
    expect(result).toEqual({
      grade: 'high',
      reasons: ['sensitive paths: src/features/auth/login.test.ts, package.json'],
    });
  });

  it('moves low and medium up one grade above maxLines, and only above it', () => {
    expect(gradeRisk([file('docs/a.md', 100)], risk).grade).toBe('low');
    expect(gradeRisk([file('docs/a.md', 60), file('docs/b.md', 41)], risk)).toEqual({
      grade: 'medium',
      reasons: ['docs, tests or styles only', '101 changed lines (over 100)'],
    });
    expect(gradeRisk([file('src/a.ts', 101)], risk).grade).toBe('high');
  });

  it('does not add a size reason to a PR that is already high', () => {
    expect(gradeRisk([file('.github/workflows/ci.yml', 500)], risk)).toEqual({
      grade: 'high',
      reasons: ['sensitive paths: .github/workflows/ci.yml'],
    });
  });
});

describe('parseNumstat', () => {
  it('reads -z records, sums added and deleted, and counts binary files as 0 lines', () => {
    expect(parseNumstat('3\t2\tsrc/a.ts\0-\t-\tdocs/images/flow.png\0')).toEqual([
      { path: 'src/a.ts', lines: 5 },
      { path: 'docs/images/flow.png', lines: 0 },
    ]);
  });

  it('keeps tabs and spaces inside a path', () => {
    expect(parseNumstat('1\t0\tsrc/a b\tc.ts\0')).toEqual([{ path: 'src/a b\tc.ts', lines: 1 }]);
  });

  it('returns nothing for empty output', () => {
    expect(parseNumstat('')).toEqual([]);
  });
});

describe('readRiskConfig', () => {
  it('returns a valid risk section', () => {
    expect(readRiskConfig({ risk })).toBe(risk);
  });

  it.each([
    [{}, /no "risk" section/],
    [null, /no "risk" section/],
    [{ risk: { ...risk, sensitive: ['src/**', 3] } }, /risk.sensitive must be a list/],
    [{ risk: { ...risk, sensitive: 'src/**' } }, /risk.sensitive must be a list/],
    [{ risk: { ...risk, low: ['docs/**', ''] } }, /risk.low must be a list/],
    [{ risk: { ...risk, maxLines: 0 } }, /maxLines must be a positive integer/],
    [{ risk: { ...risk, maxLines: '400' } }, /maxLines must be a positive integer/],
  ])('rejects %j', (config, message) => {
    expect(() => readRiskConfig(config)).toThrow(message);
  });
});
