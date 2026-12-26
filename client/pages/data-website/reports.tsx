import {
  ChartLegend,
  TrendChart,
  ChartArea as Area,
  ChartLine as Line,
} from '#components/reach/chart-legend';
import type { Range } from '../range-state';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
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
// Traffic acquisition's views are buttons always in sight; a channel's detail lists its top sources and opens Source / medium
// for that channel alone (`?by=sourceMedium&channel=Referral`, kept on reload and in bookmarks). Both read the channel's
// own detail (website-report.ts, `CHANNEL_SOURCES`), one read they share, so its sources follow that channel's window.
import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { createColumnHelper, type ColumnDef } from '@tanstack/react-table';
import { ArrowRight, ArrowUpRight, Search, X } from 'lucide-react';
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
import { Tag } from '#components/reach/tag';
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
import {
  aiName,
  change,
  channelName,
  channelOf,
  dayLabel,
  count,
  deviceName,
  languageName,
  METRICS,
  ownDays,
  regionName,
  show,
  special,
  trendPoints,
  type MetricKey,
  type Report,
  type Row,
  type RowDetail,
  type TableName,
  type Window,
} from './model';

type ViewId =
  | 'channel'
  | 'sourceMedium'
  | 'campaign'
  | 'ai'
  | 'landing'
  | 'page'
  | 'event'
  | 'country'
  | 'city'
  | 'language'
  | 'device'
  | 'browser'
  | 'os';
