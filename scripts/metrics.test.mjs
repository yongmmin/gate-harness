// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { summarizeWeek, toMarkdown } from './metrics.mjs';

const since = Date.parse('2030-01-07T00:00:00Z');
const until = Date.parse('2030-01-14T00:00:00Z');
const empty = { since, until, pulls: [], ciRuns: [], verifyRuns: [], nightlyRuns: [] };
const pull = (number, created, merged, labels = [], changesRequested = 0, head = {}) => ({
  headRepo: 'me/app',
  headBranch: `branch-${number}`,
  ...head,
  number,
  created_at: created,
  merged_at: merged,
  labels: labels.map((name) => ({ name })),
  changesRequested,
});
const ci = (branch, created, conclusion, extra = {}) => ({ head_repository: { full_name: 'me/app' }, head_branch: branch, event: 'pull_request', run_attempt: 1, created_at: created, conclusion, ...extra });

describe('summarizeWeek', () => {
  it('returns zeros and nulls for a week with no activity', () => {
    expect(summarizeWeek(empty)).toEqual({
      mergedPulls: 0,
      leadTimeHoursMedian: null,
      changesRequested: 0,
      leakStage: [],
      leakProd: [],
      mergedByRisk: { low: 0, medium: 0, high: 0 },
      ciFirstRuns: 0,
      ciFirstRunFailures: 0,
      verifyRuns: 0,
      verifyFailures: 0,
      verifyTimedOut: 0,
      verifyMinutesMedian: null,
      nightlyRuns: 0,
      nightlyFailures: 0,
    });
  });

  it('counts only pulls merged inside the window, with the lower bound included and the upper excluded', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [
        pull(1, '2030-01-06T00:00:00Z', '2030-01-07T00:00:00Z', ['leak:stage'], 2),
        pull(2, '2030-01-08T00:00:00Z', '2030-01-08T04:00:00Z', ['leak:prod', 'bug'], 1),
        pull(3, '2030-01-09T00:00:00Z', '2030-01-09T10:00:00Z'),
        pull(4, '2030-01-01T00:00:00Z', '2030-01-06T23:59:59Z', ['leak:stage'], 5),
        pull(5, '2030-01-13T00:00:00Z', '2030-01-14T00:00:00Z', ['leak:prod'], 5),
        pull(6, '2030-01-08T00:00:00Z', null, ['leak:stage'], 5),
      ],
    });
    expect(summary.mergedPulls).toBe(3);
    expect(summary.leadTimeHoursMedian).toBe(10);
    expect(summary.changesRequested).toBe(3);
    expect(summary.leakStage).toEqual([1]);
    expect(summary.leakProd).toEqual([2]);
  });

  it('counts merged pulls in the window by risk label, leaving out pulls with none', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [
        pull(1, '2030-01-08T00:00:00Z', '2030-01-08T01:00:00Z', ['risk:low']),
        pull(2, '2030-01-08T00:00:00Z', '2030-01-08T01:00:00Z', ['risk:low', 'leak:stage']),
        pull(3, '2030-01-08T00:00:00Z', '2030-01-08T01:00:00Z', ['risk:high']),
        pull(4, '2030-01-08T00:00:00Z', '2030-01-08T01:00:00Z'),
        pull(5, '2030-01-08T00:00:00Z', null, ['risk:medium']),
        pull(6, '2030-01-01T00:00:00Z', '2030-01-06T00:00:00Z', ['risk:medium']),
      ],
    });
    expect(summary.mergedByRisk).toEqual({ low: 2, medium: 0, high: 1 });
  });

  it('takes the median of an even count as the mean of the middle two', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [pull(1, '2030-01-08T00:00:00Z', '2030-01-08T02:00:00Z'), pull(2, '2030-01-08T00:00:00Z', '2030-01-08T10:00:00Z'), pull(3, '2030-01-08T00:00:00Z', '2030-01-08T04:00:00Z'), pull(4, '2030-01-08T00:00:00Z', '2030-01-09T00:00:00Z')],
    });
    expect(summary.leadTimeHoursMedian).toBe(7);
  });

  const opened = (number, created = '2030-01-08T00:00:00Z', head = {}) => pull(number, created, null, [], 0, head);

  it('looks at the earliest finished PR run after each pull opened in the window', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [opened(1), opened(2), opened(3), opened(4)],
      ciRuns: [
        ci('branch-1', '2030-01-08T02:00:00Z', 'success'),
        ci('branch-1', '2030-01-08T01:00:00Z', 'failure'),
        ci('branch-2', '2030-01-08T01:00:00Z', 'success'),
        ci('branch-2', '2030-01-08T03:00:00Z', 'failure'),
        ci('branch-3', '2030-01-08T01:00:00Z', 'timed_out'),
        ci('branch-4', '2030-01-08T01:00:00Z', null),
        ci('main', '2030-01-08T00:00:00Z', 'failure', { event: 'push' }),
        ci('branch-9', '2030-01-08T00:00:00Z', 'failure'),
      ],
    });
    expect(summary.ciFirstRuns).toBe(3);
    expect(summary.ciFirstRunFailures).toBe(2);
  });

  it('ignores pulls opened outside the window, at either bound', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [opened(1, '2030-01-06T23:59:59Z'), opened(2, '2030-01-07T00:00:00Z'), opened(3, '2030-01-14T00:00:00Z')],
      ciRuns: [
        ci('branch-1', '2030-01-08T00:00:00Z', 'failure'),
        ci('branch-2', '2030-01-08T00:00:00Z', 'failure'),
        ci('branch-3', '2030-01-14T01:00:00Z', 'failure'),
      ],
    });
    expect([summary.ciFirstRuns, summary.ciFirstRunFailures]).toEqual([1, 1]);
  });

  it('skips cancelled and skipped runs and takes the next finished one', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [opened(1), opened(2)],
      ciRuns: [
        ci('branch-1', '2030-01-08T01:00:00Z', 'cancelled'),
        ci('branch-1', '2030-01-08T02:00:00Z', 'failure'),
        ci('branch-2', '2030-01-08T01:00:00Z', 'skipped'),
        ci('branch-2', '2030-01-08T02:00:00Z', 'success'),
      ],
    });
    expect([summary.ciFirstRuns, summary.ciFirstRunFailures]).toEqual([2, 1]);
  });

  it('counts a re-run first run as a failed first attempt', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [opened(1)],
      ciRuns: [ci('branch-1', '2030-01-08T01:00:00Z', 'success', { run_attempt: 2 }), ci('branch-1', '2030-01-08T02:00:00Z', 'success')],
    });
    expect([summary.ciFirstRuns, summary.ciFirstRunFailures]).toEqual([1, 1]);
  });

  it('keeps forks with the same branch name apart and ignores runs from before the pull opened', () => {
    const summary = summarizeWeek({
      ...empty,
      pulls: [
        opened(1, '2030-01-08T00:00:00Z', { headRepo: 'alice/app', headBranch: 'patch-1' }),
        opened(2, '2030-01-08T00:00:00Z', { headRepo: 'bob/app', headBranch: 'patch-1' }),
        opened(3, '2030-01-09T00:00:00Z', { headRepo: null, headBranch: 'reused' }),
      ],
      ciRuns: [
        ci('patch-1', '2030-01-08T01:00:00Z', 'success', { head_repository: { full_name: 'alice/app' } }),
        ci('patch-1', '2030-01-08T02:00:00Z', 'failure', { head_repository: { full_name: 'bob/app' } }),
        ci('reused', '2030-01-08T12:00:00Z', 'failure', { head_repository: null }),
        ci('reused', '2030-01-09T00:00:00Z', 'success', { head_repository: null }),
      ],
    });
    expect([summary.ciFirstRuns, summary.ciFirstRunFailures]).toEqual([3, 1]);
  });

  it('separates verify failures from timeouts and times only finished runs', () => {
    const run = (conclusion, minutes, created = '2030-01-08T00:00:00Z') => ({ conclusion, created_at: created, run_started_at: '2030-01-08T00:00:00Z', updated_at: new Date(Date.parse('2030-01-08T00:00:00Z') + minutes * 60_000).toISOString() });
    const summary = summarizeWeek({
      ...empty,
      verifyRuns: [run('success', 4), run('failure', 8), run('timed_out', 15), run('cancelled', 1), run('skipped', 1), run(null, 99), run('failure', 50, '2030-01-01T00:00:00Z')],
    });
    expect(summary.verifyRuns).toBe(3);
    expect(summary.verifyFailures).toBe(1);
    expect(summary.verifyTimedOut).toBe(1);
    expect(summary.verifyMinutesMedian).toBe(6);
  });

  it('counts failed nights among finished nightly runs in the window', () => {
    const summary = summarizeWeek({
      ...empty,
      nightlyRuns: [
        { conclusion: 'success', created_at: '2030-01-08T18:00:00Z' },
        { conclusion: 'failure', created_at: '2030-01-09T18:00:00Z' },
        { conclusion: null, created_at: '2030-01-10T18:00:00Z' },
        { conclusion: 'cancelled', created_at: '2030-01-11T18:00:00Z' },
        { conclusion: 'timed_out', created_at: '2030-01-12T18:00:00Z' },
        { conclusion: 'failure', created_at: '2030-01-14T18:00:00Z' },
      ],
    });
    expect(summary.nightlyRuns).toBe(3);
    expect(summary.nightlyFailures).toBe(2);
  });
});

