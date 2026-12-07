// Pure functions for the weekly metrics. They take records read from GitHub and produce numbers and Markdown.
// They measure how much of what each stage should have caught leaked to the next stage. Test counts and coverage are not measured.

import { GRADES } from './risk.mjs';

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
 * }} input pulls holds both open and closed pull requests.
 */
export const summarizeWeek = ({ since, until, pulls, ciRuns, verifyRuns, nightlyRuns }) => {
  const merged = pulls.filter((pull) => pull.merged_at && within(pull.merged_at, since, until));
  const hasLabel = (pull, name) => pull.labels.some((label) => label.name === name);

  // "Were local gates passed before pushing?": for each PR opened in the window, take the first CI run that ran to completion after it opened.
  // - A push to a PR opened before the window is not a first run, so it is not counted.
  // - A run cancelled by concurrency has no result, so it is skipped and the next run is used.
  // - Forks can reuse a branch name, so the key is repository plus branch.
  // - A re-run (run_attempt > 1) leaves no record of its first attempt in the API. A re-run usually means the first attempt
  //   failed, so it counts as a failure. A successful run that was re-run on purpose is overcounted.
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

  // Cancelled or skipped runs (draft PRs, runs superseded by a new push) have no verdict, so they stay out of the denominator.
  const verify = verifyRuns.filter((run) => within(run.created_at, since, until) && FINISHED.has(run.conclusion));
  const verifyFinished = verify.filter((run) => run.conclusion !== 'timed_out');
  const nightly = nightlyRuns.filter((run) => within(run.created_at, since, until) && FINISHED.has(run.conclusion));

  return {
    mergedPulls: merged.length,
    leadTimeHoursMedian: median(merged.map((pull) => (Date.parse(pull.merged_at) - Date.parse(pull.created_at)) / HOUR)),
    changesRequested: merged.reduce((sum, pull) => sum + pull.changesRequested, 0),
    leakStage: merged.filter((pull) => hasLabel(pull, 'leak:stage')).map((pull) => pull.number),
    leakProd: merged.filter((pull) => hasLabel(pull, 'leak:prod')).map((pull) => pull.number),
    // risk.yml labels. A PR merged before risk.yml was added, or from a fork, has none and is counted in none.
    mergedByRisk: Object.fromEntries(GRADES.map((grade) => [grade, merged.filter((pull) => hasLabel(pull, `risk:${grade}`)).length])),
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

/** One week's summary, posted as an issue comment. Counts are small, so every ratio shows its numerator and denominator. */
export const toMarkdown = (summary, { since, until }) =>
  [
    `### ${day(since)} ~ ${day(until - 1)}`,
    '',
    '| Stage | Metric | Value |',
    '| --- | --- | --- |',
    `| Local gates | PRs opened in this window whose first CI run failed | ${ratio(summary.ciFirstRunFailures, summary.ciFirstRuns)} |`,
    `| PR | Passed the gates, caught after deploy (\`leak:stage\`) | ${pullList(summary.leakStage)} |`,
    `| Deploy | Leaked to production (\`leak:prod\`) | ${pullList(summary.leakProd)} |`,
    `| Advisory | verify failures | ${ratio(summary.verifyFailures, summary.verifyRuns)} |`,
    `| Advisory | verify runs that hit the timeout | ${ratio(summary.verifyTimedOut, summary.verifyRuns)} |`,
    `| Advisory | verify duration (median) | ${number(summary.verifyMinutesMedian, ' min')} |`,
    `| Nightly | Failed nights | ${ratio(summary.nightlyFailures, summary.nightlyRuns)} |`,
    `| Overall | Merged PRs | ${summary.mergedPulls} |`,
    `| Overall | Merged PRs by risk label (low / medium / high) | ${summary.mergedByRisk.low} / ${summary.mergedByRisk.medium} / ${summary.mergedByRisk.high} |`,
    `| Overall | PR opened → merged (median) | ${number(summary.leadTimeHoursMedian, ' h')} |`,
    `| Overall | Changes requested by reviewers | ${summary.changesRequested} |`,
    '',
    'Pick the one problem that repeated most this week. If the evidence is only one or two cases, do not fix it yet; collect another week. (docs/operating.md)',
    '',
  ].join('\n');
