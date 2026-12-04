#!/usr/bin/env node
// base 와 비교해 이 브랜치가 건드린 TC 의 ID 를 찾아 Playwright --grep 패턴으로 출력한다.
// 사용: node scripts/changedTcIds.mjs <base-ref> [--max N]
//
// 건드린 TC = (1) diff 의 추가 줄에 ID 가 적힌 TC
//           + (2) 바뀐 테스트 파일에 있는 TC
//           + (3) 바뀐 소스 파일 옆의 테스트 파일(x.ts → x.test.ts)에 있는 TC
// 테스트가 옆에 없는 파일만 바뀐 경우는 잡지 못한다. 그 경우는 배포 후 전체 e2e 가 본다.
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
  console.error('--max 는 양수여야 함');
  process.exit(2);
}

// pathspec 과 파일 경로가 cwd 기준이므로 어디서 불러도 레포 루트에서 돌게 한다.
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
  console.error(`git diff 실패: base ref "${base}" 를 확인 (얕은 clone 이면 fetch-depth: 0 필요)`);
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

// qa.md 에 실제로 있는 ID 만 남긴다. 주석 속의 비슷한 문자열이 --max 자리를 차지하지 않게 한다.
const known = new Set(
  lines(git(['ls-files', config.qaDir]))
    .filter((file) => file.split('/').at(-1) === config.qaFileName)
    .flatMap((file) => parseQaMarkdown(readFileSync(file, 'utf8'), file).cases.map((testCase) => testCase.id)),
);
const ids = [...new Set([...extractChangedTcIds(diff), ...idsFromFiles])].filter((id) => known.has(id));

if (ids.length > max) {
  console.error(`바뀐 TC ${ids.length}건 중 앞의 ${max}건만 본다: 제외 ${ids.slice(max).join(', ')}`);
}
process.stdout.write(toGrepPattern(ids.slice(0, max)));
