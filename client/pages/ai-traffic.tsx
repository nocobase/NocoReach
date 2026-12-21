import { $t } from '#i18n';
// AI Search › AI traffic (2026-12-18, after Otterly.AI's "AI Search & LLM Traffic" Looker Studio report): the visits AI
// assistants send to the site, read live from GA4 for Traffic's window (server/nocoreach/ai-traffic.ts). From the top:
// the range, four figures (AI sessions, their share of the site's, and engagement and key events against the site's),
// AI sessions by month (by day for three months or less) stacked by AI, each AI's share next to AI against the other
// channels, and a table of the AIs, the landing pages they sent visits to and the regions the visits came from. An AI's
// row opens its months, its sources and its landing pages.
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ArrowUpRight, BarChart3, Sparkles } from 'lucide-react';
import {
  createColumnHelper,
  type ColumnDef,
  type PaginationState,
} from '@tanstack/react-table';
import {
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import {
  ChartBar,
  ChartLegend,
  TrendChart,
} from '#components/reach/chart-legend';
import {
  EmptyState,
  ListSkeleton,
  LoadError,
  SavedReportNote,
} from '#components/reach/states';
import { InfoTip, NotesTip } from '#components/reach/info-tip';
import { Delta } from '#components/reach/delta';
import { Button } from '#components/ui/button';
import { Card } from '#components/ui/card';
import { TabsTrigger } from '#components/ui/tabs';
import { StatTile } from '#components/seo/stat-tile';
import { DataTable, useDataTable } from '#components/seo/data-table';
import { DataTableTabs } from '#components/seo/data-table-toolbar';
import { TablePagination } from '#components/seo/table-pagination';
import { SortableHeader } from '#components/seo/sortable-header';
import { formatDate, formatMonth, formatPercent, joinList } from '#lib/format';
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../shared/ga4-cache.js';
import { savedCopyNote, type SavedCopy } from '../../shared/google-cache.js';
import type { Project } from './reach-data';
import { useFreshData } from './workspace-cache';
import { RangePicker } from './range-picker';
import { defaultRanges, useRange, validRange } from './range-state';
import { DetailDrawer } from './detail-drawer';
import { safeLink } from './analytics';
import { Bars } from './data-website/bars';
import { aiName, channelName, count, regionName } from './data-website/model';
import './data-views.css';

type Figures = {
  sessions: number;
  users: number;
  engaged: number;
  keyEvents: number;
};
type SiteFigures = { sessions: number; engaged: number; keyEvents: number };
type Share = { name: string; sessions: number };
export type AiProvider = Figures & {
  name: string;
  previousSessions: number | null;
  sources: { source: string; medium: string; sessions: number }[];
};
type Point = {
  period: string;
  start: string;
  end: string;
  values: Record<string, number>;
};
type Landing = {
  page: string;
  sessions: number;
  keyEvents: number;
  providers: Share[];
};
type Region = {
  id: string;
  name: string;
  sessions: number;
  siteSessions: number | null;
  providers: Share[];
};
type Part =
  | 'site'
  | 'providers'
  | 'channels'
  | 'trend'
  | 'landing'
  | 'countries'
  | 'countrySessions';
export type AiTrafficReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  settledThrough?: string | null;
  window?: {
    start: string;
    end: string;
    days?: number;
    previousStart: string;
    previousEnd: string;
    all?: boolean;
  };
  grain?: 'day' | 'month';
  totals?: { current: Figures; previous: Figures | null };
  site?: { current: SiteFigures | null; previous: SiteFigures | null };
  providers?: AiProvider[];
  trend?: Point[] | null;
  channels?: { channel: string; sessions: number; ai?: boolean }[] | null;
  landing?: Landing[] | null;
  countries?: Region[] | null;
  missing?: Part[];
  complete?: boolean;
};

