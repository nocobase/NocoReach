import {
  ChartLegend,
  TrendChart,
  ChartArea as Area,
  ChartLine as Line,
} from '#components/reach/chart-legend';
import type { Range } from '../range-state';
import { $t, $tj } from '#i18n';
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../../shared/ga4-cache.js';
// 访问 · the report tables, after GA4's Reports (2026-10-14): 流量获取 (channel, source / medium, campaign, AI 助手),
// 着陆页, 页面, 事件, 地区 (country, city, language) and 技术 (device, browser, OS), each with GA4's columns for it. A row
// opens its detail: its days against the period before, every figure with its change, and for pages the search queries.
// Ticked sources go to the Agent as before (看懂这些访问), ticked pages and landing pages as 优化现有页面.
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { createColumnHelper, type ColumnDef } from '@tanstack/react-table';
import { ArrowUpRight, Search } from 'lucide-react';
import {
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { Button } from '#components/ui/button';
import { Card } from '#components/ui/card';
import { Input } from '#components/ui/input';
import { TabsTrigger } from '#components/ui/tabs';
import {
  DataTable,
  makeSelectionColumn,
  useDataTable,
  useSelectionAnchor,
} from '#components/seo/data-table';
import { DataTableTabs } from '#components/seo/data-table-toolbar';
import { TablePagination } from '#components/seo/table-pagination';
import { SortableHeader } from '#components/seo/sortable-header';
import { useHandOffSource } from '#components/reach/hand-off-slot';
import { WithInfo } from '#components/reach/info-tip';
import {
  ListSkeleton,
  InlineError,
  SavedReportNote,
} from '#components/reach/states';
import { savedCopyNote } from '../../../shared/google-cache.js';
import { Segmented } from '#components/reach/segmented';
import { Tag } from '#components/reach/tag';
import { AdsRevenuePanel } from './ads-revenue';
import { PageFlowExplorer } from './page-flow';
import { RetentionTabPanel } from './retention';
import { Delta } from '#components/reach/delta';
import { formatDate, formatPercent } from '#lib/format';
import { safeLink } from '../analytics';
import { DetailDrawer } from '../detail-drawer';
import { help } from '../glossary';
import { SectionHandOff } from '../section-hand-off';
import {
  visitPageDraft,
  visitPagesDraft,
  visitSourcesDraft,
} from '../seo-hand-off';
import { useFreshData } from '../workspace-cache';
import { eventDisplay } from '../data-events/model';
import {
  aiName,
  change,
  channelName,
  dayLabel,
  count,
  deviceName,
  isAutomaticEvent,
  languageName,
  METRICS,
  ownDays,
  regionName,
  show,
  special,
  trendPoints,
  type AcquisitionExtraReport,
  type DemographicsReport,
  type IntegrityHost,
  type IntegrityReport,
  type MetricKey,
  type Report,
  type Row,
  type RowDetail,
  type TableName,
  type TrafficMode,
  type Values,
} from './model';

type ViewId =
  | 'channel'
  | 'sourceMedium'
  | 'campaign'
  | 'ai'
  | 'referrerUrl'
  | 'utmContent'
  | 'utmTerm'
  | 'landing'
  | 'page'
  | 'flow'
  | 'event'
  | 'country'
  | 'city'
  | 'language'
  | 'age'
  | 'gender'
  | 'interest'
  | 'device'
  | 'resolution'
  | 'deviceModel'
  | 'browser'
  | 'browserVersion'
  | 'os'
  | 'osVersion';
// `label` is a translation key.
type View = {
  id: ViewId;
  label: string;
  table: TableName | 'extra';
  extraKey?: string;
  drawerDisabled?: boolean;
  text: (r: Row) => string;
  name?: (r: Row) => ReactNode;
};
const path = (v: string) => v || '/';
const VIEWS: Record<ViewId, View> = {
  channel: {
    id: 'channel',
    label: 'dataWebsite.channel',
    table: 'channel',
    text: (r) =>
      channelName(
        r.dims.sessionDefaultChannelGroup ||
          r.dims.firstUserDefaultChannelGroup ||
          '',
      ),
  },
  sourceMedium: {
    id: 'sourceMedium',
    label: 'dataWebsite.sourceMedium',
    table: 'sourceMedium',
    text: (r) =>
      `${special(r.dims.sessionSource || r.dims.firstUserSource || '')} / ${special(r.dims.sessionMedium || r.dims.firstUserMedium || '')}`,
    name: (r) => (
      <span className='flex items-center gap-1.5'>
        {special(r.dims.sessionSource || r.dims.firstUserSource || '')}
        <span className='text-muted-foreground'>
          / {special(r.dims.sessionMedium || r.dims.firstUserMedium || '')}
        </span>
        {r.ai ? <Tag tone='violet'>{aiName(r.ai)}</Tag> : null}
      </span>
    ),
  },
  campaign: {
    id: 'campaign',
    label: 'dataWebsite.campaign',
    table: 'campaign',
    text: (r) =>
      special(
        r.dims.sessionCampaignName || r.dims.firstUserCampaignName || '',
      ),
  },
  ai: {
    id: 'ai',
    label: 'dataWebsite.aiAssistants',
    table: 'sourceMedium',
    text: (r) =>
      `${aiName(r.ai ?? '')} ${r.dims.sessionSource} / ${r.dims.sessionMedium}`,
    name: (r) => (
      <span className='flex items-center gap-1.5'>
        <Tag tone='violet'>{aiName(r.ai ?? '')}</Tag>
        {special(r.dims.sessionSource)}
        <span className='text-muted-foreground'>
          / {special(r.dims.sessionMedium)}
        </span>
      </span>
    ),
  },
  referrerUrl: {
    id: 'referrerUrl',
    label: 'dataWebsite.referrerUrl',
    table: 'extra',
    extraKey: 'referrerUrl',
    drawerDisabled: true,
    text: (r) => special(r.dims.pageReferrer),
    name: (r) => {
      const url = r.dims.pageReferrer || '';
      const href = safeLink(url);
      return href ? (
        <a
          href={href}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex max-w-md items-center gap-1 truncate font-mono text-xs text-primary hover:underline'
          title={url}
        >
          <span className='truncate'>{url.replace(/^https?:\/\//i, '')}</span>
          <ArrowUpRight className='size-3 shrink-0' />
        </a>
      ) : (
        special(url)
      );
    },
  },
  utmContent: {
    id: 'utmContent',
    label: 'dataWebsite.utmContent',
    table: 'extra',
    extraKey: 'utmContent',
    drawerDisabled: true,
    text: (r) => special(r.dims.sessionManualAdContent),
  },
  utmTerm: {
    id: 'utmTerm',
    label: 'dataWebsite.utmTerm',
    table: 'extra',
    extraKey: 'utmTerm',
    drawerDisabled: true,
    text: (r) => special(r.dims.sessionManualTerm),
  },
  landing: {
    id: 'landing',
    label: 'dataWebsite.landingPage',
    table: 'landing',
    text: (r) => special(path(r.dims.landingPagePlusQueryString)),
  },
  page: {
    id: 'page',
    label: 'common.page',
    table: 'page',
    text: (r) => `${path(r.key)} ${r.title || ''}`,
    name: (r) => (
      <span className='flex min-w-0 flex-col'>
        <span className='truncate'>{path(r.key)}</span>
        {r.title ? (
          <span className='truncate text-xs text-muted-foreground'>
            {r.title}
          </span>
        ) : null}
      </span>
    ),
  },
  flow: {
    id: 'flow',
    label: 'dataWebsite.pageFlow',
    table: 'extra',
    drawerDisabled: true,
    text: () => '',
  },
  event: {
    id: 'event',
    label: 'dataWebsite.eventName',
    table: 'event',
    text: (r) => {
      const disp = eventDisplay(r.dims.eventName);
      return `${disp.label} ${r.dims.eventName}`;
    },
    name: (r) => {
      const eventName = r.dims.eventName;
      const disp = eventDisplay(eventName);
      const auto = isAutomaticEvent(eventName);
      const suspectKey =
        Boolean(r.keyEvents) && (auto || /page_?view/i.test(eventName));
      return (
        <span className='flex flex-col gap-0.5'>
          <span className='flex flex-wrap items-center gap-1.5'>
            <span className='font-medium text-foreground'>{disp.label}</span>
            <code className='rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground'>
              {eventName}
            </code>
            {r.keyEvents ? (
              <Tag tone='green'>{$t('common.keyEvents')}</Tag>
            ) : null}
            {auto ? (
              <Tag tone='slate'>{$t('dataWebsite.eventAutoTag')}</Tag>
            ) : (
              <Tag tone='blue'>{$t('dataWebsite.eventCustomTag')}</Tag>
            )}
            {suspectKey ? (
              <Tag tone='amber'>{$t('dataWebsite.qualitySuspect')}</Tag>
            ) : null}
          </span>
          {disp.description ? (
            <span className='text-[11px] text-muted-foreground'>
              {disp.description}
            </span>
          ) : null}
        </span>
      );
    },
  },
  country: {
    id: 'country',
    label: 'dataWebsite.countryRegion',
    table: 'country',
    text: (r) => regionName(r.dims.countryId, r.dims.country),
  },
  city: {
    id: 'city',
    label: 'dataWebsite.city',
    table: 'city',
    text: (r) => `${special(r.dims.city)} ${regionName(r.dims.countryId, '')}`,
    name: (r) => (
      <span>
        {special(r.dims.city)}
        <span className='text-muted-foreground'>
          {' '}
          · {regionName(r.dims.countryId, '')}
        </span>
      </span>
    ),
  },
  language: {
    id: 'language',
    label: 'dataWebsite.language',
    table: 'language',
    text: (r) => languageName(r.dims.languageCode, r.dims.language),
  },
  age: {
    id: 'age',
    label: 'dataWebsite.demoAge',
    table: 'extra',
    extraKey: 'age',
    drawerDisabled: true,
    text: (r) => special(r.dims.userAgeBracket),
  },
  gender: {
    id: 'gender',
    label: 'dataWebsite.demoGender',
    table: 'extra',
    extraKey: 'gender',
    drawerDisabled: true,
    text: (r) => special(r.dims.userGender),
  },
  interest: {
    id: 'interest',
    label: 'dataWebsite.demoInterest',
    table: 'extra',
    extraKey: 'interest',
    drawerDisabled: true,
    text: (r) => special(r.dims.brandingInterest),
  },
  device: {
    id: 'device',
    label: 'dataWebsite.device',
    table: 'device',
    text: (r) => deviceName(r.dims.deviceCategory),
  },
  resolution: {
    id: 'resolution',
    label: 'dataWebsite.screenResolution',
    table: 'resolution',
    text: (r) =>
      `${special(r.dims.screenResolution)} ${deviceName(r.dims.deviceCategory)}`,
    name: (r) => (
      <span className='inline-flex items-center gap-1.5'>
        <span className='font-mono'>{special(r.dims.screenResolution)}</span>
        <Tag tone='slate'>{deviceName(r.dims.deviceCategory)}</Tag>
      </span>
    ),
  },
  deviceModel: {
    id: 'deviceModel',
    label: 'dataWebsite.deviceModel',
    table: 'deviceModel',
    text: (r) => {
      const brand = r.dims.mobileDeviceBranding;
      const model = r.dims.mobileDeviceModel;
      if (brand && model) return `${brand} · ${model}`;
      if (model) return model;
      if (brand) return `${brand} · ${$t('dataWebsite.desktopOrUnknownModel')}`;
      return special('');
    },
    name: (r) => {
      const brand = r.dims.mobileDeviceBranding;
      const model = r.dims.mobileDeviceModel;
      if (brand && model) {
        return (
          <span>
            {brand}
            <span className='text-muted-foreground'> · {model}</span>
          </span>
        );
      }
      if (model) return model;
      if (brand) {
        return (
          <span>
            {brand}
            <span className='text-muted-foreground'>
              {' '}
              · {$t('dataWebsite.desktopOrUnknownModel')}
            </span>
          </span>
        );
      }
      return special('');
    },
  },
  browser: {
    id: 'browser',
    label: 'dataWebsite.browser',
    table: 'browser',
    text: (r) => special(r.dims.browser),
  },
  browserVersion: {
    id: 'browserVersion',
    label: 'dataWebsite.browserVersion',
    table: 'browserVersion',
    text: (r) =>
      `${special(r.dims.browser)} ${r.dims.browserVersion ? r.dims.browserVersion : ''}`.trim(),
    name: (r) => (
      <span>
        {special(r.dims.browser)}
        {r.dims.browserVersion ? (
          <span className='ml-1.5 font-mono text-xs text-muted-foreground'>
            {r.dims.browserVersion}
          </span>
        ) : null}
      </span>
    ),
  },
  os: {
    id: 'os',
    label: 'dataWebsite.operatingSystem',
    table: 'os',
    text: (r) => special(r.dims.operatingSystem),
  },
  osVersion: {
    id: 'osVersion',
    label: 'dataWebsite.osVersion',
    table: 'osVersion',
    text: (r) => special(r.dims.operatingSystemWithVersion),
  },
};
const AUDIENCE: MetricKey[] = [
  'users',
  'newUsers',
  'sessions',
  'engagementRate',
  'engagementTime',
  'keyEvents',
];
// GA4's reports and their columns; the first metric is the one rows are sorted by and the detail's line shows.
const TABS: {
  id: string;
  label: string;
  views: ViewId[];
  viewGroups?: ViewId[][];
  columns: MetricKey[];
  queries?: boolean;
  customPanel?: 'ads' | 'retention';
}[] = [
  {
    id: 'acquisition',
    label: 'dataWebsite.trafficAcquisition',
    views: [
      'channel',
      'sourceMedium',
      'campaign',
      'ai',
      'referrerUrl',
      'utmContent',
      'utmTerm',
    ],
    viewGroups: [
      ['channel', 'sourceMedium', 'campaign', 'ai'],
      ['referrerUrl', 'utmContent', 'utmTerm'],
    ],
    columns: [
      'sessions',
      'users',
      'engagementRate',
      'sessionTime',
      'eventsPerSession',
      'keyEvents',
      'keyEventRate',
    ],
  },
  {
    id: 'pages',
    label: 'dataWebsite.pagesReport',
    views: ['page', 'landing', 'flow'],
    viewGroups: [['page', 'landing', 'flow']],
    columns: [
      'views',
      'users',
      'viewsPerUser',
      'engagementTime',
      'events',
      'keyEvents',
    ],
    queries: true,
  },
  {
    id: 'ads',
    label: 'dataWebsite.adsAndRevenue',
    views: [],
    columns: [],
    customPanel: 'ads',
  },
  {
    id: 'retention',
    label: 'dataWebsite.retentionTab',
    views: [],
    columns: [],
    customPanel: 'retention',
  },
  {
    id: 'events',
    label: 'dataWebsite.eventsReport',
    views: ['event'],
    columns: ['events', 'users', 'eventsPerUser', 'keyEvents'],
  },
  {
    id: 'geo',
    label: 'dataWebsite.audience',
    views: ['country', 'city', 'language', 'age', 'gender', 'interest'],
    viewGroups: [
      ['country', 'city', 'language'],
      ['age', 'gender', 'interest'],
    ],
    columns: AUDIENCE,
  },
  {
    id: 'tech',
    label: 'dataWebsite.tech',
    views: [
      'device',
      'resolution',
      'deviceModel',
      'browser',
      'browserVersion',
      'os',
      'osVersion',
    ],
    viewGroups: [
      ['device', 'resolution', 'deviceModel'],
      ['browser', 'browserVersion'],
      ['os', 'osVersion'],
    ],
    columns: AUDIENCE,
  },
];
const PAGE_SIZES = [25, 50, 100] as const;
const right = {
  headerClassName: 'text-right',
  cellClassName: 'text-right tabular-nums',
} as const;
const helper = createColumnHelper<Row>();
const linkClass =
  'block max-w-md truncate text-left text-primary underline-offset-4 hover:underline';
const pct = (v: number | null) => formatPercent(v);
const fmtShare = (part?: number | null, total?: number | null) => {
  if (part == null || !total || total <= 0) return null;
  const ratio = part / total;
  if (!Number.isFinite(ratio) || ratio < 0) return null;
  return formatPercent(ratio);
};
function metricShare(
  tabId: string,
  key: MetricKey,
  row: Row,
  total?: Values | null,
): string | null {
  if (!total) return null;
  if (
    (tabId === 'acquisition' || tabId === 'landing' || tabId === 'geo' || tabId === 'tech') &&
    key === 'sessions'
  ) {
    return fmtShare(row.sessions, total.sessions);
  }
  if (tabId === 'pages' && key === 'views') {
    return fmtShare(row.views, total.views);
  }
  if (tabId === 'events' && key === 'events') {
    return fmtShare(row.events, total.events);
  }
  if ((tabId === 'events' || tabId === 'geo' || tabId === 'tech') && key === 'users') {
    return fmtShare(row.users, total.users);
  }
  return null;
}

type EventKindFilter = 'all' | 'custom' | 'key';
type ResolutionDeviceFilter = 'all' | 'desktop' | 'mobile' | 'tablet';
type DeviceModelFilter = 'models' | 'all';

export function ReportCard({
  report,
  rest,
  restError,
  onRetryRest,
  range,
  projectId,
  propertyId,
  toUrl,
  trafficMode = 'all',
  hosts = [],
  integrity,
  onToggleHost,
  onClearHosts,
}: {
  report: Report;
  /** The other tables (`websiteTables`), asked for once the page shows. */
  rest?: Report;
  restError?: unknown;
  /** Reads the other tables again at once, past the wait a failed read otherwise keeps. */
  onRetryRest?: () => void;
  range: Range;
  projectId?: number;
  propertyId?: string;
  toUrl: (page: string) => string;
  trafficMode?: TrafficMode;
  hosts?: string[];
  integrity?: IntegrityReport;
  onToggleHost?: (host: string) => void;
  onClearHosts?: () => void;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [eventFilter, setEventFilter] = useState<EventKindFilter>('all');
  const [acqScope, setAcqScope] = useState<'session' | 'firstUser'>('session');
  const [resDeviceFilter, setResDeviceFilter] =
    useState<ResolutionDeviceFilter>('all');
  const [modelFilter, setModelFilter] = useState<DeviceModelFilter>('models');
  const prodHosts = useMemo(
    () => (integrity?.hosts ?? []).filter((h) => !h.isNonProd),
    [integrity],
  );
  const nonProdHosts = useMemo(
    () => (integrity?.hosts ?? []).filter((h) => h.isNonProd),
    [integrity],
  );
  const showSitesTab = prodHosts.length > 0;
  const rawTabId = params.get('tab');
  // Preserve legacy `?tab=landing` deep links by routing them to Pages › Landing pages.
  const activeTabId = rawTabId === 'landing' ? 'pages' : rawTabId;
  const isSitesTab = showSitesTab && activeTabId === 'sites';
  const tab = TABS.find((t) => t.id === activeTabId) ?? TABS[0];
  const requestedBy =
    rawTabId === 'landing' && !params.get('by') ? 'landing' : params.get('by');
  const view =
    tab.views.length > 0
      ? VIEWS[
          (tab.views as string[]).includes(requestedBy || '')
            ? (requestedBy as ViewId)
            : tab.views[0]
        ]
      : VIEWS.channel;
  const supportsFirstUser =
    tab.id === 'acquisition' &&
    (view.id === 'channel' ||
      view.id === 'sourceMedium' ||
      view.id === 'campaign');
  const needsAcqExtra =
    !isSitesTab &&
    tab.id === 'acquisition' &&
    (view.id === 'referrerUrl' ||
      view.id === 'utmContent' ||
      view.id === 'utmTerm' ||
      (supportsFirstUser && acqScope === 'firstUser'));
  const needsDemographics =
    !isSitesTab &&
    tab.id === 'geo' &&
    (view.id === 'age' || view.id === 'gender' || view.id === 'interest');
  const extraFilterKey = `${trafficMode}:${hosts.join(',')}`;
  const {
    data: acqExtra,
    error: acqExtraError,
    reload: reloadAcqExtra,
  } = useFreshData<AcquisitionExtraReport>(
    needsAcqExtra && projectId
      ? `data-view:acq-extra:${projectId}:${propertyId}:${JSON.stringify(range)}:${extraFilterKey}:v1`
      : null,
    () =>
      api.action<AcquisitionExtraReport>(
        'nrDataViews',
        'websiteAcquisitionExtra',
        {
          method: 'POST',
          body: {
            projectId,
            ...range,
            ...(trafficMode !== 'all' ? { trafficMode } : {}),
            ...(hosts.length ? { hosts } : {}),
            acceptSaved: true,
          },
          unwrap: 'data',
        },
      ),
    {
      staleTime: GA4_HISTORY_CACHE_MS,
      retryDelay: GA4_PARTIAL_CACHE_MS,
      expiresAt: ga4CacheExpiry,
    },
  );
  const {
    data: demoData,
    error: demoError,
    reload: reloadDemo,
  } = useFreshData<DemographicsReport>(
    needsDemographics && projectId
      ? `data-view:demographics:${projectId}:${propertyId}:${JSON.stringify(range)}:${extraFilterKey}:v1`
      : null,
    () =>
      api.action<DemographicsReport>('nrDataViews', 'websiteDemographics', {
        method: 'POST',
        body: {
          projectId,
          ...range,
          ...(trafficMode !== 'all' ? { trafficMode } : {}),
          ...(hosts.length ? { hosts } : {}),
          acceptSaved: true,
        },
        unwrap: 'data',
      }),
    {
      staleTime: GA4_HISTORY_CACHE_MS,
      retryDelay: GA4_PARTIAL_CACHE_MS,
      expiresAt: ga4CacheExpiry,
    },
  );
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const set = (next: { tab?: string; by?: string }) => {
    const p = new URLSearchParams(params);
    const t = next.tab ?? (isSitesTab ? 'sites' : tab.id);
    if (t === TABS[0].id) p.delete('tab');
    else p.set('tab', t);
    const targetTab = TABS.find((x) => x.id === t);
    if (next.by && targetTab && next.by !== targetTab.views[0])
      p.set('by', next.by);
    else p.delete('by');
    setParams(p, { replace: true });
    setQuery('');
  };
  // The page's first tables come with its report; the others with `rest`, which may hold another window for a moment, so
  // the table, its dates and its rows' details follow whichever holds it, and its shares need the totals of its own days.
  const sameDays =
    rest?.window?.start === report.window?.start &&
    rest?.window?.end === report.window?.end;
  const holder =
    needsAcqExtra || needsDemographics
      ? report
      : view.table !== 'extra' &&
          (report.tables?.[view.table] !== undefined ||
            report.missing?.includes(view.table))
        ? report
        : rest
          ? {
              ...report,
              tables: rest.tables,
              window: rest.window ?? report.window,
              cutoff: rest.cutoff ?? report.cutoff,
              settledThrough: rest.settledThrough ?? report.settledThrough,
              queriesWindow: rest.queriesWindow ?? report.queriesWindow,
              totals: sameDays ? report.totals : undefined,
            }
          : undefined;
  const firstUserTableKey =
    view.id === 'channel'
      ? 'firstChannel'
      : view.id === 'sourceMedium'
        ? 'firstSourceMedium'
        : 'firstCampaign';
  const all = needsAcqExtra
    ? acqExtra?.tables?.[
        (view.extraKey ?? firstUserTableKey) as keyof NonNullable<
          AcquisitionExtraReport['tables']
        >
      ]
    : needsDemographics
      ? demoData?.tables?.[
          view.extraKey as keyof NonNullable<DemographicsReport['tables']>
        ]
      : view.table !== 'extra'
        ? holder?.tables?.[view.table]
        : undefined;
  const activeColumns: MetricKey[] =
    tab.id === 'pages' && view.id === 'landing'
      ? [
          'sessions',
          'users',
          'newUsers',
          'engagementRate',
          'sessionTime',
          'keyEvents',
        ]
      : needsAcqExtra && supportsFirstUser && acqScope === 'firstUser'
        ? [
            'sessions',
            'users',
            'newUsers',
            'engagementRate',
            'sessionTime',
            'keyEvents',
          ]
        : tab.columns;
  const rowDrawerDisabled =
    Boolean(view.drawerDisabled) ||
    (supportsFirstUser && acqScope === 'firstUser');
  const hasSpecificModels = useMemo(
    () =>
      view.id === 'deviceModel' &&
      (all ?? []).some((r) => Boolean(r.dims.mobileDeviceModel)),
    [all, view.id],
  );
  const rows = useMemo(
    () =>
      (all ?? [])
        .filter((r) => (view.id === 'ai' ? r.ai : true))
        .filter((r) => {
          if (view.id !== 'event') return true;
          if (eventFilter === 'custom') return !isAutomaticEvent(r.dims.eventName);
          if (eventFilter === 'key') return (r.keyEvents ?? 0) > 0;
          return true;
        })
        .filter((r) => {
          if (view.id !== 'resolution' || resDeviceFilter === 'all') return true;
          return r.dims.deviceCategory === resDeviceFilter;
        })
        .filter((r) => {
          if (
            view.id !== 'deviceModel' ||
            modelFilter === 'all' ||
            !hasSpecificModels
          )
            return true;
          return Boolean(r.dims.mobileDeviceModel);
        })
        .filter((r) =>
          view.text(r).toLowerCase().includes(query.toLowerCase()),
        ),
    [
      all,
      view,
      query,
      eventFilter,
      resDeviceFilter,
      modelFilter,
      hasSpecificModels,
    ],
  );
  const filteredHosts = useMemo(
    () =>
      prodHosts.filter((h) =>
        h.host.toLowerCase().includes(query.toLowerCase()),
      ),
    [prodHosts, query],
  );
  const w = (holder ?? report).window!;
  const period = $t('common.range', {
    0: formatDate(w.start),
    1: formatDate(w.end),
  });
  const showSearch =
    !tab.customPanel && view.id !== 'flow' && (isSitesTab || Boolean(holder));
  const viewGroups = tab.viewGroups ?? (tab.views.length > 1 ? [tab.views] : []);
  const subBarNode: ReactNode =
    !isSitesTab && viewGroups.length > 0 ? (
      <div
        className='flex flex-wrap items-center gap-1'
        role='group'
        aria-label={$t('dataWebsite.breakDownBy')}
      >
        {viewGroups.map((group, gi) => (
          <Fragment key={gi}>
            {gi > 0 ? (
              <span
                aria-hidden='true'
                className='mx-1 hidden h-3.5 w-px bg-border sm:inline-block'
              />
            ) : null}
            {group.map((v) => {
              const active = view.id === v;
              return (
                <button
                  key={v}
                  type='button'
                  aria-pressed={active}
                  onClick={() => set({ by: v })}
                  className={`h-7 rounded-md border px-2.5 text-xs whitespace-nowrap transition-all ${
                    active
                      ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                      : 'border-transparent text-muted-foreground hover:bg-background/70 hover:text-foreground'
                  }`}
                >
                  {$t(VIEWS[v].label)}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
    ) : !isSitesTab && tab.id === 'events' ? (
      <div
        className='flex flex-wrap items-center gap-1'
        role='group'
        aria-label={$t('dataWebsite.eventFilter')}
      >
        {(
          [
            ['all', 'dataWebsite.eventFilterAll'],
            ['custom', 'dataWebsite.eventFilterCustom'],
            ['key', 'dataWebsite.eventFilterKey'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type='button'
            aria-pressed={eventFilter === id}
            onClick={() => setEventFilter(id)}
            className={`h-7 rounded-md border px-2.5 text-xs whitespace-nowrap transition-all ${
              eventFilter === id
                ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                : 'border-transparent text-muted-foreground hover:bg-background/70 hover:text-foreground'
            }`}
          >
            {$t(label)}
          </button>
        ))}
      </div>
    ) : undefined;
  const hasTools =
    (!isSitesTab && supportsFirstUser) ||
    (!isSitesTab && tab.id === 'tech' && view.id === 'resolution') ||
    (!isSitesTab &&
      tab.id === 'tech' &&
      view.id === 'deviceModel' &&
      hasSpecificModels) ||
    showSearch;
  const toolsNode: ReactNode = hasTools ? (
    <>
      {/* Session vs First-User attribution toggle on Acquisition channel/source/campaign */}
      {!isSitesTab && supportsFirstUser ? (
        <div className='inline-flex items-center gap-1.5'>
          <span className='text-xs whitespace-nowrap text-muted-foreground'>
            {$t('dataWebsite.attributionScope')}
          </span>
          <Segmented
            variant='track'
            size='sm'
            label={$t('dataWebsite.attributionScope')}
            value={acqScope}
            onChange={(v) => setAcqScope(v as 'session' | 'firstUser')}
            options={[
              { id: 'session', label: $t('dataWebsite.scopeSession') },
              { id: 'firstUser', label: $t('dataWebsite.scopeFirstUser') },
            ]}
          />
        </div>
      ) : null}
      {/* Screen resolution device filter pills */}
      {!isSitesTab && tab.id === 'tech' && view.id === 'resolution' ? (
        <div
          className='flex items-center gap-1'
          role='group'
          aria-label={$t('dataWebsite.device')}
        >
          {(
            [
              ['all', 'dataWebsite.eventFilterAll'],
              ['desktop', 'dataWebsite.deviceDesktop'],
              ['mobile', 'dataWebsite.deviceMobile'],
              ['tablet', 'dataWebsite.deviceTablet'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type='button'
              aria-pressed={resDeviceFilter === id}
              onClick={() => setResDeviceFilter(id)}
              className={`h-7 rounded-md border px-2 text-xs transition-all ${
                resDeviceFilter === id
                  ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                  : 'border-border/70 text-muted-foreground hover:text-foreground'
              }`}
            >
              {$t(label)}
            </button>
          ))}
        </div>
      ) : null}
      {/* Device model filter pills (mobile models vs all including desktop) */}
      {!isSitesTab &&
      tab.id === 'tech' &&
      view.id === 'deviceModel' &&
      hasSpecificModels ? (
        <div
          className='flex items-center gap-1'
          role='group'
          aria-label={$t('dataWebsite.deviceModel')}
        >
          {(
            [
              ['models', 'dataWebsite.deviceModelsOnly'],
              ['all', 'dataWebsite.eventFilterAll'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type='button'
              aria-pressed={modelFilter === id}
              onClick={() => setModelFilter(id)}
              className={`h-7 rounded-md border px-2 text-xs transition-all ${
                modelFilter === id
                  ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                  : 'border-border/70 text-muted-foreground hover:text-foreground'
              }`}
            >
              {$t(label)}
            </button>
          ))}
        </div>
      ) : null}
      {showSearch ? (
        <label className='relative flex items-center'>
          <Search className='pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground' />
          <Input
            aria-label={$t('dataWebsite.searchDimension', {
              0: $t(isSitesTab ? 'dataWebsite.sitesTab' : view.label),
            })}
            className='h-7 w-56 bg-background pl-8 text-xs'
            placeholder={$t('dataWebsite.searchDimension', {
              0: $t(isSitesTab ? 'dataWebsite.sitesTab' : view.label),
            })}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      ) : null}
    </>
  ) : undefined;
  return (
    <Card className='gap-0 py-0'>
      <DataTableTabs
        value={isSitesTab ? 'sites' : tab.id}
        onValueChange={(v) => set({ tab: v })}
        actions={
          !isSitesTab && tab.id === 'events' ? (
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='h-7 gap-1 text-xs'
              onClick={() => void navigate('/events')}
            >
              <span>{$t('dataEvents.openEventsAnalysis')}</span>
              <ArrowUpRight className='size-3.5' />
            </Button>
          ) : undefined
        }
        subBar={subBarNode}
        tools={toolsNode}
      >
        {TABS.map((t) => (
          <TabsTrigger key={t.id} value={t.id}>
            {$t(t.label)}
          </TabsTrigger>
        ))}
        {showSitesTab ? (
          <TabsTrigger value='sites'>{$t('dataWebsite.sitesTab')}</TabsTrigger>
        ) : null}
      </DataTableTabs>
      {/* Multi-site aggregation notice on Landing pages and Pages views when all production sites are merged. */}
      {!isSitesTab &&
      tab.id === 'pages' &&
      view.id !== 'flow' &&
      prodHosts.length > 1 &&
      hosts.length === 0 ? (
        <p className='border-b border-border bg-muted/20 px-4 py-2 text-xs text-muted-foreground'>
          {$t('dataWebsite.multiSitePathHint')}
        </p>
      ) : null}
      {/* A table of `rest` says when it is a saved copy, here rather than above the figures, which may be newer. */}
      {!isSitesTab &&
      !tab.customPanel &&
      view.id !== 'flow' &&
      holder &&
      holder !== report ? (
        <div className='px-4 pt-3 empty:hidden'>
          <SavedReportNote {...savedCopyNote(rest)} />
        </div>
      ) : null}
      {isSitesTab ? (
        <SitesTable
          hosts={filteredHosts}
          allProdHosts={prodHosts}
          nonProdHosts={nonProdHosts}
          selectedHosts={hosts}
          onToggleHost={onToggleHost}
          onClearHosts={onClearHosts}
        />
      ) : tab.customPanel === 'ads' ? (
        <AdsRevenuePanel
          projectId={projectId}
          propertyId={propertyId}
          range={range}
          trafficMode={trafficMode}
          hosts={hosts}
        />
      ) : tab.customPanel === 'retention' ? (
        <RetentionTabPanel
          projectId={projectId}
          propertyId={propertyId}
          range={range}
          trafficMode={trafficMode}
          hosts={hosts}
        />
      ) : tab.id === 'pages' && view.id === 'flow' ? (
        <PageFlowExplorer
          projectId={projectId}
          propertyId={propertyId}
          range={range}
          trafficMode={trafficMode}
          hosts={hosts}
          toUrl={toUrl}
        />
      ) : needsAcqExtra && !acqExtra ? (
        <div className='px-4 py-6'>
          {acqExtraError ? (
            <InlineError
              action={
                <Button variant='outline' size='sm' onClick={reloadAcqExtra}>
                  {$t('common.retry')}
                </Button>
              }
            >
              {$t('dataWebsite.notLoadTrafficData')}
            </InlineError>
          ) : (
            <ListSkeleton rows={6} />
          )}
        </div>
      ) : needsDemographics && !demoData ? (
        <div className='px-4 py-6'>
          {demoError ? (
            <InlineError
              action={
                <Button variant='outline' size='sm' onClick={reloadDemo}>
                  {$t('common.retry')}
                </Button>
              }
            >
              {$t('dataWebsite.notLoadTrafficData')}
            </InlineError>
          ) : (
            <ListSkeleton rows={6} />
          )}
        </div>
      ) : needsDemographics &&
        demoData?.thresholded &&
        (all?.length ?? 0) === 0 ? (
        <div className='px-4 py-8 text-center'>
          <p className='text-sm font-medium text-foreground'>
            {$t('dataWebsite.demoThresholdTitle')}
          </p>
          <p className='mx-auto mt-1 max-w-lg text-xs text-muted-foreground'>
            {$t('dataWebsite.demoThresholdDesc')}
          </p>
        </div>
      ) : !holder ? (
        <div className='px-4 py-6' data-tables-loading=''>
          {restError ? (
            <InlineError
              action={
                onRetryRest ? (
                  <Button variant='outline' size='sm' onClick={onRetryRest}>
                    {$t('common.retry')}
                  </Button>
                ) : null
              }
            >
              {restError instanceof Error
                ? restError.message
                : $t('common.tryAgainLater')}
            </InlineError>
          ) : (
            <ListSkeleton rows={6} />
          )}
        </div>
      ) : all === undefined ? (
        <div className='px-4 py-6'>
          <InlineError>{$t('dataWebsite.tableNotReturned')}</InlineError>
        </div>
      ) : (
        <ReportTable
          key={`${tab.id}:${view.id}:${acqScope}`}
          tab={tab}
          view={view}
          columns={activeColumns}
          drawerDisabled={rowDrawerDisabled}
          rows={rows}
          report={holder}
          filtered={Boolean(query)}
          onClear={() => setQuery('')}
          onOpen={setOpen}
          period={period}
          projectId={projectId}
          toUrl={toUrl}
        />
      )}
      {open && holder && !rowDrawerDisabled ? (
        <RowDrawer
          row={open}
          view={view}
          columns={activeColumns}
          report={holder}
          range={range}
          projectId={projectId}
          propertyId={propertyId}
          period={period}
          toUrl={toUrl}
          trafficMode={trafficMode}
          hosts={hosts}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </Card>
  );
}

function ReportTable({
  tab,
  view,
  columns: metricCols,
  drawerDisabled = false,
  rows,
  report,
  filtered,
  onClear,
  onOpen,
  period,
  projectId,
  toUrl,
}: {
  tab: (typeof TABS)[number];
  view: View;
  columns: MetricKey[];
  drawerDisabled?: boolean;
  rows: Row[];
  report: Report;
  filtered: boolean;
  onClear: () => void;
  onOpen: (r: Row) => void;
  period: string;
  projectId?: number;
  toUrl: (page: string) => string;
}) {
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 25 });
  const [rowSelection, setRowSelection] = useState<Record<string, boolean>>({});
  const anchorRef = useSelectionAnchor();
  const total = report.totals?.current;
  // Sources (流量获取) go to the Agent as 看懂这些访问; pages and landing pages as 优化现有页面.
  const handOff =
    tab.id === 'acquisition'
      ? 'sources'
      : tab.id === 'pages' && (view.id === 'page' || view.id === 'landing')
        ? 'pages'
        : null;
  const showQueries = Boolean(tab.queries && view.id === 'page');
  const pageOf = (r: Row) =>
    view.id === 'landing'
      ? r.dims.landingPagePlusQueryString.split('?')[0]
      : r.key;
  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      ...(handOff ? [makeSelectionColumn<Row>(anchorRef)] : []),
      helper.display({
        id: 'name',
        header: () => $t(view.label),
        cell: ({ row }) =>
          drawerDisabled ? (
            <div className='max-w-md truncate text-left' title={view.text(row.original)}>
              {view.name ? view.name(row.original) : view.text(row.original)}
            </div>
          ) : (
            <button
              type='button'
              className={linkClass}
              title={view.text(row.original)}
              onClick={() => onOpen(row.original)}
            >
              {view.name ? view.name(row.original) : view.text(row.original)}
            </button>
          ),
      }),
      ...metricCols.map(
        (key) =>
          helper.accessor((r) => METRICS[key].of(r) ?? -Infinity, {
            id: key,
            header: ({ column }) => (
              <SortableHeader
                column={column}
                label={$t(METRICS[key].label)}
                align='right'
              />
            ),
            cell: ({ row }) => {
              const formatted = show(
                METRICS[key].of(row.original),
                METRICS[key].format,
              );
              const shareText = metricShare(tab.id, key, row.original, total);
              return shareText ? (
                <span className='inline-flex items-baseline justify-end gap-1.5'>
                  <span>{formatted}</span>
                  <span className='text-[11px] text-muted-foreground'>
                    {shareText}
                  </span>
                </span>
              ) : (
                formatted
              );
            },
            meta: right,
          }) as ColumnDef<Row>,
      ),
      ...(showQueries
        ? [
            helper.accessor((r) => r.queries?.length ?? 0, {
              id: 'queries',
              header: ({ column }) => (
                <SortableHeader
                  column={column}
                  label={$t('dataWebsite.searchQueries')}
                  align='right'
                />
              ),
              cell: ({ getValue }) => count(getValue()),
              meta: right,
            }) as ColumnDef<Row>,
          ]
        : []),
    ],
    [tab, view, metricCols, drawerDisabled, showQueries, onOpen, anchorRef, handOff, total],
  );
  const table = useDataTable({
    data: rows,
    columns,
    withSorting: true,
    withPagination: true,
    enableRowSelection: Boolean(handOff),
    state: { pagination, rowSelection },
    onPaginationChange: setPagination,
    onRowSelectionChange: setRowSelection,
    getRowId: (x) => x.key,
    initialState: { sorting: [{ id: metricCols[0], desc: true }] },
  });
  const ticked = table.getSelectedRowModel().rows.map((r) => r.original);
  const share = (r: Row) =>
    total?.sessions ? (r.sessions ?? 0) / total.sessions : null;
  const viewShare = (r: Row) =>
    total?.views ? (r.views ?? 0) / total.views : null;
  useHandOffSource(
    'visit-sources',
    projectId && handOff === 'sources'
      ? {
          count: ticked.length,
          noun: $t('dataWebsite.sourcesSelected'),
          playbookId: 'change-research',
          description: $t('dataWebsite.tickedSourcesBecomeOneTask'),
          draft: () =>
            visitSourcesDraft(
              ticked.map((r) => ({
                source: view.text(r),
                medium: r.dims.sessionMedium || '',
                views: r.views ?? 0,
                sessions: r.sessions ?? 0,
                conversions: r.keyEvents ?? 0,
                share: pct(share(r)),
              })),
              period,
            ),
          clear: () => setRowSelection({}),
        }
      : null,
  );
  useHandOffSource(
    'visit-pages',
    projectId && handOff === 'pages'
      ? {
          count: ticked.length,
          noun: $t('common.pagesSelected'),
          playbookId: 'optimize-page',
          page: ticked.length === 1 ? toUrl(pageOf(ticked[0])) : undefined,
          description: $t('dataWebsite.tickedPagesBecomeOneTask'),
          draft: () =>
            visitPagesDraft(
              ticked.map((r) => ({
                page: toUrl(pageOf(r)),
                views: r.views ?? 0,
                conversions: r.keyEvents ?? 0,
                share: pct(viewShare(r)),
                queries: r.queries?.length ?? 0,
              })),
              period,
            ),
          clear: () => setRowSelection({}),
        }
      : null,
  );
  return (
    <DataTable
      table={table}
      isFiltered={filtered}
      onClearFilters={onClear}
      empty={{ title: $t('dataWebsite.noDataSelectedPeriod') }}
      onRowClick={(row, e) => {
        if ((e.target as HTMLElement).closest('button,a,[role=checkbox]'))
          return;
        onOpen(row.original);
      }}
      footer={
        rows.length > 0 ? (
          <TablePagination
            page={pagination.pageIndex + 1}
            pageSize={pagination.pageSize}
            pageSizes={PAGE_SIZES}
            totalCount={rows.length}
            onPageChange={(p) =>
              setPagination((s) => ({ ...s, pageIndex: p - 1 }))
            }
            onPageSizeChange={(size) =>
              setPagination({ pageIndex: 0, pageSize: size })
            }
          />
        ) : null
      }
    />
  );
}

// One row: every figure of its report with the period before, its days as a line, and for pages the search queries.
function RowDrawer({
  row,
  view,
  columns,
  report,
  range,
  projectId,
  propertyId,
  period,
  toUrl,
  trafficMode = 'all',
  hosts = [],
  onClose,
}: {
  row: Row;
  view: View;
  columns: MetricKey[];
  report: Report;
  range: Range;
  projectId?: number;
  propertyId?: string;
  period: string;
  toUrl: (page: string) => string;
  trafficMode?: TrafficMode;
  hosts?: string[];
  onClose: () => void;
}) {
  const filterKey =
    trafficMode !== 'all' || hosts.length
      ? `:${trafficMode}:${hosts.join(',')}`
      : '';
  const { data, error } = useFreshData<RowDetail>(
    projectId
      ? `data-view:website-row:${projectId}:${propertyId}:${JSON.stringify(range)}:${report.cutoff}:${view.table}:${row.key}${filterKey}`
      : null,
    () =>
      api.action<RowDetail>('nrDataViews', 'websiteRow', {
        method: 'POST',
        body: {
          projectId,
          ...range,
          cutoff: report.cutoff,
          table: view.table,
          dims: row.dims,
          ...(trafficMode !== 'all' ? { trafficMode } : {}),
          ...(hosts.length ? { hosts } : {}),
          acceptSaved: true,
        },
        unwrap: 'data',
      }),
    {
      staleTime: GA4_HISTORY_CACHE_MS,
      retryDelay: GA4_PARTIAL_CACHE_MS,
      expiresAt: ga4CacheExpiry,
    },
  );
  const isPage = view.id === 'page' || view.id === 'landing';
  const page = isPage
    ? toUrl(
        view.id === 'landing'
          ? row.dims.landingPagePlusQueryString.split('?')[0]
          : row.key,
      )
    : '';
  const main = columns[0];
  // A saved copy may hold another window than the report's: its figures are labelled with its own dates.
  const w = data?.window ?? report.window!;
  const shownPeriod = $t('common.range', {
    0: formatDate(w.start),
    1: formatDate(w.end),
  });
  const now = data?.totals?.current ?? row,
    before = data?.totals?.previous ?? null;
  const { points, fresh } = trendPoints(
    ownDays(w, data?.daily, data?.previousDaily),
    METRICS[main].of,
    data?.settledThrough ?? report.settledThrough,
  );
  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={`${$t(view.label)} · ${view.text(row)}`}
      description={$t('dataWebsite.ga4', {
        0: formatDate(w.start),
        1: formatDate(w.end),
      })}
      actions={
        isPage && projectId ? (
          <SectionHandOff
            projectId={projectId}
            playbookId='optimize-page'
            page={page}
            description={$t('dataWebsite.pageTrafficKeyEventsSearch')}
            draft={() =>
              visitPageDraft(
                page,
                period,
                row.views ?? 0,
                row.keyEvents ?? 0,
                pct(
                  report.totals?.current?.views
                    ? (row.views ?? 0) / report.totals.current.views
                    : null,
                ),
                row.queries ?? [],
                report.queriesWindow,
              )
            }
          />
        ) : undefined
      }
    >
      <SavedReportNote {...savedCopyNote(data)} />
      {isPage && safeLink(page) ? (
        <a
          className='nr-link mb-3 inline-flex items-center gap-1 break-all'
          href={safeLink(page) ?? undefined}
          target='_blank'
          rel='noreferrer'
        >
          {page}
          <ArrowUpRight className='size-3.5' />
        </a>
      ) : null}
      <table className='w-full text-sm' data-row-figures=''>
        <thead>
          <tr className='text-left text-xs text-muted-foreground'>
            <th className='py-1 font-medium' />
            <th className='py-1 text-right font-medium'>{shownPeriod}</th>
            <th className='py-1 text-right font-medium'>
              {$t('dataWebsite.previousPeriod')}
            </th>
            <th className='py-1 text-right font-medium'>
              {$t('common.change')}
            </th>
          </tr>
        </thead>
        <tbody>
          {columns.map((key) => {
            const m = METRICS[key],
              a = m.of(now),
              b = before ? m.of(before) : null,
              c = change(a, b);
            return (
              <tr key={key} className='border-t border-border'>
                <td className='py-1.5'>
                  <WithInfo help={help($t(m.label))}>{$t(m.label)}</WithInfo>
                </td>
                <td className='py-1.5 text-right tabular-nums'>
                  {show(a, m.format)}
                </td>
                <td className='py-1.5 text-right tabular-nums text-muted-foreground'>
                  {data ? show(b, m.format) : '…'}
                </td>
                <td className='py-1.5 text-right'>
                  {c === null ? '—' : <Delta value={c} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3 className='mt-5 mb-1 text-sm font-semibold'>
        {$tj('dataWebsite.metricPerDay', { 0: $t(METRICS[main].label) })}
      </h3>
      {error ? (
        <InlineError>
          {error instanceof Error ? error.message : $t('common.tryAgainLater')}
        </InlineError>
      ) : !data ? (
        <ListSkeleton rows={3} />
      ) : points.length < 2 ? (
        <p className='text-sm text-muted-foreground'>
          {$t('dataWebsite.rowTooFewDays')}
        </p>
      ) : (
        <div className='nr-chart-box'>
          <ResponsiveContainer width='100%' height={200}>
            <TrendChart
              as={ComposedChart}
              data={points}
              margin={{ left: 0, right: 8, top: 4, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray='3 3' vertical={false} />
              <XAxis
                dataKey='date'
                tickFormatter={(d: string) => d.slice(5)}
                minTickGap={32}
                fontSize={11}
              />
              <YAxis
                fontSize={11}
                width={52}
                tickFormatter={(v: number) =>
                  show(
                    v,
                    METRICS[main].format === 'duration'
                      ? 'count'
                      : METRICS[main].format,
                  )
                }
              />
              <Tooltip
                formatter={(v) => show(Number(v), METRICS[main].format)}
                labelFormatter={dayLabel}
              />
              <ChartLegend order={['value', 'previous']} />
              <Area
                isAnimationActive={false}
                type='linear'
                dataKey='value'
                name={$t(METRICS[main].label)}
                stroke='var(--chart-3)'
                fill='var(--chart-3)'
                fillOpacity={0.1}
              />
              <Line
                isAnimationActive={false}
                type='linear'
                dataKey='previous'
                name={$t('dataWebsite.previousPeriod')}
                stroke='var(--muted-foreground)'
                strokeDasharray='4 4'
                dot={false}
              />
              {fresh ? (
                <Line
                  isAnimationActive={false}
                  type='linear'
                  dataKey='fresh'
                  name={$t('dataWebsite.preliminaryData')}
                  stroke='var(--chart-3)'
                  strokeDasharray='2 3'
                  dot={false}
                />
              ) : null}
            </TrendChart>
          </ResponsiveContainer>
        </div>
      )}
      {view.id === 'event' ? (
        <>
          <h3 className='mt-5 mb-2 text-sm font-semibold'>
            {$t('dataWebsite.eventTopPages')}
          </h3>
          {data?.topPages?.length ? (
            <table className='w-full text-sm'>
              <thead>
                <tr className='text-left text-xs text-muted-foreground'>
                  <th className='py-1 font-medium'>{$t('common.page')}</th>
                  <th className='py-1 text-right font-medium'>
                    {$t('dataWebsite.eventCount')}
                  </th>
                  <th className='py-1 text-right font-medium'>
                    {$t('dataWebsite.activeUsers')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.topPages.map((p) => (
                  <tr
                    key={`${p.host}:${p.path}`}
                    className='border-t border-border'
                  >
                    <td className='py-1.5 pr-2'>
                      <div className='max-w-[16rem] truncate font-mono text-xs'>
                        {p.path}
                      </div>
                      {p.host ? (
                        <div className='truncate text-[11px] text-muted-foreground'>
                          {p.host}
                        </div>
                      ) : null}
                    </td>
                    <td className='py-1.5 text-right tabular-nums'>
                      <span>{count(p.events)}</span>
                      {now.events ? (
                        <span className='ml-1.5 text-[11px] text-muted-foreground'>
                          {fmtShare(p.events, now.events)}
                        </span>
                      ) : null}
                    </td>
                    <td className='py-1.5 text-right tabular-nums'>
                      {count(p.users)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className='text-sm text-muted-foreground'>
              {$t('dataWebsite.noDataSelectedPeriod')}
            </p>
          )}
          <h3 className='mt-5 mb-2 text-sm font-semibold'>
            {$t('dataWebsite.eventTopChannels')}
          </h3>
          {data?.topChannels?.length ? (
            <table className='w-full text-sm'>
              <thead>
                <tr className='text-left text-xs text-muted-foreground'>
                  <th className='py-1 font-medium'>
                    {$t('dataWebsite.channel')}
                  </th>
                  <th className='py-1 text-right font-medium'>
                    {$t('dataWebsite.eventCount')}
                  </th>
                  <th className='py-1 text-right font-medium'>
                    {$t('dataWebsite.activeUsers')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.topChannels.map((c) => (
                  <tr key={c.channel} className='border-t border-border'>
                    <td className='py-1.5 pr-2'>{channelName(c.channel)}</td>
                    <td className='py-1.5 text-right tabular-nums'>
                      <span>{count(c.events)}</span>
                      {now.events ? (
                        <span className='ml-1.5 text-[11px] text-muted-foreground'>
                          {fmtShare(c.events, now.events)}
                        </span>
                      ) : null}
                    </td>
                    <td className='py-1.5 text-right tabular-nums'>
                      {count(c.users)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className='text-sm text-muted-foreground'>
              {$t('dataWebsite.noDataSelectedPeriod')}
            </p>
          )}
        </>
      ) : null}
      {view.id === 'page' ? (
        <>
          <h3 className='mt-5 mb-1 text-sm font-semibold'>
            {$t('dataWebsite.relatedSearchQueries')}
          </h3>
          {row.queries?.length && report.queriesWindow ? (
            <p className='mb-2 text-xs text-muted-foreground'>
              {$t('dataWebsite.pageQueriesFinalized', {
                0: formatDate(report.queriesWindow.start),
                1: formatDate(report.queriesWindow.end),
              })}
            </p>
          ) : null}
          {row.queries?.length ? (
            <table className='w-full text-sm'>
              <thead>
                <tr className='text-left text-xs text-muted-foreground'>
                  <th className='py-1 font-medium'>{$t('common.query')}</th>
                  <th className='py-1 text-right font-medium'>
                    {$t('common.clicks')}
                  </th>
                  <th className='py-1 text-right font-medium'>
                    {$t('common.impressions')}
                  </th>
                  <th className='py-1 text-right font-medium'>
                    {$t('common.position')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {row.queries.map((q) => (
                  <tr key={q.keyword} className='border-t'>
                    <td className='py-1.5 pr-2'>{q.keyword}</td>
                    <td className='py-1.5 text-right tabular-nums'>
                      {count(q.clicks)}
                    </td>
                    <td className='py-1.5 text-right tabular-nums'>
                      {count(q.impressions)}
                    </td>
                    <td className='py-1.5 text-right tabular-nums'>
                      {q.position ? q.position.toFixed(1) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className='text-sm text-muted-foreground'>
              {$t('dataWebsite.noQueriesManyImpressionsSelected')}
            </p>
          )}
          <h3 className='mt-5 mb-2 text-sm font-semibold'>
            {$t('dataWebsite.pageFlow')}
          </h3>
          <PageFlowExplorer
            compact
            projectId={projectId}
            propertyId={propertyId}
            range={range}
            trafficMode={trafficMode}
            hosts={hosts}
            initialPath={row.key}
            toUrl={toUrl}
          />
        </>
      ) : null}
    </DetailDrawer>
  );
}

function SitesTable({
  hosts,
  allProdHosts,
  nonProdHosts,
  selectedHosts,
  onToggleHost,
  onClearHosts,
}: {
  hosts: IntegrityHost[];
  allProdHosts: IntegrityHost[];
  nonProdHosts: IntegrityHost[];
  selectedHosts: string[];
  onToggleHost?: (host: string) => void;
  onClearHosts?: () => void;
}) {
  const totalSessions = allProdHosts.reduce((s, h) => s + h.totalSessions, 0);
  const totalViews = allProdHosts.reduce((s, h) => s + h.views, 0);
  return (
    <div className='flex flex-col'>
      <div className='flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground'>
        <span>{$t('dataWebsite.sitesFilterHint')}</span>
        {selectedHosts.length > 0 && onClearHosts ? (
          <button
            type='button'
            onClick={onClearHosts}
            className='text-primary underline-offset-4 hover:underline'
          >
            {$t('dataWebsite.clearSites')}
          </button>
        ) : null}
      </div>
      {hosts.length ? (
        <div className='overflow-x-auto'>
          <table className='w-full text-sm'>
            <thead>
              <tr className='border-b border-border text-left text-xs text-muted-foreground'>
                <th className='px-4 py-2.5 font-medium'>
                  {$t('dataWebsite.sitesHostCol')}
                </th>
                <th className='px-3 py-2.5 text-right font-medium'>
                  {$t('dataWebsite.sitesTotalSessionsCol')}
                </th>
                <th className='px-3 py-2.5 text-right font-medium'>
                  {$t('dataWebsite.sitesHumanSessionsCol')}
                </th>
                <th className='px-3 py-2.5 text-right font-medium'>
                  {$t('dataWebsite.sitesBotSessionsCol')}
                </th>
                <th className='px-3 py-2.5 text-right font-medium'>
                  {$t('dataWebsite.sitesBotShareCol')}
                </th>
                <th className='px-3 py-2.5 text-right font-medium'>
                  {$t('dataWebsite.sitesHumanEngCol')}
                </th>
                <th className='px-3 py-2.5 text-right font-medium'>
                  {$t('common.views')}
                </th>
                <th className='px-4 py-2.5 text-right font-medium'>
                  {$t('common.keyEvents')}
                </th>
              </tr>
            </thead>
            <tbody>
              {hosts.map((h) => {
                const key = h.host.toLowerCase();
                const active = selectedHosts.includes(key);
                return (
                  <tr
                    key={h.host}
                    onClick={() => onToggleHost?.(key)}
                    className={`border-b border-border transition-colors last:border-b-0 ${
                      onToggleHost ? 'cursor-pointer hover:bg-muted/40' : ''
                    } ${active ? 'bg-primary/5' : ''}`}
                  >
                    <td className='px-4 py-2.5'>
                      <span className='inline-flex items-center gap-2 font-mono text-xs font-medium'>
                        <span>{h.host}</span>
                        {active ? (
                          <Tag tone='blue'>{$t('dataWebsite.sitesTab')}</Tag>
                        ) : null}
                      </span>
                    </td>
                    <td className='px-3 py-2.5 text-right tabular-nums'>
                      <span className='inline-flex items-baseline justify-end gap-1.5'>
                        <span>{count(h.totalSessions)}</span>
                        {totalSessions > 0 ? (
                          <span className='text-[11px] text-muted-foreground'>
                            {fmtShare(h.totalSessions, totalSessions)}
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td className='px-3 py-2.5 text-right tabular-nums'>
                      {count(h.humanSessions)}
                    </td>
                    <td className='px-3 py-2.5 text-right tabular-nums text-muted-foreground'>
                      {count(h.botSessions)}
                    </td>
                    <td className='px-3 py-2.5 text-right tabular-nums'>
                      <Tag tone={h.botShare >= 0.35 ? 'amber' : 'slate'}>
                        {show(h.botShare, 'percent')}
                      </Tag>
                    </td>
                    <td className='px-3 py-2.5 text-right tabular-nums'>
                      {show(h.humanEngagementRate, 'percent')}
                    </td>
                    <td className='px-3 py-2.5 text-right tabular-nums'>
                      <span className='inline-flex items-baseline justify-end gap-1.5'>
                        <span>{count(h.views)}</span>
                        {totalViews > 0 ? (
                          <span className='text-[11px] text-muted-foreground'>
                            {fmtShare(h.views, totalViews)}
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td className='px-4 py-2.5 text-right tabular-nums'>
                      {count(h.keyEvents)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className='px-4 py-6 text-sm text-muted-foreground'>
          {$t('dataWebsite.noDataSelectedPeriod')}
        </p>
      )}
      {nonProdHosts.length > 0 ? (
        <div className='flex flex-wrap items-center gap-1.5 border-t border-border bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground'>
          <span>{$t('dataWebsite.integrityNonProdTag')}:</span>
          {nonProdHosts.slice(0, 8).map((h) => (
            <Tag key={h.host} tone='slate'>
              {h.host} ({count(h.totalSessions)})
            </Tag>
          ))}
        </div>
      ) : null}
    </div>
  );
}
