// Single-event attribution explorer for Site & product > Events:
// shows where a selected event comes from (channels with conversion efficiency,
// sources & AI assistants, landing pages, triggering pages, and GA4 custom
// event parameter breakdowns) plus a period-over-period daily trend.
import { useState } from 'react';
import { ArrowUpRight, Layers, Sparkles } from 'lucide-react';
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
import { Card } from '#components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import {
  ChartArea as Area,
  ChartLegend,
  ChartLine as Line,
  TrendChart,
} from '#components/reach/chart-legend';
import { Delta } from '#components/reach/delta';
import { Segmented } from '#components/reach/segmented';
import { InlineError, ListSkeleton } from '#components/reach/states';
import { Tag } from '#components/reach/tag';
import { formatDate, formatPercent } from '#lib/format';
import { safeLink } from '../analytics';
import type { Range } from '../range-state';
import { useFreshData } from '../workspace-cache';
import {
  aiName,
  channelName,
  count,
  dayLabel,
  special,
  type TrafficMode,
} from '../data-website/model';
import {
  eventDisplay,
  paramValueLabel,
  tierLabel,
  tierTone,
  type EventAttributionReport,
  type EventRow,
  type ProjectEventConfig,
} from './model';

type AttrTab = 'channels' | 'sources' | 'landing' | 'pages' | 'params';