// `label` is a translation key.
type View = {
  id: ViewId;
  label: string;
  table: TableName;
  text: (r: Row) => string;
  name?: (r: Row) => ReactNode;
};
const path = (v: string) => v || '/';
const VIEWS: Record<ViewId, View> = {
  channel: {
    id: 'channel',
    label: 'dataWebsite.channel',
    table: 'channel',
    text: (r) => channelName(r.dims.sessionDefaultChannelGroup),
  },
  sourceMedium: {
    id: 'sourceMedium',
    label: 'dataWebsite.sourceMedium',
    table: 'sourceMedium',
    text: (r) =>
      `${special(r.dims.sessionSource)} / ${special(r.dims.sessionMedium)}`,
    name: (r) => (
      <span className='flex items-center gap-1.5'>
        {special(r.dims.sessionSource)}
        <span className='text-muted-foreground'>
          / {special(r.dims.sessionMedium)}
        </span>
        {r.ai ? <Tag tone='violet'>{aiName(r.ai)}</Tag> : null}
      </span>
    ),
  },
  campaign: {
    id: 'campaign',
    label: 'dataWebsite.campaign',
    table: 'campaign',
    text: (r) => special(r.dims.sessionCampaignName),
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
  event: {
    id: 'event',
    label: 'dataWebsite.eventName',
    table: 'event',
    text: (r) => r.dims.eventName,
    name: (r) => (
      <span className='flex items-center gap-1.5'>
        {r.dims.eventName}
        {r.keyEvents ? <Tag tone='green'>{$t('common.keyEvents')}</Tag> : null}
      </span>
    ),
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
  device: {
    id: 'device',
    label: 'dataWebsite.device',
    table: 'device',
    text: (r) => deviceName(r.dims.deviceCategory),
  },
  browser: {
    id: 'browser',
    label: 'dataWebsite.browser',
    table: 'browser',
    text: (r) => special(r.dims.browser),
  },
  os: {
    id: 'os',
    label: 'dataWebsite.operatingSystem',
    table: 'os',
    text: (r) => special(r.dims.operatingSystem),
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
  columns: MetricKey[];
  queries?: boolean;
}[] = [
  {
    id: 'acquisition',
    label: 'dataWebsite.trafficAcquisition',
    views: ['channel', 'sourceMedium', 'campaign', 'ai'],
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
    id: 'landing',
    label: 'dataWebsite.landingPages',
    views: ['landing'],
    columns: [
      'sessions',
      'users',
      'newUsers',
      'engagementRate',
      'sessionTime',
      'keyEvents',
    ],
  },
  {
    id: 'pages',
    label: 'dataWebsite.pagesReport',
    views: ['page'],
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
    id: 'events',
    label: 'dataWebsite.eventsReport',
    views: ['event'],
    columns: ['events', 'users', 'eventsPerUser', 'keyEvents'],
  },
  {
    id: 'geo',
    label: 'dataWebsite.geography',
    views: ['country', 'city', 'language'],
    columns: AUDIENCE,
  },
  {
    id: 'tech',
    label: 'dataWebsite.tech',
    views: ['device', 'browser', 'os'],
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

export function ReportCard({
  report,
  rest,
  restError,
  onRetryRest,
  range,
  projectId,
  propertyId,
  toUrl,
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
}) {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get('tab')) ?? TABS[0];
  const view =
    VIEWS[
      (tab.views as string[]).includes(params.get('by') || '')
        ? (params.get('by') as ViewId)
        : tab.views[0]
    ];
  // Source / medium of one channel; any other view, or another tab, drops it.
  const channel =
    view.id === 'sourceMedium' ? params.get('channel') || null : null;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const set = (next: { tab?: string; by?: string; channel?: string }) => {
    const p = new URLSearchParams(params);
    const t = next.tab ?? tab.id;
    if (t === TABS[0].id) p.delete('tab');
    else p.set('tab', t);
    if (next.by && next.by !== TABS.find((x) => x.id === t)!.views[0])
      p.set('by', next.by);
    else p.delete('by');
    if (next.channel) p.set('channel', next.channel);
    else p.delete('channel');
    setParams(p, { replace: true });
    setQuery('');
  };
  // The page's first tables come with its report; the others with `rest`, which may hold another window for a moment, so
  // the table, its dates and its rows' details follow whichever holds it, and its shares need the totals of its own days.
  const sameDays =
    rest?.window?.start === report.window?.start &&
    rest?.window?.end === report.window?.end;
  const holder =
    report.tables?.[view.table] !== undefined ||
    report.missing?.includes(view.table)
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
  const channelDetail = useRowDetail(
    projectId && channel && holder
      ? {
          projectId,
          propertyId,
          range,
          cutoff: report.cutoff,
          table: 'channel',
          row: channelRow(channel),
        }
      : null,
  );
  const held = holder?.tables?.[view.table];
  const all = channel ? (channelDetail.data?.sources ?? undefined) : held;
  // Source / medium of one channel lists the channel detail's sources over that detail's own days, which a saved copy
  // may hold a day earlier than the report. The table, its hand-off and the sources it opens use those days; the site's
  // totals only when they cover the same days, or shares are left out. A source opened there asks for those very dates,
  // so a rolling range cannot answer with a saved copy of the day before.
  const listed = channel ? channelDetail.data?.window : undefined;
  const sameListDays =
    listed?.start === holder?.window?.start &&
    listed?.end === holder?.window?.end;
  const shown =
    listed && holder
      ? {
          ...holder,
          window: listed,
          settledThrough:
            channelDetail.data?.settledThrough ?? holder.settledThrough,
          totals: sameListDays ? holder.totals : undefined,
        }
      : holder;
  const rowRange: Range =
    listed && !listed.all
      ? { range: 'custom', from: listed.start, to: listed.end }
      : range;
  const rows = useMemo(
    () =>
      (all ?? [])
        .filter((r) => (view.id === 'ai' ? r.ai : true))
        .filter((r) =>
          view.text(r).toLowerCase().includes(query.toLowerCase()),
        ),
    [all, view, query],
  );
  const w = (shown ?? report).window!;
  const period = $t('common.range', {
    0: formatDate(w.start),
    1: formatDate(w.end),
  });
  return (
    <Card className='gap-0 py-0'>
      <DataTableTabs
        value={tab.id}
        onValueChange={(v) => set({ tab: v })}
        tools={
          <>
            {/* One row of tabs; how a tab's table is broken down is in its toolbar (UI review 2026-10-22): buttons for
            Traffic acquisition, where people did not find Source / medium in a dropdown, a dropdown for the others. */}
            {tab.id === 'acquisition' ? (
              <div
                role='group'
                aria-label={$t('dataWebsite.breakDownBy')}
                className='flex flex-wrap items-center gap-1'
                data-view-buttons=''
              >
                <span className='mr-0.5 text-sm text-muted-foreground'>
                  {$t('dataWebsite.by')}
                </span>
                {tab.views.map((v) => (
                  <Button
                    key={v}
                    type='button'
                    size='sm'
                    variant={v === view.id ? 'default' : 'outline'}
                    className='rounded-full'
                    aria-pressed={v === view.id}
                    onClick={() => set({ by: v })}
                  >
                    {$t(VIEWS[v].label)}
                  </Button>
                ))}
              </div>
            ) : tab.views.length > 1 ? (
              <Select
                value={view.id}
                onValueChange={(v) => {
                  const next = tab.views.find((x) => x === v);
                  if (next) set({ by: next });
                }}
              >
                <SelectTrigger
                  size='sm'
                  className='w-40'
                  aria-label={$t('dataWebsite.breakDownBy')}
                >
                  <SelectValue>
                    {(v: string) =>
                      $t(VIEWS[v as keyof typeof VIEWS]?.label ?? view.label)
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className='w-auto max-w-[min(var(--container-sm),var(--available-width))] min-w-(--anchor-width) [&_[data-slot=select-item]>:first-child]:whitespace-normal'>
                  {tab.views.map((v) => (
                    <SelectItem key={v} value={v}>
                      {$t(VIEWS[v].label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {channel ? (
              <span className='inline-flex h-7 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 pr-1 pl-2.5 text-sm text-primary'>
                {$t('dataWebsite.channelFilter', { 0: channelName(channel) })}
                <button
                  type='button'
                  className='rounded-full p-0.5 hover:bg-primary/15'
                  aria-label={$t('dataWebsite.showAllChannels')}
                  onClick={() => set({ by: 'sourceMedium' })}
                >
                  <X className='size-3.5' />
                </button>
              </span>
            ) : null}
            {/* Nothing to search while the table is still being read or failed to arrive. */}
            {holder ? (
              <label className='relative flex items-center'>
                <Search className='pointer-events-none absolute left-2.5 size-4 text-muted-foreground' />
                <Input
                  aria-label={$t('dataWebsite.searchDimension', {
                    0: $t(view.label),
                  })}
                  className='h-8 w-64 pl-8'
                  placeholder={$t('dataWebsite.searchDimension', {
                    0: $t(view.label),
                  })}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            ) : null}
          </>
        }
      >
        {TABS.map((t) => (
          <TabsTrigger key={t.id} value={t.id}>
            {$t(t.label)}
          </TabsTrigger>
        ))}
      </DataTableTabs>
      {/* A table of `rest` says when it is a saved copy, here rather than above the figures, which may be newer. */}
      {holder && holder !== report ? (
        <div className='px-4 pt-3 empty:hidden'>
          <SavedReportNote {...savedCopyNote(rest)} />
        </div>
      ) : null}
      {!holder ? (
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
      ) : channel && !channelDetail.data ? (
        <div className='px-4 py-6'>
          {channelDetail.error ? (
            <InlineError>
              {channelDetail.error instanceof Error
                ? channelDetail.error.message
                : $t('common.tryAgainLater')}
            </InlineError>
          ) : (
            <ListSkeleton rows={6} />
          )}
        </div>
      ) : all === undefined ? (
        <div className='px-4 py-6'>
          <InlineError>
            {$t(
              channel
                ? 'dataWebsite.channelSourcesNotReturned'
                : 'dataWebsite.tableNotReturned',
            )}
          </InlineError>
        </div>
      ) : (
        <>
          {channel && channelDetail.data ? (
            <div className='space-y-1 px-4 pt-3 empty:hidden'>
              <SavedReportNote {...savedCopyNote(channelDetail.data)} />
              <SourcesPartial detail={channelDetail.data} />
            </div>
          ) : null}
          <ReportTable
            key={`${tab.id}:${view.id}:${channel ?? ''}`}
            tab={tab}
            view={view}
            rows={rows}
            report={shown!}
            filtered={Boolean(query)}
            onClear={() => setQuery('')}
            onOpen={setOpen}
            period={period}
            projectId={projectId}
            toUrl={toUrl}
          />
        </>
      )}
      {open && shown ? (
        <RowDrawer
          row={open}
          view={view}
          columns={tab.columns}
          report={shown}
          range={rowRange}
          within={listed}
          projectId={projectId}
          propertyId={propertyId}
          period={period}
          toUrl={toUrl}
          onClose={() => setOpen(null)}
          onShowSources={
            view.id === 'channel'
              ? () => {
                  setOpen(null);
                  set({ by: 'sourceMedium', channel: channelOf(open) });
                }
              : undefined
          }
        />
      ) : null}
    </Card>
  );
}

function ReportTable({
  tab,
  view,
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
      : tab.id === 'pages' || tab.id === 'landing'
        ? 'pages'
        : null;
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
        cell: ({ row }) => (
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
      ...tab.columns.map(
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
            cell: ({ row }) =>
              show(METRICS[key].of(row.original), METRICS[key].format),
            meta: right,
          }) as ColumnDef<Row>,
      ),
      ...(tab.queries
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
    [tab, view, onOpen, anchorRef, handOff],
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
    initialState: { sorting: [{ id: tab.columns[0], desc: true }] },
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
  onClose,
  onShowSources,
  within,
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
  onClose: () => void;
  /** A channel's detail: lists its top sources and opens Source / medium for this channel alone. */
  onShowSources?: () => void;
  /** The list's own dates (Source / medium of one channel): only a detail of these dates is shown. */
  within?: Window;
}) {
  const { data: read, error } = useRowDetail(
    projectId
      ? {
          projectId,
          propertyId,
          range,
          cutoff: report.cutoff,
          table: view.table,
          row,
        }
      : null,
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
  // A saved copy may hold another window than the report's: its figures are labelled with its own dates. Opened from a
  // list held to its dates, a detail of other days is not shown: the figures stay the list row's, without a line, and
  // say whether the line of those dates is still read or could not be (decision 2026-12-21).
  const other =
    within && read?.window
      ? read.window.start !== within.start || read.window.end !== within.end
      : false;
  const data = other ? undefined : read;
  const failed = Boolean(error) || (other && !read?.refreshing);
  const w = within ?? data?.window ?? report.window!;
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
      {within && !data ? (
        <p
          className='mb-2 text-xs text-muted-foreground'
          data-same-days={failed ? 'failed' : 'loading'}
        >
          {$t(
            failed
              ? 'dataWebsite.sameDaysTrendFailed'
              : 'dataWebsite.sameDaysTrendLoading',
            { 0: shownPeriod },
          )}
        </p>
      ) : null}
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
                  {data ? show(b, m.format) : failed ? '—' : '…'}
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
      {failed && within ? (
        <p className='text-sm text-muted-foreground'>—</p>
      ) : error ? (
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
      {onShowSources ? (
        <TopSources
          row={row}
          detail={data}
          error={error}
          onShowAll={onShowSources}
        />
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
        </>
      ) : null}
    </DetailDrawer>
  );
}

const TOP_SOURCES = 5;
// The row a channel's sources are read for: the channel table's own row, so the drawer and Source / medium of that channel
// share one read.
const channelRow = (channel: string): Pick<Row, 'key' | 'dims'> => ({
  key: channel,
  dims: { sessionDefaultChannelGroup: channel },
});
// One row's detail (`websiteRow`). A channel's carries its sources, so it has a key of its own: one saved by an earlier
// version, without them, is never answered for it.
function useRowDetail(
  q: {
    projectId: number;
    propertyId?: string;
    range: Range;
    cutoff?: string | null;
    table: TableName;
    row: Pick<Row, 'key' | 'dims'>;
  } | null,
) {
  return useFreshData<RowDetail>(
    q
      ? `data-view:${q.table === 'channel' ? 'website-channel' : 'website-row'}:${q.projectId}:${q.propertyId}:${JSON.stringify(q.range)}:${q.cutoff}:${q.table}:${q.row.key}`
      : null,
    () =>
      api.action<RowDetail>('nrDataViews', 'websiteRow', {
        method: 'POST',
        body: {
          projectId: q!.projectId,
          ...q!.range,
          cutoff: q!.cutoff,
          table: q!.table,
          dims: q!.row.dims,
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
}

// Says when a channel's sources are not all listed: GA4 has more than the detail reads, or they hold fewer sessions than
// the channel over the same days.
function SourcesPartial({ detail }: { detail: RowDetail }) {
  const sources = detail.sources ?? [];
  const listed = sources.reduce((n, r) => n + (r.sessions ?? 0), 0);
  const total = detail.totals?.current?.sessions ?? listed;
  const found = Math.max(detail.sourceCount ?? 0, sources.length);
  if (found <= sources.length && listed >= total) return null;
  return (
    <p className='text-xs text-muted-foreground' data-sources-partial=''>
      {$t('dataWebsite.channelSourcesPartial', {
        0: count(sources.length),
        1: count(found),
        2: count(listed),
        3: count(total),
      })}
    </p>
  );
}

// A channel's first sources by sessions, each with its share of the channel's sessions over the drawer's own days. A
// source, or the link under them, opens Source / medium for this channel.
function TopSources({
  row,
  detail,
  error,
  onShowAll,
}: {
  row: Row;
  detail?: RowDetail;
  error?: unknown;
  onShowAll: () => void;
}) {
  const sources = detail?.sources;
  const sorted = [...(sources ?? [])].sort(
    (a, b) => (b.sessions ?? 0) - (a.sessions ?? 0),
  );
  const total = detail?.totals?.current?.sessions ?? row.sessions ?? 0;
  const channel = channelName(channelOf(row));
  return (
    <section className='mt-5' data-top-sources=''>
      <h3 className='mb-1 flex items-baseline gap-2 text-sm font-semibold'>
        {$t('dataWebsite.topSources')}
        <span className='text-xs font-normal text-muted-foreground'>
          {$t('dataWebsite.topSourcesBySessions', { 0: TOP_SOURCES })}
        </span>
      </h3>
      {error && !detail ? null : !detail ? (
        <ListSkeleton rows={3} />
      ) : !sources ? (
        <p className='text-sm text-muted-foreground'>
          {$t('dataWebsite.channelSourcesNotReturned')}
        </p>
      ) : sorted.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {$t('dataWebsite.noChannelSources')}
        </p>
      ) : (
        <>
          <ul className='space-y-0.5'>
            {sorted.slice(0, TOP_SOURCES).map((r) => (
              <li key={r.key}>
                <button
                  type='button'
                  className='grid w-full grid-cols-[minmax(0,1fr)_6rem_3.5rem] items-center gap-3 rounded px-1 py-1 text-left text-sm hover:bg-muted'
                  onClick={onShowAll}
                >
                  <span className='truncate text-primary'>
                    {special(r.dims.sessionSource)}
                    <span className='text-muted-foreground'>
                      {' '}
                      / {special(r.dims.sessionMedium)}
                    </span>
                  </span>
                  <span className='h-1.5 rounded-full bg-muted'>
                    <span
                      className='block h-full rounded-full bg-chart-3'
                      style={{
                        width: `${total ? Math.min(100, ((r.sessions ?? 0) / total) * 100) : 0}%`,
                      }}
                    />
                  </span>
                  <span className='text-right tabular-nums'>
                    {count(r.sessions ?? 0)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className='mt-1'>
            <SourcesPartial detail={detail} />
          </div>
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='mt-2'
            onClick={onShowAll}
          >
            {/* The list holds only the sources read: past them the button promises the listed ones, not all. */}
            {$t(
              (detail.sourceCount ?? 0) > sorted.length
                ? 'dataWebsite.viewListedChannelSources'
                : 'dataWebsite.viewAllChannelSources',
              {
                0: count(sorted.length),
                1: channel,
                2: $t('dataWebsite.sourceMedium'),
              },
            )}
            <ArrowRight />
          </Button>
        </>
      )}
    </section>
  );
}
