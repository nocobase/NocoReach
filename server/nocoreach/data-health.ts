// @ts-nocheck
import { redditSchedule } from './reddit-schedule.js';
// Ported from the classic NocoReach plugin (plugins/connections/server) with its logic unchanged; see docs/PORT-PLAN.md.
import type { ProjectRuns } from './project-runs.js';
import type { YouTubeSource } from './youtube-source.js';
import type { BilibiliSource } from './bilibili-source.js';
import { BILIBILI_MESSAGES } from './bilibili-adapter.js';
import { systemMessageText } from '../../shared/i18n/messages.js';
import { projectId, requireAccess } from './policy.js';
import { nextAt, lastSuccess } from './sync-policy.js';
import { nextScheduled } from './schedule-time.js';
import { SiteContent } from './site-content.js';
import * as __policy from './policy.js';
import { failedAttempt } from './google-authorization.js';
import { authorizationFailureKey } from '../../shared/google-authorization-failures.js';
// Data health (SPEC §11): one view of every connected source's last success, data cutoff, next sync and failure.
const H = 3600000;
// Live presentation metadata only. Keep the legacy Chinese fields for older clients; raw
// parameters remain distinct from trusted system templates and are never translated as text.
function text(field: string, key: string, params = {}) {
  const value = { key, params };
  return { [field]: systemMessageText(key, params), [`${field}Text`]: value };
}
const errorValue = (systemError: unknown) => ({
  systemError: String(systemError),
});
type Attempt = {
  at: string;
  ok: boolean;
  errors?: string[];
  lastSuccessAt?: string | null;
};
type AnalysisSchedule = { enabled: boolean; cron?: string; timezone?: string };
type TrendRun = Attempt & { uncertain?: boolean };
type TrendsState = {
  status?: string;
  terms?: string[];
  lastRun?: TrendRun;
  latest?: { at: string; points?: { date: string }[] };
  keywords?: { id: string; lastRun?: TrendRun; latest?: { at: string } }[];
};
type YouTubeStatus = Awaited<ReturnType<YouTubeSource['status']>>;
type BilibiliStatus = Awaited<ReturnType<BilibiliSource['status']>>;

// State from attempts only; a failure is "failing" once there has been no success for a day.
function assess({
  lastSuccessAt,
  attempt,
  now = Date.now(),
}: {
  lastSuccessAt?: string | null;
  attempt?: Attempt | null;
  now?: number;
}) {
  if (!attempt?.at)
    return {
      state: 'pending',
      ...text('message', 'dataHealth.waitingFirstSync'),
    };
  const errors = attempt.errors || [];
  if (attempt.ok) {
    if (lastSuccessAt && now - Date.parse(lastSuccessAt) > 48 * H)
      return { state: 'warning', ...text('message', 'dataHealth.staleSync') };
    return errors.length
      ? {
          state: 'warning',
          ...text('message', 'dataHealth.partialUpdate', {
            0: errorValue(errors[0]),
          }),
        }
      : { state: 'healthy', message: '' };
  }
  const reason = errors[0] || systemMessageText('errors.unknownReason');
  if (lastSuccessAt && now - Date.parse(lastSuccessAt) < 24 * H)
    return {
      state: 'warning',
      ...text('message', 'dataHealth.retryScheduled', {
        0: errorValue(reason),
      }),
    };
  return {
    state: 'failing',
    ...text('message', 'dataHealth.extendedFailure', { 0: errorValue(reason) }),
  };
}
const googleCodes: Record<string, string> = {
  network_timeout: systemMessageText('errors.networkTimeout'),
  network_unreachable: systemMessageText('errors.networkUnavailable'),
  google_api_error: systemMessageText('google.apiError'),
  resource_changed: systemMessageText('google.resourceChanged'),
  invalid_grant: systemMessageText('google.authorizationExpired'),
};
// A Google row needing attention also says when authorizing again last failed, and why, while the attempt is recorded
// (google-oauth-callback.ts, until one succeeds): without it, the row read as if authorizing again had done nothing.
// The browser writes the time (`dateTime`).
function attemptOf(tried: { at: string; reason: string }) {
  const reason = {
    key:
      authorizationFailureKey(tried.reason) ??
      'google.authorizationCallbackFailedAskAdmin',
  };
  return {
    attempt: systemMessageText('google.authorizationAttemptFailedAt', {
      0: tried.at,
      1: reason,
    }),
    attemptText: {
      key: 'google.authorizationAttemptFailedAt',
      params: { 0: { dateTime: tried.at }, 1: reason },
    },
  };
}
// What a row needing attention asks for (`fix`): retry it, change a setting first (`settings`), check whether the last
// run was billed before retrying (`verify`), or wait for an automatic retry (`wait`). A flagged failure shows the
// source's own words, since "will retry automatically" would not be true.
function needs(h, last, flag, fix) {
  return h.state !== 'healthy' &&
    h.state !== 'pending' &&
    last?.[flag] &&
    last.errors?.[0]
    ? {
        ...h,
        ...text('message', '{0}', { 0: errorValue(last.errors[0]) }),
        fix,
      }
    : h;
}