const RANGES = defaultRanges;
// Each AI keeps its colour wherever it is drawn: colour follows the AI, never its rank. AIs past these nine share the
// tenth colour, as Other in the chart.
const SERIES = [
  'ChatGPT',
  'Doubao',
  'Perplexity',
  'Gemini',
  'Claude',
  'Microsoft Copilot',
  'Qwen',
  'DeepSeek',
  'Kimi',
];
const OTHER = 'other';
const seriesKey = (name: string) =>
  SERIES.includes(name) ? `s${SERIES.indexOf(name) + 1}` : OTHER;
const colorOf = (name: string) =>
  `var(--nr-series-${SERIES.includes(name) ? SERIES.indexOf(name) + 1 : 10})`;
const pct = (v: number | null | undefined) => formatPercent(v);
const ratio = (a: number | null | undefined, b: number | null | undefined) =>
  a != null && b ? a / b : null;
const PAGE_SIZES = [25, 50, 100] as const;
const right = {
  headerClassName: 'text-right',
  cellClassName: 'text-right tabular-nums',
} as const;
const linkClass =
  'block max-w-md truncate text-left text-primary underline-offset-4 hover:underline';
// The parts of the report GA4 may leave out, by what the page calls them.
const PART_LABELS: Record<Part, string> = {
  site: 'aiTraffic.siteTotals',
  providers: 'aiTraffic.segmentAi',
  channels: 'aiTraffic.aiAndOthers',
  trend: 'aiTraffic.trend',
  landing: 'dataWebsite.landingPage',
  countries: 'dataWebsite.countryRegion',
  countrySessions: 'aiTraffic.regionShare',
};

function notesOf(report: AiTrafficReport): string[] {
  return [
    $t('aiTraffic.recognizedNote'),
    $t('aiTraffic.usersNote'),
    ...(report.settledThrough &&
    report.window &&
    report.window.end > report.settledThrough
      ? [$t('aiTraffic.preliminaryNote')]
      : []),
    ...(report.missing?.length
      ? [
          $t('dataWebsite.ga4DidNotReturn', {
            0: joinList(report.missing.map((p) => $t(PART_LABELS[p]))),
          }),
        ]
      : []),
  ];
}

// The last day of a month ("2026-02" → "2026-02-28").
const lastDayOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
// A column's name in the chart's tooltip: the day, or the month with the days it covers when the range cuts it.
function periodLabel(p: Point, grain: 'day' | 'month') {
  if (grain === 'day') return formatDate(p.start);
  const month = formatMonth(`${p.period}-01`);
  return p.start === `${p.period}-01` && p.end === lastDayOf(p.period)
    ? month
    : $t('aiTraffic.partialMonth', {
        0: month,
        1: $t('common.range', { 0: formatDate(p.start), 1: formatDate(p.end) }),
      });
}

