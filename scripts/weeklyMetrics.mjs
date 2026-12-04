#!/usr/bin/env node
// Reads the last N days (aligned to UTC midnight) of GitHub records and prints the weekly metrics. With --post, it appends them as a comment on the "Weekly metrics" issue.
// Usage: GITHUB_REPOSITORY=owner/repo node scripts/weeklyMetrics.mjs [--days 7] [--post]
// Needs the gh CLI and a token (GH_TOKEN). API errors are not swallowed, it fails: an empty table must not read as "no problems".
import { execFileSync } from 'node:child_process';
import process from 'node:process';

import { summarizeWeek, toMarkdown } from './metrics.mjs';

const ISSUE_TITLE = 'Weekly metrics';
const DAY = 86_400_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 50;
// GitHub returns at most 1,000 workflow runs for a created filter. Beyond that the list is cut silently, so fail instead.
const RUN_SEARCH_LIMIT = 1000;

const repo = process.env.GITHUB_REPOSITORY;
if (!repo) {
  console.error('GITHUB_REPOSITORY=owner/repo is required');
  process.exit(2);
}
const args = process.argv.slice(2);
const daysFlag = args.indexOf('--days');
const days = daysFlag === -1 ? 7 : Number(args[daysFlag + 1]);
if (!(days > 0)) {
  console.error('--days must be a positive number');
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

/** Reads every page. Stops at the page where keepGoing returns false. */
const pages = (path, { pick = (body) => body, keepGoing = () => true } = {}) => {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = pick(gh(`${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE_SIZE}&page=${page}`));
    items.push(...batch);
    if (batch.length < PAGE_SIZE || !keepGoing(batch)) return items;
  }
  throw new Error(`${path}: more than ${MAX_PAGES * PAGE_SIZE} items, could not read to the end`);
};

// Align the window to UTC midnight, so a late schedule run leaves no overlap or gap between weeks.
const until = Math.floor(Date.now() / DAY) * DAY;
const since = until - days * DAY;
const created = encodeURIComponent(`>=${new Date(since).toISOString().slice(0, 10)}`);

// Only a repo that does not have the workflow file yet (404) counts as an empty list. Anything else, such as a permission error, fails.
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
    throw new Error(`${workflow}: ${RUN_SEARCH_LIMIT} or more runs, could not read them all. Lower --days`);
  }
  return found;
};

// Read in most-recently-updated order and stop at the first page older than the window. Every PR opened or merged in the window is in there.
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
      'body=Metrics are appended here as a comment once a week. See docs/operating.md for how to read them and what to do next.',
    ]);
  gh(`repos/${repo}/issues/${issue.number}/comments`, ['-f', `body=${markdown}`]);
  console.log(`posted to #${issue.number}`);
}
