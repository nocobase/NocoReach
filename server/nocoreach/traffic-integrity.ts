// Universal traffic integrity helpers: separates real human traffic from
// non-production hosts, headless/square viewports, unknown/legacy bot browsers,
// and statistically detected automated clusters without hardcoding project-specific
// countries, domains, or spam referrers.

export type TrafficMode = 'all' | 'human' | 'bot';

export const HEADLESS_RESOLUTIONS = [
  '1280x1200',
  '800x600',
  '1366x1366',
  '1280x1280',
  '1600x1200',
  '420x742',
  '412x732',
  '1600x1600',
  '1800x1125',
  '1080x600',
  '1280x1600',
  '600x800',
] as const;

export const MOBILE_EMULATOR_RESOLUTIONS = ['375x812', '393x851'] as const;

export const BAD_BROWSERS = [
  '(not set)',
  'Mozilla Compatible Agent',
  'Internet Explorer',
] as const;

export type BehavioralClusterSpec = {
  screenResolution: string;
  channel: string;
  country: string;
  osVersion: string;
  browser: string;
  newVsReturning: string;
};

export type BotClusterSummary = {
  id: string;
  kind: 'headless_resolution' | 'mobile_emulator' | 'behavioral_cluster' | 'referral_spam' | 'bad_browser';
  label: string;
  detail?: string;
  sessions: number;
  users: number;
  engagementRate: number;
  avgEngSec: number;
  pvPerSession: number;
};

export type IntegrityFilterSpec = {
  nonProdHosts: string[];
  behavioralClusters: BehavioralClusterSpec[];
};

const ANY_IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const PRIVATE_IP_RE =
  /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0$|::1$|\[::1\]$)/i;
const NON_PROD_HOST_RE =
  /(^localhost$|\.(local|internal|localhost|test|invalid|example)$|\.trycloudflare\.com$|\.ngrok(-free)?\.(app|io|dev)$|\.pinggy\.net$|\.serveousercontent\.com$|\.translate\.goog$|\.googleusercontent\.com$|\.ampproject\.org$|\.myqcloud\.com$|\.vercel\.app$|\.netlify\.app$|\.pages\.dev$|^preview\d*\.|\.dev\.|preview\.|^demo[-.]|\.demo[-.])/i;

function registrableParts(host: string): { root: string; brand: string } {
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 2) return { root: host, brand: '' };
  const last = parts.at(-1)!;
  const second = parts.at(-2)!;
  const multiPartTld =
    last.length === 2 &&
    ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(second) &&
    parts.length >= 3;
  const root = multiPartTld
    ? parts.slice(-3).join('.')
    : parts.slice(-2).join('.');
  const brand = multiPartTld ? parts.at(-3)! : second;
  return { root, brand };
}

export function normalizeTrafficMode(value: unknown): TrafficMode {
  return value === 'human' || value === 'bot' ? value : 'all';
}

export function normalizeHosts(value: unknown): string[] {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim()
      ? value.split(',')
      : [];
  const clean = [
    ...new Set(
      list
        .map((v) => String(v || '').trim().toLowerCase())
        .filter((v) => v && v.length <= 253 && !/\s/.test(v)),
    ),
  ];
  return clean.slice(0, 20);
}

export function isNonProdHost(
  host: string,
  projectDomains: string[] = [],
): boolean {
  const h = String(host || '').trim().toLowerCase().replace(/:\d+$/, '');
  if (!h || h === '(not set)') return true;
  const configuredList = projectDomains
    .map((d) =>
      String(d || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/:\d+$/, ''),
    )
    .filter(Boolean);
  const configured = new Set(configuredList);
  if (configured.has(h)) return false;
  if (PRIVATE_IP_RE.test(h) || ANY_IPV4_RE.test(h) || h.includes(':'))
    return true;
  if (NON_PROD_HOST_RE.test(h)) return true;
  // When project domains are configured, treat unrelated external domains (such as
  // third-party sites that copied the tracking snippet) as non-production/external.
  if (configuredList.length > 0) {
    const ownedRoots = new Set<string>();
    const ownedBrands = new Set<string>();
    for (const d of configuredList) {
      const bare = d.replace(/^www\./, '');
      ownedRoots.add(bare);
      const { root, brand } = registrableParts(bare);
      if (root) ownedRoots.add(root);
      if (brand.length >= 4) ownedBrands.add(brand);
    }
    for (const root of ownedRoots) {
      if (h === root || h.endsWith(`.${root}`)) return false;
    }
    const { brand } = registrableParts(h);
    if (brand.length >= 4 && ownedBrands.has(brand)) return false;
    return true;
  }
  return false;
}

type MetricRow = Record<string, unknown>;

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const str = (v: unknown) =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';

/**
 * Purely statistical behavioral bot detector: flags high-volume single-cluster
 * traffic that looks like automated proxies (nearly all new visits, < 5s active
 * engagement per session, ~1 page per session) without hardcoding any country.
 */