function running(source: unknown, id: unknown) {
  return (source as { runs?: ProjectRuns } | undefined)?.runs?.has(id) ?? false;
}
// Which sources a project has connected, for the menu (2026-10-04, again 2026-11-02: a data page shows only once its
// source is in; client/components/app-shell/nav-sources.tsx maps the pages to these keys). One check per key, so a
// source's rule changes here alone. A source counts while its page has something to show; cheap reads of its saved
// state, and a source that cannot be read counts as not connected.
// The other pages go back to their prompt to connect after a disconnect, so a disconnect ends them.
const on = (x) => x && x.status !== 'disconnected';
// Collector sources keep showing their saved data after a disconnect, until it is cleared, so they count until then.
const collected = async (source, id) => {
  const s = await source?.status(id);
  return s?.connected || s?.total > 0;
};
// Reads more than one check needs, made once per call.
// The site state's sites, last refresh and page counts (`SiteContent.brief`), without parsing the whole state on each
// poll; a host whose site content has no brief gives its state's, in the same shape.
const siteBrief = async (p, id) =>
  p.siteContent?.brief
    ? p.siteContent.brief(id)
    : SiteContent.briefOf(await p.siteContent?.state(id));
function sharedReads(p, id) {
  let google, chat;
  return {
    // Traffic and Search performance read the one Google sync, which needs both the GA4 property and the Search Console
    // site (sync-service.ts `link`); with one chosen, both pages still ask to finish connecting.
    google: () =>
      (google ??= (async () => {
        const link = await p.link(id).catch(() => null);
        return Boolean(
          link &&
          p.env(__policy.secretKey(id)) &&
          link.get('status') !== 'disconnected' &&
          link.get('ga4PropertyId') &&
          link.get('gscSiteUrl'),
        );
      })()),
    chat: () => (chat ??= p.chat?.state(id).catch(() => null)),
  };
}
const CONNECTED_CHECKS = {
  ga4: (p, id, ctx) => ctx.google(),
  gsc: (p, id, ctx) => ctx.google(),
  site: async (p, id) => (await siteBrief(p, id))?.sites?.length,
  github: async (p, id) => {
    const g = await p.github?.state(id);
    return g?.repo && on(g);
  },
  packages: async (p, id) => (await p.packages?.state(id))?.packages?.length,
  discourse: async (p, id) => {
    const c = await p.community?.state(id);
    return c?.origin && on(c);
  },
  hackernews: async (p, id) => {
    const h = await p.hackernews?.state(id);
    return h?.terms?.length && on(h);
  },
  reddit: async (p, id) => {
    const r = await p.reddit?.state(id);
    return r?.terms?.length && on(r);
  },
  x: async (p, id) => {
    const x = await p.xSource?.state(id);
    return x?.terms?.length && on(x);
  },
  discord: async (p, id, ctx) =>
    (await ctx.chat())?.discord?.status === 'active',
  slack: async (p, id, ctx) => (await ctx.chat())?.slack?.status === 'active',
  trends: async (p, id) => {
    const t = await p.trends?.state(id);
    return (t?.terms?.length && on(t)) || t?.keywords?.length;
  },
  dataforseo: (p, id) => p.aiSearch?.d4s?.config(id)?.verifiedAt,
  competitors: async (p, id) => (await p.competitors?.state(id))?.list?.length,
  // Keywords also counts saved and tracked keywords, which its Saved and Rank tracking tabs list without any source.
  keywords: async (p, id) =>
    (await p.keywordService
      ?.candidates()
      .count({ filter: { projectId: id } })) ||
    (await p.rankTracking?.state(id))?.keywords?.length,
  xiaohongshu: (p, id) => collected(p.xiaohongshu, id),
  bilibili: (p, id) => collected(p.bilibili, id),
  youtube: (p, id) => collected(p.youtube, id),
};

type GoogleJob = {
  status: string;
  finishedAt?: string;
  updatedAt?: string;
  createdAt: string;
  errorCode: string;
};
function googleHealth(
  job: GoogleJob | undefined,
  status: { scheduleEnabled: boolean; lastSyncAt: string | null },
  now: number,
) {
  const failed = job?.status === 'failed',
    retrying = job?.status === 'retrying';
  const attempt = job
    ? {
        at: job.finishedAt || job.updatedAt || job.createdAt,
        ok: !failed && !retrying,
        errors:
          failed || retrying
            ? [
                googleCodes[job.errorCode] ||
                  job.errorCode ||
                  systemMessageText('errors.unknownReason'),
              ]
            : [],
      }
    : null;
  if (retrying && attempt)
    return {
      state: 'warning',
      ...text('message', 'dataHealth.retryingValue', {
        0: errorValue(attempt.errors[0]),
      }),
      fix: 'wait',
    };
  const h = assess({
    lastSuccessAt: status.lastSyncAt,
    attempt:
      attempt ||
      (status.lastSyncAt ? { at: status.lastSyncAt, ok: true } : null),
    now,
  });
  if (!status.scheduleEnabled && h.state === 'healthy')
    return {
      state: 'warning',
      ...text('message', 'dataHealth.dailySyncDisabled'),
      fix: 'settings',
    };
  if (failed && ['invalid_grant', 'resource_changed'].includes(job.errorCode))
    return { ...h, fix: 'settings' };
  return h;
}

