// Traffic integrity and bot radar card for Traffic (client/pages/data-website/):
// shows real visitors vs. suspected automated traffic over time, per-hostname breakdown
// with one-click site filtering (separating e.g. V3 vs. V2 hosts), auto-detected bot
// clusters, and top pages targeted by scrapers.
import { ShieldAlert, Bot, Globe, Sparkles } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { $t } from '#i18n';
import { Card } from '#components/ui/card';
import { InfoTip } from '#components/reach/info-tip';
import { Tag } from '#components/reach/tag';
import { ChartLegend, TrendChart } from '#components/reach/chart-legend';
import { cn } from '#lib/utils';
import {
  count,
  show,
  type IntegrityCluster,
  type IntegrityReport,
} from './model';

const kindLabel = (kind: IntegrityCluster['kind']) => {
  switch (kind) {
    case 'headless_resolution':
      return $t('dataWebsite.integrityKindHeadless');
    case 'mobile_emulator':
      return $t('dataWebsite.integrityKindMobileEmu');
    case 'behavioral_cluster':
      return $t('dataWebsite.integrityKindBehavioral');
    case 'referral_spam':
      return $t('dataWebsite.integrityKindReferralSpam');
    default:
      return $t('dataWebsite.integrityKindBadBrowser');
  }
};

