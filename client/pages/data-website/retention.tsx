// Retention (daily DAU/WAU/MAU stickiness + Cohort matrix) and 7x24 day-of-week x hour heatmap
// backed by a shared cached `websiteRetention` query.
import { useMemo, useState } from 'react';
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
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../../shared/ga4-cache.js';
import { Button } from '#components/ui/button';
import {
  ChartLegend,
  ChartLine as Line,
  TrendChart,
} from '#components/reach/chart-legend';
import { Segmented } from '#components/reach/segmented';
import { InlineError, ListSkeleton } from '#components/reach/states';
import { formatDate, formatPercent } from '#lib/format';
import type { Range } from '../range-state';
import { useFreshData } from '../workspace-cache';
import {
  count,
  type RetentionReport,
  type TrafficMode,
} from './model';

export function useWebsiteRetention(
  projectId: number | undefined,
  propertyId: string | undefined,
  range: Range,
  trafficMode: TrafficMode,
  hosts: string[],
  enabled = true,
) {
  const filterKey = `${trafficMode}:${hosts.join(',')}`;
  return useFreshData<RetentionReport>(
    enabled && projectId
      ? `data-view:website-retention:${projectId}:${propertyId}:${JSON.stringify(range)}:${filterKey}:v1`
      : null,
    () =>
      api.action<RetentionReport>('nrDataViews', 'websiteRetention', {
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
}

const DAY_KEYS = [
  'dataWebsite.weekdaySun',
  'dataWebsite.weekdayMon',
  'dataWebsite.weekdayTue',
  'dataWebsite.weekdayWed',
  'dataWebsite.weekdayThu',
  'dataWebsite.weekdayFri',
  'dataWebsite.weekdaySat',
] as const;

// Display Monday..Sunday (1,2,3,4,5,6,0)
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

type HeatMetric = 'sessions' | 'users' | 'views' | 'engaged';

export function TimeHeatmapPanel({
  projectId,
  propertyId,
  range,
  trafficMode,
  hosts,
}: {
  projectId?: number;
  propertyId?: string;
  range: Range;
  trafficMode: TrafficMode;
  hosts: string[];
}) {
  const [heatMetric, setHeatMetric] = useState<HeatMetric>('sessions');
  const { data, error, reload } = useWebsiteRetention(
    projectId,
    propertyId,
    range,
    trafficMode,
    hosts,
    true,
  );

  const { grid, maxVal, peak } = useMemo(() => {
    const map = new Map<string, number>();
    let max = 0;
    let best: { day: number; hour: number; val: number } | null = null;
    for (const c of data?.heatmap ?? []) {
      const val = c[heatMetric] ?? 0;
      map.set(`${c.dayOfWeek}:${c.hour}`, val);
      if (val > max) {
        max = val;
        best = { day: c.dayOfWeek, hour: c.hour, val };
      }
    }
    return { grid: map, maxVal: max || 1, peak: best };
  }, [data?.heatmap, heatMetric]);

  if (error) {
    return (
      <InlineError
        action={
          <Button type='button' variant='outline' size='sm' onClick={reload}>
            {$t('common.retry')}
          </Button>
        }
      >
        {$t('dataWebsite.notLoadTrafficData')}
      </InlineError>
    );
  }
  if (!data) return <ListSkeleton rows={4} />;
  if (!(data.heatmap?.length)) {
    return (
      <p className='py-8 text-center text-xs text-muted-foreground'>
        {$t('dataWebsite.noDataSelectedPeriod')}
      </p>
    );
  }

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Segmented
          label={$t('dataWebsite.heatmapTitle')}
          value={heatMetric}
          onChange={(v) => setHeatMetric(v as HeatMetric)}
          options={[
            { id: 'sessions', label: $t('dataWebsite.sessions') },
            { id: 'users', label: $t('dataWebsite.activeUsers') },
            { id: 'views', label: $t('common.viewCount') },
            { id: 'engaged', label: $t('dataWebsite.engagedSessions') },
          ]}
        />
        {peak ? (
          <span className='text-xs text-muted-foreground tabular-nums'>
            {$t('dataWebsite.heatmapPeak', {
              0: $t(DAY_KEYS[peak.day]),
              1: `${String(peak.hour).padStart(2, '0')}:00`,
              2: count(peak.val),
            })}
          </span>
        ) : null}
      </div>

      <div className='overflow-x-auto'>
        <div className='min-w-[600px]'>
          <div className='grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 text-[10px] text-muted-foreground'>
            <div />
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className='text-center tabular-nums'>
                {h % 2 === 0 ? String(h).padStart(2, '0') : ''}
              </div>
            ))}
          </div>
          <div className='mt-1 flex flex-col gap-1'>
            {DAY_ORDER.map((dayIdx) => (
              <div
                key={dayIdx}
                className='grid grid-cols-[44px_repeat(24,minmax(0,1fr))] items-center gap-1'
              >
                <span className='text-[11px] font-medium text-muted-foreground'>
                  {$t(DAY_KEYS[dayIdx])}
                </span>
                {Array.from({ length: 24 }, (_, h) => {
                  const val = grid.get(`${dayIdx}:${h}`) ?? 0;
                  const intensity = val > 0 ? Math.max(0.12, val / maxVal) : 0;
                  return (
                    <div
                      key={h}
                      className='h-6 rounded-sm border border-border/40 transition-transform hover:scale-105'
                      style={{
                        backgroundColor:
                          intensity > 0
                            ? `color-mix(in oklch, var(--chart-3) ${Math.round(intensity * 92)}%, transparent)`
                            : 'var(--muted)',
                      }}
                      title={`${$t(DAY_KEYS[dayIdx])} ${String(h).padStart(2, '0')}:00 — ${count(val)}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RetentionTabPanel({
  projectId,
  propertyId,
  range,
  trafficMode,
  hosts,
}: {
  projectId?: number;
  propertyId?: string;
  range: Range;
  trafficMode: TrafficMode;
  hosts: string[];
}) {
  const [cohortGrain, setCohortGrain] = useState<'weekly' | 'daily'>('weekly');
  const { data, error, reload } = useWebsiteRetention(
    projectId,
    propertyId,
    range,
    trafficMode,
    hosts,
    true,
  );

  if (error) {
    return (
      <div className='px-4 py-6'>
        <InlineError
          action={
            <Button type='button' variant='outline' size='sm' onClick={reload}>
              {$t('common.retry')}
            </Button>
          }
        >
          {$t('dataWebsite.notLoadTrafficData')}
        </InlineError>
      </div>
    );
  }
  if (!data) {
    return (
      <div className='px-4 py-6'>
        <ListSkeleton rows={6} />
      </div>
    );
  }

  const stick = data.stickiness ?? [];
  const avgDauMau = stick.length
    ? stick.reduce((s, d) => s + d.dauPerMau, 0) / stick.length
    : null;
  const avgWauMau = stick.length
    ? stick.reduce((s, d) => s + d.wauPerMau, 0) / stick.length
    : null;
  const latest = stick.at(-1);

  const cohorts =
    cohortGrain === 'weekly'
      ? (data.weeklyCohort ?? [])
      : (data.dailyCohort ?? []);
  const maxOffset = cohortGrain === 'weekly' ? 5 : 7;
  const offsetPrefix = cohortGrain === 'weekly' ? 'W' : 'D';

  return (
    <div className='flex flex-col gap-5 p-4'>
      {/* Stickiness KPIs */}
      <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
        <div className='rounded-lg border border-border bg-muted/25 px-3.5 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.retentionDauMau')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {formatPercent(avgDauMau)}
          </p>
          {latest ? (
            <p className='text-[11px] text-muted-foreground tabular-nums'>
              DAU {count(latest.dau)} / MAU {count(latest.mau)}
            </p>
          ) : null}
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3.5 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.retentionWauMau')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {formatPercent(avgWauMau)}
          </p>
          {latest ? (
            <p className='text-[11px] text-muted-foreground tabular-nums'>
              WAU {count(latest.wau)} / MAU {count(latest.mau)}
            </p>
          ) : null}
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3.5 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.retentionLatestActive')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {latest ? count(latest.dau) : '—'}
          </p>
          {latest ? (
            <p className='text-[11px] text-muted-foreground tabular-nums'>
              7d {count(latest.wau)} · 28d {count(latest.mau)}
            </p>
          ) : null}
        </div>
      </div>

      {/* Stickiness trend chart */}
      {stick.length >= 2 ? (
        <div className='flex flex-col gap-2'>
          <h3 className='text-xs font-semibold text-foreground'>
            {$t('dataWebsite.retentionStickinessTrend')}
          </h3>
          <div className='nr-chart-box'>
            <ResponsiveContainer width='100%' height={200}>
              <TrendChart
                as={ComposedChart}
                data={stick}
                margin={{ left: 0, right: 12, top: 6, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray='3 3' vertical={false} />
                <XAxis
                  dataKey='date'
                  tickFormatter={(d: string) => d.slice(5)}
                  minTickGap={24}
                  fontSize={11}
                />
                <YAxis
                  fontSize={11}
                  width={44}
                  tickFormatter={(v) => `${Math.round(Number(v) * 100)}%`}
                />
                <Tooltip
                  labelFormatter={(v) =>
                    formatDate(typeof v === 'string' ? v : '')
                  }
                  formatter={(v, name) => [
                    formatPercent(Number(v)),
                    String(name),
                  ]}
                />
                <ChartLegend order={['dauPerMau', 'wauPerMau']} />
                <Line
                  isAnimationActive={false}
                  type='monotone'
                  dataKey='dauPerMau'
                  name='DAU / MAU'
                  stroke='var(--chart-1)'
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  isAnimationActive={false}
                  type='monotone'
                  dataKey='wauPerMau'
                  name='WAU / MAU'
                  stroke='var(--chart-3)'
                  strokeWidth={2}
                  dot={false}
                />
              </TrendChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}

      {/* Cohort Retention Matrix */}
      <div className='flex flex-col gap-2.5 border-t border-border pt-4'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h3 className='text-xs font-semibold text-foreground'>
            {$t('dataWebsite.retentionCohortTitle')}
          </h3>
          <Segmented
            label={$t('dataWebsite.retentionCohortTitle')}
            value={cohortGrain}
            onChange={(v) => setCohortGrain(v as 'weekly' | 'daily')}
            options={[
              { id: 'weekly', label: $t('dataWebsite.retentionWeekly') },
              { id: 'daily', label: $t('dataWebsite.retentionDaily') },
            ]}
          />
        </div>

        {cohorts.length === 0 ? (
          <p className='py-6 text-center text-xs text-muted-foreground'>
            {$t('dataWebsite.noDataSelectedPeriod')}
          </p>
        ) : (
          <div className='overflow-x-auto'>
            <table className='w-full text-xs'>
              <thead>
                <tr className='border-b border-border text-muted-foreground'>
                  <th className='py-2 pr-3 text-left font-medium'>
                    {$t('dataWebsite.retentionCohort')}
                  </th>
                  <th className='py-2 px-2 text-right font-medium'>
                    {$t('dataWebsite.retentionUsers')}
                  </th>
                  {Array.from({ length: maxOffset + 1 }, (_, i) => (
                    <th key={i} className='py-2 px-2 text-center font-medium'>
                      {offsetPrefix}
                      {i}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohorts.map((row) => (
                  <tr
                    key={row.cohort}
                    className='border-b border-border/60 last:border-0'
                  >
                    <td className='py-2 pr-3 font-mono text-[11px] whitespace-nowrap text-foreground'>
                      {row.cohort}
                    </td>
                    <td className='py-2 px-2 text-right font-medium tabular-nums'>
                      {count(row.total)}
                    </td>
                    {Array.from({ length: maxOffset + 1 }, (_, i) => {
                      const active = row.offsets[i];
                      const rate =
                        active != null && row.total > 0
                          ? active / row.total
                          : null;
                      const bgPct =
                        rate != null
                          ? Math.min(85, Math.max(8, Math.round(rate * 100)))
                          : 0;
                      return (
                        <td
                          key={i}
                          className='p-1 text-center tabular-nums'
                          title={
                            active != null
                              ? `${count(active)} / ${count(row.total)}`
                              : undefined
                          }
                        >
                          {rate != null ? (
                            <div
                              className='rounded px-1.5 py-1 text-[11px] font-medium'
                              style={{
                                backgroundColor: `color-mix(in oklch, var(--chart-1) ${bgPct}%, transparent)`,
                              }}
                            >
                              {formatPercent(rate)}
                            </div>
                          ) : (
                            <span className='text-muted-foreground/40'>—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