function googleRetry(
  job: GoogleJob | undefined,
  h: { state: string; fix?: string },
) {
  if (job?.status === 'failed')
    return {
      resource: 'nrGoogle',
      action: 'syncControl',
      body: { command: 'retry' },
    };
  return h.state !== 'healthy' && !h.fix
    ? { resource: 'nrGoogle', action: 'syncNow', body: {} }
    : null;
}

function siteRow(
  site:
    | {
        sites: { confirmedAt: string }[];
        refresh?: Attempt;
        pages: number;
        fetched: number;
      }
    | null
    | undefined,
  now: number,
) {
  if (!site?.sites?.length) return null;
  const lastSuccessAt = site.refresh
    ? site.refresh.lastSuccessAt
    : site.sites
        .map((x) => x.confirmedAt)
        .sort()
        .at(-1);
  const attempt =
    site.refresh || (lastSuccessAt ? { at: lastSuccessAt, ok: true } : null);
  return {
    id: 'site',
    ...text('name', 'common.websiteContent'),
    ...assess({ lastSuccessAt, attempt, now }),
    lastSuccessAt,
    dataThrough: null,
    nextSyncAt: nextAt(site.refresh, now),
    ...text('note', 'dataHealth.pagesDetailsRead', {
      0: site.pages,
      1: site.fetched,
    }),
    retry: { resource: 'nrSiteContent', action: 'refresh', body: {} },
  };
}

function githubRows(
  gh:
    | {
        repo: string;
        status: string;
        lastSync?: Attempt;
        token?: { error?: string };
        daily?: Record<string, unknown>;
        traffic?: { views?: Record<string, unknown>; since?: string };
      }
    | null
    | undefined,
  now: number,
) {
  const items = [];
  if (!gh?.repo || gh.status === 'disconnected') return [];
  const last = gh.lastSync;
  items.push({
    id: 'github',
    name: `GitHub ${gh.repo}`,
    ...assess({ lastSuccessAt: lastSuccess(last), attempt: last, now }),
    lastSuccessAt: lastSuccess(last),
    dataThrough:
      Object.keys(gh.daily || {})
        .sort()
        .at(-1) || null,
    nextSyncAt: nextAt(last, now),
    retry: { resource: 'nrGitHub', action: 'sync', body: {} },
  });
  if (gh.token) {
    const t = gh.token.error
      ? {
          state: 'failing',
          ...text('message', '{0}', { 0: errorValue(gh.token.error) }),
          fix: 'settings',
        }
      : assess({
          lastSuccessAt: lastSuccess(last),
          attempt: last && {
            ...last,
            errors: (last.errors || []).filter((e) => e.startsWith('Traffic')),
          },
          now,
        });
    items.push({
      id: 'github-traffic',
      ...text('name', 'GitHub Traffic'),
      ...t,
      lastSuccessAt: lastSuccess(last),
      dataThrough:
        Object.keys(gh.traffic?.views || {})
          .sort()
          .at(-1) || null,
      nextSyncAt: nextAt(last, now),
      ...(gh.traffic?.since
        ? text('note', 'dataHealth.archivingSince', { 0: gh.traffic.since })
        : { note: '' }),
      retry: { resource: 'nrGitHub', action: 'sync', body: {} },
    });
  }
  return items;
}
// Website source repositories (2026-10-29) are not synced; a check that found a base branch missing waits for a person
// to fix its settings. GitHub not seeing a repository may be a typo or a private one the server cannot see.
function repositoryRow(
  ag:
    | {
        repos: {
          repo: string;
          baseBranch: string;
          check?: { repo: string; branch: string; at: string };
        }[];
      }
    | null
    | undefined,
) {
  if (!ag?.repos?.length) return null;
  const checked = ag.repos.filter((r): r is Required<typeof r> => !!r.check),
    branch = checked.filter((r) => r.check.branch === 'missing'),
    unseen = checked.filter((r) => r.check.repo === 'missing'),
    ok =
      checked
        .filter((r) => r.check.repo === 'ok' && r.check.branch === 'ok')
        .map((r) => r.check.at)
        .sort()
        .at(-1) || null;
  return {
    id: 'repo',
    ...text('name', 'dataSources.websiteSourceGitRepository'),
    ...(branch.length
      ? {
          state: 'failing',
          ...text('message', 'dataHealth.repositoryBranchMissing', {
            0: branch.map((r) => `${r.repo} · ${r.baseBranch}`).join(', '),
          }),
          fix: 'settings',
        }
      : unseen.length
        ? {
            state: 'warning',
            ...text('message', 'dataHealth.repositoryNotFound', {
              0: unseen.map((r) => r.repo).join(', '),
            }),
            fix: 'settings',
          }
        : checked.length
          ? { state: 'healthy', message: '' }
          : {
              state: 'pending',
              ...text('message', 'dataHealth.repositoryNotChecked'),
            }),
    lastSuccessAt: ok,
    dataThrough: null,
    nextSyncAt: null,
    cadence: 'manual',
  };
}