export function detectBehavioralClusters(
  rows: MetricRow[],
): { specs: BehavioralClusterSpec[]; summaries: BotClusterSummary[] } {
  const headless = new Set<string>(HEADLESS_RESOLUTIONS);
  const mobileEmu = new Set<string>(MOBILE_EMULATOR_RESOLUTIONS);
  const badBrowser = new Set<string>(BAD_BROWSERS);
  const specs: BehavioralClusterSpec[] = [];
  const summaries: BotClusterSummary[] = [];

  for (const r of rows) {
    const sessions = n(r.sessions);
    if (sessions < 150) continue;
    const screenResolution = str(r.screenResolution);
    const channel = str(r.sessionDefaultChannelGroup);
    const country = str(r.country);
    const osVersion = str(r.operatingSystemWithVersion);
    const browser = str(r.browser);
    const newVsReturning = str(r.newVsReturning);

    if (headless.has(screenResolution) || badBrowser.has(browser)) continue;
    if (
      mobileEmu.has(screenResolution) &&
      channel === 'Direct' &&
      newVsReturning === 'new'
    )
      continue;

    const newRatio = n(r.newUsers) / sessions;
    const avgEngSec = n(r.userEngagementDuration) / sessions;
    const pvPerSession = n(r.screenPageViews) / sessions;
    const engagementRate = n(r.engagedSessions) / sessions;

    if (
      newRatio >= 0.85 &&
      avgEngSec < 5 &&
      pvPerSession <= 1.15 &&
      engagementRate < 0.2
    ) {
      specs.push({
        screenResolution,
        channel,
        country,
        osVersion,
        browser,
        newVsReturning,
      });
      summaries.push({
        id: `beh:${screenResolution}:${channel}:${country}:${osVersion}:${browser}:${newVsReturning}`,
        kind: 'behavioral_cluster',
        label: `${screenResolution} · ${osVersion} ${browser}`,
        detail: `${channel} · ${country} (${newVsReturning})`,
        sessions,
        users: n(r.activeUsers),
        engagementRate,
        avgEngSec,
        pvPerSession,
      });
      if (specs.length >= 5) break;
    }
  }
  return { specs, summaries };
}

/**
 * Purely statistical referral spam detector: flags non-direct sources with
 * almost all new sessions, near-zero engagement time, and single-page hits.
 */
export function detectReferralSpam(rows: MetricRow[]): BotClusterSummary[] {
  const out: BotClusterSummary[] = [];
  for (const r of rows) {
    const sessions = n(r.sessions);
    if (sessions < 50) continue;
    const source = str(r.sessionSource);
    const medium = str(r.sessionMedium);
    if (!source || source === '(direct)' || source === '(not set)') continue;
    if (medium === 'organic' || medium === 'ai-assistant') continue;
    const newRatio = n(r.newUsers) / sessions;
    const avgEngSec = n(r.userEngagementDuration) / sessions;
    const pvPerSession = n(r.screenPageViews) / sessions;
    const engagementRate = n(r.engagedSessions) / sessions;
    if (newRatio >= 0.85 && avgEngSec < 3 && pvPerSession <= 1.1) {
      out.push({
        id: `ref:${source}:${medium}`,
        kind: 'referral_spam',
        label: `${source} / ${medium}`,
        sessions,
        users: n(r.activeUsers),
        engagementRate,
        avgEngSec,
        pvPerSession,
      });
      if (out.length >= 6) break;
    }
  }
  return out;
}

export function detectResolutionClusters(
  rows: MetricRow[],
): BotClusterSummary[] {
  const headless = new Set<string>(HEADLESS_RESOLUTIONS);
  const mobileEmu = new Set<string>(MOBILE_EMULATOR_RESOLUTIONS);
  const out: BotClusterSummary[] = [];
  for (const r of rows) {
    const sessions = n(r.sessions);
    if (sessions < 20) continue;
    const res = str(r.screenResolution);
    const avgEngSec = n(r.userEngagementDuration) / sessions;
    const pvPerSession = n(r.screenPageViews) / sessions;
    const engagementRate = n(r.engagedSessions) / sessions;
    if (headless.has(res)) {
      out.push({
        id: `res:${res}`,
        kind: 'headless_resolution',
        label: res,
        sessions,
        users: n(r.activeUsers),
        engagementRate,
        avgEngSec,
        pvPerSession,
      });
    } else if (mobileEmu.has(res) && avgEngSec < 12 && engagementRate < 0.25) {
      out.push({
        id: `mob:${res}`,
        kind: 'mobile_emulator',
        label: res,
        sessions,
        users: n(r.activeUsers),
        engagementRate,
        avgEngSec,
        pvPerSession,
      });
    }
  }
  return out;
}

const eq = (fieldName: string, value: string) => ({
  filter: {
    fieldName,
    stringFilter: { matchType: 'EXACT', value, caseSensitive: true },
  },
});

const inList = (fieldName: string, values: readonly string[]) => ({
  filter: {
    fieldName,
    inListFilter: { values: [...values], caseSensitive: true },
  },
});

