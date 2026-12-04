#!/usr/bin/env node
// 지난 N일(UTC 자정 기준)의 GitHub 기록을 읽어 주간 측정을 출력한다. --post 를 주면 "Weekly metrics" 이슈에 댓글로 쌓는다.
// 사용: GITHUB_REPOSITORY=owner/repo node scripts/weeklyMetrics.mjs [--days 7] [--post]
// gh CLI 와 토큰(GH_TOKEN)이 필요하다. API 오류는 삼키지 않고 실패한다: 빈 표가 "문제 없음"으로 읽히면 안 된다.
import { execFileSync } from 'node:child_process';
import process from 'node:process';

import { summarizeWeek, toMarkdown } from './metrics.mjs';

const ISSUE_TITLE = 'Weekly metrics';
const DAY = 86_400_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 50;
// GitHub 은 created 로 거른 워크플로 실행 목록을 1,000건까지만 돌려준다. 그 이상이면 조용히 잘리므로 실패시킨다.
const RUN_SEARCH_LIMIT = 1000;

const repo = process.env.GITHUB_REPOSITORY;
if (!repo) {
  console.error('GITHUB_REPOSITORY=owner/repo 가 필요함');
  process.exit(2);
}
const args = process.argv.slice(2);
const daysFlag = args.indexOf('--days');
const days = daysFlag === -1 ? 7 : Number(args[daysFlag + 1]);
if (!(days > 0)) {
  console.error('--days 는 양수여야 함');
  process.exit(2);
}

const gh = (path, extra = []) =>
  JSON.parse(
    execFileSync('gh', ['api', path, ...extra], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );

/** 페이지를 끝까지 읽는다. keepGoing 이 false 를 돌려주면 그 페이지에서 멈춘다. */
const pages = (path, { pick = (body) => body, keepGoing = () => true } = {}) => {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = pick(gh(`${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE_SIZE}&page=${page}`));
    items.push(...batch);
    if (batch.length < PAGE_SIZE || !keepGoing(batch)) return items;
  }
  throw new Error(`${path}: ${MAX_PAGES * PAGE_SIZE}건을 넘어 끝까지 읽지 못함`);
};

// 창을 UTC 자정에 맞춘다. 스케줄이 늦게 돌아도 주 사이에 겹치거나 비는 구간이 생기지 않는다.
const until = Math.floor(Date.now() / DAY) * DAY;
const since = until - days * DAY;
const created = encodeURIComponent(`>=${new Date(since).toISOString().slice(0, 10)}`);

// 워크플로 파일이 아직 없는 레포(404)만 빈 목록으로 본다. 권한 오류 같은 나머지는 그대로 실패시킨다.
const runs = (workflow) => {
  try {
    gh(`repos/${repo}/actions/workflows/${workflow}`);
  } catch (error) {
    if (/HTTP 404/.test(String(error.stderr))) return [];
    throw error;
  }
  const found = pages(`repos/${repo}/actions/workflows/${workflow}/runs?created=${created}`, {
    pick: (body) => body.workflow_runs,
  });
  if (found.length >= RUN_SEARCH_LIMIT) {
    throw new Error(`${workflow}: 실행이 ${RUN_SEARCH_LIMIT}건 이상이라 전부 읽지 못함. --days 를 줄인다`);
  }
  return found;
};

// 최근에 바뀐 순서로 읽다가 창보다 오래된 페이지에서 멈춘다. 이 기간에 열렸거나 머지된 PR 은 모두 그 안에 있다.
const touched = pages(`repos/${repo}/pulls?state=all&sort=updated&direction=desc`, {
  keepGoing: (batch) => Date.parse(batch.at(-1).updated_at) >= since,
});
const pulls = touched
  .filter((pull) => Date.parse(pull.updated_at) >= since)
  .map((pull) => ({
    number: pull.number,
    created_at: pull.created_at,
    merged_at: pull.merged_at,
    labels: pull.labels,
    headRepo: pull.head.repo?.full_name ?? null,
    headBranch: pull.head.ref,
    changesRequested:
      pull.merged_at && Date.parse(pull.merged_at) >= since
        ? pages(`repos/${repo}/pulls/${pull.number}/reviews`).filter((review) => review.state === 'CHANGES_REQUESTED').length
        : 0,
  }));

const summary = summarizeWeek({
  since,
  until,
  pulls,
  ciRuns: runs('ci.yml'),
  verifyRuns: runs('verify.yml'),
  nightlyRuns: runs('nightly.yml'),
});
const markdown = toMarkdown(summary, { since, until });
console.log(markdown);

if (args.includes('--post')) {
  const issue =
    pages(`repos/${repo}/issues?state=open`).find(
      (candidate) => candidate.title === ISSUE_TITLE && !candidate.pull_request,
    ) ??
    gh(`repos/${repo}/issues`, [
      '-f',
      `title=${ISSUE_TITLE}`,
      '-f',
      'body=매주 한 번 측정 결과가 댓글로 쌓인다. 읽는 법과 다음 행동은 docs/operating.md 참조.',
    ]);
  gh(`repos/${repo}/issues/${issue.number}/comments`, ['-f', `body=${markdown}`]);
  console.log(`posted to #${issue.number}`);
}
