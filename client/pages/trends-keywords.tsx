import { getCurrentLocale, $t, $tj, $legacyText } from "#i18n";
// Trends › Followed topics (2026-10-04 user choice, moved to Memory 2026-11-10): the project's followed topics, kept in
// Project knowledge › Memory, each with its own 12-month line in Google Trends (100 = its own busiest week, so they are
// not compared with each other) and its related searches. Queried at once when added, then weekly; a row opens the full
// line and the searches, which go to the Agent.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ExternalLink, LoaderCircle, TrendingUp } from "lucide-react";
import { EmptyState, InlineError } from "#components/reach/states";
import { InfoTip } from "#components/reach/info-tip";
import { Tag } from "#components/reach/tag";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { DataTable, useDataTable } from "#components/seo/data-table";
import { SortableHeader } from "#components/seo/sortable-header";
import { DetailDrawer } from "./detail-drawer";
import { SectionHandOff } from "./section-hand-off";
import { trendsDraft, type TrendQuery } from "./seo-hand-off";
import { formatDate, formatDateTime } from '#lib/format';
import { EditTopicsLink } from './followed-topics';
import { topicScopeText } from './followed-topics-scope';
import { Delta } from '#components/reach/delta';
import { Segmented } from '#components/reach/segmented';
import { TOPIC_PRICES } from '../../shared/followed-topics';
import { nocobaseClient as api } from "#lib/nocoreach-api";

type Query = { query: string; value: number; isNew?: boolean };
export type WatchedKeyword = { id: string; keyword: string; addedAt: string; checking: boolean; lastRun: { at: string; ok: boolean; errors: string[] } | null; checkedAt: string | null; place?: string | null; range?: TrendsRange | null; compareRange?: TrendsRange | null; checkUrl: string | null; points: { date: string; value: number | null }[]; recent: number | null; change: number | null; average: number | null; top: Query[]; rising: Query[] };
export type TrendsRange = { from: string; to: string };
export type KeywordWatch = { dataforseo?: boolean; keywords?: WatchedKeyword[]; maxKeywords?: number; keywordPlace?: string };
const change = (v: number | null) => (v === null ? "—" : <Delta value={v} />);
const getOwn = () => ($t('trendsKeywords.topicRelativeInterest'));
const helper = createColumnHelper<WatchedKeyword>();
const right = { headerClassName: "text-right", cellClassName: "text-right tabular-nums" } as const;

// Time range (2026-12-02 user choice): Past 30 days, Past 90 days or Past 12 months, 12 months by default and again
// whenever the page or a topic is opened. 12 months is the weekly run; 30 and 90 days are asked for once on a click
// (nrTrends:period, by day) and that day's result is shown again at no charge.
export type TrendsPeriod = "30d" | "90d" | "12m";
export type ShortPeriod = Exclude<TrendsPeriod, "12m">;
export const PERIOD_DAYS: Record<ShortPeriod, number> = { "30d": 30, "90d": 90 };
export const periodLabel = (p: TrendsPeriod) => (p === "30d" ? $t('trendsRange.past30Days') : p === "90d" ? $t('trendsRange.past90Days') : $t('trendsRange.past12Months'));
export function PeriodPicker({ value, onChange }: { value: TrendsPeriod; onChange: (p: TrendsPeriod) => void }) {
  return <Segmented label={$t('trendsRange.label')} options={(["30d", "90d", "12m"] as const).map((id) => ({ id, label: periodLabel(id) }))} value={value} onChange={(v) => onChange(v as TrendsPeriod)} />;
}
// What Rising is compared with: the same length right before the range, as Google Trends counts it.
export function comparedWith(period: TrendsPeriod, r?: TrendsRange | null) {
  if (!r) return null;
  const from = formatDate(r.from, { withYear: period === "12m" }), to = formatDate(r.to, { withYear: period === "12m" });
  return period === "30d" ? $t('trendsRange.comparedWith30Days', { 0: from, 1: to }) : period === "90d" ? $t('trendsRange.comparedWith90Days', { 0: from, 1: to }) : $t('trendsRange.comparedWith12Months', { 0: from, 1: to });
}
// The numbers of a short range: the last 7 days of 30, the last 4 weeks of 90, each against the same span before.
export const recentLabels = (p: ShortPeriod) => (p === "30d" ? { last: $t('common.last7Days'), before: $t('trendsRange.vsPrevious7Days') } : { last: $t('common.last4Weeks'), before: $t('trendsRange.vsPrevious4Weeks') });
export const periodFootnote = (place: string, r: TrendsRange, checkedAt?: string | null) => $t('trendsRange.footnote', { 0: place, 1: formatDate(r.from), 2: formatDate(r.to), 3: checkedAt ? $t('common.checked', { 0: formatDateTime(checkedAt) }) : "" });