function dailySync(
  last: Attempt | null | undefined,
  now: number,
  checking: boolean,
) {
  const lastSuccessAt = lastSuccess(last);
  const health =
    checking && !last
      ? { state: 'pending', ...text('message', 'dataHealth.firstSyncRunning') }
      : assess({ lastSuccessAt, attempt: last, now });
  return { ...health, lastSuccessAt, nextSyncAt: nextAt(last, now) };
}

function communityRow(
  cm:
    | {
        origin: string;
        status: string;
        lastSync?: Attempt;
        title?: string;
        topics?: Record<string, unknown>;
        retainedFrom?: string;
      }
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  if (!cm?.origin || cm.status === 'disconnected') return null;
  const sync = dailySync(cm.lastSync, now, checking);
  return {
    id: 'discourse',
    ...(cm.title ? { name: cm.title } : text('name', 'common.communityForum')),
    ...sync,
    dataThrough: sync.lastSuccessAt?.slice(0, 10) ?? null,
    ...text('note', 'dataHealth.topicsSaved', {
      0: Object.keys(cm.topics || {}).length,
      1: cm.retainedFrom
        ? {
            key: 'dataHealth.retainedFromSuffix',
            params: { 0: cm.retainedFrom },
          }
        : '',
    }),
    retry: { resource: 'nrCommunity', action: 'sync', body: {} },
  };
}

function packagesRow(
  pk:
    | {
        packages: { name: string; title?: string }[];
        lastSync?: Attempt;
        daily?: Record<string, Record<string, unknown>>;
      }
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  if (!pk?.packages?.length) return null;
  const last = pk.lastSync,
    dates = Object.values(pk.daily || {})
      .flatMap((d) => Object.keys(d))
      .sort();
  return {
    id: 'packages',
    ...text('name', 'common.downloads'),
    ...dailySync(last, now, checking),
    dataThrough: dates.at(-1) || null,
    note: pk.packages.map((p) => p.title || p.name).join('、'),
    retry: { resource: 'nrPackages', action: 'sync', body: {} },
  };
}

function hackerNewsRow(
  hn:
    | {
        terms: string[];
        status: string;
        lastSync?: Attempt;
        mentions?: Record<string, unknown>;
        retainedFrom?: string;
      }
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  if (!hn?.terms?.length || hn.status === 'disconnected') return null;
  const sync = dailySync(hn.lastSync, now, checking);
  return {
    id: 'hackernews',
    ...text('name', 'common.hackerNewsMentions'),
    ...sync,
    dataThrough: sync.lastSuccessAt?.slice(0, 10) ?? null,
    ...text('note', 'dataHealth.searchingSaved', {
      0: hn.terms.join('、'),
      1: Object.keys(hn.mentions || {}).length,
      2: hn.retainedFrom
        ? {
            key: 'dataHealth.retainedFromSuffix',
            params: { 0: hn.retainedFrom },
          }
        : '',
    }),
    retry: { resource: 'nrHackerNews', action: 'sync', body: {} },
  };
}
const quoteTerms = (terms: string[]) => terms.map((t) => `“${t}”`).join('、');

function youtubeHealth(yt: YouTubeStatus, now: number, repeated: string[]) {
  if (yt.syncing)
    return { state: 'pending', ...text('message', 'youtube.reading') };
  if (!yt.dataforseo)
    return {
      state: 'failing',
      ...text('message', 'youtube.dataforseoMissingTitle'),
      fix: 'settings',
    };
  if (yt.pausedUntil)
    return {
      state: 'warning',
      message: systemMessageText('youtube.budgetPausedHealth', {
        0: yt.pausedUntil.slice(0, 10),
      }),
      messageText: {
        key: 'youtube.budgetPausedHealth',
        params: { 0: { date: yt.pausedUntil } },
      },
      fix: 'wait',
    };
  if (repeated.length)
    return {
      state: 'warning',
      ...text('message', 'youtube.termsMissedRepeatedHealth', {
        0: quoteTerms(repeated),
      }),
    };
  return assess({
    lastSuccessAt: lastSuccess(yt.lastSync),
    attempt: yt.lastSync,
    now,
  });
}

