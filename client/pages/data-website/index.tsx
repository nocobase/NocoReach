import {
  ChartLegend,
  TrendChart,
  ChartArea as Area,
  ChartLine as Line,
} from '#components/reach/chart-legend';
import { $t, $tj, getCurrentLocale } from '#i18n';
import { deriveSiteVersionGroups } from '../../../shared/event-taxonomy.js';
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../../shared/ga4-cache.js';
import { savedCopyNote } from '../../../shared/google-cache.js';
// 访问 (网站与产品, GA4), rebuilt 2026-10-14 after GA4's own reports (user request: show everything GA4 has). From the
// top: 今天 (实时 and today against yesterday and last week, today.tsx), the range, GA4's eight figures (a figure picks
// the line below it), where sessions come from (channels with AI 助手, new and returning visitors, devices) and the
// report tables (reports.tsx). The numbers are read live from GA4 for a window ending yesterday; the line's last two
// days are dotted because GA4 is still processing them.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { BarChart3, TriangleAlert } from 'lucide-react';
import {
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { PageContainer, PageHeader } from '#components/reach/page';
import {
  EmptyState,
  ListSkeleton,
  LoadError,
  SavedReportNote,
} from '#components/reach/states';
import { NotesTip, InfoTip, WithInfo } from '#components/reach/info-tip';
import { Button } from '#components/ui/button';
import { Card } from '#components/ui/card';
import { cn } from '#lib/utils';
import { useProject, type Project } from '../reach-data';
import { useFreshData } from '../workspace-cache';
import { RangePicker } from '../range-picker';
import {
  validRange,
  useRange,
  defaultRanges,
  type Range,
} from '../range-state';
import { MetricTile } from '../data-parts';
import { HandOffBar } from '../hand-off-bar';
import { Bars } from './bars';
import { TrafficIntegrityCard } from './integrity';
import { ReportCard } from './reports';
import { TimeHeatmapPanel } from './retention';
import { TodayCard } from './today';
import {
  DataScopeBar,
  DataScopeDivider,
  DataScopeGroup,
} from '#components/reach/data-scope-bar';
import { Segmented } from '#components/reach/segmented';
import { explainChange, type Driver } from './drivers';
import {
  issuesFor,
  qualityIssues,
  suspectChannels,
  type QualityIssue,
} from './quality';
import {
  change,
  channelName,
  count,
  dayLabel,
  deviceName,
  KPI_KEYS,
  METRICS,
  ownDays,
  regionName,
  show,
  TABLE_LABELS,
  trendPoints,
  visitorName,
  type IntegrityReport,
  type MetricKey,
  type Report,
  type Row,
  type TrafficMode,
} from './model';
import '../data-views.css';
import { formatDate, joinEntries, joinList, joinSentences } from '#lib/format';
import { Tag } from '#components/reach/tag';

const RANGES = defaultRanges;

// How the numbers are counted, and which reports GA4 left out this time.
function notesOf(report: Report, rest?: Report): string[] {
  const missing = [
    ...new Set([...(report.missing ?? []), ...(rest?.missing ?? [])]),
  ];
  return [
    $t('dataWebsite.usersDeduplicatedPeriod'),
    $t('dataWebsite.aiAssistantsBySourceName'),
    $t('dataWebsite.keyEventsFollowDefinitionGa'),
    ...(report.settledThrough &&
    report.window &&
    report.window.end > report.settledThrough
      ? [$t('dataWebsite.latestDaysPreliminary')]
      : []),
    ...(report.queriesWindow
      ? [
          $t('dataWebsite.pageQueriesFinalized', {
            0: formatDate(report.queriesWindow.start),
            1: formatDate(report.queriesWindow.end),
          }),
        ]
      : []),
    ...(missing.length
      ? [
          $t('dataWebsite.ga4DidNotReturn', {
            0: joinList(missing.map((n) => $t(TABLE_LABELS[n]))),
          }),
        ]
      : []),
  ];
}

// Traffic's two parts (website-report.ts, `period` and `periodTables`) are asked for alike, so their client keys differ
// only by these prefixes, which `isGoogleReportKey` drops when the Google connection changes.
const TRAFFIC_PARTS = {
  website: 'data-view:website',
  websiteTables: 'data-view:website-tables',
} as const;

// One part of Traffic for the range, or nothing while `project` is not given.
function useTrafficPart(
  action: keyof typeof TRAFFIC_PARTS,
  project:
    | Pick<Project, 'id' | 'analyticsPropertyId' | 'searchConsoleProperty'>
    | undefined,
  r: Range,
  trafficMode: TrafficMode = 'all',
  hosts: string[] = [],
) {
  const filterSuffix =
    trafficMode !== 'all' || hosts.length
      ? `:${trafficMode}:${hosts.join(',')}`
      : '';
  return useFreshData<Report>(
    project
      ? `${TRAFFIC_PARTS[action]}:${project.id}:${project.analyticsPropertyId}:${project.searchConsoleProperty}:${JSON.stringify(r)}${filterSuffix}:v2`
      : null,
    () =>
      api.action<Report>('nrDataViews', action, {
        method: 'POST',
        body: {
          projectId: project!.id,
          ...r,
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
}

function useTrafficIntegrity(
  project:
    | Pick<Project, 'id' | 'analyticsPropertyId' | 'searchConsoleProperty'>
    | undefined,
  r: Range,
) {
  return useFreshData<IntegrityReport>(
    project
      ? `data-view:website-integrity:${project.id}:${project.analyticsPropertyId}:${project.searchConsoleProperty}:${JSON.stringify(r)}:v2`
      : null,
    () =>
      api.action<IntegrityReport>('nrDataViews', 'websiteIntegrity', {
        method: 'POST',
        body: { projectId: project!.id, ...r, acceptSaved: true },
        unwrap: 'data',
      }),
    {
      staleTime: GA4_HISTORY_CACHE_MS,
      retryDelay: GA4_PARTIAL_CACHE_MS,
      expiresAt: ga4CacheExpiry,
    },
  );
}

export default function DataWebsite() {
  const { project } = useProject();
  const navigate = useNavigate();
  const [range, setRange] = useRange();
  const r = RANGES.includes(range.range) ? range : { range: '28' };
  const valid = validRange(r);
  const [metric, setMetric] = useState<MetricKey>('users');
  const [trafficMode, setTrafficMode] = useState<TrafficMode>('human');
  const [selectedHosts, setSelectedHosts] = useState<string[]>([]);
  const { data: report, error } = useTrafficPart(
    'website',
    valid ? project : undefined,
    r,
    trafficMode,
    selectedHosts,
  );
  const w = report?.window;
  const ready = Boolean(report?.connected && report.cutoff && report.totals);
  // The tables behind the tabs and the pages behind a change are read once the page shows, not ahead
  // (website-report.ts, `periodTables`), so they are asked for as soon as the figures are there, before any tab is opened.
  const {
    data: rest,
    error: restError,
    reload: retryRest,
  } = useTrafficPart(
    'websiteTables',
    valid && ready ? project : undefined,
    r,
    trafficMode,
    selectedHosts,
  );
  const { data: integrity } = useTrafficIntegrity(
    valid && ready ? project : undefined,
    r,
  );
  const prodHosts = (integrity?.hosts ?? []).filter((h) => !h.isNonProd);
  const activeProdHosts = prodHosts.filter(
    (h) => h.humanSessions >= 10 || h.totalSessions >= 25,
  );
  const quickHosts = activeProdHosts.length ? activeProdHosts : prodHosts;
  const versionGroups = deriveSiteVersionGroups(quickHosts.map((h) => h.host));
  const sameHostSet = (a: string[], b: string[]) =>
    a.length === b.length && a.every((h) => b.includes(h));
  const toggleHost = (host: string) =>
    setSelectedHosts((cur) =>
      cur.includes(host) ? cur.filter((h) => h !== host) : [...cur, host],
    );
  // Pages explain a change only when they cover the same days as the figures; a copy of another window waits for its new one.
  const explained =
    ready &&
    rest?.changes &&
    rest.window?.start === w?.start &&
    rest.window?.end === w?.end
      ? { ...report!, changes: { ...report!.changes, ...rest.changes } }
      : report;
  const issues = ready
    ? qualityIssues(report!, trafficMode === 'all' ? integrity : undefined)
    : [];
  const suspect = suspectChannels(issues);
  const keyEventRateSuspect = issues.some((i) => i.kind === 'highKeyEventRate');
  const pageUrl = (page: string) =>
    page.startsWith('http')
      ? page
      : `https://${selectedHosts.length === 1 ? selectedHosts[0] : (project?.domains?.[0] ?? '')}${page}`;
  return (
    <PageContainer className='nr-data-page'>
      <PageHeader
        info={ready ? <NotesTip notes={notesOf(report!, rest)} /> : null}
        title={$t('dataWebsite.traffic')}
        description={$t('dataWebsite.visitorsSourcesPagesEvents')}
      />
      {/* Live & Today sits above the historical scope bar so its scope is clearly independent. */}
      {report?.connected ? (
        <TodayCard
          projectId={project?.id}
          propertyId={project?.analyticsPropertyId}
          trafficMode={trafficMode}
          hosts={selectedHosts}
        />
      ) : null}
      <div className='flex flex-col gap-2'>
        <DataScopeBar
          primary={
            <RangePicker
              embedded
              value={r}
              onChange={setRange}
              options={RANGES}
              summary={
                w
                  ? 'all' in w && w.all
                    ? $t('rangePicker.availableRange', {
                        0: formatDate(w.start),
                        1: formatDate(w.end),
                      })
                    : $t('common.comparedPreviousDaysDataThrough', {
                        0: formatDate(w.start),
                        1: formatDate(w.end),
                        2: w.days,
                        3: formatDate(report?.cutoff),
                      })
                  : undefined
              }
            />
          }
          secondary={
            ready ? (
              <>
                <DataScopeGroup label={$t('dataWebsite.trafficMode')}>
                  <Segmented
                    variant='track'
                    size='sm'
                    label={$t('dataWebsite.trafficMode')}
                    value={trafficMode}
                    onChange={(id) => setTrafficMode(id as TrafficMode)}
                    options={[
                      { id: 'human', label: $t('dataWebsite.trafficModeHuman') },
                      { id: 'bot', label: $t('dataWebsite.trafficModeBot') },
                      { id: 'all', label: $t('dataWebsite.trafficModeAll') },
                    ]}
                  />
                </DataScopeGroup>
                {quickHosts.length > 1 ? (
                  <>
                    <DataScopeDivider />
                    <DataScopeGroup label={$t('dataWebsite.sitesFilter')}>
                      <div
                        className='flex flex-wrap items-center gap-1'
                        role='group'
                        aria-label={$t('dataWebsite.sitesFilter')}
                      >
                        <button
                          type='button'
                          aria-pressed={selectedHosts.length === 0}
                          onClick={() => setSelectedHosts([])}
                          className={cn(
                            'h-7 rounded-md border px-2 text-xs transition-all',
                            selectedHosts.length === 0
                              ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                              : 'border-transparent text-muted-foreground hover:bg-background/70 hover:text-foreground',
                          )}
                        >
                          {$t('dataWebsite.allProdSites')}
                        </button>
                        {versionGroups.map((g) => {
                          const active = sameHostSet(selectedHosts, g.hosts);
                          return (
                            <button
                              key={g.id}
                              type='button'
                              aria-pressed={active}
                              onClick={() =>
                                setSelectedHosts(active ? [] : [...g.hosts])
                              }
                              className={cn(
                                'h-7 rounded-md border px-2 text-xs transition-all',
                                active
                                  ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                                  : 'border-transparent text-muted-foreground hover:bg-background/70 hover:text-foreground',
                              )}
                            >
                              {g.id === 'v3'
                                ? $t('dataEvents.siteGroupV3')
                                : $t('dataEvents.siteGroupV2')}
                            </button>
                          );
                        })}
                        {quickHosts.slice(0, 6).map((h) => {
                          const host = h.host.toLowerCase();
                          const active = selectedHosts.includes(host);
                          return (
                            <button
                              key={host}
                              type='button'
                              aria-pressed={active}
                              onClick={() => toggleHost(host)}
                              className={cn(
                                'h-7 rounded-md border px-2 font-mono text-xs transition-all',
                                active
                                  ? 'border-primary/50 bg-background font-medium text-foreground shadow-2xs'
                                  : 'border-transparent text-muted-foreground hover:bg-background/70 hover:text-foreground',
                              )}
                            >
                              {h.host}
                            </button>
                          );
                        })}
                      </div>
                    </DataScopeGroup>
                  </>
                ) : null}
                {integrity?.summary &&
                integrity.summary.botShare > 0 &&
                trafficMode === 'human' ? (
                  <button
                    type='button'
                    onClick={() => setTrafficMode('bot')}
                    className='ml-auto inline-flex h-7 items-center gap-1.5 rounded-md border border-border/80 bg-background/80 px-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground'
                  >
                    <span>
                      {$t('dataWebsite.filteredBotSummary', {
                        0: show(integrity.summary.botShare, 'percent'),
                        1: count(integrity.summary.bot.sessions),
                      })}
                    </span>
                    <span className='font-medium text-primary'>
                      {$t('dataWebsite.viewBotRadar')}
                    </span>
                  </button>
                ) : null}
                {integrity?.summary &&
                integrity.summary.botShare >= 0.15 &&
                trafficMode === 'all' ? (
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => setTrafficMode('human')}
                    className='ml-auto h-7 gap-1.5 bg-background text-xs'
                  >
                    <Tag tone='amber'>
                      {$t('dataWebsite.botSharePill', {
                        0: show(integrity.summary.botShare, 'percent'),
                      })}
                    </Tag>
                    <span>{$t('dataWebsite.switchToHuman')}</span>
                  </Button>
                ) : null}
              </>
            ) : undefined
          }
        />
        {/* The figures' copy only: a copy of the other tables is said in the report card, on their tabs. */}
        <SavedReportNote {...savedCopyNote(report)} />
      </div>
      {error ? (
        <LoadError
          title={$t('dataWebsite.notLoadTrafficData')}
          message={
            error instanceof Error ? error.message : $t('common.tryAgainLater')
          }
        />
      ) : null}
      {!report && !error ? <ListSkeleton rows={6} /> : null}
      {report && (!report.connected || !report.cutoff) ? (
        <EmptyState
          icon={<BarChart3 />}
          title={$t('dataWebsite.onceGa4ConnectedWebsite')}
          description={$t('common.authorizationReadsDataSyncsAutomatically')}
          action={
            <Button onClick={() => void navigate('/connections?source=ga4')}>
              {$t('dataWebsite.connectGa4')}
            </Button>
          }
        />
      ) : null}
      {ready ? (
        <>
          <div
            className='grid grid-cols-2 gap-3 lg:grid-cols-4'
            role='group'
            aria-label={$t('dataWebsite.metrics')}
          >
            {KPI_KEYS.map((key) => {
              const m = METRICS[key],
                value = m.of(report!.totals!.current ?? {}),
                previous = report!.totals!.previous
                  ? m.of(report!.totals!.previous)
                  : null;
              // The whole tile picks the line; the button lies under the figures so the tile's ⓘ stays its own button.
              return (
                <div
                  key={key}
                  data-metric={key}
                  className={cn(
                    'relative rounded-xl',
                    metric === key && 'ring-2 ring-primary',
                  )}
                >
                  <button
                    type='button'
                    aria-pressed={metric === key}
                    aria-label={$t(m.label)}
                    onClick={() => setMetric(key)}
                    className='absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
                  />
                  <Card className='pointer-events-none relative h-full gap-0 p-4 [&_[data-info-tip]]:pointer-events-auto'>
                    <MetricTile
                      m={{
                        key,
                        label: $t(m.label),
                        value,
                        previous,
                        complete: true,
                        change: change(value, previous),
                        format: m.format === 'count' ? undefined : m.format,
                      }}
                    />
                  </Card>
                  {(key === 'keyEvents' || key === 'keyEventRate') &&
                  keyEventRateSuspect ? (
                    <Tag
                      tone='amber'
                      className='pointer-events-none absolute top-3 right-3'
                      data-quality-mark=''
                    >
                      {$t('dataWebsite.qualitySuspect')}
                    </Tag>
                  ) : null}
                </div>
              );
            })}
          </div>
          {/* The change sentence and the notes about the same figure read as one block; nothing when both are empty. */}
          <div className='flex flex-col gap-2 empty:hidden'>
            <ChangeDrivers
              report={explained!}
              metric={metric}
              suspect={suspect}
            />
            <QualityNotes issues={issuesFor(issues, metric)} />
          </div>
          <TrendCard
            key={metric}
            report={report!}
            metric={metric}
            projectId={project?.id}
            propertyId={project?.analyticsPropertyId}
            range={r}
            trafficMode={trafficMode}
            hosts={selectedHosts}
          />
          {trafficMode === 'bot' && integrity?.summary ? (
            <TrafficIntegrityCard
              integrity={integrity}
              selectedHosts={selectedHosts}
              onToggleHost={toggleHost}
              onClearHosts={() => setSelectedHosts([])}
              mode='full'
            />
          ) : null}
          <div className='grid gap-3 lg:grid-cols-2'>
            <ChannelCard report={report!} issues={issues} />
            {trafficMode === 'bot' ? (
              <BotGeoCard report={report!} rest={rest} />
            ) : (
              <AudienceCard report={report!} />
            )}
          </div>
          {trafficMode === 'all' && integrity?.summary ? (
            <TrafficIntegrityCard
              integrity={integrity}
              selectedHosts={selectedHosts}
              onToggleHost={toggleHost}
              onClearHosts={() => setSelectedHosts([])}
              mode='compact'
            />
          ) : null}
          <ReportCard
            report={report!}
            rest={rest}
            restError={restError}
            onRetryRest={retryRest}
            range={r}
            projectId={project?.id}
            propertyId={project?.analyticsPropertyId}
            toUrl={pageUrl}
            trafficMode={trafficMode}
            hosts={selectedHosts}
            integrity={integrity}
            onToggleHost={toggleHost}
            onClearHosts={() => setSelectedHosts([])}
          />
        </>
      ) : null}
      <HandOffBar projectId={project?.id} />
    </PageContainer>
  );
}

// 变化来自哪里: one sentence under the figures for the one picked, from explainChange (drivers.ts). A channel the data
// quality notes suspect says so where it is named.
function ChangeDrivers({
  report,
  metric,
  suspect,
}: {
  report: Report;
  metric: MetricKey;
  suspect: Set<string>;
}) {
  const x = explainChange(report, metric);
  if (!x) return null;
  const channel = (key: string) =>
    `${channelName(key)}${suspect.has(key) ? $t('dataWebsite.qualitySuspectSuffix') : ''}`;
  const signed = (n: number) => `${n > 0 ? '+' : '−'}${count(Math.abs(n))}`;
  const list = (items: string[]) =>
    new Intl.ListFormat(getCurrentLocale(), { type: 'conjunction' }).format(
      items,
    );
  const driver = (name: string, d: Driver) =>
    d.share != null && d.share <= 1
      ? $t('dataWebsite.changeDriverShare', {
          0: name,
          1: signed(d.delta),
          2: `${Math.round(d.share * 100)}%`,
        })
      : $t(
          d.status === 'new'
            ? 'dataWebsite.changeDriverNew'
            : d.status === 'gone'
              ? 'dataWebsite.changeDriverGone'
              : 'dataWebsite.changeDriver',
          { 0: name, 1: signed(d.delta) },
        );
  const total = $t(
    x.delta < 0 ? 'dataWebsite.changeDown' : 'dataWebsite.changeUp',
    { 0: $t(METRICS[metric].label), 1: count(Math.abs(x.delta)) },
  );
  const parts = [
    x.channels.length
      ? $t('dataWebsite.changeWithChannels', {
          0: total,
          1: list(x.channels.map((d) => driver(channel(d.key), d))),
        })
      : $t('dataWebsite.changeAlone', { 0: total }),
  ];
  if (x.counter)
    parts.push(
      $t('dataWebsite.changeCounter', {
        0: channel(x.counter.key),
        1: signed(x.counter.delta),
      }),
    );
  if (x.pages.length)
    parts.push(
      $t(
        x.pagesAre === 'landing'
          ? 'dataWebsite.changeLandingPages'
          : 'dataWebsite.changePages',
        { 0: list(x.pages.map((d) => driver(d.key, d))) },
      ),
    );
  // What moved the figure is a finding, not a warning: plain text under the figures (UI review 2026-10-21).
  return (
    <p className='text-sm' data-change-drivers=''>
      {joinSentences(parts)}
    </p>
  );
}

// The chosen figure per day against the same day of the period before; days GA4 is still processing are dotted.
// Also offers a 7x24 day-of-week x hour heatmap toggle so all time-distribution charts live in one place.
function TrendCard({
  report,
  metric,
  projectId,
  propertyId,
  range,
  trafficMode,
  hosts,
}: {
  report: Report;
  metric: MetricKey;
  projectId?: number;
  propertyId?: string;
  range: Range;
  trafficMode: TrafficMode;
  hosts: string[];
}) {
  const [chartMode, setChartMode] = useState<'daily' | 'heatmap'>('daily');
  const m = METRICS[metric];
  const { points, fresh } = trendPoints(
    ownDays(report.window, report.daily, report.previousDaily),
    m.of,
    report.settledThrough ?? report.cutoff,
  );
  if (
    chartMode === 'daily' &&
    points.filter((p) => p.value !== null || p.fresh !== null).length < 2
  )
    return null;
  const axis = (v: number) =>
    m.format === 'percent'
      ? `${Math.round(v * 100)}%`
      : m.format === 'duration'
        ? `${Math.round(v)}s`
        : m.format === 'decimal'
          ? v.toFixed(1)
          : show(v, 'count');
  return (
    <Card className='gap-3 px-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-1'>
          <h2 className='text-sm font-semibold'>
            {chartMode === 'heatmap'
              ? $t('dataWebsite.heatmapTitle')
              : $tj('dataWebsite.metricPerDay', { 0: $t(m.label) })}
          </h2>
          {chartMode === 'daily' ? (
            <InfoTip label={$t('common.howReadChart')}>
              {$t('dataWebsite.trendHowToRead', {
                0: fresh ? $t('dataWebsite.dottedLatestDaysPreliminary') : '',
              })}
            </InfoTip>
          ) : null}
        </div>
        <Segmented
          label={$t('dataWebsite.heatmapTitle')}
          value={chartMode}
          onChange={(v) => setChartMode(v as 'daily' | 'heatmap')}
          options={[
            { id: 'daily', label: $t('dataWebsite.dailyTrendMode') },
            { id: 'heatmap', label: $t('dataWebsite.heatmapMode') },
          ]}
        />
      </div>
      {chartMode === 'heatmap' ? (
        <TimeHeatmapPanel
          projectId={projectId}
          propertyId={propertyId}
          range={range}
          trafficMode={trafficMode}
          hosts={hosts}
        />
      ) : (
        <div className='nr-chart-box' data-website-chart={metric}>
          <ResponsiveContainer width='100%' height={240}>
            <TrendChart
              as={ComposedChart}
              data={points}
              margin={{ left: 0, right: 12, top: 8, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray='3 3' vertical={false} />
              <XAxis
                dataKey='date'
                tickFormatter={(d: string) => d.slice(5)}
                minTickGap={32}
                fontSize={11}
              />
              <YAxis fontSize={11} width={56} tickFormatter={axis} />
              <Tooltip
                formatter={(v) => show(Number(v), m.format)}
                labelFormatter={dayLabel}
              />
              <ChartLegend order={['value', 'previous', 'fresh']} />
              <Area
                isAnimationActive={false}
                type='linear'
                dataKey='value'
                name={$t(m.label)}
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
    </Card>
  );
}

// 数据可能有问题: an issue qualityIssues (quality.ts) found, as its title, what was seen, and where in GA4 to fix it.
// The text is written here, per rule; nothing is generated.
function qualityText(i: QualityIssue): [string, string, string] {
  const pct = (v: number | null | undefined) => show(v, 'percent');
  if (i.kind === 'lowEngagementChannel') {
    const detail = $t('dataWebsite.qualityLowEngagementDetail', {
      0: pct(i.share),
      1: pct(i.rate),
      2: pct(i.siteRate),
    });
    return [
      $t('dataWebsite.qualityLowEngagementTitle', {
        0: channelName(i.channel),
      }),
      i.gained
        ? joinSentences([
            detail,
            $t('dataWebsite.qualityGained', { 0: count(i.gained) }),
          ])
        : detail,
      $t('dataWebsite.qualityLowEngagementFix'),
    ];
  }
  if (i.kind === 'highKeyEventRate')
    return [
      $t('dataWebsite.qualityKeyEventRateTitle', { 0: pct(i.rate) }),
      i.events.length
        ? $t('dataWebsite.qualityKeyEventSuspects', {
            0: joinEntries(
              i.events.map((e) =>
                $t(
                  e.reason === 'pageView'
                    ? 'dataWebsite.qualityKeyEventPageView'
                    : e.reason === 'automatic'
                      ? 'dataWebsite.qualityKeyEventAutomatic'
                      : 'dataWebsite.qualityKeyEventDominant',
                  { 0: e.name, 1: pct(e.share) },
                ),
              ),
            ),
          })
        : $t('dataWebsite.qualityKeyEventRateDetail'),
      $t('dataWebsite.qualityKeyEventRateFix'),
    ];
  if (i.kind === 'highBotShare')
    return [
      $t('dataWebsite.qualityBotShareTitle', { 0: pct(i.share) }),
      $t('dataWebsite.qualityBotShareDetail', {
        0: pct(i.humanRate),
        1: count(i.humanSessions),
        2: `${i.botEngSec.toFixed(1)}s`,
      }),
      $t('dataWebsite.qualityBotShareFix'),
    ];
  if (i.kind === 'botKeyEvents')
    return [
      $t('dataWebsite.qualityBotKeyEventsTitle', { 0: pct(i.share) }),
      $t('dataWebsite.qualityBotKeyEventsDetail', { 0: count(i.botKeyEvents) }),
      $t('dataWebsite.qualityBotKeyEventsFix'),
    ];
  if (i.kind === 'nonProdHosts')
    return [
      $t('dataWebsite.qualityNonProdTitle', { 0: count(i.sessions) }),
      $t('dataWebsite.qualityNonProdDetail', {
        0: i.hosts.join(', ') || 'localhost',
      }),
      $t('dataWebsite.qualityNonProdFix'),
    ];
  return [
    $t('dataWebsite.qualityNoSourceTitle', { 0: pct(i.share) }),
    $t('dataWebsite.qualityNoSourceDetail'),
    $t('dataWebsite.qualityNoSourceFix'),
  ];
}

function QualityText({ issue }: { issue: QualityIssue }) {
  const [, detail, fix] = qualityText(issue);
  return (
    <>
      <p>{detail}</p>
      <p>
        <span className='font-medium'>{$t('dataWebsite.qualityHowToFix')}</span>
        {fix}
      </p>
    </>
  );
}

// The issues about the picked figure, under the figures: one line each, marked as needing a look, with why and how to
// fix it in GA4 in its ⓘ rather than a paragraph of steps on the page (UI review 2026-10-21).
function QualityNotes({ issues }: { issues: QualityIssue[] }) {
  if (!issues.length) return null;
  return (
    <section
      aria-label={$t('dataWebsite.qualityHeading')}
      className='flex flex-col gap-1.5 text-sm'
      data-quality-notes=''
    >
      {issues.map((i) => (
        <p
          key={`${i.kind}:${'channel' in i ? i.channel : ''}`}
          className='flex flex-wrap items-center gap-2'
        >
          <Tag tone='amber'>{$t('dataWebsite.qualitySuspect')}</Tag>
          <WithInfo
            help={
              <span className='flex flex-col gap-1'>
                <QualityText issue={i} />
              </span>
            }
          >
            {qualityText(i)[0]}
          </WithInfo>
        </p>
      ))}
    </section>
  );
}

function ChannelCard({
  report,
  issues,
}: {
  report: Report;
  issues: QualityIssue[];
}) {
  const issueOf = (r: Row) =>
    issues.find(
      (i) =>
        i.kind === 'lowEngagementChannel' &&
        i.channel === r.dims.sessionDefaultChannelGroup,
    );
  const total = report.totals?.current?.sessions ?? 0;
  const rows = (report.tables?.channel ?? []).slice(0, 7);
  return (
    <Card className='gap-3 px-4'>
      <div className='flex items-center gap-1'>
        <h2 className='text-sm font-semibold'>{$t('dataWebsite.channel')}</h2>
        <InfoTip label={$t('dataWebsite.howChannelsGrouped')}>
          {$t('dataWebsite.channelShareNote')}
        </InfoTip>
      </div>
      {rows.length ? (
        <Bars
          rows={rows}
          total={total}
          name={(r) => channelName(r.dims.sessionDefaultChannelGroup)}
          accent={(r) => r.dims.sessionDefaultChannelGroup === 'AI Assistant'}
          mark={(r) => {
            const issue = issueOf(r);
            return issue ? (
              <InfoTip
                label={qualityText(issue)[0]}
                icon={<TriangleAlert className='size-3.5' aria-hidden='true' />}
                className='text-nr-ink-amber hover:text-nr-ink-amber data-[popup-open]:text-nr-ink-amber'
              >
                <p className='font-medium'>{qualityText(issue)[0]}</p>
                <QualityText issue={issue} />
              </InfoTip>
            ) : null;
          }}
        />
      ) : (
        <p className='text-sm text-muted-foreground'>
          {$t('dataWebsite.noDataSelectedPeriod')}
        </p>
      )}
    </Card>
  );
}

function AudienceCard({ report }: { report: Report }) {
  const total = report.totals?.current?.sessions ?? 0;
  const visitors =
    report.tables?.newVsReturning?.filter(
      (r) =>
        r.dims.newVsReturning === 'new' ||
        r.dims.newVsReturning === 'returning',
    ) ?? [];
  const devices = (report.tables?.device ?? []).slice(0, 4);
  return (
    <Card className='gap-3 px-4'>
      <div className='flex items-center gap-1'>
        <h2 className='text-sm font-semibold'>
          {$t('dataWebsite.newReturningDevices')}
        </h2>
        <InfoTip label={$t('dataWebsite.howCounted')}>
          {$t('dataWebsite.newReturningShareNote')}
        </InfoTip>
      </div>
      {visitors.length ? (
        <Bars
          rows={visitors}
          total={total}
          name={(r) => visitorName(r.dims.newVsReturning)}
        />
      ) : null}
      {devices.length ? (
        <div className={cn(visitors.length && 'border-t border-border pt-2')}>
          <Bars
            rows={devices}
            total={total}
            name={(r) => deviceName(r.dims.deviceCategory)}
          />
        </div>
      ) : null}
      {!visitors.length && !devices.length ? (
        <p className='text-sm text-muted-foreground'>
          {$t('dataWebsite.noDataSelectedPeriod')}
        </p>
      ) : null}
    </Card>
  );
}

function BotGeoCard({ report, rest }: { report: Report; rest?: Report }) {
  const total = report.totals?.current?.sessions ?? 0;
  const rows = (rest?.tables?.country ?? []).slice(0, 7);
  return (
    <Card className='gap-3 px-4'>
      <div className='flex items-center gap-1'>
        <h2 className='text-sm font-semibold'>
          {$t('dataWebsite.countryRegion')}
        </h2>
      </div>
      {rows.length ? (
        <Bars
          rows={rows}
          total={total}
          name={(r) => regionName(r.dims.countryId, r.dims.country)}
        />
      ) : (
        <p className='text-sm text-muted-foreground'>
          {$t('dataWebsite.noDataSelectedPeriod')}
        </p>
      )}
    </Card>
  );
}
