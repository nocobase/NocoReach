import { formatDate } from '#lib/format';
import { afterEach, expect, it } from 'vitest';
import { setDictionary } from '../../client/i18n';
import { eventText } from '../../client/pages/playbook-model';
import { effectChip } from '../../client/pages/task-list-model';
import {
  effectLine,
  effectSummary,
  lackingText,
} from '../../client/pages/effect-model';
import type { EffectResult } from '../../client/pages/effect-model';
import english from '../../shared/i18n/en.json';
import {
  ACTIVITY_EVENTS,
  QUIET_EVENTS,
  lastActivityAt,
  latestActivityFirst,
  shownInActivity,
} from '../../shared/task-activity';

// A task's latest activity (2026-11-02 user decision): the time of the last line the task page's Activity shows, which
// the board's cards, the Tasks list and every column's order read.

afterEach(() => setDictionary(null));

// Every day of both windows covered, as a judged result's are.
const effect = (extra: Partial<EffectResult>) => {
  const day = extra.day ?? 7,
    days = { baselineDays: day, afterDays: day };
  return {
    day,
    conclusion: 'insufficient',
    primary: null,
    change: null,
    computedAt: '2026-11-01T09:10:01.077Z',
    notes: [],
    coverage: { gsc: days, ga4: days },
    ...extra,
  } as unknown as EffectResult;
};

const snoozeDate = '2026-09-15';
const visible = [
  ['startTask', 'You', 'started the task, playbook: Atlas'],
  ['retitle', 'System', 'Title updated to match the playbook: Atlas'],
  ['selectPlaybook', 'You', 'changed the playbook to "Atlas"'],
  ['restartWithPlaybook', 'You', 'changed the playbook: Alpha → Beta'],
  [
    'snoozeTask',
    'You',
    `snoozed the task until ${formatDate(snoozeDate, { locale: 'en-US' })}: Check`,
  ],
  [
    'snoozeChanged',
    'You',
    `changed the snooze date to ${formatDate(snoozeDate, { locale: 'en-US' })}: Check`,
  ],
  ['unsnoozeTask', 'You', 'unsnoozed the task'],
  ['snoozeEnded', 'You', 'acted on the task, which ended the snooze'],
  ['snoozeDue', 'System', 'the snooze ended; the task is back where it was'],
  [
    'handoff',
    'System',
    'Handed over from the task "Atlas"; the document it delivered is this task\'s brief',
  ],
  ['runSucceeded', 'Agent', 'finished and delivered a new version'],
  ['approveStage', 'You', 'approved "Step", handed to "Atlas" to continue'],
  ['requestStageChanges', 'You', 'requested changes: Check'],
  ['changePrimary', 'You', 'Changed the primary language to English'],
  ['editStageOutput', 'You', 'edited the content directly'],
  ['recordManual', 'You', 'finished "Step" themselves and recorded it'],
  ['retryStage', 'You', 'retried "Step"'],
  ['cancelRun', 'You', 'stopped "Step"'],
  ['confirmPublish', 'You', "confirmed it's published"],
  ['comment', 'You', 'Check'],
  ['linkContent', 'You', 'linked a page'],
  ['cancelTask', 'You', 'closed the task and stopped the run: Atlas'],
  ['archiveTask', 'System', 'closed the task (Atlas)'],
  ['unarchiveTask', 'You', 'reopened the task'],
  ['reopenReview', 'You', 'reopened the task'],
  ['prClosed', 'Agent', 'closed Atlas; the branch is kept'],
  ['merged', 'Agent', 'merged Atlas'],
  ['revertRelease', 'You', 'reverted Atlas'],
  [
    'revertOpened',
    'Agent',
    'opened revert Atlas; it takes effect once merged on GitHub',
  ],
  ['simulatedRelease', 'System', 'Simulated publication complete'],
  ['live', 'System', 'saw the change live and started tracking impact (Atlas)'],
  ['notSeen', 'System', "the change wasn't seen live within 24 hours"],
  ['effect', 'System', 'recorded the day 7 result: —'],
  ['retryMerge', 'You', 'merge again'],
  ['markMerged', 'You', 'merged it on GitHub themselves'],
  ['confirmLive', 'You', "confirmed it's live"],
  ['waitLonger', 'You', 'wait another 24 hours'],
  ['linkPage', 'You', 'linked the page "Atlas"'],
  ['setAgent', 'You', 'Changed the local agent to “Atlas”'],
  ['setOwner', 'You', 'changed the owner to Atlas'],
  ['setCollaborators', 'You', 'set the collaborators to Atlas'],
  ['moveWork', 'You', 'moved the task on the board'],
  ['linkArticle', 'You', 'Chose the article'],
  ['editArticleDraft', 'You', 'Edited the article draft'],
  [
    'restoreArticleVersion',
    'You',
    'Restored an earlier version of the article draft',
  ],
  [
    'updateTranslations',
    'You',
    'asked the Agent to translate the current draft',
  ],
  ['retryPublish', 'You', 'Retried publishing'],
  ['rebaseArticle', 'You', 'Reviewed again on the latest version'],
  ['articlePublished', 'System', 'Published to the target'],
  ['articleConflict', 'System', 'Publishing hit a conflict'],
  ['articlePublishFailed', 'System', 'Publishing failed'],
  ['articleExported', 'System', 'Exported to the website repository'],
  ['articleExportLate', 'System', 'Export overdue'],
  ['articleDrift', 'System', 'Article changed after publishing'],
  ['articleDrafted', 'System', 'pushed to Atlas as a draft'],
  [
    'articleCmsLive',
    'System',
    'saw the article published in Atlas and started tracking results',
  ],
  ['articleCmsPublished', 'System', 'saw the article published in Atlas'],
  ['articleDraftMissing', 'System', 'could not find the draft in Atlas'],
  ['repushDraft', 'You', 'pushed the draft to Atlas again'],
];
const quiet = [
  ['runQueued', 'Agent', 'started Atlas'],
  ['runFailed', 'System', "the run didn't complete (Atlas); it can be retried"],
  ['flowWaiting', 'System', "the next step couldn't start: Atlas"],
];