export type PeriodResult = { period: ShortPeriod; range: TrendsRange; compareRange: TrendsRange | null; queryPlace?: string; checking: boolean; error?: string; checkedAt?: string; checkUrl?: string | null; top?: Query[]; rising?: Query[] };
// The chosen range and, for 30 or 90 days, its result: a click asks (`start`), then the page reads it every 4 seconds
// until it is there, without asking again. An answer for a range no longer chosen is dropped.
export function usePeriod<T extends PeriodResult>(projectId: number | undefined, keywordId?: string) {
  const [period, setPeriod] = useState<TrendsPeriod>("12m");
  const [data, setData] = useState<T>();
  const currentRef = useRef<TrendsPeriod>("12m");
  const ask = (p: ShortPeriod, start: boolean) => api.action<T>("nrTrends", "period", { method: "POST", body: { projectId, period: p, ...(keywordId ? { keywordId } : {}), ...(start ? { start: true } : {}) }, unwrap: "data" })
    .then((d) => { if (currentRef.current === p) setData(d); })
    .catch((e: unknown) => { if (currentRef.current === p) setData({ period: p, range: null, compareRange: null, checking: false, error: e instanceof Error ? e.message : $t('common.notFullyChecked') } as unknown as T); });
  const choose = (p: TrendsPeriod) => {
    currentRef.current = p; setPeriod(p);
    if (p === "12m" || !projectId) { setData(undefined); return; }
    if (data?.period !== p || data.error) setData(undefined);
    void ask(p, true);
  };
  const checking = Boolean(data?.checking && data.period === period);
  useEffect(() => { if (!checking || period === "12m") return; const t = setInterval(() => void ask(period, false), 4000); return () => clearInterval(t); }, [checking, period, projectId, keywordId]);
  return { period, choose, data: period !== "12m" && data?.period === period ? data : undefined };
}

// Under the range picker of a short range: checking, the failure, or that the day's result is reused and what a check costs.
export function PeriodStatus({ period, data, usd }: { period: ShortPeriod; data?: PeriodResult; usd: number }) {
  if (!data || data.checking) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground" data-period-status="checking"><LoaderCircle className="size-4 animate-spin" />{$t('trendsRange.checking', { 0: PERIOD_DAYS[period] })}</p>;
  // Only a result is "checked today"; an answer with neither a result nor an error is shown as not complete.
  if (data.error || !data.checkedAt) return <InlineError>{$tj('common.lastCheckNotComplete', { 0: data.error ? $legacyText(data.error) : $t('common.notFullyChecked') })}</InlineError>;
  return <p className="nr-footnote" data-period-status="ready">{$t('trendsRange.reuseNote', { 0: usd.toFixed(3) })}</p>;
}

// The conditions the related searches were queried with, named as Google Trends names its own options: the region and
// weeks of the saved run (not today's settings), and a link to the same query on the Google Trends Explore page, built
// by the server from the same terms, region and dates.
export function TrendsQuery({ place, range, url }: { place: string; range?: TrendsRange | null; url?: string | null }) {
  const time = range ? `${formatDate(range.from, { withYear: true })} – ${formatDate(range.to, { withYear: true })}` : $t('trendsKeywords.unknown');
  return (
    <p className="nr-footnote" data-trends-query>
      {$t('trendsKeywords.queryConditions', { 0: place, 1: time })}
      {url ? <> · <a className="nr-link" href={url} target="_blank" rel="noreferrer">{$t('common.openGoogleTrends')}<ExternalLink className="ml-0.5 inline size-3" /></a></> : null}
    </p>
  );
}

