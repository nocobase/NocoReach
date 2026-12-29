// Strict sequential funnel backed by GA4 Data API v1alpha:runFunnelReport.
// Shows step-by-step completion, drop-offs, optional dimension breakdown, and top next actions.
import { useMemo, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { $t } from '#i18n';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../../shared/ga4-cache.js';
import { Button } from '#components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { InlineError, ListSkeleton } from '#components/reach/states';
import { Tag } from '#components/reach/tag';
import { formatPercent } from '#lib/format';
import type { Range } from '../range-state';
import { useFreshData } from '../workspace-cache';
import {
  channelName,
  count,
  deviceName,
} from '../data-website/model';
import {
  eventDisplay,
  tierLabel,
  type EventFunnelReport,
  type EventRow,
  type EventTierSummary,
  type ProjectEventConfig,
} from './model';

type BreakdownOpt = 'none' | 'deviceCategory' | 'sessionDefaultChannelGroup' | 'country';

export function SequentialFunnelPanel({
  projectId,
  propertyId,
  range,
  hosts,
  tiers,
  events,
  config,
  canConfigure,
  onOpenConfig,
}: {
  projectId?: number;
  propertyId?: string | null;
  range: Range;
  hosts: string[];
  tiers: EventTierSummary[];
  events: EventRow[];
  config?: ProjectEventConfig | null;
  canConfigure?: boolean;
  onOpenConfig?: () => void;
}) {
  const [breakdown, setBreakdown] = useState<BreakdownOpt>('none');
  const [openFunnel, setOpenFunnel] = useState(false);

  const steps = useMemo(() => {
    const out: { name: string; events: string[] }[] = [];
    // Step 1: visit
    out.push({
      name: $t('dataEvents.funnelSessions'),
      events: ['page_view'],
    });
    const tierOrder = ['attention', 'evaluation', 'adoption', 'conversion'] as const;
    for (const tid of tierOrder) {
      const t = tiers.find((x) => x.tier === tid);
      const activeNames = (t?.eventNames ?? []).filter((name) =>
        events.some((e) => e.eventName === name && e.events > 0),
      );
      if (activeNames.length) {
        out.push({ name: tierLabel(tid), events: activeNames.slice(0, 12) });
      }
    }
    return out;
  }, [tiers, events]);

  const keySig = JSON.stringify({
    steps,
    breakdown,
    openFunnel,
    hosts,
  });

  const { data, error, reload } = useFreshData<EventFunnelReport>(
    projectId && steps.length >= 2
      ? `data-view:event-funnel:${projectId}:${propertyId}:${JSON.stringify(range)}:${keySig}:v1`
      : null,
    () =>
      api.action<EventFunnelReport>('nrDataViews', 'websiteEventFunnel', {
        method: 'POST',
        body: {
          projectId,
          ...range,
          steps,
          ...(breakdown !== 'none' ? { breakdown } : {}),
          openFunnel,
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

  const fmtBreakdownVal = (v: string) => {
    if (breakdown === 'deviceCategory') return deviceName(v);
    if (breakdown === 'sessionDefaultChannelGroup') return channelName(v);
    return v;
  };

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex flex-wrap items-center gap-1.5'>
          <Select
            value={breakdown}
            onValueChange={(v) => {
              if (v) setBreakdown(v as BreakdownOpt);
            }}
          >
            <SelectTrigger className='h-7 w-36 text-xs'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='none'>
                {$t('dataEvents.funnelNoBreakdown')}
              </SelectItem>
              <SelectItem value='deviceCategory'>
                {$t('dataWebsite.device')}
              </SelectItem>
              <SelectItem value='sessionDefaultChannelGroup'>
                {$t('dataWebsite.channel')}
              </SelectItem>
              <SelectItem value='country'>
                {$t('dataWebsite.countryRegion')}
              </SelectItem>
            </SelectContent>
          </Select>
          <button
            type='button'
            aria-pressed={openFunnel}
            onClick={() => setOpenFunnel((v) => !v)}
            className={`h-7 rounded-md border px-2 text-[11px] transition-colors ${
              openFunnel
                ? 'border-primary bg-muted font-medium text-foreground'
                : 'border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            {openFunnel
              ? $t('dataEvents.funnelOpen')
              : $t('dataEvents.funnelClosed')}
          </button>
        </div>
        {canConfigure && onOpenConfig ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='h-7 gap-1 px-2 text-[11px]'
            onClick={onOpenConfig}
          >
            <Settings2 className='size-3' />
            <span>{$t('dataEvents.editFunnelSteps')}</span>
          </Button>
        ) : null}
      </div>

      {steps.length < 2 ? (
        <p className='py-6 text-center text-xs text-muted-foreground'>
          {$t('dataEvents.funnelNeedMoreSteps')}
        </p>
      ) : error ? (
        <InlineError
          action={
            <Button type='button' variant='outline' size='sm' onClick={reload}>
              {$t('common.retry')}
            </Button>
          }
        >
          {$t('dataWebsite.notLoadTrafficData')}
        </InlineError>
      ) : !data ? (
        <ListSkeleton rows={4} />
      ) : (data.steps ?? []).length === 0 ? (
        <p className='py-6 text-center text-xs text-muted-foreground'>
          {$t('dataWebsite.noDataSelectedPeriod')}
        </p>
      ) : (
        <div className='flex flex-col gap-3'>
          {(data.steps ?? []).map((step, idx, allSteps) => {
            const widthPct = Math.max(
              4,
              Math.min(100, Math.round((step.rateFromStart ?? 0) * 100)),
            );
            const isLast = idx === allSteps.length - 1;
            const breakdownEntries = Object.entries(step.breakdown ?? {})
              .sort((a, b) => b[1].users - a[1].users)
              .slice(0, 4);
            const nextList = (step.nextActions ?? [])
              .filter((a) => a.action !== '(no next action)')
              .slice(0, 3);
            return (
              <div
                key={`${idx}:${step.name}`}
                className='flex flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/15 p-2.5'
              >
                <div className='flex items-baseline justify-between gap-2 text-xs'>
                  <span className='font-medium text-foreground'>
                    {step.name}
                  </span>
                  <span className='font-semibold tabular-nums'>
                    {count(step.users)}{' '}
                    <span className='font-normal text-muted-foreground'>
                      ({formatPercent(step.rateFromStart)})
                    </span>
                  </span>
                </div>
                <div className='h-2 w-full overflow-hidden rounded-full bg-muted'>
                  <div
                    className='h-full rounded-full bg-[var(--chart-2)]/85 transition-all'
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                {!isLast ? (
                  <div className='flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums'>
                    <span>
                      {$t('dataEvents.funnelStepNextRate', {
                        0: formatPercent(step.completionRate),
                      })}
                    </span>
                    <span>
                      {$t('dataEvents.funnelStepDropOff', {
                        0: count(step.abandonments),
                        1: formatPercent(step.abandonmentRate),
                      })}
                    </span>
                  </div>
                ) : null}
                {breakdownEntries.length > 0 ? (
                  <div className='flex flex-wrap gap-1.5 pt-0.5'>
                    {breakdownEntries.map(([k, v]) => (
                      <Tag key={k} tone='slate'>
                        {fmtBreakdownVal(k)}: {count(v.users)}
                      </Tag>
                    ))}
                  </div>
                ) : null}
                {nextList.length > 0 ? (
                  <div className='flex flex-wrap items-center gap-1 pt-0.5 text-[11px] text-muted-foreground'>
                    <span>{$t('dataEvents.funnelNextActions')}:</span>
                    {nextList.map((na) => (
                      <code
                        key={na.action}
                        className='rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-foreground'
                        title={eventDisplay(na.action, config).label}
                      >
                        {eventDisplay(na.action, config).label} ({count(na.users)})
                      </code>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
