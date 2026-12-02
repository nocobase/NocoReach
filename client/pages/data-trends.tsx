import {
  ChartLegend,
  TrendChart,
  ChartLine as Line,
} from '#components/reach/chart-legend';
import { $t, $tj, $legacyText } from "#i18n";
import { chipButtonClass, chipClass } from '#components/reach/chip';
import { cn } from '#lib/utils';
import { usePageTab } from '#hooks/use-page-tab';
// 趋势 (搜索): Google Trends once a week through DataForSEO. 产品与竞品: the product and its competitors over the past 12
// months (or, picked, the past 30 or 90 days by day), each term's recent change, and the searches related to the product
// (rising ones new this week marked); picked searches go to the Agent as one content task. Followed topics (2026-11-10): the topics kept
// in Project knowledge › Memory, each on its own line (trends-keywords.tsx).
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { nocobaseClient as api } from "#lib/nocoreach-api";
import { ExternalLink, LoaderCircle, TrendingUp } from "lucide-react";
import { RefreshButton } from '#components/reach/refresh-button';
import { confirmAction } from "#components/reach/confirm";
import { CartesianGrid, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "#lib/toast";
import { PageContainer, PageHeader } from "#components/reach/page";
import { EmptyState, InlineError, ListSkeleton, LoadError } from "#components/reach/states";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "#components/ui/tabs";
import { useProject } from "./reach-data";
import { useFreshData } from "./workspace-cache";
import { HandOffBar } from "./hand-off-bar";
import { useHandOffSource } from "#components/reach/hand-off-slot";
import { trendsDraft, type TrendQuery } from "./seo-hand-off";
import "./data-views.css";
import { Tag } from "#components/reach/tag";
import { InfoTip, NotesTip } from "#components/reach/info-tip";
import { TrendKeywords, TrendsQuery, RelatedSearchesHelp, shownPlace, PeriodPicker, PeriodStatus, PERIOD_DAYS, comparedWith, periodLabel, periodFootnote, recentLabels, usePeriod, type KeywordWatch, type PeriodResult, type TrendsRange } from "./trends-keywords";
import { formatDateTime } from '#lib/format';
import { Delta } from '#components/reach/delta';

type Query = { query: string; value: number; isNew?: boolean };
type Rival = { id: string; name: string; included: boolean };
type Points = { date: string; values: (number | null)[] }[];
type Summary = { term: string; average: number | null; recent: number | null; change: number | null }[];
type BrandPeriod = PeriodResult & { terms?: string[]; points?: Points; summary?: Summary; relatedUrl?: string | null };
type View = KeywordWatch & { connected: boolean; product?: string; competitors?: Rival[]; maxRivals?: number; terms?: string[]; place?: string; queryPlace?: string | null; range?: TrendsRange | null; compareRange?: TrendsRange | null; checking?: boolean; lastRun?: { at: string; ok: boolean; errors: string[] } | null; checkedAt?: string | null; checkUrl?: string | null; relatedUrl?: string | null; points?: { date: string; values: (number | null)[] }[]; summary?: { term: string; average: number | null; recent: number | null; change: number | null }[]; top?: Query[]; rising?: Query[]; notes?: string[] };
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const change = (v: number | null) => (v === null ? "—" : <Delta value={v} />);

export default function DataTrends() {
  const { project } = useProject();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, TrendQuery>>({});
  const [params, setParams] = useSearchParams();
  // The range shown under Products & competitors; not kept, so the page opens on 12 months.
  const { period, choose, data: short } = usePeriod<BrandPeriod>(project?.id);
  const shortP = period === "12m" ? null : period;
  const load = () => api.action<View>("nrTrends", "view", { method: "POST", body: { projectId: project!.id }, unwrap: "data" });
  const { data, error } = useFreshData(project ? `data-view:trends:${project.id}` : null, load);
  // After adding or removing a keyword, and while a new keyword is being queried, the page shows the latest view.
  const [live, setLive] = useState<View>();
  useEffect(() => setLive(undefined), [data]);
  const view = live ?? data;
  // A new comparison set (Compare again, or terms changed elsewhere) drops the short range's result and the picked
  // searches of the old set and returns to 12 months; a new short range is only asked for by the next click.
  const termsKey = (view?.terms ?? []).join("\n"), termsRef = useRef(termsKey);
  useEffect(() => {
    const before = termsRef.current; termsRef.current = termsKey;
    if (!before || before === termsKey) return;
    setPicked({}); choose("12m");
  }, [termsKey]);
  const pending = Boolean(view?.checking) || (view?.keywords ?? []).some((k) => k.checking || (!k.lastRun && Date.now() - Date.parse(k.addedAt) < 600000));
  // After an uncertain run the same query is held back; 重新查询 is the user's own decision to ask again.
  const retry = async (keywordId?: string) => {
    if (!(await confirmAction({ title: () => ($t('dataTrends.checkAgain')), description: () => ($t('dataTrends.lastCheckMayChargedChecking')), action: 'common.queryAgain', destructive: false }))) return;
    try { setLive(await api.action<View>("nrTrends", "retry", { method: "POST", body: { projectId: project!.id, ...(keywordId ? { keywordId } : {}) }, unwrap: "data" })); toast.success(() => ($t('dataTrends.checkStartedAgain'))); }
    catch (e) { toast.error(() => (e instanceof Error ? $legacyText(e.message) : $t('common.startFailed'))); }
  };
  useEffect(() => { if (!pending || !project) return; const t = setInterval(() => void load().then(setLive).catch(() => undefined), 4000); return () => clearInterval(t); }, [pending, project?.id]);
  const explicit = params.get("tab");
  const tab = explicit === "brand" || explicit === "keywords" ? explicit : view && !view.connected ? "keywords" : "brand";
  usePageTab(tab === 'keywords' ? $t('dataTrends.followedTopicsTab', { 0: '' }) : $t('dataTrends.productCompetitors'));
  const setTab = (t: string) => { const next = new URLSearchParams(params); next.set("tab", t); setParams(next, { replace: true }); };
  const check = async () => {
    setBusy(true);
    try { await api.action("nrTrends", "check", { method: "POST", body: { projectId: project!.id }, unwrap: "data" }); toast.success(() => ($t('common.checkStartedUsuallyMinuteTwo'))); setLive(await load()); }
    catch (e) { toast.error(() => (e instanceof Error ? $legacyText(e.message) : $t('common.notFullyChecked'))); }
    finally { setBusy(false); }
  };
  // What the lines, numbers and searches show: the weekly 12 months, or a short range's result once it is there.
  const shown = shortP ? (short?.checkedAt && !short.checking && !short.error ? short : null) : view;
  const terms = (shortP ? shown?.terms : view?.terms) || [], chart = (shown?.points || []).map((p) => ({ date: p.date, ...Object.fromEntries(terms.map((t, i) => [t, p.values[i]])) }));
  const toggle = (q: Query, kind: TrendQuery["kind"], on: boolean) => setPicked((cur) => { const next = { ...cur }; if (on) next[kind + q.query] = { query: q.query, value: q.value, kind }; else delete next[kind + q.query]; return next; });
  const list = (title: string, note: string | null, kind: TrendQuery["kind"], rows: Query[], empty: string) => (
    <Card className="gap-0 py-0" data-list={kind}>
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">{title}{note ? <span className="ml-2 text-xs font-normal text-muted-foreground" data-list-note>{note}</span> : null}</h2>
      {rows.length ? rows.map((q) => (
        <label key={q.query} className="flex items-center gap-3 border-b border-border px-4 py-2 text-sm last:border-0 hover:bg-muted/50" data-query={q.query}>
          <Checkbox checked={Boolean(picked[kind + q.query])} onCheckedChange={(on) => toggle(q, kind, on === true)} />
          <span className="min-w-0 flex-1 truncate">{q.query}</span>
          {q.isNew ? <Tag tone="blue">{$t('common.newWeek')}</Tag> : null}
          {kind === "rising" ? <Delta value={q.value / 100} /> : <span className="tabular-nums text-muted-foreground">{q.value}</span>}
        </label>
      )) : <p className="px-4 py-3 text-sm text-muted-foreground">{empty}</p>}
    </Card>
  );
  const chosen = Object.values(picked);
  useHandOffSource("trends-related", tab === "brand" && view?.connected && terms.length ? { count: chosen.length, playbookId: "content-outline", description: $t('common.selectedRelatedSearchesBecomeOne'), draft: () => trendsDraft(terms[0], shownPlace(shown?.queryPlace ?? view!.queryPlace, view!.place || $t('common.worldwide')), chosen, shortP ? shown?.range : null), clear: () => setPicked({}) } : null);
  return (
    <PageContainer className="nr-data-page">
      <PageHeader info={tab === "brand" ? <NotesTip notes={view?.notes} /> : undefined} title={$t('dataTrends.trends')} description={$t('dataTrends.interestProductCompetitorsTopics')} actions={view?.connected || view?.keywords?.length ? <RefreshButton busy={busy || Boolean(view.checking)} label={busy ? $t('common.querying') : $t('common.updateNow')} onClick={() => void check()} /> : undefined} />
      {error ? <LoadError title={$t('dataTrends.notLoadTrends')} message={error instanceof Error ? error.message : $t('common.tryAgainLater')} /> : null}
      {!view && !error ? <ListSkeleton rows={4} /> : null}
      {view ? (
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
          <TabsList variant="line" className="h-auto! justify-start">
            <TabsTrigger value="brand">{$t('dataTrends.productCompetitors')}</TabsTrigger>
            <TabsTrigger value="keywords">{$tj('dataTrends.followedTopicsTab',{0:view.keywords?.length ? ` ${view.keywords.length}` : ""})}</TabsTrigger>
          </TabsList>
        </Tabs>
      ) : null}
      {view && project && tab === "keywords" ? <TrendKeywords projectId={project.id} view={view} onRetry={(id) => void retry(id)} /> : null}
      {view && tab === "brand" && !view.connected ? <EmptyState icon={<TrendingUp />} title={$t('dataTrends.noProductCompetitorComparisonSet')} description={$t('dataTrends.enterProductNameUp4')} action={<Button onClick={() => navigate("/connections?source=trends")}>{$t('dataTrends.setUpComparison')}</Button>} /> : null}
      {view?.connected && tab === "brand" ? (
        <>
          <Rivals projectId={project!.id} view={view} onView={setLive} />
          {view.checkedAt || shortP ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-period>
              <PeriodPicker value={period} onChange={(p) => { setPicked({}); choose(p); }} />
              {shortP ? <PeriodStatus period={shortP} data={short} usd={0.022} /> : null}
            </div>
          ) : null}
          {shortP ? (shown?.range ? <p className="nr-footnote">{periodFootnote(shownPlace(shown.queryPlace, view.place || $t('common.worldwide')), shown.range, shown.checkedAt)}{shown.checkUrl ? <> · <a className="nr-link" href={shown.checkUrl} target="_blank" rel="noreferrer">{$t('common.openGoogleTrends')}<ExternalLink className="ml-0.5 inline size-3" /></a></> : null}</p> : null) : (
            <>
              <p className="nr-footnote">{$tj('common.past12Months',{0:shownPlace(view.queryPlace, view.place || $t('common.worldwide')),1:view.checkedAt ? $t('common.checked',{0:formatDateTime(view.checkedAt)}) : ""})}{view.checkUrl ? <> · <a className="nr-link" href={view.checkUrl} target="_blank" rel="noreferrer">{$t('common.openGoogleTrends')}<ExternalLink className="ml-0.5 inline size-3" /></a></> : null}</p>
              {view.lastRun && !view.lastRun.ok && !view.checking ? <InlineError action={view.lastRun.errors[0]?.includes("不确定") ? <Button size="sm" variant="outline" onClick={() => void retry()}>{$t('common.queryAgain')}</Button> : undefined}>{$tj('common.lastCheckNotComplete',{0:$legacyText(view.lastRun.errors[0])})}</InlineError> : null}
              {view.checking ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />{$t('dataTrends.checkingGoogleTrendsUsuallyMinute')}</p> : null}
              {!view.checkedAt && !view.checking ? <p role="status" className="text-sm text-muted-foreground">{!view.lastRun ? $t('dataTrends.firstCheckProgressUsuallyMinute') : $t('common.noDataYet')}</p> : null}
            </>
          )}
          {shown && (shortP || view.checkedAt) ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {(shown.summary ?? []).map((s, i) => (
                  <Card key={s.term} className="gap-1 p-4" data-metric={s.term}>
                    <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground"><span className="inline-block size-2 shrink-0 rounded-full" style={{ background: COLORS[i] }} />{s.term}</p>
                    <p className="text-2xl font-semibold tabular-nums">{s.recent ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">{shortP ? <>{recentLabels(shortP).last} {recentLabels(shortP).before} {change(s.change)}  {$t('dataTrends.dayAverage',{0:PERIOD_DAYS[shortP],1:s.average ?? "—"})}</> : <>{$t('common.last4Weeks')} {change(s.change)}  {$tj('dataTrends.value12MonthAverage',{0:s.average ?? "—"})}</>}</p>
                  </Card>
                ))}
              </div>
              <Card className="gap-3 px-4">
                <h2 className="flex items-center gap-1 text-sm font-semibold">{shortP ? $t('trendsRange.dailyInterest') : $t('dataTrends.interestWeeklyPeak100')}<InfoTip label={$t('common.info')}>{shortP ? $t('trendsRange.interestNoteDaily', { 0: PERIOD_DAYS[shortP] }) : $t('dataTrends.interestNote')}</InfoTip></h2>
                <div className="nr-chart-box" data-trends-chart>
                  <ResponsiveContainer width="100%" height={260}>
                    <TrendChart as={LineChart} data={chart} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} minTickGap={32} fontSize={11} />
                      <YAxis domain={[0, 100]} allowDecimals={false} fontSize={11} width={36} />
                      <Tooltip />
                      <ChartLegend order={terms} />
                      {terms.map((t, i) => <Line key={t} isAnimationActive={false} type="linear" dataKey={t} stroke={COLORS[i]} strokeWidth={i === 0 ? 2.5 : 1.5} dot={false} connectNulls />)}
                    </TrendChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <div>
                <h2 className="flex items-center gap-1 text-sm font-semibold">{$tj('dataTrends.relatedSearches',{0:terms[0],1:chosen.length ? $t('dataTrends.selected',{0:chosen.length}) : ""})}<InfoTip label={$t('common.info')}><RelatedSearchesHelp term={terms[0]} /></InfoTip></h2>
                <TrendsQuery place={shownPlace(shown.queryPlace, view.place || $t('common.worldwide'))} range={shown.range} url={shown.relatedUrl} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                {list($t('common.rising'), comparedWith(period, shown.compareRange), "rising", shown.rising || [], $t('common.noClearlyRisingRelatedSearches'))}
                {list($t('common.top'), periodLabel(period), "top", shown.top || [], $t('common.googleGaveNoRelatedSearches'))}
              </div>
            </>
          ) : null}
        </>
      ) : null}
      <HandOffBar projectId={project?.id} />
    </PageContainer>
  );
}

