// Site & product > Events (/events): first-class GA4 event & conversion analysis
// alongside Traffic. Separates business events into Conversions, Product Intent,
// Engagement, and Friction/Errors, shows human-readable names with plain-language
// descriptions, tracks the conversion funnel and daily trends, and lets users
// inspect any event's channel conversion efficiency, AI/source attribution,
// landing pages, triggering pages, and custom event parameters.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Activity,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Search,
  Settings2,
  TriangleAlert,
} from 'lucide-react';
import {
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { $t } from '#i18n';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { toast } from '#lib/toast';
import { cn } from '#lib/utils';
import { formatDate, formatPercent } from '#lib/format';
import { deriveSiteVersionGroups } from '../../../shared/event-taxonomy.js';
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../../shared/ga4-cache.js';
import { savedCopyNote } from '../../../shared/google-cache.js';
import { PageContainer, PageHeader } from '#components/reach/page';
import {
  EmptyState,
  ListSkeleton,
  LoadError,
  SavedReportNote,
} from '#components/reach/states';
import { InfoTip, NotesTip } from '#components/reach/info-tip';
import {
  DataScopeBar,
  DataScopeDivider,
  DataScopeGroup,
} from '#components/reach/data-scope-bar';
import { Segmented } from '#components/reach/segmented';
import { Tag } from '#components/reach/tag';
import { Delta } from '#components/reach/delta';
import {
  ChartArea as Area,
  ChartLegend,
  TrendChart,
} from '#components/reach/chart-legend';
import { Button } from '#components/ui/button';
import { Card } from '#components/ui/card';
import { Input } from '#components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { DetailDrawer } from '../detail-drawer';
import { useBusinessAccess } from '#hooks/use-business-access';
import { useProject } from '../reach-data';
import { useFreshData } from '../workspace-cache';
import { RangePicker } from '../range-picker';
import {
  defaultRanges,
  useRange,
  validRange,
  type Range,
} from '../range-state';
import {
  count,
  dayLabel,
  type IntegrityReport,
  type TrafficMode,
} from '../data-website/model';
import '../data-views.css';
import { EventAttributionPanel } from './attribution-panel';
import { EventConfigDialog, EventReadinessDialog } from './config-dialog';
import { SequentialFunnelPanel } from './sequential-funnel';
import {
  eventDisplay,
  funnelStepLabel,
  tierLabel,
  tierTone,
  type EventRow,
  type EventsReport,
  type ProjectEventConfig,
} from './model';

const RANGES = defaultRanges;

type EventFilterId =
  | 'business'
  | 'attention'
  | 'evaluation'
  | 'adoption'
  | 'conversion'
  | 'friction'
  | 'key'
  | 'automatic'
  | 'all';

type TrendSeriesId =
  | 'businessTotal'
  | 'attention'
  | 'evaluation'
  | 'adoption'
  | 'conversion'
  | 'friction';

function useEventsReport(
  projectId: string | number | undefined,
  propertyId: string | null | undefined,
  r: Range,
  trafficMode: TrafficMode,
  hosts: string[],
) {
  const filterSuffix =
    trafficMode !== 'all' || hosts.length
      ? `:${trafficMode}:${hosts.join(',')}`
      : '';
  return useFreshData<EventsReport>(
    projectId
      ? `data-view:website-events:${projectId}:${propertyId}:${JSON.stringify(r)}${filterSuffix}:v1`
      : null,
    () =>
      api.action<EventsReport>('nrDataViews', 'websiteEvents', {
        method: 'POST',
        body: {
          projectId,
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

function useHostsIntegrity(
  projectId: string | number | undefined,
  propertyId: string | null | undefined,
  r: Range,
) {
  return useFreshData<IntegrityReport>(
    projectId
      ? `data-view:website-integrity:${projectId}:${propertyId}:${JSON.stringify(r)}:v2`
      : null,
    () =>
      api.action<IntegrityReport>('nrDataViews', 'websiteIntegrity', {
        method: 'POST',
        body: { projectId, ...r, acceptSaved: true },
        unwrap: 'data',
      }),
    {
      staleTime: GA4_HISTORY_CACHE_MS,
      retryDelay: GA4_PARTIAL_CACHE_MS,
      expiresAt: ga4CacheExpiry,
    },
  );
}

export default function DataEvents() {
  const { project } = useProject();
  const navigate = useNavigate();
  const [range, setRange] = useRange();
  const r = RANGES.includes(range.range) ? range : { range: '28' };
  const valid = validRange(r);
  const [trafficMode, setTrafficMode] = useState<TrafficMode>('human');
  const [selectedHosts, setSelectedHosts] = useState<string[]>([]);
  const [filter, setFilter] = useState<EventFilterId>('business');
  const [search, setSearch] = useState('');
  const [trendKey, setTrendKey] = useState<TrendSeriesId>('businessTotal');
  const [midTab, setMidTab] = useState<'overview' | 'versions'>('overview');
  const [funnelMode, setFunnelMode] = useState<'coverage' | 'sequential'>('coverage');
  const [drawerEvent, setDrawerEvent] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const { can: canConfigure } = useBusinessAccess(
    'nrDataViews.saveWebsiteEventConfig',
    project?.id,
  );

  const {
    data: report,
    error,
    reload,
  } = useEventsReport(
    valid ? project?.id : undefined,
    project?.analyticsPropertyId,
    r,
    trafficMode,
    selectedHosts,
  );

  const ready = Boolean(report?.connected && report.cutoff && report.totals);
  const { data: integrity } = useHostsIntegrity(
    valid && ready ? project?.id : undefined,
    project?.analyticsPropertyId,
    r,
  );

  const prodHosts = (integrity?.hosts ?? []).filter((h) => !h.isNonProd);
  const activeProdHosts = prodHosts.filter(
    (h) => h.humanSessions >= 10 || h.totalSessions >= 25,
  );
  const quickHosts = activeProdHosts.length ? activeProdHosts : prodHosts;
  const versionGroups = useMemo(
    () => deriveSiteVersionGroups(quickHosts.map((h) => h.host)),
    [quickHosts],
  );
  const sameHostSet = (a: string[], b: string[]) =>
    a.length === b.length && a.every((h) => b.includes(h));
  const toggleHost = (host: string) =>
    setSelectedHosts((cur) =>
      cur.includes(host) ? cur.filter((h) => h !== host) : [...cur, host],
    );

  const events = useMemo(() => report?.events ?? [], [report?.events]);
  const config = report?.config;
  const tiers = report?.tiers ?? [];
  const funnel = report?.funnel ?? [];
  const daily = report?.daily ?? [];
  const siteVersions = report?.siteVersions ?? [];
  const readiness = report?.readiness;

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (filter === 'business' && e.isAutomatic) return false;
      if (
        (filter === 'attention' ||
          filter === 'evaluation' ||
          filter === 'adoption' ||
          filter === 'conversion' ||
          filter === 'friction') &&
        e.tier !== filter
      ) {
        return false;
      }
      if (filter === 'key' && !e.isKeyEvent) return false;
      if (filter === 'automatic' && !e.isAutomatic) return false;
      if (!q) return true;
      const d = eventDisplay(e.eventName, config);
      return (
        e.eventName.toLowerCase().includes(q) ||
        d.label.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
      );
    });
  }, [events, filter, search, config]);

  const activeDrawerEvent =
    drawerEvent && events.some((e) => e.eventName === drawerEvent)
      ? drawerEvent
      : null;
  const drawerList = useMemo(() => {
    const base = filteredEvents.length
      ? filteredEvents
      : events.filter((e) => e.events > 0);
    if (
      activeDrawerEvent &&
      !base.some((e) => e.eventName === activeDrawerEvent)
    ) {
      const found = events.find((e) => e.eventName === activeDrawerEvent);
      return found ? [found, ...base] : base;
    }
    return base;
  }, [filteredEvents, events, activeDrawerEvent]);
  const drawerIndex = activeDrawerEvent
    ? drawerList.findIndex((e) => e.eventName === activeDrawerEvent)
    : -1;
  const drawerDisp = activeDrawerEvent
    ? eventDisplay(activeDrawerEvent, config)
    : null;

  const handleSaveConfig = async (next: ProjectEventConfig) => {
    if (!project?.id) return;
    setSavingConfig(true);
    try {
      await api.action('nrDataViews', 'saveWebsiteEventConfig', {
        method: 'POST',
        body: { projectId: project.id, config: next },
      });
      toast.success(() => $t('dataEvents.saved'));
      reload();
    } catch {
      toast.error(() => $t('dataEvents.saveFailed'));
    } finally {
      setSavingConfig(false);
    }
  };

  const readinessWarnings =
    (readiness?.autoKeyEvents.length ?? 0) +
    (readiness?.missingRecommendedDimensions.length ? 1 : 0);

  const w = report?.window;
  const totalBusiness = report?.totals?.businessEvents ?? 0;

  const notes = ready
    ? [
        $t('dataEvents.noteHumanFiltered'),
        $t('dataEvents.noteTierClassification'),
        ...(report?.settledThrough && w && w.end > report.settledThrough
          ? [$t('dataWebsite.latestDaysPreliminary')]
          : []),
      ]
    : [];

  const trendOptions: Array<{
    id: TrendSeriesId;
    label: string;
    color: string;
  }> = [
    {
      id: 'businessTotal',
      label: $t('dataEvents.allBusinessEvents'),
      color: 'var(--chart-1)',
    },
    {
      id: 'attention',
      label: $t('dataEvents.tierAttention'),
      color: 'var(--chart-4)',
    },
    {
      id: 'evaluation',
      label: $t('dataEvents.tierEvaluation'),
      color: 'var(--chart-3)',
    },
    {
      id: 'adoption',
      label: $t('dataEvents.tierAdoption'),
      color: 'var(--chart-5)',
    },
    {
      id: 'conversion',
      label: $t('dataEvents.tierConversion'),
      color: 'var(--chart-2)',
    },
    {
      id: 'friction',
      label: $t('dataEvents.tierFriction'),
      color: 'var(--destructive)',
    },
  ];
  const activeTrend =
    trendOptions.find((t) => t.id === trendKey) ?? trendOptions[0];

  const filterOptions: Array<{ id: EventFilterId; label: string }> = [
    { id: 'business', label: $t('dataEvents.filterBusiness') },
    { id: 'attention', label: $t('dataEvents.tierAttention') },
    { id: 'evaluation', label: $t('dataEvents.tierEvaluation') },
    { id: 'adoption', label: $t('dataEvents.tierAdoption') },
    { id: 'conversion', label: $t('dataEvents.tierConversion') },
    { id: 'friction', label: $t('dataEvents.tierFriction') },
    { id: 'key', label: $t('dataWebsite.eventFilterKey') },
    { id: 'automatic', label: $t('dataEvents.tierAutomatic') },
    { id: 'all', label: $t('dataWebsite.eventFilterAll') },
  ];

  const handleSelectRow = (row: EventRow) => {
    setDrawerEvent(row.eventName);
  };

  return (
    <PageContainer className='nr-data-page'>
      <PageHeader
        info={ready ? <NotesTip notes={notes} /> : null}
        title={$t('dataEvents.title')}
        description={$t('dataEvents.description')}
        actions={
          ready ? (
            <div className='flex flex-wrap items-center gap-2'>
              {readiness ? (
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  onClick={() => setReadinessOpen(true)}
                  className='gap-1.5'
                >
                  {readinessWarnings > 0 ? (
                    <TriangleAlert className='size-3.5 text-amber-600' />
                  ) : (
                    <CheckCircle2 className='size-3.5 text-emerald-600' />
                  )}
                  <span>{$t('dataEvents.ga4SetupButton')}</span>
                </Button>
              ) : null}
              {canConfigure ? (
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  onClick={() => setConfigOpen(true)}
                  className='gap-1.5'
                >
                  <Settings2 className='size-3.5' />
                  <span>{$t('dataEvents.configureButton')}</span>
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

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
              </>
            ) : undefined
          }
        />
        <SavedReportNote {...savedCopyNote(report)} />
      </div>

      {error ? (
        <LoadError
          title={$t('dataWebsite.notLoadTrafficData')}
          onRetry={reload}
        />
      ) : !report ? (
        <ListSkeleton rows={6} />
      ) : !report.connected ? (
        <EmptyState
          icon={<Activity className='size-6' />}
          title={$t('dataEvents.connectTitle')}
          description={$t('dataEvents.connectDescription')}
          action={
            <Button type='button' onClick={() => void navigate('/connections')}>
              {$t('dataWebsite.connectGa4')}
            </Button>
          }
        />
      ) : !ready ? (
        <EmptyState
          icon={<Activity className='size-6' />}
          title={$t('dataHealth.waitingFirstSync')}
          description={$t('dataEvents.waitingSyncDesc')}
        />
      ) : (
        <div className='flex flex-col gap-5'>
          {/* Readiness quick alert if automatic events are marked as key events */}
          {readiness && readiness.autoKeyEvents.length > 0 ? (
            <div className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs'>
              <div className='flex items-center gap-2 text-amber-900 dark:text-amber-200'>
                <TriangleAlert className='size-4 shrink-0' />
                <span>
                  {$t('dataEvents.autoKeyBanner', {
                    0: readiness.autoKeyEvents.join(', '),
                  })}
                </span>
              </div>
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => setReadinessOpen(true)}
              >
                {$t('dataEvents.viewReadiness')}
              </Button>
            </div>
          ) : null}

          {/* Row 1: Five interactive progressive journey + friction KPI Cards */}
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5'>
            {tiers.map((t) => {
              const selected = filter === t.tier;
              const isFriction = t.tier === 'friction';
              const showDedup = t.sessions !== null;
              const headline = showDedup ? t.sessions! : t.events;
              const deltaVal = showDedup ? t.sessionsChange : t.change;
              const rateVal = showDedup ? t.sessionsRate : t.sessionRate;
              return (
                <button
                  key={t.tier}
                  type='button'
                  onClick={() => {
                    setFilter(selected ? 'business' : t.tier);
                    setTrendKey(selected ? 'businessTotal' : t.tier);
                  }}
                  className={cn(
                    'text-left rounded-xl border bg-card p-4 transition-colors hover:border-primary/50',
                    selected
                      ? 'border-primary ring-1 ring-primary/30'
                      : 'border-border',
                  )}
                >
                  <div className='flex items-center justify-between gap-2'>
                    <span className='text-xs font-medium text-muted-foreground'>
                      {tierLabel(t.tier)}
                    </span>
                    <Tag tone={tierTone(t.tier)}>
                      {$t('dataEvents.eventCountBadge', {
                        0: t.eventNames.length,
                      })}
                    </Tag>
                  </div>
                  <div className='mt-2 flex items-baseline gap-2'>
                    <span
                      className={cn(
                        'text-2xl font-semibold tabular-nums',
                        isFriction && headline > 0
                          ? 'text-destructive'
                          : 'text-foreground',
                      )}
                    >
                      {count(headline)}
                    </span>
                    {deltaVal !== null ? (
                      <Delta
                        value={deltaVal}
                        good={isFriction ? 'down' : 'up'}
                      />
                    ) : null}
                  </div>
                  <p className='mt-1 text-xs text-muted-foreground tabular-nums'>
                    {showDedup
                      ? $t('dataEvents.dedupSessionsSummary', {
                          0: formatPercent(rateVal),
                          1: count(t.events),
                        })
                      : $t('dataEvents.ofSessionsRate', {
                          0: formatPercent(rateVal),
                        })}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Row 2: Compact Middle Section (Funnel + Daily Trend, with V3 vs V2 switcher when both exist) */}
          {siteVersions.length >= 2 ? (
            <div className='flex items-center justify-between gap-2'>
              <Segmented
                label={$t('dataEvents.funnelTitle')}
                value={midTab}
                onChange={(id) => setMidTab(id as 'overview' | 'versions')}
                options={[
                  { id: 'overview', label: $t('dataEvents.funnelAndTrendTab') },
                  {
                    id: 'versions',
                    label: $t('dataEvents.versionCompareTitle'),
                  },
                ]}
              />
            </div>
          ) : null}

          {midTab === 'versions' && siteVersions.length >= 2 ? (
            <Card className='gap-3 px-4 py-4'>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <div className='flex items-center gap-1.5'>
                  <h2 className='text-sm font-semibold'>
                    {$t('dataEvents.versionCompareTitle')}
                  </h2>
                  <InfoTip label={$t('dataEvents.versionCompareTitle')}>
                    {$t('dataEvents.versionCompareTip')}
                  </InfoTip>
                </div>
              </div>
              <div className='overflow-x-auto'>
                <table className='w-full text-xs'>
                  <thead>
                    <tr className='border-b border-border text-muted-foreground'>
                      <th className='py-2 text-left font-medium'>
                        {$t('dataEvents.colVersion')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.funnelSessions')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.tierAttention')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.tierEvaluation')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.tierAdoption')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.tierConversion')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.conversionRate')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {siteVersions.map((v) => {
                      const active = sameHostSet(selectedHosts, v.hosts);
                      return (
                        <tr
                          key={v.id}
                          onClick={() =>
                            setSelectedHosts(active ? [] : [...v.hosts])
                          }
                          className={cn(
                            'cursor-pointer border-b border-border/60 transition-colors last:border-0 hover:bg-muted/40',
                            active ? 'bg-primary/5' : '',
                          )}
                        >
                          <td className='py-2.5 pr-3'>
                            <div className='flex flex-wrap items-center gap-1.5'>
                              <Tag tone={v.id === 'v3' ? 'blue' : 'slate'}>
                                {v.id === 'v3'
                                  ? $t('dataEvents.siteGroupV3')
                                  : $t('dataEvents.siteGroupV2')}
                              </Tag>
                              <span className='font-mono text-[11px] text-muted-foreground'>
                                {v.hosts.join(', ')}
                              </span>
                            </div>
                          </td>
                          <td className='py-2.5 text-right tabular-nums'>
                            {count(v.sessions)}
                          </td>
                          <td className='py-2.5 text-right tabular-nums text-muted-foreground'>
                            {count(v.attention)}
                          </td>
                          <td className='py-2.5 text-right tabular-nums text-muted-foreground'>
                            {count(v.evaluation)}
                          </td>
                          <td className='py-2.5 text-right tabular-nums text-muted-foreground'>
                            {count(v.adoption)}
                          </td>
                          <td className='py-2.5 text-right font-medium tabular-nums text-foreground'>
                            {count(v.conversion)}
                          </td>
                          <td className='py-2.5 text-right font-medium tabular-nums text-foreground'>
                            {formatPercent(v.conversionRate)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <div className='grid grid-cols-1 gap-4 lg:grid-cols-12'>
              <Card className='gap-3 px-4 py-4 lg:col-span-5'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div className='flex items-center gap-1.5'>
                    <h2 className='text-sm font-semibold'>
                      {$t('dataEvents.funnelTitle')}
                    </h2>
                    <InfoTip label={$t('dataEvents.funnelTitle')}>
                      {$t('dataEvents.funnelTip')}
                    </InfoTip>
                  </div>
                  <Segmented
                    label={$t('dataEvents.funnelTitle')}
                    value={funnelMode}
                    onChange={(v) =>
                      setFunnelMode(v as 'coverage' | 'sequential')
                    }
                    options={[
                      {
                        id: 'coverage',
                        label: $t('dataEvents.funnelModeCoverage'),
                      },
                      {
                        id: 'sequential',
                        label: $t('dataEvents.funnelModeSequential'),
                      },
                    ]}
                  />
                </div>
                {funnelMode === 'sequential' ? (
                  <SequentialFunnelPanel
                    projectId={project?.id}
                    propertyId={project?.analyticsPropertyId}
                    range={r}
                    hosts={selectedHosts}
                    tiers={tiers}
                    events={events}
                    config={config}
                    canConfigure={canConfigure}
                    onOpenConfig={() => setConfigOpen(true)}
                  />
                ) : (
                  <div className='flex flex-col gap-3'>
                    {funnel.map((step, idx) => {
                      const pctWidth = Math.max(
                        4,
                        Math.min(
                          100,
                          Math.round((step.rateFromStart ?? 0) * 100),
                        ),
                      );
                      return (
                        <div key={step.id} className='flex flex-col gap-1'>
                          <div className='flex items-baseline justify-between gap-2 text-xs'>
                            <span className='font-medium text-foreground'>
                              {idx + 1}. {funnelStepLabel(step)}
                            </span>
                            <span className='flex items-center gap-2 tabular-nums'>
                              <span className='font-semibold text-foreground'>
                                {count(step.count)}
                              </span>
                              {step.change !== null ? (
                                <Delta value={step.change} />
                              ) : null}
                            </span>
                          </div>
                          <div className='h-2 w-full overflow-hidden rounded-full bg-muted'>
                            <div
                              className='h-full rounded-full bg-primary/80 transition-all'
                              style={{ width: `${pctWidth}%` }}
                            />
                          </div>
                          <div className='flex items-center justify-between text-[11px] text-muted-foreground tabular-nums'>
                            <span>
                              {idx === 0
                                ? $t('dataEvents.funnelBase')
                                : $t('dataEvents.funnelFromPrev', {
                                    0: formatPercent(step.rateFromPrevious),
                                  })}
                            </span>
                            {idx > 0 ? (
                              <span>
                                {$t('dataEvents.funnelFromStart', {
                                  0: formatPercent(step.rateFromStart),
                                })}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className='gap-3 px-4 py-4 lg:col-span-7'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <h2 className='text-sm font-semibold'>
                    {$t('dataEvents.dailyTrendTitle')}
                  </h2>
                  <Segmented
                    label={$t('dataEvents.dailyTrendTitle')}
                    value={trendKey}
                    onChange={(id) => setTrendKey(id as TrendSeriesId)}
                    options={trendOptions.map((o) => ({
                      id: o.id,
                      label: o.label,
                    }))}
                  />
                </div>
                {daily.length >= 2 ? (
                  <div className='nr-chart-box'>
                    <ResponsiveContainer width='100%' height={220}>
                      <TrendChart as={ComposedChart} data={daily}>
                        <CartesianGrid
                          vertical={false}
                          stroke='var(--border)'
                          strokeDasharray='3 3'
                        />
                        <XAxis
                          dataKey='date'
                          tickFormatter={(v) => dayLabel(v)}
                          tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                          axisLine={false}
                          tickLine={false}
                          minTickGap={24}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                          axisLine={false}
                          tickLine={false}
                          width={44}
                        />
                        <Tooltip
                          labelFormatter={(v) =>
                            formatDate(typeof v === 'string' ? v : '')
                          }
                          formatter={(val: unknown) => [
                            count(Number(val) || 0),
                            activeTrend.label,
                          ]}
                        />
                        <ChartLegend order={[activeTrend.id]} />
                        <Area
                          type='monotone'
                          dataKey={activeTrend.id}
                          name={activeTrend.label}
                          stroke={activeTrend.color}
                          fill={activeTrend.color}
                          fillOpacity={0.16}
                          strokeWidth={2}
                          dot={false}
                        />
                      </TrendChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className='py-8 text-center text-xs text-muted-foreground'>
                    {$t('dataWebsite.noDataSelectedPeriod')}
                  </p>
                )}
              </Card>
            </div>
          )}

          {/* Row 3: Full Events Inventory Table (click any row to inspect attribution in right-side Drawer) */}
          <Card className='gap-3 px-4 py-4'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <div className='flex flex-wrap items-center gap-1.5'>
                {filterOptions.map((opt) => {
                  const active = filter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type='button'
                      aria-pressed={active}
                      onClick={() => setFilter(opt.id)}
                      className={cn(
                        'h-7 rounded-md border px-2.5 text-xs transition-colors',
                        active
                          ? 'border-primary bg-muted font-medium text-foreground'
                          : 'border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className='relative w-full sm:w-64'>
                <Search className='pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground' />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={$t('dataEvents.searchEvents')}
                  className='h-8 pl-8 text-xs'
                />
              </div>
            </div>

            <div className='overflow-x-auto'>
              <table className='w-full text-xs'>
                <thead>
                  <tr className='border-b border-border text-muted-foreground'>
                    <th className='py-2 text-left font-medium'>
                      {$t('dataEvents.colEvent')}
                    </th>
                    <th className='py-2 text-left font-medium'>
                      {$t('dataEvents.colTier')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.eventCount')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.colChange')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.activeUsers')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.eventsPerUser')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.sessionConversionRate')}
                    </th>
                    <th className='w-6 py-2' />
                  </tr>
                </thead>
                <tbody>
                  {filteredEvents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className='py-8 text-center text-muted-foreground'
                      >
                        {$t('dataEvents.noMatchingEvents')}
                      </td>
                    </tr>
                  ) : (
                    filteredEvents.map((row) => {
                      const disp = eventDisplay(row.eventName, config);
                      const isSelected = row.eventName === activeDrawerEvent;
                      const share =
                        !row.isAutomatic && totalBusiness > 0
                          ? row.events / totalBusiness
                          : null;
                      return (
                        <tr
                          key={row.eventName}
                          onClick={() => handleSelectRow(row)}
                          className={cn(
                            'group cursor-pointer border-b border-border/60 transition-colors last:border-0 hover:bg-muted/40',
                            isSelected ? 'bg-primary/5' : '',
                          )}
                        >
                          <td className='py-2.5 pr-3'>
                            <div className='flex flex-col gap-0.5'>
                              <div className='flex flex-wrap items-center gap-1.5'>
                                <span className='font-medium text-foreground'>
                                  {disp.label}
                                </span>
                                <code className='rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground'>
                                  {disp.raw}
                                </code>
                                {row.isKeyEvent ? (
                                  <Tag tone='green'>
                                    {$t('common.keyEvents')}
                                  </Tag>
                                ) : null}
                              </div>
                              {disp.description ? (
                                <span className='text-[11px] text-muted-foreground'>
                                  {disp.description}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className='py-2.5 pr-3 whitespace-nowrap'>
                            <Tag tone={tierTone(row.tier)}>
                              {tierLabel(row.tier)}
                            </Tag>
                          </td>
                          <td className='py-2.5 text-right tabular-nums'>
                            <div className='font-medium text-foreground'>
                              {count(row.events)}
                            </div>
                            {share !== null ? (
                              <div className='text-[11px] text-muted-foreground'>
                                {formatPercent(share)}
                              </div>
                            ) : null}
                          </td>
                          <td className='py-2.5 text-right tabular-nums'>
                            {row.change !== null ? (
                              <Delta
                                value={row.change}
                                good={row.tier === 'friction' ? 'down' : 'up'}
                              />
                            ) : (
                              <span className='text-muted-foreground'>—</span>
                            )}
                          </td>
                          <td className='py-2.5 text-right tabular-nums text-muted-foreground'>
                            {count(row.users)}
                          </td>
                          <td className='py-2.5 text-right tabular-nums text-muted-foreground'>
                            {row.eventsPerUser !== null
                              ? row.eventsPerUser.toFixed(2)
                              : '—'}
                          </td>
                          <td className='py-2.5 text-right tabular-nums text-muted-foreground'>
                            {formatPercent(row.sessionRate)}
                          </td>
                          <td className='py-2.5 pl-2 text-right text-muted-foreground/50 transition-colors group-hover:text-foreground'>
                            <ChevronRight className='ml-auto size-4' aria-hidden='true' />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <DetailDrawer
            wide
            open={Boolean(activeDrawerEvent)}
            onClose={() => setDrawerEvent(null)}
            title={drawerDisp?.label ?? ''}
            description={drawerDisp?.description || $t('dataEvents.attributionTitle')}
            actions={
              activeDrawerEvent ? (
                <div className='flex items-center gap-1'>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon'
                    className='size-8'
                    disabled={drawerIndex <= 0}
                    aria-label={$t('dataEvents.prevEvent')}
                    onClick={() => {
                      if (drawerIndex > 0) {
                        setDrawerEvent(drawerList[drawerIndex - 1].eventName);
                      }
                    }}
                  >
                    <ChevronLeft className='size-4' />
                  </Button>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon'
                    className='size-8'
                    disabled={
                      drawerIndex < 0 || drawerIndex >= drawerList.length - 1
                    }
                    aria-label={$t('dataEvents.nextEvent')}
                    onClick={() => {
                      if (
                        drawerIndex >= 0 &&
                        drawerIndex < drawerList.length - 1
                      ) {
                        setDrawerEvent(drawerList[drawerIndex + 1].eventName);
                      }
                    }}
                  >
                    <ChevronRight className='size-4' />
                  </Button>
                  <Select
                    value={activeDrawerEvent}
                    onValueChange={(val) => {
                      if (val) setDrawerEvent(val);
                    }}
                  >
                    <SelectTrigger
                      className='h-8 w-44 text-xs'
                      aria-label={$t('dataEvents.pickEvent')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {drawerList.slice(0, 60).map((ev) => {
                        const d = eventDisplay(ev.eventName, config);
                        return (
                          <SelectItem key={ev.eventName} value={ev.eventName}>
                            <span className='flex items-center gap-1.5'>
                              <span>{d.label}</span>
                              <span className='font-mono text-[11px] text-muted-foreground'>
                                ({ev.eventName})
                              </span>
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
              ) : null
            }
          >
            {activeDrawerEvent ? (
              <EventAttributionPanel
                mode='drawer'
                projectId={project?.id}
                propertyId={project?.analyticsPropertyId}
                eventName={activeDrawerEvent}
                events={events}
                config={config}
                range={r}
                trafficMode={trafficMode}
                hosts={selectedHosts}
                defaultDomain={project?.domains?.[0]}
                onSelectEvent={setDrawerEvent}
                onOpenReadiness={() => setReadinessOpen(true)}
              />
            ) : null}
          </DetailDrawer>

          {config ? (
            <EventConfigDialog
              open={configOpen}
              onOpenChange={setConfigOpen}
              events={events}
              config={config}
              saving={savingConfig}
              onSave={handleSaveConfig}
            />
          ) : null}

          {readiness ? (
            <EventReadinessDialog
              open={readinessOpen}
              onOpenChange={setReadinessOpen}
              readiness={readiness}
              propertyId={project?.analyticsPropertyId}
            />
          ) : null}
        </div>
      )}
    </PageContainer>
  );
}
