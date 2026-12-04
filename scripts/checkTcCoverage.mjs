#!/usr/bin/env node
// qa.md 의 TC 마다 Verify 값에 맞는 테스트가 있는지, 테스트의 [TC ID] 가 qa.md 에 있는지 검사한다.
// 테스트 쪽은 소스를 읽지 않고 러너에게 묻는다.
//   unit: `npm run test` 가 남긴 Vitest JSON 리포트 (실제로 실행된 테스트와 상태)
//   e2e:  기본은 `playwright test --list` (수집된 목록. 브라우저를 띄우지 않는다)
//         --e2e-report <파일> 을 주면 실제 실행 결과를 본다 (실행 중에 정해지는 skip 까지 보인다)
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
// 모르는 인자나 값이 빠진 인자는 거부한다. 오타 하나로 실행 결과 대조가 조용히 목록 모드로 바뀌면 안 된다.
let e2eReportPath = null;
try {
  const { values } = parseArgs({ options: { 'e2e-report': { type: 'string' } }, strict: true, allowPositionals: false });
  e2eReportPath = values['e2e-report'] ?? null;
  if (e2eReportPath === '') throw new Error('--e2e-report 의 값이 비어 있음');
} catch (error) {
  console.error(`사용: node scripts/checkTcCoverage.mjs [--e2e-report <파일>]\n${error.message}`);
  process.exit(2);
}

const fail = (message) => {
  console.error(`check:tc 실패\n\n  ✗ ${message}`);
  process.exit(1);
};
const readJson = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return fail(`${label} 을 읽지 못함: ${error.message}`);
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
// 파일을 지우거나 옮기면 남은 파일의 mtime 은 그대로고 디렉터리의 mtime 만 바뀐다. 그래서 디렉터리도 같이 본다.
const walkWithDirs = (dir) => [
  dir,
  ...readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : walkWithDirs(join(dir, entry.name));
    return [join(dir, entry.name)];
  }),
];
const toPosix = (file) => relative(root, file).split(sep).join('/');

// --- unit: Vitest 리포트
// 리포트가 지금의 소스를 돌린 결과인지 세 가지로 확인한다: 입력 파일보다 새로운가, 디스크의 테스트 파일과
// 리포트의 파일 목록이 같은가, 실패 없이 끝났는가.
const reportPath = join(root, config.unitReport);
if (!existsSync(reportPath)) fail(`${config.unitReport} 이 없음. 먼저 npm run test 를 돌린다`);
const reportTime = statSync(reportPath).mtimeMs;
const unitInputs = config.unitInputs.flatMap((input) => {
  const path = join(root, input);
  if (!existsSync(path)) return fail(`tc.config.json 의 unitInputs 에 적힌 ${input} 이 없음`);
  return statSync(path).isDirectory() ? walkWithDirs(path) : [path];
});
const newerInput = unitInputs.find((file) => statSync(file).mtimeMs > reportTime);
if (newerInput) {
  fail(`${toPosix(newerInput)} 이 ${config.unitReport} 보다 새로움. npm run test 를 다시 돌린다`);
}
const report = readJson(reportPath, config.unitReport);
if (report.success !== true) {
  fail(`${config.unitReport} 은 실패한 실행의 리포트임. unit 테스트를 통과시킨 뒤 다시 돌린다`);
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
  fail(`${neverRan[0]} 이 ${config.unitReport} 에 없음. 러너가 이 파일을 돌리지 않았다 (vitest 의 include/exclude 확인)`);
}
if (gone.length > 0) {
  fail(`${config.unitReport} 에 있는 ${gone[0]} 이 디스크에 없음. npm run test 를 다시 돌린다`);
}
const unitRefs = refsFromVitestReport(report, posixRoot);

// --- e2e: Playwright 목록 또는 실행 결과
const listE2e = () => {
  // 스펙이 stdout 에 찍는 글자와 섞이지 않게 JSON 은 파일로 받는다.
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
    const reason = failure ? String(failure.stderr || failure.message).trim().split('\n')[0] : '리포트가 만들어지지 않음';
    return fail(`playwright test --list 실패: ${reason}`);
  }
  const listed = readJson(output, 'playwright 목록');
  // 스펙이 하나도 없는 레포는 오류가 아니다. e2e 가 필요한 TC 가 있으면 아래 대조에서 걸린다.
  const errors = (listed.errors ?? []).filter((error) => !/^Error: No tests found/.test(error.message));
  if (errors.length > 0) fail(`e2e 스펙을 읽지 못함: ${errors[0].message.split('\n')[0]}`);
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
  // 표 형식이 깨져 한 건도 읽히지 않은 파일이 통과로 보이지 않게 한다.
  if (result.cases.length === 0 && result.errors.length === 0) {
    result.errors.push(`${toPosix(file)} TC 가 한 건도 읽히지 않음`);
  }
  return result;
});
const cases = parsed.flatMap((result) => result.cases);

const errors = [
  ...parsed.flatMap((result) => result.errors),
  ...findCoverageErrors({ cases, unitRefs, e2eRefs }),
];
if (qaFiles.length === 0) errors.push(`${config.qaDir}/ 아래에 ${config.qaFileName} 이 없음`);

if (errors.length > 0) {
  console.error(`check:tc 실패 (${errors.length}건)\n`);
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}

console.log(
  `check:tc 통과: TC ${cases.length}건, unit 테스트 ${unitRefs.length}건, e2e 테스트 ${e2eRefs.length}건이 TC 에 연결됨` +
    (e2eReportPath ? ' (e2e 는 실행 결과 기준)' : ''),
);
