import { $t, getCurrentLocale } from '#i18n';
import { formatCount, formatDuration, formatPercent } from '#lib/format';
import { isAutomaticGa4Event } from '../../../shared/event-taxonomy.js';
import type { ChangeTables } from './drivers';
import type { SavedCopy } from '../../../shared/google-cache.js';
// 访问 (GA4): the shapes the server answers with (server/nocoreach/website-report.ts), the metrics as GA4 names and
// computes them, and how dimension values read in the page's language.

export type Values = {
  users?: number;
  newUsers?: number;
  sessions?: number;
  engaged?: number;
  duration?: number;
  views?: number;
  events?: number;
  keyEvents?: number;
  keyEventRate?: number;
};
export type Query = {
  keyword: string;
  clicks: number;
  impressions: number;
  position: number;
};
export type Row = Values & {
  key: string;
  dims: Record<string, string>;
  title?: string;
  ai?: string;
  queries?: Query[];
};
export type TrafficMode = 'all' | 'human' | 'bot';
export type IntegrityHost = {
  host: string;
  isNonProd: boolean;
  totalSessions: number;
  humanSessions: number;
  botSessions: number;
  botShare: number;
  humanEngagementRate: number;
  views: number;
  keyEvents: number;
};
export type IntegrityCluster = {
  id: string;
  kind:
    | 'headless_resolution'
    | 'mobile_emulator'
    | 'behavioral_cluster'
    | 'referral_spam'
    | 'bad_browser';
  label: string;
  detail?: string;
  sessions: number;
  users: number;
  engagementRate: number;
  avgEngSec: number;
  pvPerSession: number;
};
export type IntegrityBotPage = {
  host: string;
  path: string;
  sessions: number;
  avgEngSec: number;
  engagementRate: number;
  keyEvents: number;
};
export type IntegrityDay = {
  date: string;
  humanSessions: number;
  botSessions: number;
  totalSessions: number;
  botShare: number;
  humanUsers: number;
  botUsers: number;
};
export type IntegrityReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  settledThrough?: string | null;
  window?: Window;
  summary?: {
    total: Values;
    human: Values;
    bot: Values;
    nonProd: { sessions: number; users: number; views: number };
    botShare: number;
    botUserShare: number;
    botKeyEventShare: number;
  };
  daily?: IntegrityDay[];
  hosts?: IntegrityHost[];
  clusters?: IntegrityCluster[];
  botLandingPages?: IntegrityBotPage[];
};
export type TableName =
  | 'channel'
  | 'sourceMedium'
  | 'campaign'
  | 'landing'
  | 'page'
  | 'event'
  | 'newVsReturning'
  | 'device'
  | 'resolution'
  | 'deviceModel'
  | 'country'
  | 'city'
  | 'language'
  | 'browser'
  | 'browserVersion'
  | 'os'
  | 'osVersion';
export type Window = {
  start: string;
  end: string;
  days: number;
  previousStart: string;
  previousEnd: string;
};
export type Day = Values & { date: string };
export type Report = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  settledThrough?: string | null;
  /** The days of the Search Console queries on page rows: synced, finalized data that ends before `cutoff`. */
  queriesWindow?: { start: string; end: string } | null;
  window?: Window;
  totals?: { current: Values | null; previous: Values | null };
  daily?: Day[];
  previousDaily?: Day[];
  tables?: Partial<Record<TableName, Row[]>>;
  missing?: TableName[];
  /** Channels, pages and landing pages with both periods, for where a change came from (drivers.ts). */
  changes?: ChangeTables;
};
export type EventTopPage = {
  host: string;
  path: string;
  events: number;
  users: number;
  keyEvents: number;
};
export type EventTopChannel = {
  channel: string;
  events: number;
  users: number;
  keyEvents: number;
};
export type RowDetail = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  /** Days after this one were still being processed by GA4 when the row was read. */
  settledThrough?: string | null;
  window?: Window;
  daily?: Day[];
  previousDaily?: Day[];
  totals?: { current: Values | null; previous: Values | null };
  /** Event breakdown: top pages and channels triggering this event. */
  topPages?: EventTopPage[];
  topChannels?: EventTopChannel[];
};
export const isAutomaticEvent = (name: string) => isAutomaticGa4Event(name);
export type TodayTotals = {
  users: number;
  views: number;
  sessions: number;
  keyEvents: number;
};
export type Today = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  timeZone: string;
  date: string;
  lastWeekDate: string;
  time: string;
  /** False when GA4's time zone lookup failed and the hours are read as UTC. */
  timeZoneConfirmed?: boolean;
  /** The figures and comparison stop before this hour; GA4 is still filling in the hours from here to `reached`. */
  through: number;
  /** One past the last hour GA4 has data for today. */
  reached?: number;
  hours: {
    hour: number;
    today: number | null;
    yesterday: number;
    lastWeek: number;
  }[];
  totals: {
    today: TodayTotals | null;
    yesterday: TodayTotals | null;
    lastWeek: TodayTotals | null;
  };
  fullDay: { yesterday: number; lastWeek: number };
  sources: {
    source: string;
    medium: string;
    sessions: number;
    users: number;
    ai: string | null;
  }[];
  trafficMode?: TrafficMode;
  hosts?: string[];
};
export type Realtime = {
  connected: boolean;
  cacheExpiresAt?: number;
  fetchedAt: string;
  users: number;
  views: number;
  eventCount: number;
  keyEvents: number;
  perMinute: number[];
  pages: { title: string; users: number; views: number }[];
  countries: { id: string; name: string; users: number }[];
  cities: { name: string; countryId: string; users: number }[];
  devices: { name: string; users: number }[];
  events: { name: string; count: number }[];
  /** Queries GA4 refused, left out on their own, with Google's reason. */
  missing?: { part: string; reason: string }[];
  /** Read for the card only: the figures and the minutes, with empty lists (server/nocoreach/website-report.ts). */
  summary?: boolean;
};