// YouTube is searched through DataForSEO: without it the row asks for the connection. With the month's budget used up
// it waits for the day reading resumes (the date is formatted in the browser), and no setting or retry is offered.
// A term that one read missed is read again the next day, so it stays a grey note; only a term missed on
// REPEATED_MISSES daily reads in a row (`repeatedMisses`) needs attention.
function youtubeRow(yt: YouTubeStatus | null | undefined, now: number) {
  if (!yt?.configured) return null;
  const last = yt.lastSync,
    ok = lastSuccess(last) as string | null,
    repeated = last?.ok ? yt.repeatedMisses : [],
    missed = last?.ok
      ? (last.missed || [])
          .map((m) => m.term)
          .filter((t) => !repeated.includes(t))
      : [],
    note = {
      key: 'dataHealth.youtubeNote',
      params: { 0: yt.terms.join('、'), 1: yt.total },
    };
  return {
    id: 'youtube',
    ...text('name', 'YouTube'),
    ...youtubeHealth(yt, now, repeated),
    lastSuccessAt: ok,
    dataThrough: yt.fetchedAt?.slice(0, 10) || null,
    nextSyncAt: yt.nextSyncAt,
    ...(yt.autoSync ? {} : { cadence: 'manual' }),
    ...(missed.length
      ? text('note', '{0} · {1}', {
          0: note,
          1: {
            key: yt.autoSync
              ? 'youtube.termsMissedNote'
              : 'youtube.termsMissedHealth',
            params: { 0: quoteTerms(missed) },
          },
        })
      : text('note', note.key, note.params)),
    retry: { resource: 'nrYouTube', action: 'sync', body: {} },
  };
}

function bilibiliHealth(bl: BilibiliStatus, now: number) {
  const last = bl.lastRun;
  const reason = (code: string | null) =>
    BILIBILI_MESSAGES[code as keyof typeof BILIBILI_MESSAGES] ||
    systemMessageText('errors.unknownReason');
  if (bl.checking)
    return { state: 'pending', ...text('message', 'bilibili.reading') };
  if (bl.queued)
    return { state: 'pending', ...text('message', 'collectorQueue.title') };
  if (bl.pausedCode)
    return {
      state: 'failing',
      ...text('message', 'bilibili.pausedHealth', {
        0: errorValue(reason(bl.pausedCode)),
      }),
    };
  if (last?.errorCode === 'busy')
    return { state: 'warning', ...text('message', 'collectorQueue.gaveUp') };
  const attempt =
    last && last.errorCode !== 'cancelled'
      ? {
          at: last.at,
          ok: last.ok || last.partial,
          errors: last.ok ? [] : [reason(last.errorCode)],
        }
      : bl.verifiedAt
        ? { at: bl.verifiedAt, ok: true }
        : null;
  return assess({ lastSuccessAt: bl.verifiedAt, attempt, now });
}

// Bilibili reads through a collector: a read the busy collector turned away waits for its retry and is not a problem;
// three reads in a row that got nothing through pause daily reading until one gets through.
function bilibiliRow(bl: BilibiliStatus | null | undefined, now: number) {
  if (!bl?.connected) return null;
  const ok = bl.verifiedAt;
  return {
    id: 'bilibili',
    ...text('name', 'Bilibili'),
    ...bilibiliHealth(bl, now),
    lastSuccessAt: ok,
    dataThrough: ok?.slice(0, 10) || null,
    nextSyncAt: bl.nextSyncAt,
    ...(bl.autoSync || bl.pausedCode ? {} : { cadence: 'manual' }),
    ...(bl.terms.length
      ? text(
          'note',
          bl.autoSync || bl.pausedCode
            ? 'dataHealth.bilibiliDailyNote'
            : 'dataHealth.bilibiliNote',
          { 0: bl.terms.join('、'), 1: bl.total },
        )
      : text('note', 'youtube.videosRecorded', { 0: bl.total, 1: '' })),
    retry: { resource: 'nrBilibili', action: 'sync', body: {} },
  };
}

function redditRow(
  rd:
    | (Parameters<typeof redditSchedule>[0] & {
        terms: string[];
        status: string;
        lastRun?: Attempt;
        dataThrough?: string;
        posts?: Record<string, unknown>;
      })
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  if (!rd?.terms?.length || rd.status === 'disconnected') return null;
  const last = rd.lastRun || null,
    ok = lastSuccess(last);
  return {
    id: 'reddit',
    ...text('name', 'dataSources.redditDiscussions'),
    ...(checking && !last
      ? {
          state: 'pending',
          ...text('message', 'dataHealth.firstSearchRunning'),
        }
      : assess({ lastSuccessAt: ok, attempt: last, now })),
    lastSuccessAt: ok,
    dataThrough: rd.dataThrough || null,
    nextSyncAt: redditSchedule(rd, now).nextAt,
    ...text('note', 'dataHealth.searchesGoogleWeeklyPostsRecorded', {
      0: rd.terms.join('、'),
      1: Object.keys(rd.posts || {}).length,
    }),
    retry: { resource: 'nrReddit', action: 'check', body: {} },
  };
}