// The region a saved list was queried for, as shown: null when an older snapshot cannot tell it, never today's region.
export const shownPlace = (place: string | null | undefined, fallback: string) => (place === null ? $t('trendsKeywords.unknown') : $legacyText(place || fallback));

// What related searches are, after Google Trends' own help: searches by the same people, Top by relative popularity
// and Rising by growth since the previous period.
export function RelatedSearchesHelp({ term }: { term: string }) {
  return <><p>{$t('trendsKeywords.relatedSearchesMeaning', { 0: term })}</p><p>{$t('trendsKeywords.relatedSearchesTop')}</p><p>{$t('trendsKeywords.relatedSearchesRising')}</p><p>{$t('dataTrends.relatedSearchesHelp')}</p></>;
}

// The 12-month line as a small sparkline.
function Spark({ points }: { points: WatchedKeyword["points"] }) {
  const vals = points.map((p) => p.value);
  if (vals.filter((v) => v !== null).length < 2) return <span className="text-muted-foreground">—</span>;
  const step = 110 / Math.max(vals.length - 1, 1);
  const line = vals.map((v, i) => (v === null ? null : `${(i * step).toFixed(1)},${(22 - (v / 100) * 20).toFixed(1)}`)).filter(Boolean).join(" ");
  return <svg width="110" height="24" viewBox="0 0 110 24" aria-hidden="true" data-spark><polyline fill="none" stroke="var(--chart-3)" strokeWidth="1.5" points={line} /></svg>;
}

export function TrendKeywords({ projectId, view, onRetry }: { projectId: number; view: KeywordWatch; onRetry: (keywordId: string) => void }) {
  const navigate = useNavigate();
  const [openId, setOpenId] = useState<string>();
  const list = view.keywords ?? [], place = view.keywordPlace || $t('common.worldwide');
  const columns = useMemo<ColumnDef<WatchedKeyword>[]>(() => [
    helper.accessor("keyword", {
      header: ({ column }) => <SortableHeader column={column} label={$t('followedTopics.topic')} />,
      cell: ({ row }) => { const k = row.original; return <span className="flex min-w-0 items-center gap-2"><span className="truncate font-medium" title={k.keyword}>{k.keyword}</span>{k.checking || !k.lastRun ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><LoaderCircle className="size-3 animate-spin" />{$t('trendsKeywords.checking')}</span> : !k.lastRun.ok ? <Tag tone="red">{$t('common.notFullyChecked')}</Tag> : null}</span>; },
    }) as ColumnDef<WatchedKeyword>,
    helper.accessor((k) => k.recent ?? undefined, { id: "recent", sortUndefined: "last", header: ({ column }) => <SortableHeader column={column} label={$t('common.last4Weeks')} align="right" help={getOwn()} />, cell: ({ row }) => row.original.recent ?? "—", meta: right }) as ColumnDef<WatchedKeyword>,
    helper.accessor((k) => k.change ?? undefined, { id: "change", sortUndefined: "last", header: ({ column }) => <SortableHeader column={column} label={$t('common.change')} align="right" help={$t('trendsKeywords.last4WeeksAverageCompared')} />, cell: ({ row }) => { const c = row.original.change; return <span className={c === null ? "text-muted-foreground" : undefined}>{change(c)}</span>; }, meta: right }) as ColumnDef<WatchedKeyword>,
    helper.display({ id: "spark", header: () => $t('trendsKeywords.value12MonthTrend'), cell: ({ row }) => <Spark points={row.original.points} /> }) as ColumnDef<WatchedKeyword>,
    helper.display({ id: "rising", header: () => $t('trendsKeywords.risingRelatedSearches'), cell: ({ row }) => { const r = row.original.rising, fresh = r.filter((q) => q.isNew).length; return r.length ? <span className="flex min-w-0 items-center gap-2 text-sm"><span className="truncate" title={r[0].query}>{r[0].query} <span className="text-nr-ink-green tabular-nums">+{r[0].value.toLocaleString(getCurrentLocale())}%</span></span>{r.length > 1 ? <span className="shrink-0 text-xs text-muted-foreground">{$tj('common.moreValue',{0:r.length})}</span> : null}{fresh ? <Tag tone="blue">{$tj('trendsKeywords.newWeek',{0:fresh})}</Tag> : null}</span> : <span className="text-muted-foreground">—</span>; } }) as ColumnDef<WatchedKeyword>,
  ], []);
  const table = useDataTable({ data: list, columns, withSorting: true, getRowId: (k) => k.id });
  if (!view.dataforseo) return <EmptyState icon={<TrendingUp />} title={$t('common.connectDataforseoFirst')} description={$t('trendsKeywords.topicTrendsNeedDataforseo')} action={<Button onClick={() => navigate("/connections?source=keywords")}>{$t('common.openConnections')}</Button>} />;
  const open = list.find((k) => k.id === openId);
  return (
    <>
      <p className="nr-footnote flex flex-wrap items-center gap-x-1.5" data-topic-scope>
        <span>{topicScopeText({ topics: list.length, cadence: 'weekly' })} · {$legacyText(place)}</span>
        <InfoTip label={$t('trendsKeywords.howTopicTrendsChecked')}>{$tj('trendsKeywords.topicScheduleAndCostHelp',{0:getOwn()})}</InfoTip>
        <EditTopicsLink />
      </p>
      <Card className="gap-0 py-0">
        <DataTable table={table} empty={{ title: $t('followedTopics.noTopicsTitle'), description: $t('trendsKeywords.topicsEmptyHelp') }} onRowClick={(row) => setOpenId(row.original.id)} />
      </Card>
      {open ? <KeywordDetail projectId={projectId} k={open} place={place} onClose={() => setOpenId(undefined)} onRetry={() => onRetry(open.id)} /> : null}
    </>
  );
}

