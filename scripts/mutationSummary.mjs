#!/usr/bin/env node
// Stryker JSON 리포트를 요약한다. 살아남은 변형을 로그를 열지 않아도 보이게 하는 것이 목적이다.
// 사용: node scripts/mutationSummary.mjs [--min-score N]
// --min-score 를 주면 점수가 그보다 낮거나 리포트가 없을 때 실패한다. 점수는 하한선으로만 쓴다.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import process from 'node:process';

const REPORT = 'reports/mutation/mutation.json';
const flag = process.argv.indexOf('--min-score');
const minScore = flag === -1 ? null : Number(process.argv[flag + 1]);
if (minScore !== null && !(minScore >= 0 && minScore <= 100)) {
  console.error('--min-score 는 0~100 이어야 함');
  process.exit(2);
}

if (!existsSync(REPORT)) {
  console.error(`${REPORT} 이 없음`);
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
        // 소스 줄의 백틱은 코드 스팬을 깨므로 작은따옴표로 바꿔 적는다.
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
  undetected.length === 0 ? '살아남은 변형 없음.' : '살아남은 변형. 실제 빈틈인지 동치 변형인지 읽고 판단한다.',
  '',
  ...undetected,
  '',
].join('\n');

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);

if (minScore !== null && score < minScore) {
  console.error(`mutation score ${score.toFixed(2)}% 가 기준 ${minScore}% 보다 낮음`);
  process.exit(1);
}