it('covers the complete visible and quiet event lists separately', () => {
  expect(visible.map(([action]) => action).sort()).toEqual(
    [...ACTIVITY_EVENTS].sort(),
  );
  expect(quiet.map(([action]) => action).sort()).toEqual(
    [...QUIET_EVENTS].sort(),
  );
});

it.each([...visible, ...quiet])('words the %s event', (action, who, text) => {
  setDictionary(english);
  const notes: Record<string, string> = {
    snoozeTask: snoozeDate,
    snoozeChanged: snoozeDate,
    effect: '7',
    changePrimary: 'en',
  };
  const event = {
    action,
    note: notes[action] ?? 'Atlas',
    comment: 'Check',
    from: { name: 'Alpha' },
    to: { name: 'Beta' },
  };
  expect(eventText(event, () => 'Step', 'Agent')).toEqual({ who, text });
});

it.each(visible)('shows %s in Activity', (action) => {
  expect(shownInActivity({ action })).toBe(true);
});

it.each(quiet)('keeps %s out of Activity and its timestamp', (action) => {
  const start = { action: 'startTask', at: '2026-09-01T00:00:00.000Z' };
  const event = { action, at: '2026-09-02T00:00:00.000Z' };
  expect(shownInActivity(event)).toBe(false);
  expect(
    lastActivityAt({ evidence: { work: { history: [start, event] } } }),
  ).toBe(start.at);
});