function trendsRow(
  tr: TrendsState | null | undefined,
  now: number,
  checking: boolean,
) {
  if (!tr?.terms?.length || tr.status === 'disconnected')
    return keywordTrends(tr, now);
  const last = tr.lastRun,
    ok = tr.latest?.at || null;
  return {
    id: 'trends',
    ...text('name', 'dataTrends.trends'),
    ...(checking && !last
      ? { state: 'pending', ...text('message', 'dataHealth.firstCheckRunning') }
      : needs(
          assess({ lastSuccessAt: ok, attempt: last, now }),
          last,
          'uncertain',
          'verify',
        )),
    lastSuccessAt: ok,
    dataThrough: tr.latest?.points?.at(-1)?.date || null,
    nextSyncAt: nextRun(last, 7),
    ...text('note', 'dataHealth.checksGoogleTrendsWeekly', {
      0: tr.terms.join('、'),
      1: tr.keywords?.length
        ? {
            key: 'dataHealth.followingKeywords',
            params: { 0: tr.keywords.length },
          }
        : '',
    }),
    retry: last?.uncertain
      ? { resource: 'nrTrends', action: 'retry', body: {} }
      : { resource: 'nrTrends', action: 'check', body: {} },
  };
}

function keywordTrends(tr: TrendsState | null | undefined, now: number) {
  if (!tr?.keywords?.length) return null;
  const runs = tr.keywords
      .map((k) => k.lastRun)
      .filter((run) => !!run)
      .sort((a, b) => String(b.at).localeCompare(String(a.at))),
    last = runs.find((r) => !r.ok) || runs[0] || null,
    ok =
      tr.keywords
        .map((k) => k.latest?.at)
        .filter(Boolean)
        .sort()
        .at(-1) || null;
  return {
    id: 'trends',
    ...text('name', 'dataTrends.trends'),
    ...(!last
      ? { state: 'pending', ...text('message', 'dataHealth.firstCheckRunning') }
      : needs(
          assess({ lastSuccessAt: ok, attempt: last, now }),
          last,
          'uncertain',
          'verify',
        )),
    lastSuccessAt: ok,
    dataThrough: null,
    nextSyncAt: nextRun(runs[0], 7),
    ...text('note', 'dataHealth.checksGoogleTrendsWeeklyFollowing', {
      0: tr.keywords.length,
    }),
    retry: last?.uncertain
      ? {
          resource: 'nrTrends',
          action: 'retry',
          body: { keywordId: tr.keywords.find((k) => k.lastRun === last)?.id },
        }
      : { resource: 'nrTrends', action: 'check', body: {} },
  };
}

function competitorsRow(
  cw:
    | {
        list: { name: string }[];
        lastRun?: Attempt & { configError?: boolean };
        track?: Record<string, { checkedAt?: string }>;
      }
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  if (!cw?.list?.length) return null;
  const last = cw.lastRun,
    ok = last?.ok
      ? last.at
      : Object.values(cw.track || {})
          .map((t) => t.checkedAt)
          .filter(Boolean)
          .sort()
          .at(-1) || null;
  return {
    id: 'competitors',
    ...text('name', 'common.competitorActivity'),
    ...(checking && !last
      ? { state: 'pending', ...text('message', 'dataHealth.firstLookRunning') }
      : needs(
          assess({ lastSuccessAt: ok, attempt: last, now }),
          last,
          'configError',
          'settings',
        )),
    lastSuccessAt: ok,
    dataThrough: ok ? ok.slice(0, 10) : null,
    nextSyncAt: nextRun(last, 7),
    ...text('note', 'dataHealth.checksWebsiteGithubWeekly', {
      0: cw.list.map((c) => c.name).join('、'),
    }),
    retry: { resource: 'nrCompetitors', action: 'check', body: {} },
  };
}

function xRow(
  xs:
    | {
        status: string;
        terms: string[];
        cap: number;
        lastRun?: Attempt & { capped?: boolean };
        spend?: Record<string, { usd: number }>;
      }
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  if (!xs?.terms?.length || xs.status === 'disconnected') return null;
  const last = xs.lastRun,
    ok = last?.ok ? last.at : null,
    sp = xs.spend?.[new Date(now).toISOString().slice(0, 7)]?.usd || 0;
  return {
    id: 'x',
    ...text('name', 'dataHealth.xMentions'),
    ...(checking && !last
      ? {
          state: 'pending',
          ...text('message', 'dataHealth.firstSearchRunning'),
        }
      : last?.capped
        ? {
            state: 'warning',
            ...text('message', 'dataHealth.monthSpendingCapReachedReading'),
            fix: 'settings',
          }
        : assess({ lastSuccessAt: ok, attempt: last, now })),
    lastSuccessAt: ok,
    dataThrough: ok ? ok.slice(0, 10) : null,
    nextSyncAt: nextRun(last, 1),
    ...text('note', 'dataHealth.searchesDailyAboutMonth', {
      0: xs.terms.join('、'),
      1: sp.toFixed(2),
      2: xs.cap,
    }),
    retry: { resource: 'nrX', action: 'check', body: {} },
  };
}

