// 주간 측정의 순수 함수. GitHub 에서 읽어 온 기록을 받아 숫자와 Markdown 을 만든다.
// 재는 것은 "각 단계가 잡았어야 할 것이 다음 단계로 얼마나 샜는가"이고, 테스트 개수나 커버리지는 재지 않는다.

const HOUR = 3_600_000;

const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const within = (iso, since, until) => {
  const time = Date.parse(iso);
  return time >= since && time < until;
};

const FINISHED = new Set(['success', 'failure', 'timed_out']);
const runKey = (repo, branch) => `${repo ?? ''}:${branch}`;

/**
 * @param {{
 *   since: number, until: number,
 *   pulls: { number: number, created_at: string, merged_at: string | null, labels: { name: string }[],
 *            changesRequested: number, headRepo: string | null, headBranch: string }[],
 *   ciRuns: { head_branch: string, head_repository?: { full_name: string } | null, event: string,
 *             conclusion: string | null, created_at: string, run_attempt: number }[],
 *   verifyRuns: { conclusion: string | null, created_at: string, run_started_at: string, updated_at: string }[],
 *   nightlyRuns: { conclusion: string | null, created_at: string }[],
 * }} input pulls 는 열린 것과 닫힌 것을 모두 담는다.
 */
export const summarizeWeek = ({ since, until, pulls, ciRuns, verifyRuns, nightlyRuns }) => {
  const merged = pulls.filter((pull) => pull.merged_at && within(pull.merged_at, since, until));
  const hasLabel = (pull, name) => pull.labels.some((label) => label.name === name);

  // "로컬 gates 를 통과시키고 올렸는가": 이 기간에 열린 PR 마다, 열린 뒤 가장 먼저 끝까지 돈 CI 실행 하나를 본다.
  // - 기간 전에 열린 PR 의 push 는 첫 실행이 아니므로 세지 않는다.
  // - concurrency 로 취소된 실행은 결과가 없으므로 건너뛰고 그다음 실행을 본다.
  // - 포크마다 같은 브랜치 이름을 쓸 수 있어 저장소와 브랜치를 같이 키로 쓴다.
  // - 다시 돌린 실행(run_attempt > 1)은 첫 시도의 결과가 API 에 남지 않는다. 다시 돌렸다는 것은 대개 첫 시도가
  //   실패했다는 뜻이라 실패로 센다. 성공한 실행을 일부러 다시 돌린 경우는 과대 계상된다.
  const firstRunList = pulls
    .filter((pull) => within(pull.created_at, since, until))
    .map((pull) => {
      const opened = Date.parse(pull.created_at);
      const key = runKey(pull.headRepo, pull.headBranch);
      return ciRuns
        .filter(
          (run) =>
            run.event === 'pull_request' &&
            FINISHED.has(run.conclusion) &&
            runKey(run.head_repository?.full_name, run.head_branch) === key &&
            Date.parse(run.created_at) >= opened,
        )
        .sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at))[0];
    })
    .filter(Boolean);
  const firstRunFailed = (run) => run.conclusion !== 'success' || run.run_attempt > 1;

  // 취소되거나 건너뛴 실행(draft PR, 새 push 로 밀려난 실행)은 판정이 없으므로 분모에 넣지 않는다.
  const verify = verifyRuns.filter((run) => within(run.created_at, since, until) && FINISHED.has(run.conclusion));
  const verifyFinished = verify.filter((run) => run.conclusion !== 'timed_out');
  const nightly = nightlyRuns.filter((run) => within(run.created_at, since, until) && FINISHED.has(run.conclusion));

  return {
    mergedPulls: merged.length,
    leadTimeHoursMedian: median(merged.map((pull) => (Date.parse(pull.merged_at) - Date.parse(pull.created_at)) / HOUR)),
    changesRequested: merged.reduce((sum, pull) => sum + pull.changesRequested, 0),
    leakStage: merged.filter((pull) => hasLabel(pull, 'leak:stage')).map((pull) => pull.number),
    leakProd: merged.filter((pull) => hasLabel(pull, 'leak:prod')).map((pull) => pull.number),
    ciFirstRuns: firstRunList.length,
    ciFirstRunFailures: firstRunList.filter(firstRunFailed).length,
    verifyRuns: verify.length,
    verifyFailures: verify.filter((run) => run.conclusion === 'failure').length,
    verifyTimedOut: verify.filter((run) => run.conclusion === 'timed_out').length,
    verifyMinutesMedian: median(
      verifyFinished.map((run) => (Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 60_000),
    ),
    nightlyRuns: nightly.length,
    nightlyFailures: nightly.filter((run) => run.conclusion !== 'success').length,
  };
};

const day = (time) => new Date(time).toISOString().slice(0, 10);
const number = (value, unit) => (value === null ? '-' : `${value.toFixed(1)}${unit}`);
const ratio = (part, whole) => (whole === 0 ? '-' : `${part}/${whole} (${Math.round((part / whole) * 100)}%)`);
const pullList = (numbers) => (numbers.length === 0 ? '0' : `${numbers.length} (${numbers.map((n) => `#${n}`).join(', ')})`);

/** 이슈 댓글로 쌓는 한 주 요약. 건수가 적으므로 비율 옆에 항상 분자와 분모를 같이 적는다. */
export const toMarkdown = (summary, { since, until }) =>
  [
    `### ${day(since)} ~ ${day(until - 1)}`,
    '',
    '| 단계 | 지표 | 값 |',
    '| --- | --- | --- |',
    `| Local gates | 이 기간에 열린 PR 의 CI 첫 실행이 실패한 비율 | ${ratio(summary.ciFirstRunFailures, summary.ciFirstRuns)} |`,
    `| PR | 게이트를 통과했는데 배포 후에 걸린 건 (\`leak:stage\`) | ${pullList(summary.leakStage)} |`,
    `| Deploy | 운영까지 샌 건 (\`leak:prod\`) | ${pullList(summary.leakProd)} |`,
    `| Advisory | verify 실패 | ${ratio(summary.verifyFailures, summary.verifyRuns)} |`,
    `| Advisory | verify 가 시간 제한에 끊긴 횟수 | ${ratio(summary.verifyTimedOut, summary.verifyRuns)} |`,
    `| Advisory | verify 소요 시간 (중앙값) | ${number(summary.verifyMinutesMedian, '분')} |`,
    `| Nightly | 실패한 밤 | ${ratio(summary.nightlyFailures, summary.nightlyRuns)} |`,
    `| Overall | 머지된 PR | ${summary.mergedPulls} |`,
    `| Overall | PR 열림 → 머지 (중앙값) | ${number(summary.leadTimeHoursMedian, '시간')} |`,
    `| Overall | 리뷰어의 수정 요청 | ${summary.changesRequested} |`,
    '',
    '이번 주에 가장 많이 반복된 문제 하나를 고른다. 근거가 한두 건이면 고치지 않고 한 주 더 쌓는다. (docs/operating.md)',
    '',
  ].join('\n');