describe('toMarkdown', () => {
  it('writes ratios with numerator and denominator, and a dash when there is nothing to divide', () => {
    const quiet = toMarkdown(summarizeWeek(empty), { since, until });
    expect(quiet).toContain('### 2030-01-07 ~ 2030-01-13');
    expect(quiet).toContain('| Local gates | PRs opened in this window whose first CI run failed | - |');
    expect(quiet).toContain('| PR | Passed the gates, caught after deploy (`leak:stage`) | 0 |');
    expect(quiet).toContain('| Advisory | verify duration (median) | - |');
    expect(quiet).toContain('| Overall | PR opened → merged (median) | - |');

    const busy = toMarkdown(
      { ...summarizeWeek(empty), ciFirstRuns: 3, ciFirstRunFailures: 1, leakStage: [12, 15], leakProd: [9], verifyRuns: 4, verifyFailures: 1, verifyTimedOut: 2, verifyMinutesMedian: 6.25, nightlyRuns: 7, nightlyFailures: 0, mergedPulls: 5, leadTimeHoursMedian: 7, changesRequested: 3 },
      { since, until },
    );
    expect(busy).toContain('| Local gates | PRs opened in this window whose first CI run failed | 1/3 (33%) |');
    expect(busy).toContain('| 2 (#12, #15) |');
    expect(busy).toContain('| Deploy | Leaked to production (`leak:prod`) | 1 (#9) |');
    expect(busy).toContain('| Advisory | verify failures | 1/4 (25%) |');
    expect(busy).toContain('| Advisory | verify runs that hit the timeout | 2/4 (50%) |');
    expect(busy).toContain('| Advisory | verify duration (median) | 6.3 min |');
    expect(busy).toContain('| Nightly | Failed nights | 0/7 (0%) |');
    expect(busy).toContain('| Overall | Merged PRs | 5 |');
    expect(quiet).toContain('| Overall | Merged PRs by risk label (low / medium / high) | 0 / 0 / 0 |');
    expect(busy).toContain('| Overall | PR opened → merged (median) | 7.0 h |');
    expect(busy).toContain('| Overall | Changes requested by reviewers | 3 |');
  });
});
