#!/usr/bin/env node
// Grades this branch's risk relative to base and prints it as JSON: {"grade":"medium","reasons":[...]}.
// Usage: node scripts/prRisk.mjs <base-ref>
// The globs and the line limit come from the `risk` section of tc.config.json.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';

import { gradeRisk, parseNumstat, readRiskConfig } from './risk.mjs';

const [base] = process.argv.slice(2);
if (!base) {
  console.error('usage: node scripts/prRisk.mjs <base-ref>');
  process.exit(2);
}

let risk;
try {
  risk = readRiskConfig(JSON.parse(readFileSync('tc.config.json', 'utf8')));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

let numstat;
try {
  // --no-renames lists a move as a delete plus an add, so moving a file out of a sensitive path still counts as touching it.
  numstat = execFileSync('git', ['diff', '--numstat', '-z', '--no-renames', `${base}...HEAD`], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
} catch {
  console.error(`git diff failed: check base ref "${base}" (a shallow clone needs fetch-depth: 0)`);
  process.exit(2);
}

process.stdout.write(`${JSON.stringify(gradeRisk(parseNumstat(numstat), risk))}\n`);
