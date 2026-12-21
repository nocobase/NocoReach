// AI Search › AI traffic: the visits AI assistants send to the site, read live from GA4 for Traffic's window
// (website-report.ts, `aiTraffic`). Rows are matched to an AI by their source and medium (ai-providers.ts) and added up
// per AI, as GA4 files one AI under several: ChatGPT came as chatgpt.com / referral until mid-2026, then as
// chatgpt.com / ai-assistant, besides openai / (not set). Seven reports, one round of GA4 reads:
// the site's totals, each AI source over both periods, the channels, the AI sources by day or month, by landing page,
// by country, and the site's sessions by country.
import { AI_ROWS_FILTER, providerOf } from './ai-providers.js';

type Window = {
  start: string;
  end: string;
  previousStart: string;
  previousEnd: string;
  days?: number;
  all?: boolean;
};
type Row = Record<string, string | number>;
type Figures = {
  sessions: number;
  users: number;
  engaged: number;
  keyEvents: number;
};
type Share = { name: string; sessions: number };

// A window longer than this many days is drawn by month: a year of days is too many bars to read.
const DAILY_DAYS = 92;
const LANDING_KEEP = 200;
const COUNTRY_KEEP = 100;
const PARTS = [
  'site',
  'providers',
  'channels',
  'trend',
  'landing',
  'countries',
  'countrySessions',
] as const;

const daysIn = (w: Window) =>
  w.days ??
  Math.round((Date.parse(w.end) - Date.parse(w.start)) / 86400000) + 1;
const grainOf = (w: Window): 'day' | 'month' =>
  daysIn(w) > DAILY_DAYS ? 'month' : 'day';
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const zero = (): Figures => ({
  sessions: 0,
  users: 0,
  engaged: 0,
  keyEvents: 0,
});
const figures = (r: Row): Figures => ({
  sessions: num(r.sessions),
  users: num(r.activeUsers),
  engaged: num(r.engagedSessions),
  keyEvents: num(r.keyEvents),
});
const addTo = (to: Figures, from: Figures) => {
  for (const k of Object.keys(from) as (keyof Figures)[]) to[k] += from[k];
};
// A report over both periods names each row's; one over the current period alone names none.
const periodOf = (r: Row) =>
  r.dateRange === 'previous' ? 'previous' : 'current';