type ChatChannel = { status: string; channels: unknown[] };
function chatRows(
  ch:
    | {
        discord?: ChatChannel;
        slack?: ChatChannel;
        lastRun?: Attempt;
        lastRuns?: Partial<Record<'discord' | 'slack', Attempt>>;
      }
    | null
    | undefined,
  now: number,
  checking: boolean,
) {
  const items = [];
  for (const k of ['discord', 'slack'] as const) {
    if (ch?.[k]?.status !== 'active') continue;
    const last = ch.lastRuns?.[k] || ch.lastRun,
      ok = last?.ok ? last.at : null,
      name = k === 'discord' ? 'Discord' : 'Slack';
    items.push({
      id: k,
      ...text('name', name),
      ...(checking && !last
        ? {
            state: 'pending',
            ...text('message', 'chatSource.readingFirstTime'),
          }
        : assess({ lastSuccessAt: ok, attempt: last, now })),
      lastSuccessAt: ok,
      dataThrough: ok ? ok.slice(0, 10) : null,
      nextSyncAt: nextRun(last, 1),
      ...text('note', 'dataHealth.readsChannelsDaily', {
        0: ch[k].channels.length,
        1: name,
      }),
      retry: { resource: 'nrChat', action: 'sync', body: { platform: k } },
    });
  }
  return items;
}

function rankRow(
  rt:
    | {
        keywords: unknown[];
        lastRun?: Attempt & { uncertain?: boolean };
        checks?: Record<string, { at: string }[]>;
      }
    | null
    | undefined,
  now: number,
) {
  if (!rt?.keywords?.length) return null;
  const last = rt.lastRun
    ? { at: rt.lastRun.at, ok: rt.lastRun.ok, errors: rt.lastRun.errors || [] }
    : null;
  const latest =
    Object.values(rt.checks || {})
      .flat()
      .map((c) => c.at)
      .sort()
      .at(-1) || null;
  return {
    id: 'rank',
    ...text('name', 'common.rankTracking'),
    ...needs(
      assess({ lastSuccessAt: latest, attempt: last, now }),
      rt.lastRun,
      'uncertain',
      'verify',
    ),
    lastSuccessAt: latest,
    dataThrough: latest ? latest.slice(0, 10) : null,
    nextSyncAt: null,
    ...text('note', 'dataHealth.checkingKeywordsWeekly', {
      0: rt.keywords.length,
    }),
    retry: {
      resource: 'nrRankTracking',
      action: 'check',
      body: rt.lastRun?.uncertain ? { retryUncertain: true } : {},
    },
  };
}

