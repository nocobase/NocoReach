// Interactive 3-column page navigation flow explorer (Upstream -> Selected Page -> Downstream)
// built from GA4 (pageReferrer -> pagePath) transitions.
import { useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, Globe, RotateCcw } from 'lucide-react';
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
import { safeLink } from '../analytics';
import type { Range } from '../range-state';
import { useFreshData } from '../workspace-cache';
import {
  count,
  type PageFlowReport,
  type TrafficMode,
} from './model';

function normalizePath(p: string) {
  const clean = String(p || '/').split(/[?#]/)[0].replace(/\/+$/, '');
  return clean || '/';
}

function parseReferrer(
  raw: string,
  internalHosts: string[],
): { kind: 'direct' | 'internal' | 'external'; label: string; href?: string } {
  if (!raw) return { kind: 'direct', label: $t('dataWebsite.flowDirectEntry') };
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const isInternal = internalHosts.some(
      (d) => host === d || host.endsWith(`.${d}`),
    );
    if (isInternal) {
      return { kind: 'internal', label: normalizePath(u.pathname) };
    }
    const shortPath =
      u.pathname && u.pathname !== '/'
        ? `${host}${u.pathname.slice(0, 48)}${u.pathname.length > 48 ? '…' : ''}`
        : host;
    return { kind: 'external', label: shortPath, href: raw };
  } catch {
    return { kind: 'external', label: raw };
  }
}

export function PageFlowExplorer({
  projectId,
  propertyId,
  range,
  trafficMode,
  hosts,
  initialPath,
  toUrl,
  compact = false,
}: {
  projectId?: number;
  propertyId?: string;
  range: Range;
  trafficMode: TrafficMode;
  hosts: string[];
  initialPath?: string;
  toUrl: (path: string) => string;
  compact?: boolean;
}) {
  const [selectedPath, setSelectedPath] = useState<string>(
    initialPath ? normalizePath(initialPath) : '',
  );
  const [trail, setTrail] = useState<string[]>([]);

  const filterKey = `${trafficMode}:${hosts.join(',')}`;
  const { data, error, reload } = useFreshData<PageFlowReport>(
    projectId
      ? `data-view:page-flow:${projectId}:${propertyId}:${JSON.stringify(range)}:${filterKey}:v1`
      : null,
    () =>
      api.action<PageFlowReport>('nrDataViews', 'websitePageFlow', {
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

  const internalHosts = useMemo(
    () => data?.internalHosts ?? [],
    [data?.internalHosts],
  );
  const edges = useMemo(() => data?.edges ?? [], [data?.edges]);

  const topPages = useMemo(() => {
    const by = new Map<string, number>();
    for (const e of edges) {
      const p = normalizePath(e.path);
      by.set(p, (by.get(p) ?? 0) + e.views);
    }
    return [...by.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .map(([path, views]) => ({ path, views }));
  }, [edges]);

  const activePath =
    (compact && initialPath ? normalizePath(initialPath) : selectedPath) ||
    topPages[0]?.path ||
    '/';

  const { upstream, downstream, totalIn, totalOut } = useMemo(() => {
    const inMap = new Map<
      string,
      {
        key: string;
        kind: 'direct' | 'internal' | 'external';
        label: string;
        href?: string;
        views: number;
        users: number;
      }
    >();
    const outMap = new Map<string, { path: string; views: number; users: number }>();

    for (const e of edges) {
      const target = normalizePath(e.path);
      const ref = parseReferrer(e.referrer, internalHosts);

      if (target === activePath) {
        if (ref.kind === 'internal' && ref.label === activePath) continue;
        const k = `${ref.kind}:${ref.label}`;
        const cur = inMap.get(k);
        if (cur) {
          cur.views += e.views;
          cur.users += e.users;
        } else {
          inMap.set(k, {
            key: k,
            kind: ref.kind,
            label: ref.label,
            href: ref.href,
            views: e.views,
            users: e.users,
          });
        }
      }

      if (ref.kind === 'internal' && ref.label === activePath && target !== activePath) {
        const cur = outMap.get(target);
        if (cur) {
          cur.views += e.views;
          cur.users += e.users;
        } else {
          outMap.set(target, { path: target, views: e.views, users: e.users });
        }
      }
    }

    const upList = [...inMap.values()]
      .sort((a, b) => b.views - a.views)
      .slice(0, compact ? 6 : 12);
    const downList = [...outMap.values()]
      .sort((a, b) => b.views - a.views)
      .slice(0, compact ? 6 : 12);

    return {
      upstream: upList,
      downstream: downList,
      totalIn: upList.reduce((s, r) => s + r.views, 0),
      totalOut: downList.reduce((s, r) => s + r.views, 0),
    };
  }, [edges, internalHosts, activePath, compact]);

  const jumpTo = (nextPath: string) => {
    const norm = normalizePath(nextPath);
    if (norm === activePath) return;
    setTrail((cur) => [...cur.slice(-5), activePath]);
    setSelectedPath(norm);
  };

  if (error) {
    return (
      <div className={compact ? 'py-2' : 'px-4 py-6'}>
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
      <div className={compact ? 'py-2' : 'px-4 py-6'}>
        <ListSkeleton rows={compact ? 3 : 6} />
      </div>
    );
  }
  if (!edges.length) {
    return (
      <p className='px-4 py-8 text-center text-sm text-muted-foreground'>
        {$t('dataWebsite.noDataSelectedPeriod')}
      </p>
    );
  }

  const maxIn = upstream[0]?.views || 1;
  const maxOut = downstream[0]?.views || 1;
  const activeHref = safeLink(toUrl(activePath));

  return (
    <div className={compact ? 'flex flex-col gap-3' : 'flex flex-col gap-4 p-4'}>
      {!compact ? (
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='text-xs font-medium text-muted-foreground'>
              {$t('dataWebsite.flowCenterPage')}
            </span>
            <Select
              value={activePath}
              onValueChange={(v) => {
                if (v) {
                  setTrail([]);
                  setSelectedPath(v);
                }
              }}
            >
              <SelectTrigger className='h-8 w-80 font-mono text-xs'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {topPages.map((p) => (
                  <SelectItem key={p.path} value={p.path}>
                    <span className='flex items-center justify-between gap-3 font-mono text-xs'>
                      <span className='truncate'>{p.path}</span>
                      <span className='text-muted-foreground tabular-nums'>
                        {count(p.views)}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {trail.length > 0 ? (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='h-8 gap-1 text-xs'
                onClick={() => {
                  const prev = trail[trail.length - 1];
                  setTrail((cur) => cur.slice(0, -1));
                  setSelectedPath(prev);
                }}
              >
                <RotateCcw className='size-3.5' />
                <span>{$t('dataWebsite.flowBack')}</span>
              </Button>
            ) : null}
          </div>
          {trail.length > 0 ? (
            <div className='flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground'>
              {trail.map((p, idx) => (
                <span key={`${p}:${idx}`} className='inline-flex items-center gap-1'>
                  <button
                    type='button'
                    className='font-mono hover:text-foreground hover:underline'
                    onClick={() => {
                      setTrail((cur) => cur.slice(0, idx));
                      setSelectedPath(p);
                    }}
                  >
                    {p}
                  </button>
                  <ArrowRight className='size-3' />
                </span>
              ))}
              <span className='font-mono font-medium text-foreground'>
                {activePath}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        className={
          compact
            ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
            : 'grid grid-cols-1 gap-4 lg:grid-cols-12'
        }
      >
        {/* Upstream */}
        <div
          className={
            compact
              ? 'flex flex-col gap-2 rounded-lg border border-border p-3'
              : 'flex flex-col gap-2 rounded-lg border border-border p-3.5 lg:col-span-5'
          }
        >
          <div className='flex items-center justify-between'>
            <h3 className='text-xs font-semibold text-foreground'>
              {$t('dataWebsite.flowUpstream')}
            </h3>
            <span className='text-[11px] text-muted-foreground tabular-nums'>
              {count(totalIn)} {$t('common.viewCount')}
            </span>
          </div>
          {upstream.length === 0 ? (
            <p className='py-4 text-center text-xs text-muted-foreground'>
              {$t('dataWebsite.flowNoTransitions')}
            </p>
          ) : (
            <div className='flex flex-col gap-2'>
              {upstream.map((item) => {
                const widthPct = Math.max(
                  6,
                  Math.round((item.views / maxIn) * 100),
                );
                const extHref = item.href ? safeLink(item.href) : null;
                return (
                  <div key={item.key} className='flex flex-col gap-1 text-xs'>
                    <div className='flex items-center justify-between gap-2'>
                      <div className='flex min-w-0 items-center gap-1.5'>
                        {item.kind === 'internal' && !compact ? (
                          <button
                            type='button'
                            className='truncate text-left font-mono text-primary hover:underline'
                            onClick={() => jumpTo(item.label)}
                            title={item.label}
                          >
                            {item.label}
                          </button>
                        ) : item.kind === 'external' && extHref ? (
                          <a
                            href={extHref}
                            target='_blank'
                            rel='noopener noreferrer'
                            className='inline-flex min-w-0 items-center gap-1 truncate text-foreground hover:text-primary hover:underline'
                            title={item.href}
                          >
                            <Globe className='size-3 shrink-0 text-muted-foreground' />
                            <span className='truncate'>{item.label}</span>
                            <ArrowUpRight className='size-3 shrink-0 text-muted-foreground' />
                          </a>
                        ) : (
                          <span className='truncate font-mono text-muted-foreground'>
                            {item.label}
                          </span>
                        )}
                        {item.kind === 'external' ? (
                          <Tag tone='slate'>{$t('dataWebsite.flowExternal')}</Tag>
                        ) : null}
                      </div>
                      <span className='shrink-0 font-medium tabular-nums'>
                        {count(item.views)}
                      </span>
                    </div>
                    <div className='h-1.5 w-full overflow-hidden rounded-full bg-muted'>
                      <div
                        className='h-full rounded-full bg-[var(--chart-3)]/75'
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Center node (hidden in compact RowDrawer mode because drawer title IS the page) */}
        {!compact ? (
          <div className='flex flex-col items-center justify-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-4 text-center lg:col-span-2'>
            <span className='text-[11px] font-medium text-muted-foreground'>
              {$t('dataWebsite.flowCurrent')}
            </span>
            <p
              className='max-w-full break-all font-mono text-xs font-semibold text-foreground'
              title={activePath}
            >
              {activePath}
            </p>
            {activeHref ? (
              <a
                href={activeHref}
                target='_blank'
                rel='noopener noreferrer'
                className='inline-flex items-center gap-1 text-[11px] text-primary hover:underline'
              >
                <span>{$t('common.openPage')}</span>
                <ArrowUpRight className='size-3' />
              </a>
            ) : null}
            <div className='mt-2 flex flex-col gap-0.5 text-[11px] text-muted-foreground tabular-nums'>
              <span>
                {$t('dataWebsite.flowInCount', { 0: count(totalIn) })}
              </span>
              <span>
                {$t('dataWebsite.flowOutCount', { 0: count(totalOut) })}
              </span>
            </div>
          </div>
        ) : null}

        {/* Downstream */}
        <div
          className={
            compact
              ? 'flex flex-col gap-2 rounded-lg border border-border p-3'
              : 'flex flex-col gap-2 rounded-lg border border-border p-3.5 lg:col-span-5'
          }
        >
          <div className='flex items-center justify-between'>
            <h3 className='text-xs font-semibold text-foreground'>
              {$t('dataWebsite.flowDownstream')}
            </h3>
            <span className='text-[11px] text-muted-foreground tabular-nums'>
              {count(totalOut)} {$t('common.viewCount')}
            </span>
          </div>
          {downstream.length === 0 ? (
            <p className='py-4 text-center text-xs text-muted-foreground'>
              {$t('dataWebsite.flowNoTransitions')}
            </p>
          ) : (
            <div className='flex flex-col gap-2'>
              {downstream.map((item) => {
                const widthPct = Math.max(
                  6,
                  Math.round((item.views / maxOut) * 100),
                );
                return (
                  <div key={item.path} className='flex flex-col gap-1 text-xs'>
                    <div className='flex items-center justify-between gap-2'>
                      {!compact ? (
                        <button
                          type='button'
                          className='truncate text-left font-mono text-primary hover:underline'
                          onClick={() => jumpTo(item.path)}
                          title={item.path}
                        >
                          {item.path}
                        </button>
                      ) : (
                        <span className='truncate font-mono text-foreground'>
                          {item.path}
                        </span>
                      )}
                      <span className='shrink-0 font-medium tabular-nums'>
                        {count(item.views)}
                      </span>
                    </div>
                    <div className='h-1.5 w-full overflow-hidden rounded-full bg-muted'>
                      <div
                        className='h-full rounded-full bg-[var(--chart-1)]/80'
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