export function andFilter(...filters: unknown[]) {
  const list = filters.filter(Boolean);
  if (!list.length) return undefined;
  if (list.length === 1) return list[0];
  return { andGroup: { expressions: list } };
}

/**
 * Builds a GA4 dimensionFilter matching suspected bot/automated traffic.
 * Uses at most 6 unique dimensions (screenResolution, sessionDefaultChannelGroup,
 * newVsReturning, browser, country, operatingSystemWithVersion), so combining it
 * with hostName + any 2-dimension report table never exceeds GA4's 9-dimension limit.
 */
export function buildBotExpression(
  behavioralClusters: BehavioralClusterSpec[] = [],
  { sourceQuery = false }: { sourceQuery?: boolean } = {},
) {
  const directMatch = sourceQuery
    ? eq('sessionSource', '(direct)')
    : eq('sessionDefaultChannelGroup', 'Direct');
  const expressions: unknown[] = [
    inList('screenResolution', HEADLESS_RESOLUTIONS),
    {
      andGroup: {
        expressions: [
          inList('screenResolution', MOBILE_EMULATOR_RESOLUTIONS),
          directMatch,
          eq('newVsReturning', 'new'),
        ],
      },
    },
    inList('browser', BAD_BROWSERS),
  ];

  for (const c of behavioralClusters.slice(0, 5)) {
    if (sourceQuery && c.channel !== 'Direct') continue;
    expressions.push({
      andGroup: {
        expressions: [
          eq('screenResolution', c.screenResolution),
          sourceQuery
            ? eq('sessionSource', '(direct)')
            : eq('sessionDefaultChannelGroup', c.channel),
          eq('country', c.country),
          eq('operatingSystemWithVersion', c.osVersion),
          eq('browser', c.browser),
          eq('newVsReturning', c.newVsReturning),
        ],
      },
    });
  }

  return { orGroup: { expressions } };
}

export const GA4_MAX_DIMENSIONS = 9;

export function countFilterDimensions(
  filter: unknown,
  out = new Set<string>(),
): Set<string> {
  if (!filter || typeof filter !== 'object') return out;
  const o = filter as Record<string, unknown>;
  if (typeof o.fieldName === 'string' && o.fieldName) out.add(o.fieldName);
  for (const v of Object.values(o)) {
    if (Array.isArray(v)) v.forEach((item) => countFilterDimensions(item, out));
    else if (v && typeof v === 'object') countFilterDimensions(v, out);
  }
  return out;
}

export function buildTrafficFilter({
  trafficMode,
  hosts,
  nonProdHosts,
  behavioralClusters,
  sourceQuery = false,
  queryDimensions,
}: {
  trafficMode: TrafficMode;
  hosts: string[];
  nonProdHosts: string[];
  behavioralClusters: BehavioralClusterSpec[];
  sourceQuery?: boolean;
  queryDimensions?: readonly string[];
}) {
  const hostFilter = hosts.length
    ? inList('hostName', hosts)
    : trafficMode === 'human' && nonProdHosts.length
      ? { notExpression: inList('hostName', nonProdHosts) }
      : undefined;

  if (trafficMode === 'all') {
    if (!queryDimensions) return hostFilter;
    const base = new Set(queryDimensions.filter(Boolean));
    return hostFilter &&
      new Set([...base, ...countFilterDimensions(hostFilter)]).size <=
        GA4_MAX_DIMENSIONS
      ? hostFilter
      : undefined;
  }

  const wrap = (botExpr: unknown) =>
    trafficMode === 'bot'
      ? andFilter(hostFilter, botExpr)
      : andFilter(hostFilter, { notExpression: botExpr });

  const full = wrap(buildBotExpression(behavioralClusters, { sourceQuery }));
  if (!queryDimensions) return full;

  const base = new Set(queryDimensions.filter(Boolean));
  const fits = (filter: unknown) =>
    new Set([...base, ...countFilterDimensions(filter)]).size <=
    GA4_MAX_DIMENSIONS;

  if (fits(full)) return full;

  // When the query already references sessionSource (e.g., sourceMedium / AI drill-down,
  // event source attribution, AI traffic), swapping Direct channel -> sessionSource='(direct)'
  // saves one unique dimension while preserving Layer 1 and Direct Layer 2 clusters.
  if (!sourceQuery && base.has('sessionSource')) {
    const sourceFull = wrap(
      buildBotExpression(behavioralClusters, { sourceQuery: true }),
    );
    if (fits(sourceFull)) return sourceFull;
  }

  // For 3+ non-overlapping query dimensions (e.g., row drill-downs on city, language, or
  // deviceModel where date + 2 key dims + 7 filter dims = 10), keep hostName + Layer 1
  // deterministic rules (5 dims) so GA4 never rejects the request with HTTP 400.
  if (behavioralClusters.length > 0) {
    const layer1 = wrap(
      buildBotExpression([], {
        sourceQuery: sourceQuery || base.has('sessionSource'),
      }),
    );
    if (fits(layer1)) return layer1;
  }

  return hostFilter && fits(hostFilter) ? hostFilter : undefined;
}