function scheduleTime(sc?: AnalysisSchedule) {
  // The time people set under Settings › Automatic runs, in plain words; the client links there to change it.
  const [minute, hour] = String(sc?.cron || '')
      .trim()
      .split(/\s+/),
    time =
      /^\d+$/.test(minute || '') && /^\d+$/.test(hour || '')
        ? `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
        : null;
  return time;
}

function analysisRow(
  a:
    | { running: boolean; last?: Attempt; schedule?: AnalysisSchedule }
    | null
    | undefined,
  now: number,
) {
  if (!a?.last && !a?.schedule) return null;
  const last = a.last;
  const h = a.running
    ? { state: 'pending', ...text('message', 'dataHealth.analyzing') }
    : a.schedule && !a.schedule.enabled
      ? {
          state: 'warning',
          ...text('message', 'dataHealth.dailyAnalysisWorkflowDisabled'),
          fix: 'settings',
        }
      : assess({ lastSuccessAt: lastSuccess(last), attempt: last, now });
  const sc = a.schedule;
  const time = scheduleTime(sc);
  const timezone =
    sc?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    id: 'daily-analysis',
    ...text('name', 'dailyAnalysis.dailyAnalysis'),
    ...h,
    lastSuccessAt: lastSuccess(last),
    dataThrough: null,
    nextSyncAt:
      sc?.enabled && sc.cron
        ? (nextScheduled(sc.cron, new Date(now), timezone)?.toISOString() ??
          null)
        : null,
    ...(sc && time
      ? {
          schedule: { time, timezone, enabled: sc.enabled },
          ...text('note', 'dataHealth.dailyAnalysisAt', {
            0: time,
            1: timezone,
          }),
        }
      : sc
        ? text('note', 'dataHealth.runNocobaseWorkflow', {
            0: sc.cron || { key: 'dataHealth.schedule' },
          })
        : { note: '' }),
    retry: { resource: 'nrAnalysis', action: 'run', body: {} },
  };
}

function nextRun(last: Attempt | null | undefined, days: number) {
  return last
    ? new Date(Date.parse(last.at) + days * 86400000).toISOString()
    : null;
}

class DataHealth {
  constructor(plugin) {
    this.p = plugin;
  }
  async google(id, now: number) {
    const out = [];
    let status = null,
      link = null;
    try {
      link = await this.p.link(id);
      if (link && this.p.env(__policy.secretKey(id)))
        status = await this.p.sync.status(id);
    } catch {
      status = null;
    }
    const tried = failedAttempt(link);
    // The daily sync's health: page history (sync-service.ts) fills older days behind it and shows in the Google panel.
    for (const [source, name, field] of [
      ['gsc', 'Google Search Console', 'gscSiteUrl'],
      ['ga4', 'GA4', 'ga4PropertyId'],
    ]) {
      if (!status || !link?.get(field)) continue;
      const job = status.jobs.find(
          (j) => j.source === source && j.trigger !== 'page-history',
        ),
        through =
          status.coverage.find((c) => c.source === source)?.availableThrough ||
          null;
      const h = googleHealth(job, status, now);
      out.push({
        id: source,
        ...text('name', name),
        ...h,
        ...(tried && (h.state === 'warning' || h.state === 'failing')
          ? attemptOf(tried)
          : {}),
        lastSuccessAt: status.lastSyncAt,
        dataThrough: through,
        nextSyncAt: status.scheduleEnabled ? status.nextSyncAt : null,
        ...(status.scheduleEnabled ? {} : { cadence: 'manual' }),
        ...text('note', 'dataHealth.googleDataAbout3Days'),
        retry: googleRetry(job, h),
      });
    }
    return out;
  }
  async list(id) {
    const now = Date.now();
    const items = [
      ...(await this.google(id, now)),
      siteRow(await siteBrief(this.p, id), now),
      ...githubRows(await this.p.github?.state(id), now),
      repositoryRow(
        await this.p.taskExecution?.agents?.doc(id).catch(() => null),
      ),
      communityRow(
        await this.p.community?.state(id),
        now,
        running(this.p.community, id),
      ),
      packagesRow(
        await this.p.packages?.state(id),
        now,
        running(this.p.packages, id),
      ),
      hackerNewsRow(
        await this.p.hackernews?.state(id),
        now,
        running(this.p.hackernews, id),
      ),
      youtubeRow(
        await (this.p as { youtube?: YouTubeSource }).youtube?.status(
          id as string,
        ),
        now,
      ),
      bilibiliRow(
        await (this.p as { bilibili?: BilibiliSource }).bilibili?.status(
          id as string,
        ),
        now,
      ),
      redditRow(
        await this.p.reddit?.state(id),
        now,
        running(this.p.reddit, id),
      ),
      trendsRow(
        await this.p.trends?.state(id),
        now,
        running(this.p.trends, id),
      ),
      competitorsRow(
        await this.p.competitors?.state(id),
        now,
        this.p.competitors?.checking,
      ),
      xRow(await this.p.xSource?.state(id), now, running(this.p.xSource, id)),
      ...chatRows(await this.p.chat?.state(id), now, running(this.p.chat, id)),
      rankRow(await this.p.rankTracking?.state(id), now),
      analysisRow(await this.p.analysis?.status(id), now),
    ].filter(Boolean);
    // How often each runs on its own, for the Frequency column; a source with its own manual mode says so above.
    const weekly = new Set(['reddit', 'trends', 'competitors', 'rank']);
    for (const i of items) {
      i.cadence ??= weekly.has(i.id) ? 'weekly' : 'daily';
      if (i.state === 'warning' || i.state === 'failing') {
        if (!i.fix && i.retry) i.fix = 'retry';
      } else delete i.fix;
    }
    const order = { failing: 0, warning: 1, pending: 2, healthy: 3 };
    return {
      checkedAt: new Date(now).toISOString(),
      items: items.sort((a, b) => order[a.state] - order[b.state]),
    };
  }
  // Which sources this project has connected, for the menu: one entry per source in CONNECTED_CHECKS (above).
  async connected(id) {
    const ctx = sharedReads(this.p, id),
      out = {};
    for (const [key, check] of Object.entries(CONNECTED_CHECKS)) {
      try {
        out[key] = Boolean(await check(this.p, id, ctx));
      } catch {
        out[key] = false;
      }
    }
    return out;
  }
  register() {
    const wrap = (fn) => async (ctx, next) => {
      await requireAccess(ctx);
      try {
        const v = ctx.action.params.values || {},
          id = projectId(v.projectId);
        await this.p.project(id);
        ctx.body = await fn(id, v, ctx);
        await next();
      } catch (e) {
        ctx.throw(
          e.status || 502,
          e.status
            ? e.message
            : systemMessageText('dataHealth.notLoadDataHealth'),
        );
      }
    };
    this.p.app.resourceManager.define({
      name: 'nrHealth',
      actions: {
        list: wrap((id) => this.list(id)),
        connected: wrap((id) => this.connected(id)),
      },
    });
    this.p.app.acl.allow('nrHealth', ['list', 'connected'], 'loggedIn');
  }
}
export { DataHealth, assess };
