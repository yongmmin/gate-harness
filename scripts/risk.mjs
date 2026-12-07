// Pure functions for a PR's risk grade. The grade says how much human attention a PR needs, not whether it is correct.
// It is computed from changed paths and size only, so the same diff always gets the same grade.
import { matchesGlob } from 'node:path';

export const GRADES = ['low', 'medium', 'high'];

/** Validates the `risk` section of tc.config.json. Throws with a message that says what to fix. */
export const readRiskConfig = (config) => {
  const risk = config?.risk;
  if (!risk) throw new Error('tc.config.json has no "risk" section. Copy it from the harness templates/tc.config.json');
  for (const key of ['sensitive', 'low']) {
    if (!Array.isArray(risk[key]) || !risk[key].every((glob) => typeof glob === 'string' && glob !== '')) {
      throw new Error(`tc.config.json risk.${key} must be a list of glob strings`);
    }
  }
  if (!(Number.isInteger(risk.maxLines) && risk.maxLines > 0)) {
    throw new Error('tc.config.json risk.maxLines must be a positive integer');
  }
  return risk;
};

/**
 * @param {{ path: string, lines: number }[]} files Changed files. A rename is listed under both paths.
 * @param {{ sensitive: string[], low: string[], maxLines: number }} risk
 * @returns {{ grade: 'low' | 'medium' | 'high', reasons: string[] }}
 *
 * - high: a file matches `sensitive` (auth, payments, CI, dependencies...)
 * - medium: a file matches neither list, so behaviour or config changed
 * - low: every file matches `low` (docs, tests, styles)
 * More than `maxLines` changed lines moves a low or medium PR up one grade: a big diff is hard to read whatever it touches.
 */
export const gradeRisk = (files, risk) => {
  const matches = (path, globs) => globs.some((glob) => matchesGlob(path, glob));
  const sensitive = files.filter((file) => matches(file.path, risk.sensitive)).map((file) => file.path);
  const behaviour = files.filter((file) => !matches(file.path, risk.low));
  const lines = files.reduce((sum, file) => sum + file.lines, 0);

  let level;
  const reasons = [];
  if (sensitive.length > 0) {
    level = 2;
    reasons.push(`sensitive paths: ${sensitive.join(', ')}`);
  } else if (behaviour.length > 0) {
    level = 1;
    reasons.push(`behaviour or config: ${behaviour.length} file(s)`);
  } else {
    level = 0;
    reasons.push(files.length === 0 ? 'no changed files' : 'docs, tests or styles only');
  }
  if (lines > risk.maxLines && level < 2) {
    level += 1;
    reasons.push(`${lines} changed lines (over ${risk.maxLines})`);
  }
  return { grade: GRADES[level], reasons };
};

/** Parses `git diff --numstat -z --no-renames`. A binary file (`-`) counts as 0 lines; its path still counts. */
export const parseNumstat = (output) =>
  output
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [added, deleted, ...rest] = record.split('\t');
      const path = rest.join('\t');
      const count = (value) => (value === '-' ? 0 : Number(value));
      return { path, lines: count(added) + count(deleted) };
    });