it('the effect reading is a line in Activity, in the words of the status chip', () => {
  setDictionary(english);
  const day7 = effect({});
  const day28 = effect({
    day: 28,
    conclusion: 'up',
    primary: 'clicks',
    change: 0.26,
    gsc: {
      clicks: [100, 126],
      impressions: [900, 950],
      ctr: [0, 0],
      position: [9, 8],
    },
  });
  const line = (note: string) =>
    eventText(
      { at: day7.computedAt, action: 'effect', note },
      () => '',
      'Agent',
      null,
      [day7, day28],
    );
  expect(line('7')).toEqual({
    who: 'System',
    text: 'recorded the day 7 result: not enough data',
  });
  expect(line('28')?.text).toBe(
    'recorded the day 28 result: Search clicks ↑ 26%',
  );
  expect(effectChip(day7).text).toBe('Day 7: not enough data');
  expect(effectChip(day28)).toEqual({
    text: 'Day 28: Search clicks ↑ 26%',
    tone: 'green',
  });
  expect(
    effectSummary(
      effect({
        conclusion: 'flat',
        primary: 'views',
        change: 0,
        ga4: { views: [100, 100], conversions: [0, 0] },
      }),
    ),
  ).toBe('no clear change');
  expect(
    effectChip(
      effect({
        conclusion: 'down',
        primary: 'views',
        change: -0.104,
        ga4: { views: [125, 112], conversions: [0, 0] },
      }),
    ),
  ).toEqual({ text: 'Day 7: Views ↓ 10%', tone: 'red' });
  // Judged by search impressions (2026-11-02) and named in full, as on every page; from nothing before, the count it rose to.
  const t33 = effect({
    conclusion: 'down',
    primary: 'impressions',
    change: -0.289,
    gsc: {
      clicks: [2, 1],
      impressions: [6071, 4318],
      ctr: [0, 0],
      position: [22.9, 23.7],
    },
  });
  expect(effectChip(t33)).toEqual({
    text: 'Day 7: Search impressions ↓ 29%',
    tone: 'red',
  });
  expect(
    effectSummary(
      effect({
        conclusion: 'up',
        primary: 'impressions',
        change: null,
        gsc: {
          clicks: [0, 3],
          impressions: [0, 240],
          ctr: [0, 0],
          position: [0, 0],
        },
      }),
    ),
  ).toBe('Search impressions ↑ 240');
  setDictionary(null);
  expect(
    eventText({ action: 'effect', note: '7' }, () => '', 'Agent', null, [t33])
      ?.text,
  ).toBe('记录了第 7 天结果：搜索曝光 ↓ 29%');
  expect(line('7')?.text).toBe('记录了第 7 天结果：数据不足');
  expect(effectChip(day28).text).toBe('第 28 天：搜索点击 ↑ 26%');
});

it('a result is written the same on the task page as in Results: full metric names, "↑ 208%", every total', () => {
  const t34 = effect({
    conclusion: 'up',
    primary: 'impressions',
    change: 2.082,
    gsc: {
      clicks: [2, 1],
      impressions: [170, 524],
      ctr: [0, 0],
      position: [22.9, 23.7],
    },
  });
  setDictionary(english);
  expect(effectLine(t34)).toBe(
    'Day 7: Up · Search impressions 170 → 524 · ↑ 208%',
  );
  expect(lackingText({ day: 7, clicks: 19, impressions: 35, views: 6 })).toBe(
    'Search clicks 19, Search impressions 35, Views 6 in the 7 days before and after going live, too few to judge',
  );
  setDictionary(null);
  expect(effectLine(t34)).toBe('第 7 天：上升 · 搜索曝光 170 → 524 · ↑ 208%');
  expect(lackingText({ day: 7, clicks: 19, impressions: 35, views: 6 })).toBe(
    '上线前后 7 天搜索点击 19、搜索曝光 35、浏览量 6，太少判断不了',
  );
  expect(lackingText({ day: 7, missingDays: true })).toBe(
    '缺的天数太多，不做判断',
  );
});