// A page is its path: GA4 counts /cn and /cn/ (and a landing page with each query string) apart.
const pathKey = (v: unknown) => {
  const p = String(v).split(/[?#]/)[0].replace(/\/+$/, '');
  return p || (String(v).startsWith('/') ? '/' : String(v));
};
const sharesOf = (by: Map<string, number>): Share[] =>
  [...by]
    .map(([name, sessions]) => ({ name, sessions }))
    .sort((a, b) => b.sessions - a.sessions);
const bump = (by: Map<string, number>, key: string, n: number) =>
  by.set(key, (by.get(key) ?? 0) + n);

function request(
  dimensions: string[],
  metrics: string[],
  dateRanges: Record<string, string>[],
  {
    order = 'sessions',
    limit,
    filter,
  }: { order?: string | null; limit?: number; filter?: unknown } = {},
) {
  return {
    dateRanges,
    dimensions: dimensions.map((name) => ({ name })),
    metrics: metrics.map((name) => ({ name })),
    ...(order
      ? { orderBys: [{ metric: { metricName: order }, desc: true }] }
      : {}),
    ...(limit ? { limit: String(limit) } : {}),
    ...(filter ? { dimensionFilter: filter } : {}),
    keepEmptyRows: false,
  };
}

/** GA4 reports for the window, in the order `aiTrafficOf` reads them. The whole period (`all`) has no period before. */
function aiTrafficRequests(w: Window) {
  const current = [{ startDate: w.start, endDate: w.end }];
  const both = w.all
    ? current
    : [
        { startDate: w.start, endDate: w.end, name: 'current' },
        {
          startDate: w.previousStart,
          endDate: w.previousEnd,
          name: 'previous',
        },
      ];
  const source = ['sessionSource', 'sessionMedium'],
    filter = AI_ROWS_FILTER;
  return [
    request([], ['sessions', 'engagedSessions', 'keyEvents'], both, {
      order: null,
    }),
    request(
      ['sessionDefaultChannelGroup', ...source],
      ['sessions', 'activeUsers', 'engagedSessions', 'keyEvents'],
      both,
      { limit: 2000, filter },
    ),
    request(['sessionDefaultChannelGroup'], ['sessions'], current, {
      limit: 50,
    }),
    request(
      [grainOf(w) === 'month' ? 'yearMonth' : 'date', ...source],
      ['sessions'],
      current,
      { order: null, limit: 20000, filter },
    ),
    request(
      ['landingPagePlusQueryString', ...source],
      ['sessions', 'keyEvents'],
      current,
      { limit: 5000, filter },
    ),
    request(['countryId', 'country', ...source], ['sessions'], current, {
      limit: 5000,
      filter,
    }),
    request(['countryId', 'country'], ['sessions'], current, { limit: 300 }),
  ];
}

// Every day, or every month, of the window, each month cut to the days inside it.
function periodsOf(w: Window) {
  const out: { period: string; start: string; end: string }[] = [];
  if (grainOf(w) === 'day') {
    for (
      let t = Date.parse(`${w.start}T00:00:00Z`);
      t <= Date.parse(`${w.end}T00:00:00Z`);
      t += 86400000
    ) {
      const d = new Date(t).toISOString().slice(0, 10);
      out.push({ period: d, start: d, end: d });
    }
    return out;
  }
  let [y, m] = w.start.split('-').map(Number);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > w.end.slice(0, 7)) break;
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    out.push({
      period: month,
      start: [`${month}-01`, w.start].sort()[1],
      end: [last, w.end].sort()[0],
    });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * The tab's data from the reports' rows (`rowsOf`), null where GA4 refused a report; `missing` names those. Users are
 * GA4's count for each source and medium added up, so one person who came from two of an AI's sources counts twice.
 */
function aiTrafficOf(w: Window, reports: (Row[] | null)[]) {
  const [site, rows, channels, trend, landing, countries, countrySessions] =
    reports;
  const missing = PARTS.filter((_, i) => !reports[i]);
  const providerOfRow = (r: Row) =>
    providerOf(String(r.sessionSource ?? ''), String(r.sessionMedium ?? ''));

  const by = new Map<
    string,
    {
      current: Figures;
      previous: Figures;
      sources: Map<
        string,
        { source: string; medium: string; sessions: number }
      >;
    }
  >();
  const totals = { current: zero(), previous: zero() };
  const aiByChannel = new Map<string, number>();
  for (const r of rows ?? []) {
    const name = providerOfRow(r);
    if (!name) continue;
    const period = periodOf(r),
      f = figures(r);
    let p = by.get(name);
    if (!p)
      by.set(
        name,
        (p = { current: zero(), previous: zero(), sources: new Map() }),
      );
    addTo(p[period], f);
    addTo(totals[period], f);
    if (period !== 'current') continue;
    bump(aiByChannel, String(r.sessionDefaultChannelGroup ?? ''), f.sessions);
    const key = `${r.sessionSource}\u0001${r.sessionMedium}`,
      s = p.sources.get(key) ?? {
        source: String(r.sessionSource),
        medium: String(r.sessionMedium),
        sessions: 0,
      };
    s.sessions += f.sessions;
    p.sources.set(key, s);
  }
  const providers = [...by]
    .filter(([, p]) => p.current.sessions > 0)
    .map(([name, p]) => ({
      name,
      ...p.current,
      previousSessions: w.all ? null : p.previous.sessions,
      sources: [...p.sources.values()].sort((a, b) => b.sessions - a.sessions),
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const siteBy = Object.fromEntries(
    (site ?? []).map((r) => [
      periodOf(r),
      {
        sessions: num(r.sessions),
        engaged: num(r.engagedSessions),
        keyEvents: num(r.keyEvents),
      },
    ]),
  );

  // The channels with the AI sessions taken out of the ones GA4 filed them under, and AI as a channel of its own.
  const channelRows = channels
    ? [
        ...channels.map((r) => {
          const channel = String(r.sessionDefaultChannelGroup ?? '');
          return {
            channel,
            sessions: Math.max(
              0,
              num(r.sessions) - (aiByChannel.get(channel) ?? 0),
            ),
          };
        }),
        { channel: 'AI', sessions: totals.current.sessions, ai: true },
      ]
        .filter((c) => c.sessions > 0)
        .sort((a, b) => b.sessions - a.sessions)
    : null;

  let points = null;
  if (trend) {
    const grain = grainOf(w),
      values = new Map<string, Map<string, number>>();
    for (const r of trend) {
      const name = providerOfRow(r);
      if (!name) continue;
      const raw = String(grain === 'month' ? r.yearMonth : r.date),
        period =
          grain === 'month'
            ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}`
            : `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
      if (!values.has(period)) values.set(period, new Map());
      bump(values.get(period)!, name, num(r.sessions));
    }
    points = periodsOf(w).map((p) => ({
      ...p,
      values: Object.fromEntries(values.get(p.period) ?? []),
    }));
  }

  let pages = null;
  if (landing) {
    const byPage = new Map<
      string,
      {
        page: string;
        sessions: number;
        keyEvents: number;
        providers: Map<string, number>;
      }
    >();
    for (const r of landing) {
      const name = providerOfRow(r);
      if (!name) continue;
      const page = pathKey(r.landingPagePlusQueryString),
        o = byPage.get(page) ?? {
          page,
          sessions: 0,
          keyEvents: 0,
          providers: new Map(),
        };
      o.sessions += num(r.sessions);
      o.keyEvents += num(r.keyEvents);
      bump(o.providers, name, num(r.sessions));
      byPage.set(page, o);
    }
    pages = [...byPage.values()]
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, LANDING_KEEP)
      .map((o) => ({ ...o, providers: sharesOf(o.providers) }));
  }

  let regions = null;
  if (countries) {
    const siteSessions = new Map<string, number>();
    for (const r of countrySessions ?? [])
      bump(siteSessions, String(r.countryId || r.country), num(r.sessions));
    const byCountry = new Map<
      string,
      {
        id: string;
        name: string;
        sessions: number;
        providers: Map<string, number>;
      }
    >();
    for (const r of countries) {
      const name = providerOfRow(r);
      if (!name) continue;
      const id = String(r.countryId || r.country),
        o = byCountry.get(id) ?? {
          id,
          name: String(r.country),
          sessions: 0,
          providers: new Map(),
        };
      o.sessions += num(r.sessions);
      bump(o.providers, name, num(r.sessions));
      byCountry.set(id, o);
    }
    regions = [...byCountry.values()]
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, COUNTRY_KEEP)
      .map((o) => ({
        ...o,
        siteSessions: countrySessions ? (siteSessions.get(o.id) ?? null) : null,
        providers: sharesOf(o.providers),
      }));
  }

  return {
    grain: grainOf(w),
    totals: {
      current: totals.current,
      previous: w.all ? null : totals.previous,
    },
    site: {
      current: siteBy.current ?? null,
      previous: w.all ? null : (siteBy.previous ?? null),
    },
    providers,
    trend: points,
    channels: channelRows,
    landing: pages,
    countries: regions,
    missing,
    complete: missing.length === 0,
  };
}

export { aiTrafficOf, aiTrafficRequests, periodsOf };