// 对比 (2026-10-05 user choice): the product and the competitors from 竞品. With more than four, chips pick which four
// (Google Trends compares five words at most); the new set is queried once 重新比较 is pressed.
function Rivals({ projectId, view, onView }: { projectId: number; view: View; onView: (v: View) => void }) {
  const navigate = useNavigate();
  const list = view.competitors ?? [], max = view.maxRivals ?? 4, terms = view.terms ?? [];
  const included = list.filter((c) => c.included).map((c) => c.id);
  const [draft, setDraft] = useState<string[]>(included);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(included), [included.join()]);
  const choosing = list.length > max, changed = draft.join() !== included.join();
  const toggle = (id: string) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : d.length < max ? [...list.map((c) => c.id).filter((x) => d.includes(x) || x === id)] : d));
  const apply = async () => {
    setBusy(true);
    try { onView({ ...view, ...(await api.action<View>("nrTrends", "pick", { method: "POST", body: { projectId, competitorIds: draft }, unwrap: "data" })) }); toast.success(() => ($t('dataTrends.comparingAgainNewCompetitors'))); }
    catch (e) { toast.error(() => (e instanceof Error ? $legacyText(e.message) : $t('common.notSaved'))); }
    finally { setBusy(false); }
  };
  const chip = (name: string, color: string | null, id?: string) => {
    const on = !id || draft.includes(id), canClick = Boolean(id) && choosing && !busy;
    const body = <><span className="size-2 shrink-0 rounded-full" style={{ background: on && color ? color : "transparent", border: on ? undefined : "1px dashed var(--muted-foreground)" }} />{name}</>;
    return canClick
      ? <button key={id} type="button" aria-pressed={on} className={cn(chipClass, chipButtonClass, !on && "border-dashed bg-transparent text-muted-foreground")} onClick={() => toggle(id!)}>{body}</button>
      : <span key={id || name} className={cn(chipClass, !on && "border-dashed bg-transparent text-muted-foreground")}>{body}</span>;
  };
  return (
    <div className="space-y-1.5" data-rivals>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">{$t('dataTrends.compare')}<InfoTip label={$t('dataTrends.howComparisonSet')}><p>{$t('dataTrends.competitorsComeCompetitorsPageComparison')}</p><p>{$t('dataTrends.competitorSelectionHelp')}</p></InfoTip></span>
        {chip(view.product || terms[0] || "", COLORS[0])}
        {list.map((c) => chip(c.name, terms.includes(c.name) ? COLORS[terms.indexOf(c.name)] : "var(--muted-foreground)", c.id))}
        {!list.length ? <span className="text-sm text-muted-foreground">{$t('common.noCompetitorsYet')}</span> : null}
        {changed ? <Button size="sm" disabled={busy || !draft.length} onClick={() => void apply()}>{busy ? $t('common.saving') : $t('dataTrends.compareAgain',{0:draft.length})}</Button> : null}
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => navigate("/competitors")}>{list.length ? $t('dataTrends.manageCompetitors') : $t('dataTrends.addCompetitors')}</Button>
      </div>
    </div>
  );
}