export type AcquisitionExtraReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  settledThrough?: string | null;
  window?: Window;
  tables?: {
    firstChannel?: Row[];
    firstSourceMedium?: Row[];
    firstCampaign?: Row[];
    referrerUrl?: Row[];
    utmContent?: Row[];
    utmTerm?: Row[];
  };
};

export type PageFlowEdge = {
  referrer: string;
  path: string;
  views: number;
  users: number;
  sessions: number;
};

export type PageFlowReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  window?: Window;
  edges?: PageFlowEdge[];
  internalHosts?: string[];
};

export type RetentionReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  window?: Window;
  stickiness?: {
    date: string;
    dau: number;
    wau: number;
    mau: number;
    dauPerMau: number;
    wauPerMau: number;
    dauPerWau: number;
  }[];
  heatmap?: {
    dayOfWeek: number;
    hour: number;
    sessions: number;
    users: number;
    views: number;
    engaged: number;
  }[];
  weeklyCohort?: { cohort: string; total: number; offsets: (number | null)[] }[];
  dailyCohort?: { cohort: string; total: number; offsets: (number | null)[] }[];
};

export type DemographicsReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  window?: Window;
  thresholded?: boolean;
  tables?: {
    age?: Row[];
    gender?: Row[];
    interest?: Row[];
  };
};

export type AdsRow = {
  key: string;
  cost: number;
  clicks: number;
  impressions: number;
  cpc: number | null;
  ctr: number | null;
  sessions: number;
  engaged: number;
  keyEvents: number;
  revenue: number;
  roas: number | null;
};

export type AdsRevenueReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  window?: Window;
  currencyCode?: string;
  summary?: {
    cost: number;
    clicks: number;
    impressions: number;
    cpc: number | null;
    ctr: number | null;
    revenue: number;
    purchaseRevenue: number;
    transactions: number;
    roas: number | null;
    keyEvents: number;
  };
  campaigns?: AdsRow[];
  adGroups?: AdsRow[];
  keywords?: AdsRow[];
  revenueByChannel?: {
    channel: string;
    sessions: number;
    users: number;
    transactions: number;
    revenue: number;
    purchaseRevenue: number;
    keyEvents: number;
  }[];
};

const ratio = (a?: number | null, b?: number | null) =>
  a == null || !b ? null : a / b;
export type Format = 'count' | 'percent' | 'duration' | 'decimal';
export type MetricKey =
  | 'users'
  | 'newUsers'
  | 'sessions'
  | 'views'
  | 'engagementRate'
  | 'engagementTime'
  | 'sessionTime'
  | 'keyEvents'
  | 'keyEventRate'
  | 'eventsPerSession'
  | 'events'
  | 'viewsPerUser'
  | 'eventsPerUser';
// Labels are translation keys, translated where they are shown; the glossary explains them under the same keys.
export const METRICS: Record<
  MetricKey,
  { label: string; of: (v: Values) => number | null; format: Format }