export function TrafficIntegrityCard({
  integrity,
  selectedHosts,
  onToggleHost,
  onClearHosts,
  mode = 'full',
}: {
  integrity: IntegrityReport;
  selectedHosts: string[];
  onToggleHost: (host: string) => void;
  onClearHosts: () => void;
  mode?: 'full' | 'compact';
}) {
  const summary = integrity.summary;
  if (!summary) return null;

  const daily = (integrity.daily ?? []).map((d) => ({
    ...d,
    botPct: Math.round(d.botShare * 1000) / 10,
  }));
  const hosts = integrity.hosts ?? [];
  const prodHosts = hosts.filter((h) => !h.isNonProd);
  const nonProdHosts = hosts.filter((h) => h.isNonProd);
  const clusters = integrity.clusters ?? [];
  const botPages = integrity.botLandingPages ?? [];

  const humanRate = summary.human.sessions
    ? (summary.human.engaged ?? 0) / summary.human.sessions
    : null;
  const botEngSec = summary.bot.sessions
    ? (summary.bot.duration ?? 0) / summary.bot.sessions
    : 0;

  return (
    <Card className='gap-4 px-4 py-4' data-traffic-integrity=''>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-1.5'>
          <ShieldAlert
            className='size-4 text-muted-foreground'
            aria-hidden='true'
          />
          <h2 className='text-sm font-semibold'>
            {$t('dataWebsite.integrityTitle')}
          </h2>
          <InfoTip label={$t('dataWebsite.integrityTitle')}>
            {$t('dataWebsite.integrityTip')}
          </InfoTip>
        </div>
        <div className='flex flex-wrap items-center gap-1.5'>
          {summary.botKeyEventShare >= 0.1 ? (
            <Tag tone='amber'>
              {$t('dataWebsite.integrityKeyEventPollution', {
                0: show(summary.botKeyEventShare, 'percent'),
              })}
            </Tag>
          ) : null}
          {summary.nonProd.sessions > 0 ? (
            <Tag tone='slate'>
              {$t('dataWebsite.integrityNonProd')}:{' '}
              {count(summary.nonProd.sessions)}
            </Tag>
          ) : null}
        </div>
      </div>

      {/* Compact human vs. bot summary strip */}
      <div className='grid grid-cols-1 gap-2.5 sm:grid-cols-3'>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.integrityHumans')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {count(summary.human.sessions)}
          </p>
          <p className='text-xs text-muted-foreground tabular-nums'>
            {show(1 - summary.botShare, 'percent')} ·{' '}
            {$t('dataWebsite.engagementRate')} {show(humanRate, 'percent')}
          </p>
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.integrityBots')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {count(summary.bot.sessions)}
          </p>
          <p className='text-xs text-muted-foreground tabular-nums'>
            {show(summary.botShare, 'percent')} ·{' '}
            {$t('dataWebsite.integrityAvgEng')} {botEngSec.toFixed(1)}s
          </p>
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.activeUsers')} ({$t('dataWebsite.integrityHumans')}
            )
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {count(summary.human.users)}
          </p>
          <p className='text-xs text-muted-foreground tabular-nums'>
            {$t('dataWebsite.integrityBots')}: {count(summary.bot.users)} (
            {show(summary.botUserShare, 'percent')})
          </p>
        </div>
      </div>

      {/* Daily Human vs Bot stacked bars + Bot share line */}
      {daily.length >= 2 ? (
        <div className='flex flex-col gap-2'>
          <h3 className='text-xs font-medium text-muted-foreground'>
            {$t('dataWebsite.integrityDailyTitle')}
          </h3>
          <div className='nr-chart-box'>
            <ResponsiveContainer width='100%' height={210}>
              <TrendChart
                as={ComposedChart}
                data={daily}
                margin={{ left: 0, right: 8, top: 6, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray='3 3' vertical={false} />
                <XAxis
                  dataKey='date'
                  tickFormatter={(d: string) => d.slice(5)}
                  minTickGap={24}
                  fontSize={11}
                />
                <YAxis
                  yAxisId='sessions'
                  fontSize={11}
                  width={48}
                  tickFormatter={(v) => count(Number(v))}
                />
                <YAxis
                  yAxisId='share'
                  orientation='right'
                  fontSize={11}
                  width={40}
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  formatter={(v, name) =>
                    name === $t('dataWebsite.integrityBotShare')
                      ? `${Number(v)}%`
                      : count(Number(v))
                  }
                />
                <ChartLegend
                  order={['humanSessions', 'botSessions', 'botPct']}
                />
                <Bar
                  yAxisId='sessions'
                  isAnimationActive={false}
                  dataKey='humanSessions'
                  stackId='s'
                  name={$t('dataWebsite.integrityHumans')}
                  fill='var(--chart-1)'
                  radius={[0, 0, 2, 2]}
                />
                <Bar
                  yAxisId='sessions'
                  isAnimationActive={false}
                  dataKey='botSessions'
                  stackId='s'
                  name={$t('dataWebsite.integrityBots')}
                  fill='var(--chart-5)'
                  fillOpacity={0.8}
                  radius={[2, 2, 0, 0]}
                />
                <Line
                  yAxisId='share'
                  isAnimationActive={false}
                  type='monotone'
                  dataKey='botPct'
                  name={$t('dataWebsite.integrityBotShare')}
                  stroke='var(--chart-3)'
                  strokeWidth={2}
                  dot={false}
                />
              </TrendChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}

      {/* Per-hostname split (shown in full bot-radar mode) */}
      {mode === 'full' && prodHosts.length > 0 ? (
        <div className='flex flex-col gap-2 border-t border-border pt-3'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex items-center gap-1.5'>
              <Globe
                className='size-3.5 text-muted-foreground'
                aria-hidden='true'
              />
              <h3 className='text-xs font-medium text-muted-foreground'>
                {$t('dataWebsite.integrityHostsTitle')}
              </h3>
            </div>
            <span className='text-xs text-muted-foreground'>
              {$t('dataWebsite.integrityHostsHint')}
            </span>
          </div>
          <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
            {prodHosts.slice(0, 9).map((h) => {
              const active = selectedHosts.includes(h.host.toLowerCase());
              const botPct = Math.round(h.botShare * 100);
              return (
                <button
                  key={h.host}
                  type='button'
                  aria-pressed={active}
                  onClick={() => onToggleHost(h.host.toLowerCase())}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted/40',
                    active
                      ? 'border-primary bg-primary/5 ring-1 ring-primary'
                      : 'border-border',
                  )}
                >
                  <div className='flex items-center justify-between gap-2'>
                    <span className='truncate font-mono text-xs font-medium'>
                      {h.host}
                    </span>
                    <span className='shrink-0 text-xs text-muted-foreground tabular-nums'>
                      {botPct}% bot
                    </span>
                  </div>
                  <div className='flex h-2 w-full overflow-hidden rounded-full bg-secondary'>
                    <div
                      style={{ width: `${100 - botPct}%` }}
                      className='h-full bg-[var(--chart-1)]'
                    />
                    <div
                      style={{ width: `${botPct}%` }}
                      className='h-full bg-[var(--chart-5)] opacity-80'
                    />
                  </div>
                  <div className='flex items-center justify-between text-[11px] text-muted-foreground tabular-nums'>
                    <span>
                      {$t('dataWebsite.integrityHumans')}:{' '}
                      {count(h.humanSessions)}
                    </span>
                    <span>
                      {$t('dataWebsite.engagementRate')}{' '}
                      {show(h.humanEngagementRate, 'percent')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          {nonProdHosts.length > 0 ? (
            <div className='flex flex-wrap items-center gap-1.5 pt-1 text-xs text-muted-foreground'>
              <span>{$t('dataWebsite.integrityNonProdTag')}:</span>
              {nonProdHosts.slice(0, 6).map((h) => (
                <Tag key={h.host} tone='slate'>
                  {h.host} ({count(h.totalSessions)})
                </Tag>
              ))}
              {selectedHosts.length > 0 ? (
                <button
                  type='button'
                  onClick={onClearHosts}
                  className='ml-auto text-xs text-primary underline-offset-4 hover:underline'
                >
                  {$t('dataWebsite.clearSites')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Auto-detected bot clusters & top pages targeted by bots */}
      {mode === 'full' ? (
      <div className='grid gap-4 border-t border-border pt-3 lg:grid-cols-2'>
        <div className='flex flex-col gap-2'>
          <div className='flex items-center gap-1.5'>
            <Bot
              className='size-3.5 text-muted-foreground'
              aria-hidden='true'
            />
            <h3 className='text-xs font-medium text-muted-foreground'>
              {$t('dataWebsite.integrityClustersTitle')}
            </h3>
          </div>
          {clusters.length ? (
            <div className='flex flex-col divide-y divide-border rounded-lg border border-border'>
              {clusters.slice(0, 8).map((c) => (
                <div
                  key={c.id}
                  className='flex items-center justify-between gap-2 px-3 py-2 text-xs'
                >
                  <div className='min-w-0'>
                    <div className='flex items-center gap-1.5'>
                      <span className='truncate font-medium'>{c.label}</span>
                      <Tag tone='slate'>{kindLabel(c.kind)}</Tag>
                    </div>
                    {c.detail ? (
                      <p className='truncate text-[11px] text-muted-foreground'>
                        {c.detail}
                      </p>
                    ) : null}
                  </div>
                  <div className='shrink-0 text-right tabular-nums'>
                    <div className='font-medium'>{count(c.sessions)}</div>
                    <div className='text-[11px] text-muted-foreground'>
                      {c.avgEngSec.toFixed(1)}s · {c.pvPerSession.toFixed(2)}{' '}
                      {$t('dataWebsite.integrityPvPerSess')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className='text-xs text-muted-foreground'>
              {$t('dataWebsite.integrityNoClusters')}
            </p>
          )}
        </div>

        <div className='flex flex-col gap-2'>
          <div className='flex items-center gap-1.5'>
            <Sparkles
              className='size-3.5 text-muted-foreground'
              aria-hidden='true'
            />
            <h3 className='text-xs font-medium text-muted-foreground'>
              {$t('dataWebsite.integrityTargetedPagesTitle')}
            </h3>
          </div>
          {botPages.length ? (
            <div className='flex flex-col divide-y divide-border rounded-lg border border-border'>
              {botPages.slice(0, 8).map((p) => (
                <div
                  key={`${p.host}:${p.path}`}
                  className='flex items-center justify-between gap-2 px-3 py-2 text-xs'
                >
                  <div className='min-w-0'>
                    <div className='truncate font-mono'>{p.path}</div>
                    <div className='truncate text-[11px] text-muted-foreground'>
                      {p.host}
                    </div>
                  </div>
                  <div className='shrink-0 text-right tabular-nums'>
                    <div className='font-medium'>{count(p.sessions)}</div>
                    <div className='text-[11px] text-muted-foreground'>
                      {p.avgEngSec.toFixed(1)}s
                      {p.keyEvents > 0
                        ? ` · ${count(p.keyEvents)} ${$t('common.keyEvents')}`
                        : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className='text-xs text-muted-foreground'>
              {$t('dataWebsite.integrityNoClusters')}
            </p>
          )}
        </div>
      </div>
      ) : null}
    </Card>
  );
}
