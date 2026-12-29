// Google Ads spend/clicks/keywords & Revenue/ROAS tab panel for Traffic (/website).
import { useState } from 'react';
import { $t } from '#i18n';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import {
  GA4_HISTORY_CACHE_MS,
  GA4_PARTIAL_CACHE_MS,
  ga4CacheExpiry,
} from '../../../shared/ga4-cache.js';
import { Button } from '#components/ui/button';
import { Segmented } from '#components/reach/segmented';
import { InlineError, ListSkeleton } from '#components/reach/states';
import { formatPercent } from '#lib/format';
import type { Range } from '../range-state';
import { useFreshData } from '../workspace-cache';
import {
  channelName,
  count,
  type AdsRevenueReport,
  type TrafficMode,
} from './model';

type AdsSubView = 'campaigns' | 'adGroups' | 'keywords' | 'revenue';

function fmtMoney(v: number | null | undefined, currency: string) {
  if (v == null || !Number.isFinite(v)) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: v >= 100 ? 0 : 2,
    }).format(v);
  } catch {
    return `${currency || 'USD'} ${v.toFixed(2)}`;
  }
}

export function AdsRevenuePanel({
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
  const [subView, setSubView] = useState<AdsSubView>('campaigns');
  const filterKey = `${trafficMode}:${hosts.join(',')}`;
  const { data, error, reload } = useFreshData<AdsRevenueReport>(
    projectId
      ? `data-view:website-ads-revenue:${projectId}:${propertyId}:${JSON.stringify(range)}:${filterKey}:v1`
      : null,
    () =>
      api.action<AdsRevenueReport>('nrDataViews', 'websiteAdsRevenue', {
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

  const s = data.summary;
  const cur = data.currencyCode || 'USD';
  const adRows =
    subView === 'campaigns'
      ? (data.campaigns ?? [])
      : subView === 'adGroups'
        ? (data.adGroups ?? [])
        : (data.keywords ?? []);
  const hasAnySpend = (s?.cost ?? 0) > 0 || (s?.clicks ?? 0) > 0;
  const hasAnyRevenue = (s?.revenue ?? 0) > 0 || (s?.transactions ?? 0) > 0;

  return (
    <div className='flex flex-col gap-4 p-4'>
      {/* Compact 4 KPI summary */}
      <div className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.adsCost')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {fmtMoney(s?.cost ?? 0, cur)}
          </p>
          <p className='text-[11px] text-muted-foreground tabular-nums'>
            {$t('dataWebsite.adsImpressions')}: {count(s?.impressions ?? 0)}
          </p>
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.adsClicksCpc')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {count(s?.clicks ?? 0)}
          </p>
          <p className='text-[11px] text-muted-foreground tabular-nums'>
            CPC {fmtMoney(s?.cpc, cur)} · CTR {formatPercent(s?.ctr)}
          </p>
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.adsRevenue')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {fmtMoney(s?.revenue ?? 0, cur)}
          </p>
          <p className='text-[11px] text-muted-foreground tabular-nums'>
            {$t('dataWebsite.adsTransactions')}: {count(s?.transactions ?? 0)}
          </p>
        </div>
        <div className='rounded-lg border border-border bg-muted/25 px-3 py-2.5'>
          <p className='text-xs text-muted-foreground'>
            {$t('dataWebsite.adsRoas')}
          </p>
          <p className='mt-0.5 text-lg font-semibold tabular-nums'>
            {s?.roas != null ? `${s.roas.toFixed(2)}x` : '—'}
          </p>
          <p className='text-[11px] text-muted-foreground tabular-nums'>
            {$t('common.keyEvents')}: {count(s?.keyEvents ?? 0)}
          </p>
        </div>
      </div>

      {!hasAnySpend && !hasAnyRevenue ? (
        <p className='rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground'>
          {$t('dataWebsite.adsEmptyNotice')}
        </p>
      ) : null}

      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Segmented
          label={$t('dataWebsite.adsAndRevenue')}
          value={subView}
          onChange={(v) => setSubView(v as AdsSubView)}
          options={[
            { id: 'campaigns', label: $t('dataWebsite.adsCampaigns') },
            { id: 'adGroups', label: $t('dataWebsite.adsAdGroups') },
            { id: 'keywords', label: $t('dataWebsite.adsKeywords') },
            { id: 'revenue', label: $t('dataWebsite.adsChannelRevenue') },
          ]}
        />
      </div>

      {subView === 'revenue' ? (
        <div className='overflow-x-auto'>
          <table className='w-full text-xs'>
            <thead>
              <tr className='border-b border-border text-muted-foreground'>
                <th className='py-2 text-left font-medium'>
                  {$t('dataWebsite.channel')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.sessions')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('common.keyEvents')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.adsTransactions')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.adsRevenue')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(data.revenueByChannel ?? []).length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className='py-6 text-center text-muted-foreground'
                  >
                    {$t('dataWebsite.noDataSelectedPeriod')}
                  </td>
                </tr>
              ) : (
                (data.revenueByChannel ?? []).map((row) => (
                  <tr
                    key={row.channel}
                    className='border-b border-border/60 last:border-0'
                  >
                    <td className='py-2 pr-3 font-medium text-foreground'>
                      {channelName(row.channel)}
                    </td>
                    <td className='py-2 text-right tabular-nums'>
                      {count(row.sessions)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {count(row.keyEvents)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {count(row.transactions)}
                    </td>
                    <td className='py-2 text-right font-medium tabular-nums'>
                      {fmtMoney(row.revenue, cur)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className='overflow-x-auto'>
          <table className='w-full text-xs'>
            <thead>
              <tr className='border-b border-border text-muted-foreground'>
                <th className='py-2 text-left font-medium'>
                  {subView === 'campaigns'
                    ? $t('dataWebsite.adsCampaigns')
                    : subView === 'adGroups'
                      ? $t('dataWebsite.adsAdGroups')
                      : $t('dataWebsite.adsKeywords')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.adsCost')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.adsImpressions')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.adsClicks')}
                </th>
                <th className='py-2 text-right font-medium'>CPC</th>
                <th className='py-2 text-right font-medium'>CTR</th>
                <th className='py-2 text-right font-medium'>
                  {$t('common.keyEvents')}
                </th>
                <th className='py-2 text-right font-medium'>
                  {$t('dataWebsite.adsRevenue')}
                </th>
              </tr>
            </thead>
            <tbody>
              {adRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className='py-6 text-center text-muted-foreground'
                  >
                    {$t('dataWebsite.adsNoRows')}
                  </td>
                </tr>
              ) : (
                adRows.map((row) => (
                  <tr
                    key={row.key}
                    className='border-b border-border/60 last:border-0'
                  >
                    <td className='py-2 pr-3 font-medium text-foreground'>
                      {row.key}
                    </td>
                    <td className='py-2 text-right tabular-nums'>
                      {fmtMoney(row.cost, cur)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {count(row.impressions)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {count(row.clicks)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {fmtMoney(row.cpc, cur)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {formatPercent(row.ctr)}
                    </td>
                    <td className='py-2 text-right tabular-nums text-muted-foreground'>
                      {count(row.keyEvents)}
                    </td>
                    <td className='py-2 text-right font-medium tabular-nums'>
                      {fmtMoney(row.revenue, cur)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