> = {
  users: {
    label: 'dataWebsite.activeUsers',
    of: (v) => v.users ?? null,
    format: 'count',
  },
  newUsers: {
    label: 'dataWebsite.newUsers',
    of: (v) => v.newUsers ?? null,
    format: 'count',
  },
  sessions: {
    label: 'dataWebsite.sessions',
    of: (v) => v.sessions ?? null,
    format: 'count',
  },
  views: {
    label: 'common.viewCount',
    of: (v) => v.views ?? null,
    format: 'count',
  },
  engagementRate: {
    label: 'dataWebsite.engagementRate',
    of: (v) => ratio(v.engaged, v.sessions),
    format: 'percent',
  },
  engagementTime: {
    label: 'dataWebsite.averageEngagementTime',
    of: (v) => ratio(v.duration, v.users),
    format: 'duration',
  },
  sessionTime: {
    label: 'dataWebsite.engagementTimePerSession',
    of: (v) => ratio(v.duration, v.sessions),
    format: 'duration',
  },
  keyEvents: {
    label: 'common.keyEvents',
    of: (v) => v.keyEvents ?? null,
    format: 'count',
  },
  keyEventRate: {
    label: 'dataWebsite.keyEventRate',
    of: (v) => v.keyEventRate ?? null,
    format: 'percent',
  },
  eventsPerSession: {
    label: 'dataWebsite.eventsPerSession',
    of: (v) => ratio(v.events, v.sessions),
    format: 'decimal',
  },
  events: {
    label: 'dataWebsite.eventCount',
    of: (v) => v.events ?? null,
    format: 'count',
  },
  viewsPerUser: {
    label: 'dataWebsite.viewsPerUser',
    of: (v) => ratio(v.views, v.users),
    format: 'decimal',
  },
  eventsPerUser: {
    label: 'dataWebsite.eventsPerUser',
    of: (v) => ratio(v.events, v.users),
    format: 'decimal',
  },
};
// GA4's home: the eight figures above the line, each one switching the line to itself.
export const KPI_KEYS: MetricKey[] = [
  'users',
  'newUsers',
  'sessions',
  'views',
  'engagementRate',
  'engagementTime',
  'keyEvents',
  'keyEventRate',
];

export const count = (v: number | null | undefined) =>
  formatCount(v == null ? v : Math.round(v));
export function show(v: number | null | undefined, format: Format): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (format === 'percent') return formatPercent(v);
  if (format === 'duration') return formatDuration(v);
  if (format === 'decimal') return v.toFixed(2);
  return count(v);
}
// A chart tooltip's title: the day, and the day of the period before it is drawn against.
export function dayLabel(
  day: unknown,
  items?: readonly { payload?: unknown }[],
): string {
  const previous = (
    items?.[0]?.payload as { previousDate?: string } | undefined
  )?.previousDate;
  return `${typeof day === 'string' ? day : ''}${previous ? $t('common.previousPeriod', { 0: previous }) : ''}`;
}
// Each period's own days. A report cached before the server kept them apart carries the other period's days at zero,
// which drew the comparison line over the wrong days and dropped both lines to zero where the periods meet.
export function ownDays(
  window: Window | undefined,
  daily: Day[] | undefined,
  previousDaily: Day[] | undefined,
): { current: Day[]; previous: Day[] } {
  if (!window) return { current: daily ?? [], previous: previousDaily ?? [] };
  return {
    current: (daily ?? []).filter((d) => d.date >= window.start),
    previous: (previousDaily ?? []).filter(
      (d) => d.date >= window.previousStart && d.date <= window.previousEnd,
    ),
  };
}
// One figure per day against the same day of the period before. Days after `settled` are still being processed by
// GA4: they go to `fresh`, drawn dotted, which starts on the last settled day so the two lines meet.
export function trendPoints(
  days: { current: Day[]; previous: Day[] },
  of: (v: Values) => number | null,
  settled: string | null | undefined,
) {
  const points = days.current.map((d, i) => {
    const before = days.previous[i],
      value = of(d);
    return {
      date: d.date,
      value: !settled || d.date <= settled ? value : null,
      fresh: settled && d.date >= settled ? value : null,
      previous: before ? of(before) : null,
      previousDate: before?.date ?? '',
    };
  });
  return {
    points,
    fresh: Boolean(settled) && points.some((p) => p.date > settled!),
  };
}
export const change = (now: number | null, before: number | null) =>
  now == null || before == null || before === 0
    ? null
    : (now - before) / before;