export function AiTraffic({
  project,
}: {
  project: Pick<Project, 'id' | 'analyticsPropertyId' | 'domains'>;
}) {
  const navigate = useNavigate();
  const [range, setRange] = useRange('12m');
  const r = RANGES.includes(range.range) ? range : { range: '12m' };
  const valid = validRange(r);
  const { data: report, error } = useFreshData<AiTrafficReport>(
    valid
      ? `data-view:ai-traffic:${project.id}:${project.analyticsPropertyId}:${JSON.stringify(r)}`
      : null,
    () =>
      api.action<AiTrafficReport>('nrDataViews', 'aiTraffic', {
        method: 'POST',
        body: { projectId: project.id, ...r, acceptSaved: true },
        unwrap: 'data',
      }),
    {
      staleTime: GA4_HISTORY_CACHE_MS,
      retryDelay: GA4_PARTIAL_CACHE_MS,
      expiresAt: ga4CacheExpiry,
    },
  );
  const [open, setOpen] = useState<AiProvider | null>(null);
  const w = report?.window;
  const ready = Boolean(report?.connected && report.cutoff && report.totals);
  const toUrl = (page: string) =>
    page.startsWith('http')
      ? page
      : `https://${project.domains?.[0] ?? ''}${page}`;
  return (
    <>
      <RangePicker
        value={r}
        onChange={setRange}
        options={RANGES}
        summary={
          w ? (
            <span className='inline-flex items-center gap-1'>
              {w.all
                ? $t('rangePicker.availableRange', {
                    0: formatDate(w.start),
                    1: formatDate(w.end),
                  })
                : $t('common.comparedPreviousDaysDataThrough', {
                    0: formatDate(w.start),
                    1: formatDate(w.end),
                    2: w.days,
                    3: formatDate(report?.cutoff),
                  })}
              {ready ? <NotesTip notes={notesOf(report!)} /> : null}
            </span>
          ) : undefined
        }
      />
      <SavedReportNote {...savedCopyNote(report)} />
      {error ? (
        <LoadError
          title={$t('aiTraffic.notLoaded')}
          message={
            error instanceof Error ? error.message : $t('common.tryAgainLater')
          }
        />
      ) : null}
      {!report && !error ? <ListSkeleton rows={6} /> : null}
      {report && (!report.connected || !report.cutoff) ? (
        <EmptyState
          icon={<BarChart3 />}
          title={$t('aiTraffic.connectGa4Title')}
          description={$t('common.authorizationReadsDataSyncsAutomatically')}
          action={
            <Button onClick={() => void navigate('/connections?source=ga4')}>
              {$t('dataWebsite.connectGa4')}
            </Button>
          }
        />
      ) : null}
      {ready && !report!.providers?.length ? (
        <EmptyState
          icon={<Sparkles />}
          title={$t('aiTraffic.noneTitle')}
          description={$t('aiTraffic.noneDescription')}
        />
      ) : null}
      {ready && report!.providers?.length ? (
        <>
          <FigureTiles report={report!} />
          <TrendCard report={report!} />
          <div className='grid gap-3 lg:grid-cols-2'>
            <ShareCard report={report!} />
            <ChannelCard report={report!} />
          </div>
          <TableCard report={report!} toUrl={toUrl} onOpen={setOpen} />
          {open ? (
            <ProviderDrawer
              provider={open}
              report={report!}
              toUrl={toUrl}
              onClose={() => setOpen(null)}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

function FigureTiles({ report }: { report: AiTrafficReport }) {
  const now = report.totals!.current,
    before = report.totals!.previous,
    site = report.site?.current ?? null;
  const organic = report.channels?.find(
    (c) => c.channel === 'Organic Search',
  )?.sessions;
  const change = (a: number, b: number | null | undefined) =>
    b ? (a - b) / b : null;
  const delta = (a: number, b: number | null | undefined) => {
    const c = change(a, b);
    return c === null
      ? null
      : {
          change: c,
          better: true,
          tip: $t('aiTraffic.previousValue', { 0: count(b) }),
        };
  };
  const tiles: {
    key: string;
    label: string;
    value: string;
    hint?: string;
    delta?: ReturnType<typeof delta>;
    help?: ReactNode;
  }[] = [
    {
      key: 'sessions',
      label: $t('aiTraffic.sessions'),
      value: count(now.sessions),
      delta: delta(now.sessions, before?.sessions),
    },
    {
      key: 'share',
      label: $t('aiTraffic.siteShare'),
      value: pct(ratio(now.sessions, site?.sessions)),
      hint: organic
        ? $t('aiTraffic.organicEquivalent', {
            0: pct(ratio(now.sessions, organic)),
          })
        : undefined,
      help: $t('aiTraffic.siteShareHelp'),
    },
    {
      key: 'engagement',
      label: $t('dataWebsite.engagementRate'),
      value: pct(ratio(now.engaged, now.sessions)),
      hint: site
        ? $t('aiTraffic.siteValue', {
            0: pct(ratio(site.engaged, site.sessions)),
          })
        : undefined,
    },
    {
      key: 'keyEvents',
      label: $t('common.keyEvents'),
      value: count(now.keyEvents),
      delta: delta(now.keyEvents, before?.keyEvents),
      hint: site?.keyEvents
        ? $t('aiTraffic.siteKeyEventShare', {
            0: pct(ratio(now.keyEvents, site.keyEvents)),
          })
        : undefined,
    },
  ];
  return (
    <div
      className='grid grid-cols-2 gap-3 lg:grid-cols-4'
      role='group'
      aria-label={$t('dataWebsite.metrics')}
    >
      {tiles.map((t) => (
        <Card key={t.key} className='gap-0 p-4' data-ai-figure={t.key}>
          <StatTile
            label={t.label}
            value={t.value}
            delta={t.delta}
            hint={t.hint}
            help={t.help}
          />
        </Card>
      ))}
    </div>
  );
}

// The AIs drawn in the chart, by their sessions in the range, the ones past the nine with a colour of their own as Other.
function seriesOf(providers: AiProvider[]) {
  const keys = [...new Set(providers.map((p) => seriesKey(p.name)))];
  return keys.map((key) => ({
    key,
    name:
      key === OTHER
        ? $t('common.other')
        : aiName(SERIES[Number(key.slice(1)) - 1]),
    color:
      key === OTHER
        ? 'var(--nr-series-10)'
        : colorOf(SERIES[Number(key.slice(1)) - 1]),
  }));
}

function TrendCard({ report }: { report: AiTrafficReport }) {
  const grain = report.grain ?? 'month';
  const series = seriesOf(report.providers ?? []);
  const data = useMemo(
    () =>
      (report.trend ?? []).map((p) => {
        const row: Record<string, number | string> = {
          period: p.period,
          label: periodLabel(p, grain),
          total: 0,
        };
        for (const [name, n] of Object.entries(p.values)) {
          const key = seriesKey(name);
          row[key] = Number(row[key] ?? 0) + n;
          row.total = Number(row.total) + n;
        }
        return row;
      }),
    [report.trend, grain],
  );
  if (data.length < 2) return null;
  const title = $t(
    grain === 'month'
      ? 'aiTraffic.sessionsPerMonth'
      : 'aiTraffic.sessionsPerDay',
  );
  return (
    <Card className='gap-3 px-4' data-ai-trend=''>
      <div className='flex items-center gap-1'>
        <h2 className='text-sm font-semibold'>{title}</h2>
        <InfoTip label={$t('common.howReadChart')}>
          {$t(
            grain === 'month'
              ? 'aiTraffic.trendHelpMonth'
              : 'aiTraffic.trendHelpDay',
          )}
        </InfoTip>
      </div>
      <div className='nr-chart-box'>
        <ResponsiveContainer width='100%' height={260}>
          <TrendChart
            as={BarChart}
            data={data}
            margin={{ left: 0, right: 12, top: 8, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray='3 3' vertical={false} />
            <XAxis
              dataKey='period'
              tickFormatter={(d: string) =>
                grain === 'month'
                  ? formatMonth(`${d}-01`)
                  : formatDate(d, { withYear: false })
              }
              minTickGap={16}
              fontSize={11}
              tickLine={false}
            />
            <YAxis
              fontSize={11}
              width={48}
              allowDecimals={false}
              tickFormatter={(v: number) => count(v)}
            />
            <Tooltip
              cursor={{ fill: 'var(--muted)' }}
              formatter={(v) => count(Number(v))}
              itemSorter={(x) => -Number(x.value ?? 0)}
              labelFormatter={(_, payload) => {
                const row = payload?.[0]?.payload as
                  { label: string; total: number } | undefined;
                return row
                  ? $t('aiTraffic.tooltipTotal', {
                      0: row.label,
                      1: count(row.total),
                    })
                  : '';
              }}
            />
            <ChartLegend order={series.map((s) => s.key)} />
            {series.map((s) => (
              <ChartBar
                key={s.key}
                isAnimationActive={false}
                stackId='ai'
                dataKey={s.key}
                name={s.name}
                fill={s.color}
                stroke='var(--card)'
                strokeWidth={1}
              />
            ))}
          </TrendChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

// Each AI's share of AI's sessions (Otterly's donut), the tenth row on adding up the rest.
function ShareCard({ report }: { report: AiTrafficReport }) {
  const providers = report.providers ?? [];
  const shown = providers
    .slice(0, 9)
    .map((p) => ({ key: p.name, sessions: p.sessions }));
  const rest = providers.slice(9).reduce((a, p) => a + p.sessions, 0);
  const rows = rest ? [...shown, { key: OTHER, sessions: rest }] : shown;
  return (
    <Card className='gap-3 px-4' data-ai-share=''>
      <div className='flex items-center gap-1'>
        <h2 className='text-sm font-semibold'>{$t('aiTraffic.byAi')}</h2>
        <InfoTip label={$t('common.info')}>{$t('aiTraffic.byAiHelp')}</InfoTip>
      </div>
      <Bars
        rows={rows}
        total={report.totals!.current.sessions}
        name={(r) => (r.key === OTHER ? $t('common.other') : aiName(r.key))}
        color={(r) =>
          r.key === OTHER ? 'var(--nr-series-10)' : colorOf(r.key)
        }
      />
    </Card>
  );
}

// AI against the channels GA4 groups the other visits in, with AI's sessions taken out of the channels GA4 put them in.
function ChannelCard({ report }: { report: AiTrafficReport }) {
  const channels = report.channels;
  if (!channels?.length) return null;
  let rows = channels.slice(0, 7);
  const ai = channels.find((c) => c.ai);
  if (ai && !rows.includes(ai)) rows = [...rows.slice(0, 6), ai];
  const total =
    report.site?.current?.sessions ??
    channels.reduce((a, c) => a + c.sessions, 0);
  return (
    <Card className='gap-3 px-4' data-ai-channels=''>
      <div className='flex items-center gap-1'>
        <h2 className='text-sm font-semibold'>{$t('aiTraffic.aiAndOthers')}</h2>
        <InfoTip label={$t('common.info')}>
          {$t('aiTraffic.aiAndOthersHelp')}
        </InfoTip>
      </div>
      <Bars
        rows={rows.map((c) => ({ ...c, key: c.ai ? 'AI' : c.channel }))}
        total={total}
        name={(c) =>
          c.ai ? $t('aiTraffic.channelAi') : channelName(c.channel)
        }
        accent={(c) => Boolean(c.ai)}
      />
    </Card>
  );
}

// Up to three AIs a page or region's visits came from, the largest first.
const fromText = (providers: Share[]) =>
  joinList(providers.slice(0, 3).map((p) => aiName(p.name)));

type Segment = 'ai' | 'landing' | 'region';

function TableCard({
  report,
  toUrl,
  onOpen,
}: {
  report: AiTrafficReport;
  toUrl: (page: string) => string;
  onOpen: (p: AiProvider) => void;
}) {
  const [segment, setSegment] = useState<Segment>('ai');
  const providers = report.providers ?? [];
  const segments: [Segment, string, number | null][] = [
    ['ai', $t('aiTraffic.segmentAi'), providers.length],
    [
      'landing',
      $t('dataWebsite.landingPage'),
      report.landing ? report.landing.length : null,
    ],
    [
      'region',
      $t('dataWebsite.countryRegion'),
      report.countries ? report.countries.length : null,
    ],
  ];
  return (
    <Card className='gap-0 py-0' data-ai-table={segment}>
      <DataTableTabs
        value={segment}
        onValueChange={(v) => setSegment(v as Segment)}
        description={
          segment === 'ai'
            ? $t('aiTraffic.segmentAiHelp')
            : segment === 'landing'
              ? $t('aiTraffic.segmentLandingHelp')
              : $t('aiTraffic.segmentRegionHelp')
        }
      >
        {segments.map(([id, label, n]) => (
          <TabsTrigger key={id} value={id}>
            {n === null
              ? label
              : $t('aiTraffic.segmentCount', { 0: label, 1: count(n) })}
          </TabsTrigger>
        ))}
      </DataTableTabs>
      {segment === 'ai' ? (
        <ProviderTable
          providers={providers}
          total={report.totals!.current.sessions}
          all={Boolean(report.window?.all)}
          onOpen={onOpen}
        />
      ) : segment === 'landing' ? (
        <LandingTable rows={report.landing} toUrl={toUrl} />
      ) : (
        <RegionTable rows={report.countries} />
      )}
    </Card>
  );
}

const providerColumn = createColumnHelper<AiProvider>();
const landingColumn = createColumnHelper<Landing>();
const regionColumn = createColumnHelper<Region>();
// The label is read when the header renders, so a language switch reaches memoized columns.
const sortable = (label: () => string) =>
  function Header({
    column,
  }: {
    column: Parameters<typeof SortableHeader>[0]['column'];
  }) {
    return <SortableHeader column={column} label={label()} align='right' />;
  };

function ProviderTable({
  providers,
  total,
  all,
  onOpen,
}: {
  providers: AiProvider[];
  total: number;
  all: boolean;
  onOpen: (p: AiProvider) => void;
}) {
  const columns = useMemo<ColumnDef<AiProvider>[]>(
    () => [
      providerColumn.display({
        id: 'name',
        header: () => $t('aiTraffic.ai'),
        cell: ({ row }) => (
          <button
            type='button'
            className='flex items-center gap-2 text-left text-primary underline-offset-4 hover:underline'
            onClick={() => onOpen(row.original)}
          >
            <span
              aria-hidden='true'
              className='size-2.5 shrink-0 rounded-sm'
              style={{ background: colorOf(row.original.name) }}
            />
            {aiName(row.original.name)}
          </button>
        ),
      }) as ColumnDef<AiProvider>,
      providerColumn.accessor('sessions', {
        header: sortable(() => $t('dataWebsite.sessions')),
        cell: ({ getValue }) => count(getValue()),
        meta: right,
      }) as ColumnDef<AiProvider>,
      providerColumn.accessor((p) => p.sessions / (total || 1), {
        id: 'share',
        header: sortable(() => $t('aiTraffic.shareOfAi')),
        cell: ({ getValue }) => pct(getValue()),
        meta: right,
      }) as ColumnDef<AiProvider>,
      ...(all
        ? []
        : [
            providerColumn.accessor(
              (p) =>
                p.previousSessions
                  ? (p.sessions - p.previousSessions) / p.previousSessions
                  : Infinity,
              {
                id: 'change',
                header: sortable(() => $t('aiTraffic.vsPrevious')),
                cell: ({ row }) =>
                  row.original.previousSessions ? (
                    <Delta
                      value={
                        (row.original.sessions -
                          row.original.previousSessions) /
                        row.original.previousSessions
                      }
                    />
                  ) : (
                    <span className='text-muted-foreground'>
                      {$t('aiTraffic.new')}
                    </span>
                  ),
                meta: right,
              },
            ) as ColumnDef<AiProvider>,
          ]),
      providerColumn.accessor('users', {
        header: sortable(() => $t('dataWebsite.activeUsers')),
        cell: ({ getValue }) => count(getValue()),
        meta: right,
      }) as ColumnDef<AiProvider>,
      providerColumn.accessor((p) => ratio(p.engaged, p.sessions) ?? 0, {
        id: 'engagement',
        header: sortable(() => $t('dataWebsite.engagementRate')),
        cell: ({ getValue }) => pct(getValue()),
        meta: right,
      }) as ColumnDef<AiProvider>,
      providerColumn.accessor('keyEvents', {
        header: sortable(() => $t('common.keyEvents')),
        cell: ({ getValue }) => count(getValue()),
        meta: right,
      }) as ColumnDef<AiProvider>,
    ],
    [total, all, onOpen],
  );
  const table = useDataTable({
    data: providers,
    columns,
    withSorting: true,
    getRowId: (p) => p.name,
    initialState: { sorting: [{ id: 'sessions', desc: true }] },
  });
  return (
    <DataTable
      table={table}
      empty={{ title: $t('dataWebsite.noDataSelectedPeriod') }}
      onRowClick={(row, e) => {
        if ((e.target as HTMLElement).closest('button,a')) return;
        onOpen(row.original);
      }}
    />
  );
}

function Paged<T>({
  rows,
  columns,
  sortBy,
  rowId,
}: {
  rows: T[];
  columns: ColumnDef<T>[];
  sortBy: string;
  rowId: (r: T) => string;
}) {
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: PAGE_SIZES[0],
  });
  const table = useDataTable({
    data: rows,
    columns,
    withSorting: true,
    withPagination: true,
    state: { pagination },
    onPaginationChange: setPagination,
    getRowId: rowId,
    initialState: { sorting: [{ id: sortBy, desc: true }] },
  });
  return (
    <DataTable
      table={table}
      empty={{ title: $t('dataWebsite.noDataSelectedPeriod') }}
      footer={
        rows.length > PAGE_SIZES[0] ? (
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

function Missing() {
  return (
    <p className='px-4 py-6 text-sm text-muted-foreground'>
      {$t('aiTraffic.partMissing')}
    </p>
  );
}

function LandingTable({
  rows,
  toUrl,
}: {
  rows: Landing[] | null | undefined;
  toUrl: (page: string) => string;
}) {
  const columns = useMemo<ColumnDef<Landing>[]>(
    () => [
      landingColumn.display({
        id: 'page',
        header: () => $t('dataWebsite.landingPage'),
        cell: ({ row }) => {
          const href = safeLink(toUrl(row.original.page));
          return href ? (
            <a
              className={linkClass}
              href={href}
              target='_blank'
              rel='noreferrer'
              title={row.original.page}
            >
              {row.original.page}
            </a>
          ) : (
            <span className='block max-w-md truncate' title={row.original.page}>
              {row.original.page}
            </span>
          );
        },
      }) as ColumnDef<Landing>,
      landingColumn.accessor('sessions', {
        header: sortable(() => $t('dataWebsite.sessions')),
        cell: ({ getValue }) => count(getValue()),
        meta: right,
      }) as ColumnDef<Landing>,
      landingColumn.accessor('keyEvents', {
        header: sortable(() => $t('common.keyEvents')),
        cell: ({ getValue }) => count(getValue()),
        meta: right,
      }) as ColumnDef<Landing>,
      landingColumn.display({
        id: 'from',
        header: () => $t('aiTraffic.from'),
        cell: ({ row }) => (
          <span className='text-muted-foreground'>
            {fromText(row.original.providers)}
          </span>
        ),
      }) as ColumnDef<Landing>,
    ],
    [toUrl],
  );
  if (!rows) return <Missing />;
  return (
    <Paged
      rows={rows}
      columns={columns}
      sortBy='sessions'
      rowId={(r) => r.page}
    />
  );
}

function RegionTable({ rows }: { rows: Region[] | null | undefined }) {
  const columns = useMemo<ColumnDef<Region>[]>(
    () => [
      regionColumn.display({
        id: 'region',
        header: () => $t('dataWebsite.countryRegion'),
        cell: ({ row }) => regionName(row.original.id, row.original.name),
      }) as ColumnDef<Region>,
      regionColumn.accessor('sessions', {
        header: sortable(() => $t('dataWebsite.sessions')),
        cell: ({ getValue }) => count(getValue()),
        meta: right,
      }) as ColumnDef<Region>,
      regionColumn.accessor((r) => ratio(r.sessions, r.siteSessions) ?? -1, {
        id: 'regionShare',
        header: sortable(() => $t('aiTraffic.regionShare')),
        cell: ({ row }) =>
          pct(ratio(row.original.sessions, row.original.siteSessions)),
        meta: right,
      }) as ColumnDef<Region>,
      regionColumn.display({
        id: 'from',
        header: () => $t('aiTraffic.from'),
        cell: ({ row }) => (
          <span className='text-muted-foreground'>
            {fromText(row.original.providers)}
          </span>
        ),
      }) as ColumnDef<Region>,
    ],
    [],
  );
  if (!rows) return <Missing />;
  return (
    <Paged
      rows={rows}
      columns={columns}
      sortBy='sessions'
      rowId={(r) => r.id}
    />
  );
}

// One AI: its sessions by month or day, the sources and mediums GA4 filed it under, and the pages it sent visits to.
function ProviderDrawer({
  provider,
  report,
  toUrl,
  onClose,
}: {
  provider: AiProvider;
  report: AiTrafficReport;
  toUrl: (page: string) => string;
  onClose: () => void;
}) {
  const grain = report.grain ?? 'month';
  const points = (report.trend ?? []).map((p) => ({
    period: p.period,
    label: periodLabel(p, grain),
    value: p.values[provider.name] ?? 0,
  }));
  const pages = (report.landing ?? [])
    .map((l) => ({
      page: l.page,
      sessions:
        l.providers.find((p) => p.name === provider.name)?.sessions ?? 0,
    }))
    .filter((l) => l.sessions > 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 10);
  const w = report.window!;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={aiName(provider.name)}
      description={$t('dataWebsite.ga4', {
        0: formatDate(w.start),
        1: formatDate(w.end),
      })}
    >
      <p className='text-sm' data-ai-drawer-summary=''>
        {$t('aiTraffic.drawerSummary', {
          0: count(provider.sessions),
          1: pct(ratio(provider.sessions, report.totals!.current.sessions)),
          2: pct(ratio(provider.engaged, provider.sessions)),
          3: count(provider.keyEvents),
        })}
      </p>
      {points.length >= 2 ? (
        <>
          <DrawerHeading>
            {$t(
              grain === 'month'
                ? 'aiTraffic.sessionsPerMonth'
                : 'aiTraffic.sessionsPerDay',
            )}
          </DrawerHeading>
          <div className='nr-chart-box'>
            <ResponsiveContainer width='100%' height={180}>
              <BarChart
                data={points}
                margin={{ left: 0, right: 8, top: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray='3 3' vertical={false} />
                <XAxis
                  dataKey='period'
                  tickFormatter={(d: string) =>
                    grain === 'month'
                      ? formatMonth(`${d}-01`)
                      : formatDate(d, { withYear: false })
                  }
                  minTickGap={16}
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis
                  fontSize={11}
                  width={44}
                  allowDecimals={false}
                  tickFormatter={(v: number) => count(v)}
                />
                <Tooltip
                  cursor={{ fill: 'var(--muted)' }}
                  formatter={(v) => count(Number(v))}
                  labelFormatter={(_, payload) =>
                    (payload?.[0]?.payload as { label?: string } | undefined)
                      ?.label ?? ''
                  }
                />
                <ChartBar
                  isAnimationActive={false}
                  dataKey='value'
                  name={$t('dataWebsite.sessions')}
                  fill={colorOf(provider.name)}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : null}
      <DrawerHeading>{$t('dataWebsite.sourceMedium')}</DrawerHeading>
      <ul className='flex flex-col text-sm' data-ai-drawer-sources=''>
        {provider.sources.map((s) => (
          <li
            key={`${s.source}/${s.medium}`}
            className='flex items-center justify-between gap-3 border-t border-border py-1.5 first:border-t-0'
          >
            <span className='min-w-0 truncate'>
              {s.source}
              <span className='text-muted-foreground'> / {s.medium}</span>
            </span>
            <span className='tabular-nums'>{count(s.sessions)}</span>
          </li>
        ))}
      </ul>
      {pages.length ? (
        <>
          <DrawerHeading>{$t('aiTraffic.topLandingPages')}</DrawerHeading>
          <ul className='flex flex-col text-sm' data-ai-drawer-pages=''>
            {pages.map((l) => {
              const href = safeLink(toUrl(l.page));
              return (
                <li
                  key={l.page}
                  className='flex items-center justify-between gap-3 border-t border-border py-1.5 first:border-t-0'
                >
                  {href ? (
                    <a
                      className='nr-link inline-flex min-w-0 items-center gap-1'
                      href={href}
                      target='_blank'
                      rel='noreferrer'
                      title={l.page}
                    >
                      <span className='truncate'>{l.page}</span>
                      <ArrowUpRight className='size-3.5 shrink-0' />
                    </a>
                  ) : (
                    <span className='min-w-0 truncate'>{l.page}</span>
                  )}
                  <span className='tabular-nums'>{count(l.sessions)}</span>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </DetailDrawer>
  );
}

function DrawerHeading({ children }: { children: ReactNode }) {
  return <h3 className='mt-5 mb-1 text-sm font-semibold'>{children}</h3>;
}