type TopicPeriod = PeriodResult & { points?: WatchedKeyword["points"]; recent?: number | null; change?: number | null; average?: number | null };

// One keyword: its full line over the chosen range (12 months unless 30 or 90 days is picked, asked for this topic
// only), numbers, and the related searches to hand to the Agent.
function KeywordDetail({ projectId, k, place, onClose, onRetry }: { projectId: number; k: WatchedKeyword; place: string; onClose: () => void; onRetry: () => void }) {
  const [picked, setPicked] = useState<Record<string, TrendQuery>>({});
  const { period, choose, data: short } = usePeriod<TopicPeriod>(projectId, k.id);
  const chosen = Object.values(picked);
  const shortP = period === "12m" ? null : period;
  // A short range's result once it is there; 12 months is the weekly run.
  const shown = shortP ? (short?.checkedAt && !short.checking && !short.error ? short : null) : null;
  const where = shownPlace(shown ? shown.queryPlace : k.place, place);
  const toggle = (q: Query, kind: TrendQuery["kind"], on: boolean) => setPicked((cur) => { const next = { ...cur }; if (on) next[kind + q.query] = { query: q.query, value: q.value, kind }; else delete next[kind + q.query]; return next; });
  const rows = (title: string, note: string | null, kind: TrendQuery["kind"], list: Query[], empty: string) => (
    <section className="space-y-1" data-list={kind}>
      <h3 className="text-sm font-semibold">{title}{note ? <span className="ml-2 text-xs font-normal text-muted-foreground" data-list-note>{note}</span> : null}</h3>
      {list.length ? list.map((q) => (
        <label key={q.query} className="flex items-center gap-3 rounded-md px-1 py-1.5 text-sm hover:bg-muted/50" data-query={q.query}>
          <Checkbox checked={Boolean(picked[kind + q.query])} onCheckedChange={(on) => toggle(q, kind, on === true)} />
          <span className="min-w-0 flex-1 truncate">{q.query}</span>
          {q.isNew ? <Tag tone="blue">{$t('common.newWeek')}</Tag> : null}
          {kind === "rising" ? <Delta value={q.value / 100} /> : <span className="tabular-nums text-muted-foreground">{q.value}</span>}
        </label>
      )) : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
  const body = (d: { points: WatchedKeyword["points"]; recent: number | null; change: number | null; average: number | null; top: Query[]; rising: Query[]; range?: TrendsRange | null; compareRange?: TrendsRange | null; checkUrl?: string | null }) => (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm" data-topic-numbers>
        <span className="flex items-center gap-1">{shortP ? recentLabels(shortP).last : $t('common.last4Weeks')} <b className="text-lg tabular-nums">{d.recent ?? "—"}</b><InfoTip label={$t('trendsKeywords.whatNumbersMean')}>{shortP ? $t('trendsRange.topicInterestDaily', { 0: PERIOD_DAYS[shortP] }) : getOwn()}</InfoTip></span>
        <span>{shortP ? recentLabels(shortP).before : $t('common.change')} {change(d.change)}</span>
        <span className="text-muted-foreground">{shortP ? $t('trendsRange.dayAverage', { 0: PERIOD_DAYS[shortP], 1: d.average ?? "—" }) : $tj('trendsKeywords.value12MonthAverage',{0:d.average ?? "—"})}</span>
      </div>
      <div className="nr-chart-box" data-keyword-chart>
        {shortP ? <p className="text-xs text-muted-foreground">{$t('trendsRange.dailyInterest')}</p> : null}
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={d.points} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="date" tickFormatter={(x: string) => x.slice(5)} minTickGap={32} fontSize={11} />
            <YAxis domain={[0, 100]} allowDecimals={false} fontSize={11} width={32} />
            <Tooltip />
            <Line isAnimationActive={false} type="linear" dataKey="value" name={$t('trendsKeywords.interest')} stroke="var(--chart-3)" strokeWidth={2} dot={false} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="space-y-0.5">
        <p className="text-sm text-muted-foreground">{chosen.length ? $t('trendsKeywords.relatedSearchesSelected',{0:chosen.length}) : $t('trendsKeywords.selectRelatedSearchesHandThem')}<InfoTip className="ml-1" label={$t('common.info')}><RelatedSearchesHelp term={k.keyword} /></InfoTip></p>
        <TrendsQuery place={where} range={d.range} url={d.checkUrl} />
      </div>
      {rows($t('common.rising'), comparedWith(period, d.compareRange), "rising", d.rising, $t('common.noClearlyRisingRelatedSearches'))}
      {rows($t('common.top'), periodLabel(period), "top", d.top, $t('common.googleGaveNoRelatedSearches'))}
    </>
  );
  return (
    <DetailDrawer open onClose={onClose} title={k.keyword} description={shortP ? (shown ? periodFootnote(where, shown.range, shown.checkedAt) : periodLabel(shortP)) : $t('common.past12Months',{0:where,1:k.checkedAt ? $t('common.checked',{0:formatDateTime(k.checkedAt)}) : ""})}
      actions={<SectionHandOff projectId={projectId} disabled={!chosen.length} playbookId="content-outline" label={chosen.length ? $t('common.handOffAgentValue',{0:chosen.length}) : $t('common.handOffAgent')} description={$t('common.selectedRelatedSearchesBecomeOne')} draft={() => trendsDraft(k.keyword, where, chosen, shown?.range)} />}>
      <div className="space-y-4">
        {k.checkedAt || shortP ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-period>
            <PeriodPicker value={period} onChange={(p) => { setPicked({}); choose(p); }} />
            {shortP ? <PeriodStatus period={shortP} data={short} usd={TOPIC_PRICES.trendsUsd} /> : null}
          </div>
        ) : null}
        {shortP ? (shown ? body({ points: shown.points ?? [], recent: shown.recent ?? null, change: shown.change ?? null, average: shown.average ?? null, top: shown.top ?? [], rising: shown.rising ?? [], range: shown.range, compareRange: shown.compareRange, checkUrl: shown.checkUrl }) : null) : (
          <>
            {k.lastRun && !k.lastRun.ok && !k.checking ? <InlineError action={k.lastRun.errors[0]?.includes("不确定") ? <Button size="sm" variant="outline" onClick={onRetry}>{$t('common.queryAgain')}</Button> : undefined}>{$tj('common.lastCheckNotComplete',{0:$legacyText(k.lastRun.errors[0])})}</InlineError> : null}
            {!k.checkedAt ? <p role="status" className="text-sm text-muted-foreground">{k.checking || !k.lastRun ? $t('trendsKeywords.checkingUsuallyMinuteTwo') : $t('common.noDataYet')}</p> : body(k)}
          </>
        )}
      </div>
    </DetailDrawer>
  );
}