it('the latest activity is the last line Activity shows, not the last write', () => {
  // T-33 on Studio: the day-7 reading at 17:10 (UTC+8) is its last line.
  const t33 = {
    id: 33,
    createdAt: '2026-10-21T09:39:13.887Z',
    updatedAt: '2026-11-01T09:10:00.789Z',
    evidence: {
      work: {
        history: [
          { at: '2026-10-22T10:51:11.572Z', action: 'approveStage' },
          { at: '2026-10-22T11:01:36.800Z', action: 'live' },
          { at: '2026-11-01T09:09:59.451Z', action: 'effect' },
        ],
      },
    },
  };
  expect(lastActivityAt(t33)).toBe('2026-11-01T09:09:59.451Z');
  // Run bookkeeping and writes Activity has no line for do not count, however late; the order of entries does not
  // matter, nor does how the time is written.
  const quiet = {
    id: 2,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-11-02T00:00:00Z',
    evidence: {
      work: {
        history: [
          { at: '2026-10-29T22:44:47.656+08:00', action: 'setAgent' },
          { at: '2026-10-27T15:50:04.544Z', action: 'startTask' },
          { at: '2026-11-02T00:00:00Z', action: 'runQueued' },
          { at: '2026-11-02T00:00:00Z', action: 'runStarted' },
          { at: '2026-11-02T00:00:00Z', action: 'runFailed' },
          { at: '2026-11-02T00:00:00Z', action: 'flowWaiting' },
          { at: '2026-11-02T00:00:00Z', action: 'recoverResult' },
        ],
      },
    },
  };
  expect(lastActivityAt(quiet)).toBe('2026-10-29T14:44:47.656Z');
  expect(shownInActivity({ action: 'runStarted' })).toBe(false);
  // A person stopping a step is a line (2026-11-11), as is a change of playbook.
  expect(shownInActivity({ action: 'cancelRun' })).toBe(true);
  expect(shownInActivity({ action: 'restartWithPlaybook' })).toBe(true);
  // Nothing in Activity yet: when the task was created, else its stored update time.
  expect(
    lastActivityAt({
      id: 3,
      createdAt: '2026-10-30T08:00:00+08:00',
      updatedAt: '2026-11-02T00:00:00Z',
      evidence: { work: { history: [] } },
    }),
  ).toBe('2026-10-30T00:00:00.000Z');
  expect(lastActivityAt({ updatedAt: '2026-11-02T00:00:00Z' })).toBe(
    '2026-11-02T00:00:00.000Z',
  );
  expect(lastActivityAt({ updatedAt: 'not a time' })).toBeUndefined();
});

it('the board runs newest activity first, as Studio’s Done column should', () => {
  const task = (no: number, history: { at: string; action: string }[]) => ({
    id: 1000 + no,
    no,
    // Every one was written by something later, which no longer moves it.
    updatedAt: '2026-11-02T08:00:00Z',
    evidence: { work: { history } },
  });
  const done = [
    task(46, [{ at: '2026-10-27T07:17:57.231Z', action: 'approveStage' }]),
    task(33, [
      { at: '2026-10-22T11:01:36.800Z', action: 'live' },
      { at: '2026-11-01T09:09:59.451Z', action: 'effect' },
    ]),
    task(49, [
      { at: '2026-10-29T14:44:50.819Z', action: 'approveStage' },
      { at: '2026-10-29T14:45:00.000Z', action: 'runQueued' },
    ]),
    task(52, [
      { at: '2026-11-02T06:35:58.968Z', action: 'live' },
      { at: '2026-11-02T06:35:58.968Z', action: 'confirmLive' },
    ]),
    task(34, [
      { at: '2026-10-22T10:03:36.435Z', action: 'live' },
      { at: '2026-11-01T09:10:01.077Z', action: 'effect' },
    ]),
    { id: 1, no: 1, evidence: { work: { history: [] } } },
  ];
  expect(latestActivityFirst(done).map((t) => t.no)).toEqual([
    52, 34, 33, 49, 46, 1,
  ]);
  // The same time: the newer task first.
  const same = [task(5, []), task(6, [])].map((t) => ({
    ...t,
    createdAt: '2026-11-01T00:00:00Z',
  }));
  expect(latestActivityFirst(same).map((t) => t.no)).toEqual([6, 5]);
});