// GA4's default channel groups, as GA4's Chinese interface names them.
const CHANNELS: Record<string, string> = {
  'Organic Search': 'dataWebsite.channelOrganicSearch',
  Direct: 'dataWebsite.channelDirect',
  Referral: 'dataWebsite.channelReferral',
  'Organic Social': 'dataWebsite.channelOrganicSocial',
  'Organic Video': 'dataWebsite.channelOrganicVideo',
  'Organic Shopping': 'dataWebsite.channelOrganicShopping',
  Email: 'dataWebsite.channelEmail',
  'Paid Search': 'dataWebsite.channelPaidSearch',
  'Paid Social': 'dataWebsite.channelPaidSocial',
  'Paid Video': 'dataWebsite.channelPaidVideo',
  'Paid Shopping': 'dataWebsite.channelPaidShopping',
  'Paid Other': 'dataWebsite.channelPaidOther',
  Display: 'dataWebsite.channelDisplay',
  'Cross-network': 'dataWebsite.channelCrossNetwork',
  Affiliates: 'dataWebsite.channelAffiliates',
  SMS: 'dataWebsite.channelSms',
  'Mobile Push Notifications': 'dataWebsite.channelMobilePush',
  Audio: 'dataWebsite.channelAudio',
  'AI Assistant': 'dataWebsite.channelAiAssistant',
  Unassigned: 'dataWebsite.channelUnassigned',
};
const DEVICES: Record<string, string> = {
  desktop: 'dataWebsite.deviceDesktop',
  mobile: 'dataWebsite.deviceMobile',
  tablet: 'dataWebsite.deviceTablet',
  'smart tv': 'dataWebsite.deviceSmartTv',
};
const SPECIAL: Record<string, string> = {
  '(not set)': 'dataWebsite.notSet',
  '(direct)': 'dataWebsite.direct',
  '(none)': 'dataWebsite.none',
  '(organic)': 'dataWebsite.organic',
  '(referral)': 'dataWebsite.referral',
  '(other)': 'dataWebsite.other',
  '(data deleted)': 'dataWebsite.dataDeleted',
};
export const special = (v: string) =>
  SPECIAL[v] ? $t(SPECIAL[v]) : v || $t('dataWebsite.notSet');
export const channelName = (v: string) =>
  CHANNELS[v] ? $t(CHANNELS[v]) : special(v);
// The AIs that go by another name in Chinese (server/nocoreach/ai-providers.ts names each AI in English); the others
// are called the same everywhere.
const AI_NAMES: Record<string, string> = {
  Doubao: 'aiTraffic.nameDoubao',
  Qwen: 'aiTraffic.nameQwen',
  Yuanbao: 'aiTraffic.nameYuanbao',
  ERNIE: 'aiTraffic.nameErnie',
  Metaso: 'aiTraffic.nameMetaso',
  'Zhipu Qingyan': 'aiTraffic.nameZhipuQingyan',
};
export const aiName = (v: string) => (AI_NAMES[v] ? $t(AI_NAMES[v]) : v);
export const deviceName = (v: string) =>
  DEVICES[v] ? $t(DEVICES[v]) : special(v);
export const visitorName = (v: string) =>
  v === 'new'
    ? $t('dataWebsite.newVisitor')
    : v === 'returning'
      ? $t('dataWebsite.returningVisitor')
      : special(v);
const display = (type: 'region' | 'language') => {
  try {
    return new Intl.DisplayNames([getCurrentLocale()], { type });
  } catch {
    return null;
  }
};
export function regionName(id: string | undefined, fallback: string): string {
  if (!id || id === '(not set)') return special(fallback);
  try {
    return display('region')?.of(id) || fallback;
  } catch {
    return fallback;
  }
}
export function languageName(
  code: string | undefined,
  fallback: string,
): string {
  if (!code || code === '(not set)') return special(fallback);
  try {
    return display('language')?.of(code) || fallback;
  } catch {
    return fallback;
  }
}
// The report each table is, for the note naming the ones GA4 did not return.
export const TABLE_LABELS: Record<TableName, string> = {
  channel: 'dataWebsite.channel',
  sourceMedium: 'dataWebsite.sourceMedium',
  campaign: 'dataWebsite.campaign',
  landing: 'dataWebsite.landingPage',
  page: 'common.page',
  event: 'dataWebsite.eventName',
  newVsReturning: 'dataWebsite.newVsReturning',
  device: 'dataWebsite.device',
  resolution: 'dataWebsite.screenResolution',
  deviceModel: 'dataWebsite.deviceModel',
  country: 'dataWebsite.countryRegion',
  city: 'dataWebsite.city',
  language: 'dataWebsite.language',
  browser: 'dataWebsite.browser',
  browserVersion: 'dataWebsite.browserVersion',
  os: 'dataWebsite.operatingSystem',
  osVersion: 'dataWebsite.osVersion',
};