export function EventAttributionPanel({
  projectId,
  propertyId,
  eventName,
  events,
  config,
  range,
  trafficMode,
  hosts,
  defaultDomain,
  onSelectEvent,
  onOpenReadiness,
  mode = 'card',
}: {
  projectId?: string | number;
  propertyId?: string | null;
  eventName: string;
  events: EventRow[];
  config?: ProjectEventConfig | null;
  range: Range;
  trafficMode: TrafficMode;
  hosts: string[];
  defaultDomain?: string;
  onSelectEvent: (name: string) => void;
  onOpenReadiness: () => void;
  mode?: 'card' | 'drawer';
}) {
  const [attrTab, setAttrTab] = useState<AttrTab>('channels');
  const [paramChoice, setParamChoice] = useState<{
    event: string;
    dim: string;
  }>({ event: '', dim: '' });
  const paramDimension = paramChoice.event === eventName ? paramChoice.dim : '';

  const filterKey = `${trafficMode}:${hosts.join(',')}:${paramDimension}`;
  const {
    data: attr,
    error,
    reload,
  } = useFreshData<EventAttributionReport>(
    projectId && eventName
      ? `data-view:event-attr:${projectId}:${propertyId}:${eventName}:${JSON.stringify(range)}:${filterKey}:v1`
      : null,
    () =>
      api.action<EventAttributionReport>(
        'nrDataViews',
        'websiteEventAttribution',
        {
          method: 'POST',
          body: {
            projectId,
            eventName,
            ...range,
            ...(trafficMode !== 'all' ? { trafficMode } : {}),
            ...(hosts.length ? { hosts } : {}),
            ...(paramDimension ? { paramDimension } : {}),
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

  const disp = eventDisplay(eventName, config);
  const current = attr?.totals?.current;
  const previous = attr?.totals?.previous;
  const delta =
    current && previous && previous.events > 0
      ? (current.events - previous.events) / previous.events
      : null;

  const dailyPoints = (attr?.daily ?? []).map((d, i) => ({
    date: d.date,
    events: d.events,
    previousEvents: attr?.previousDaily?.[i]?.events ?? null,
    previousDate: attr?.previousDaily?.[i]?.date ?? null,
  }));

  const selectableEvents = events.filter((e) => e.events > 0).slice(0, 60);
  const pageUrl = (host: string | undefined, path: string) => {
    if (path.startsWith('http')) return path;
    const h = host || (hosts.length === 1 ? hosts[0] : defaultDomain) || '';
    return h ? `https://${h}${path.startsWith('/') ? path : `/${path}`}` : '';
  };

  const availableParams = attr?.availableParams ?? [];
  const activeParam = attr?.activeParam ?? null;

  const body = (
    <>
      {mode === 'card' ? (
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div className='min-w-0 flex-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <Layers
                className='size-4 shrink-0 text-muted-foreground'
                aria-hidden='true'
              />
              <h2 className='text-sm font-semibold text-foreground'>
                {$t('dataEvents.attributionTitle')}
              </h2>
              {attr?.tier ? (
                <Tag tone={tierTone(attr.tier)}>{tierLabel(attr.tier)}</Tag>
              ) : null}
            </div>
            <div className='mt-1 flex flex-wrap items-baseline gap-2'>
              <span className='text-base font-semibold text-foreground'>
                {disp.label}
              </span>
              <code className='rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground'>
                {disp.raw}
              </code>
            </div>
            {disp.description ? (
              <p className='mt-1 text-xs text-muted-foreground'>
                {disp.description}
              </p>
            ) : null}
          </div>

          <div className='flex items-center gap-2'>
            <Select
              value={eventName}
              onValueChange={(val) => {
                if (val) onSelectEvent(val);
              }}
            >
              <SelectTrigger
                className='h-8 w-64 text-xs'
                aria-label={$t('dataEvents.pickEvent')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {selectableEvents.map((ev) => {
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
        </div>
      ) : (
        <div className='flex flex-wrap items-center gap-2'>
          {attr?.tier ? (
            <Tag tone={tierTone(attr.tier)}>{tierLabel(attr.tier)}</Tag>
          ) : null}
          <code className='rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground'>
            {disp.raw}
          </code>
        </div>
      )}

      {error ? (
        <InlineError
          action={
            <Button type='button' variant='outline' size='sm' onClick={reload}>
              {$t('common.retry')}
            </Button>
          }
        >
          {$t('dataWebsite.notLoadTrafficData')}
        </InlineError>
      ) : !attr ? (
        <ListSkeleton rows={4} />
      ) : (
        <>
          {/* Compact headline KPIs for the chosen event */}
          <div className='grid grid-cols-2 gap-2.5 sm:grid-cols-4'>
            <div className='rounded-lg border border-border bg-muted/25 px-3 py-2'>
              <p className='text-xs text-muted-foreground'>
                {$t('dataWebsite.eventCount')}
              </p>
              <div className='mt-0.5 flex items-baseline gap-2'>
                <span className='text-lg font-semibold tabular-nums'>
                  {count(current?.events ?? 0)}
                </span>
                {delta !== null ? <Delta value={delta} /> : null}
              </div>
            </div>
            <div className='rounded-lg border border-border bg-muted/25 px-3 py-2'>
              <p className='text-xs text-muted-foreground'>
                {$t('dataWebsite.activeUsers')}
              </p>
              <p className='mt-0.5 text-lg font-semibold tabular-nums'>
                {count(current?.users ?? 0)}
              </p>
            </div>
            <div className='rounded-lg border border-border bg-muted/25 px-3 py-2'>
              <p className='text-xs text-muted-foreground'>
                {$t('dataEvents.sessionConversionRate')}
              </p>
              <p className='mt-0.5 text-lg font-semibold tabular-nums'>
                {formatPercent(attr.totals?.sessionRate ?? null)}
              </p>
            </div>
            <div className='rounded-lg border border-border bg-muted/25 px-3 py-2'>
              <p className='text-xs text-muted-foreground'>
                {$t('dataEvents.eventsPerUser')}
              </p>
              <p className='mt-0.5 text-lg font-semibold tabular-nums'>
                {current?.users
                  ? (current.events / current.users).toFixed(2)
                  : '—'}
              </p>
            </div>
          </div>

          {/* Daily trend for the selected event */}
          {dailyPoints.length >= 2 ? (
            <div className='nr-chart-box'>
              <ResponsiveContainer width='100%' height={175}>
                <TrendChart as={ComposedChart} data={dailyPoints}>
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
                    formatter={(val: unknown, name: unknown) => [
                      count(Number(val) || 0),
                      name === $t('dataWebsite.previousPeriod')
                        ? $t('dataWebsite.previousPeriod')
                        : disp.label,
                    ]}
                  />
                  <ChartLegend
                    order={
                      dailyPoints.some((p) => p.previousEvents !== null)
                        ? ['events', 'previousEvents']
                        : ['events']
                    }
                  />
                  <Area
                    type='monotone'
                    dataKey='events'
                    name={disp.label}
                    stroke='var(--chart-1)'
                    fill='var(--chart-1)'
                    fillOpacity={0.14}
                    strokeWidth={2}
                    dot={false}
                  />
                  {dailyPoints.some((p) => p.previousEvents !== null) ? (
                    <Line
                      type='monotone'
                      dataKey='previousEvents'
                      name={$t('dataWebsite.previousPeriod')}
                      stroke='var(--muted-foreground)'
                      strokeDasharray='4 4'
                      strokeWidth={1.5}
                      dot={false}
                    />
                  ) : null}
                </TrendChart>
              </ResponsiveContainer>
            </div>
          ) : null}

          {/* Attribution breakdown tabs */}
          <div className='flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3'>
            <Segmented
              label={$t('dataEvents.attributionTitle')}
              value={attrTab}
              onChange={(v) => setAttrTab(v as AttrTab)}
              options={[
                { id: 'channels', label: $t('dataEvents.attrChannels') },
                { id: 'sources', label: $t('dataEvents.attrSources') },
                { id: 'landing', label: $t('dataEvents.attrLanding') },
                { id: 'pages', label: $t('dataEvents.attrPages') },
                { id: 'params', label: $t('dataEvents.attrParams') },
              ]}
            />
            {attrTab === 'params' && availableParams.length > 0 ? (
              <Select
                value={activeParam?.apiName ?? ''}
                onValueChange={(val) => {
                  if (val) setParamChoice({ event: eventName, dim: val });
                }}
              >
                <SelectTrigger className='h-8 w-52 text-xs'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableParams.map((dim) => (
                    <SelectItem key={dim.apiName} value={dim.apiName}>
                      {dim.uiName} ({dim.parameterName})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>

          {/* Tab content */}
          <div className='overflow-x-auto'>
            {attrTab === 'channels' ? (
              <table className='w-full text-xs'>
                <thead>
                  <tr className='border-b border-border text-muted-foreground'>
                    <th className='py-2 text-left font-medium'>
                      {$t('dataWebsite.channel')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.eventCount')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.share')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.channelSessions')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.conversionRate')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(attr.channels ?? []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className='py-6 text-center text-muted-foreground'
                      >
                        {$t('dataWebsite.noDataSelectedPeriod')}
                      </td>
                    </tr>
                  ) : (
                    (attr.channels ?? []).map((row) => (
                      <tr
                        key={row.channel}
                        className='border-b border-border/60 last:border-0'
                      >
                        <td className='py-2 pr-3 font-medium text-foreground'>
                          {channelName(row.channel)}
                        </td>
                        <td className='py-2 text-right tabular-nums'>
                          {count(row.events)}
                        </td>
                        <td className='py-2 text-right tabular-nums text-muted-foreground'>
                          {formatPercent(row.share)}
                        </td>
                        <td className='py-2 text-right tabular-nums text-muted-foreground'>
                          {count(row.channelSessions)}
                        </td>
                        <td className='py-2 text-right font-medium tabular-nums text-foreground'>
                          {formatPercent(row.conversionRate)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : null}

            {attrTab === 'sources' ? (
              <table className='w-full text-xs'>
                <thead>
                  <tr className='border-b border-border text-muted-foreground'>
                    <th className='py-2 text-left font-medium'>
                      {$t('dataWebsite.sourceMedium')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.eventCount')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.share')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.activeUsers')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(attr.sources ?? []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className='py-6 text-center text-muted-foreground'
                      >
                        {$t('dataWebsite.noDataSelectedPeriod')}
                      </td>
                    </tr>
                  ) : (
                    (attr.sources ?? []).map((row) => (
                      <tr
                        key={`${row.source}|${row.medium}`}
                        className='border-b border-border/60 last:border-0'
                      >
                        <td className='py-2 pr-3'>
                          <span className='inline-flex items-center gap-1.5'>
                            <span className='font-medium text-foreground'>
                              {special(row.source)}
                            </span>
                            <span className='text-muted-foreground'>
                              / {special(row.medium)}
                            </span>
                            {row.ai ? (
                              <Tag tone='violet'>{aiName(row.ai)}</Tag>
                            ) : null}
                          </span>
                        </td>
                        <td className='py-2 text-right tabular-nums'>
                          {count(row.events)}
                        </td>
                        <td className='py-2 text-right tabular-nums text-muted-foreground'>
                          {formatPercent(row.share)}
                        </td>
                        <td className='py-2 text-right tabular-nums text-muted-foreground'>
                          {count(row.users)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : null}

            {attrTab === 'landing' ? (
              <table className='w-full text-xs'>
                <thead>
                  <tr className='border-b border-border text-muted-foreground'>
                    <th className='py-2 text-left font-medium'>
                      {$t('dataWebsite.landingPages')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.eventCount')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.share')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.activeUsers')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(attr.landingPages ?? []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className='py-6 text-center text-muted-foreground'
                      >
                        {$t('dataWebsite.noDataSelectedPeriod')}
                      </td>
                    </tr>
                  ) : (
                    (attr.landingPages ?? []).map((row) => {
                      const href = safeLink(pageUrl(row.host, row.path));
                      return (
                        <tr
                          key={row.path}
                          className='border-b border-border/60 last:border-0'
                        >
                          <td className='py-2 pr-3 max-w-md truncate font-mono'>
                            {href ? (
                              <a
                                href={href}
                                target='_blank'
                                rel='noopener noreferrer'
                                className='inline-flex items-center gap-1 text-primary hover:underline'
                              >
                                <span className='truncate'>{row.path}</span>
                                <ArrowUpRight className='size-3 shrink-0' />
                              </a>
                            ) : (
                              row.path
                            )}
                          </td>
                          <td className='py-2 text-right tabular-nums'>
                            {count(row.events)}
                          </td>
                          <td className='py-2 text-right tabular-nums text-muted-foreground'>
                            {formatPercent(row.share)}
                          </td>
                          <td className='py-2 text-right tabular-nums text-muted-foreground'>
                            {count(row.users)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : null}

            {attrTab === 'pages' ? (
              <table className='w-full text-xs'>
                <thead>
                  <tr className='border-b border-border text-muted-foreground'>
                    <th className='py-2 text-left font-medium'>
                      {$t('dataWebsite.pagesReport')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.eventCount')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataEvents.share')}
                    </th>
                    <th className='py-2 text-right font-medium'>
                      {$t('dataWebsite.activeUsers')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(attr.pages ?? []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className='py-6 text-center text-muted-foreground'
                      >
                        {$t('dataWebsite.noDataSelectedPeriod')}
                      </td>
                    </tr>
                  ) : (
                    (attr.pages ?? []).map((row) => {
                      const href = safeLink(pageUrl(row.host, row.path));
                      return (
                        <tr
                          key={`${row.host ?? ''}|${row.path}`}
                          className='border-b border-border/60 last:border-0'
                        >
                          <td className='py-2 pr-3 max-w-md truncate font-mono'>
                            {href ? (
                              <a
                                href={href}
                                target='_blank'
                                rel='noopener noreferrer'
                                className='inline-flex items-center gap-1 text-primary hover:underline'
                              >
                                <span className='truncate'>
                                  {row.host
                                    ? `${row.host}${row.path}`
                                    : row.path}
                                </span>
                                <ArrowUpRight className='size-3 shrink-0' />
                              </a>
                            ) : row.host ? (
                              `${row.host}${row.path}`
                            ) : (
                              row.path
                            )}
                          </td>
                          <td className='py-2 text-right tabular-nums'>
                            {count(row.events)}
                          </td>
                          <td className='py-2 text-right tabular-nums text-muted-foreground'>
                            {formatPercent(row.share)}
                          </td>
                          <td className='py-2 text-right tabular-nums text-muted-foreground'>
                            {count(row.users)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : null}

            {attrTab === 'params' ? (
              activeParam ? (
                <table className='w-full text-xs'>
                  <thead>
                    <tr className='border-b border-border text-muted-foreground'>
                      <th className='py-2 text-left font-medium'>
                        {activeParam.uiName} ({activeParam.parameterName})
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataWebsite.eventCount')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataEvents.share')}
                      </th>
                      <th className='py-2 text-right font-medium'>
                        {$t('dataWebsite.activeUsers')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(attr.paramBreakdown ?? []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className='py-6 text-center text-muted-foreground'
                        >
                          {$t('dataWebsite.noDataSelectedPeriod')}
                        </td>
                      </tr>
                    ) : (
                      (attr.paramBreakdown ?? []).map((row) => {
                        const pv = paramValueLabel(
                          activeParam.parameterName,
                          row.value,
                        );
                        return (
                          <tr
                            key={row.value}
                            className='border-b border-border/60 last:border-0'
                          >
                            <td className='py-2 pr-3'>
                              <span className='font-medium text-foreground'>
                                {pv.label}
                              </span>
                              {pv.translated &&
                              pv.raw &&
                              pv.raw !== '(not set)' ? (
                                <code className='ml-1.5 rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground'>
                                  {pv.raw}
                                </code>
                              ) : null}
                            </td>
                            <td className='py-2 text-right tabular-nums'>
                              {count(row.events)}
                            </td>
                            <td className='py-2 text-right tabular-nums text-muted-foreground'>
                              {formatPercent(row.share)}
                            </td>
                            <td className='py-2 text-right tabular-nums text-muted-foreground'>
                              {count(row.users)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : (
                <div className='flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground'>
                  <div className='flex items-center gap-2'>
                    <Sparkles className='size-4 shrink-0 text-muted-foreground' />
                    <span>{$t('dataEvents.paramsNotConfiguredHint')}</span>
                  </div>
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={onOpenReadiness}
                  >
                    {$t('dataEvents.viewReadiness')}
                  </Button>
                </div>
              )
            ) : null}
          </div>
        </>
      )}
    </>
  );

  if (mode === 'drawer') {
    return (
      <div className='flex flex-col gap-4' data-event-attribution={eventName}>
        {body}
      </div>
    );
  }
  return (
    <Card className='gap-4 px-4 py-4' data-event-attribution={eventName}>
      {body}
    </Card>
  );
}
