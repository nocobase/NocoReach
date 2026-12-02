import {
  ChartLegend,
  TrendChart,
  ChartLine as Line,
} from '#components/reach/chart-legend';
import { ListSkeleton } from '#components/reach/states';
import { googleLocalFreshness } from '../../shared/google-cache.js';
import { linkedPagesOf } from '../../shared/linked-pages.js';
import { $t, $tj } from "#i18n";
import {useMemo,useState} from 'react';
import {Link,useNavigate} from 'react-router';
import {nocobaseClient as api} from "#lib/nocoreach-api";
import { CartesianGrid, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {Tag} from '#components/reach/tag';
import {InfoTip} from '#components/reach/info-tip';
import {DetailDrawer} from './detail-drawer';
import {FoundBy} from './found-by';
import {taskSource} from './task-source';
import {useFreshData} from './workspace-cache';
import {workState,type Work} from './task-execution-types';
import {effectItems,effectLine,effectPages,monthDay} from './effect-model';
import {stateTone} from './task-list-model';
import {getTypeLabels} from './site-content-connect';
import {Bot} from 'lucide-react';
import {Button} from '#components/ui/button';
import {PageHandOffDialog,otherPagesLine} from './page-hand-off';
import {HandOffNotice,type HandOffResult} from './strategy/hand-off';
import {contentPageDraft} from './seo-hand-off';
import { formatDate } from '#lib/format';
import { pageKey, type PageIdentity } from '../../shared/page-identity.js';
// 内容 详情 (SPEC §5): the page's daily views and search clicks with each change's go-live day marked, and the tasks
// that worked on it with their effect checks.
export type ContentTask={id:number;title:string;status:string;evidence?:{no?:number;work?:Work}};
type PageView={connected:boolean;window?:{start:string;end:string;days:number}|null;gscCutoff?:string|null;ga4Cutoff?:string|null;daily?:{date:string;views?:number;clicks?:number;impressions?:number}[]};
const getStateNames = () => ({todo:$t('contentDetail.notStarted'),doing:$t('common.inProgress'),review:$t('common.needsAction'),done:$t('common.completed')} as const);
// Tasks that changed or are changing this page: its released pages, the published page or a related page, at any
// address the project's page identity gives the page (shared/page-identity.ts).
export function tasksForPage(tasks:ContentTask[],url:string,identity?:PageIdentity|null){const key=pageKey(url,identity);return tasks.filter(t=>{const w=t.evidence?.work;return w&&!w.archivedAt&&[...effectPages(w),...linkedPagesOf(w).map(p=>p.url)].some(u=>pageKey(u,identity)===key);});}
// tasksForPage for every page of a list at once: each task's pages are keyed once, not once per page (1,610 pages and
// 69 tasks were 111,090 address comparisons on every range change of Pages, 2026-11-06).
export function tasksByPage(tasks:ContentTask[],identity?:PageIdentity|null){const by=new Map<string,ContentTask[]>();
 for(const t of tasks){const w=t.evidence?.work;if(!w||w.archivedAt)continue;for(const key of new Set([...effectPages(w),...linkedPagesOf(w).map(p=>p.url)].map(u=>pageKey(u,identity)).filter(Boolean))){const list=by.get(key);if(list)list.push(t);else by.set(key,[t]);}}
 return (url:string)=>by.get(pageKey(url,identity))||[];}
export const activeTasks=(list:ContentTask[])=>list.filter(t=>{const w=t.evidence?.work;return w&&!w.cancelledAt&&workState(w,t.status)!=='done';});
export function ContentDetail({projectId,googleScope,page,tasks,identity,range,from,to,rangeLabel=$t('common.selectedPeriod'),onClose}:{projectId:number;googleScope?:string;page:{url:string;title?:string;type:string;lastmod?:string|null;views?:number|null;clicks?:number|null;impressions?:number|null;position?:number|null;words?:number|null};tasks:ContentTask[];identity?:PageIdentity;range:string;from?:string;to?:string;rangeLabel?:string;onClose:()=>void}){
 const [handing,setHanding]=useState(false),[handed,setHanded]=useState<HandOffResult>(),navigate=useNavigate();
 // At least 90 days, so a change and the weeks after it fit on one chart.
 const span=['7','28'].includes(range)?'90':range;
 const {data,error}=useFreshData<PageView>(`data-view:content-page:${projectId}:${googleScope||''}:${page.url}:${span}:${from||''}:${to||''}`,()=>api.action<PageView>('nrDataViews','page',{method:'POST',body:{projectId:String(projectId),url:page.url,range:span,from,to},unwrap:'data'}),googleLocalFreshness);
 const linked=useMemo(()=>tasksForPage(tasks,page.url,identity).sort((a,b)=>String(b.evidence?.work?.observeFrom||'9').localeCompare(String(a.evidence?.work?.observeFrom||'9'))),[tasks,page.url,identity]);
 const releases=linked.filter(t=>t.evidence?.work?.observeFrom).map(t=>({id:t.id,no:t.evidence?.no,date:new Date(t.evidence!.work!.observeFrom!).toISOString().slice(0,10)}));
 const hasData=Boolean(data?.daily?.some(d=>d.views!==undefined||d.clicks!==undefined));
 return <DetailDrawer open onClose={onClose} title={page.title||page.url} description={`${getTypeLabels()[page.type]||page.type}${page.lastmod?$t('contentDetail.updated',{0:formatDate(page.lastmod)}):''}`} actions={<Button size="sm" onClick={()=>setHanding(true)}><Bot data-icon="inline-start"/>{$t('common.handOffAgent')}</Button>}>
  <div className="space-y-5 text-sm">
   <div className="flex flex-wrap items-center justify-between gap-2"><a className="nr-link block min-w-0 break-all" href={page.url} target="_blank" rel="noreferrer">{page.url}</a><Button size="sm" variant="outline" onClick={()=>navigate(`/audit?lighthouse=${encodeURIComponent(page.url)}`)}>{$t('contentDetail.performanceCheck')}</Button></div>
   <HandOffNotice result={handed}/>
   {/* More pages of the site are picked before the task is created (2026-12-02), the page itself first. */}
   {handing&&<PageHandOffDialog projectId={projectId} page={{url:page.url,title:page.title||''}} identity={identity} draft={pages=>{const d=contentPageDraft(page,rangeLabel),more=otherPagesLine(pages);return {...d,pages:pages.map(p=>p.url),brief:more?`${d.brief}\n${more}`.slice(0,20000):d.brief};}} playbookId="optimize-page" onClose={()=>setHanding(false)} onDone={r=>{setHanding(false);setHanded(r);}}/>}
   <section className="space-y-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">{$t('contentDetail.dailyTrafficSearchClicks')}</h3>{data?.window&&<InfoTip label={$t('common.howReadChart')}>{$tj('contentDetail.dashedLinesMarkDaysChanges',{0:formatDate(data.window.start),1:formatDate(data.window.end),2:formatDate(data.ga4Cutoff),3:formatDate(data.gscCutoff)})}</InfoTip>}</div>
    {error?<p className="nr-error" role="alert">{$t('contentDetail.notLoadPageData')}</p>:!data?<ListSkeleton rows={3}/>:!hasData?<p className="text-muted-foreground">{$t('contentDetail.noTrafficSearchDataPage')}</p>:
     <div className="nr-chart-box" data-content-chart><ResponsiveContainer width="100%" height={220}><TrendChart as={LineChart} data={data.daily} margin={{top:16,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tickFormatter={(d:string)=>d.slice(5)} minTickGap={24} fontSize={11}/><YAxis yAxisId="v" fontSize={11} width={40} allowDecimals={false}/><YAxis yAxisId="c" orientation="right" fontSize={11} width={32} allowDecimals={false}/><Tooltip/><ChartLegend order={['views', 'clicks']} />
      {releases.filter(r=>data.window&&r.date>=data.window.start&&r.date<=data.window.end).map(r=><ReferenceLine key={r.id} yAxisId="v" x={r.date} stroke="var(--chart-1)" strokeDasharray="4 3" label={{value:r.no?$t('contentDetail.tLive',{0:r.no}):$t('common.live'),position:'top',fontSize:10,fill:'var(--muted-foreground)'}}/>)}
      <Line yAxisId="v" isAnimationActive={false} type="linear" dataKey="views" name={$t('contentDetail.trafficGa4Views')} stroke="var(--chart-3)" dot={false} connectNulls={false}/><Line yAxisId="c" isAnimationActive={false} type="linear" dataKey="clicks" name={$t('common.searchClicks')} stroke="var(--chart-2)" dot={false} connectNulls={false}/></TrendChart></ResponsiveContainer></div>}
    
   </section>
   <section className="space-y-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">{$t('contentDetail.tasksImpact')}</h3>{releases.length?<InfoTip label={$t('contentDetail.howImpactMeasured')}>{$tj('contentDetail.impactComparesEqualPeriodsBefore',{0:monthDay(releases[0].date)})}</InfoTip>:null}</div>
    {!linked.length?<p className="text-muted-foreground">{$t('contentDetail.noTaskChangedPageYet')}</p>:linked.map(t=>{const w=t.evidence!.work!,state=w.cancelledAt?null:workState(w,t.status),items=effectItems(w);return <div key={t.id} className="space-y-1 rounded-lg border border-border p-3" data-content-task={t.id}>
     <div className="flex flex-wrap items-center gap-2"><Link className="nr-link font-medium" to={`/actions/${t.id}`}>{t.evidence?.no?`T-${t.evidence.no} `:''}{t.title}</Link>{state?<Tag tone={stateTone[state]}>{getStateNames()[state]}</Tag>:<Tag tone="slate">{$t('contentDetail.cancelled')}</Tag>}<FoundBy source={taskSource(t)} className="ml-auto"/></div>
     {w.observeFrom?<p className="nr-footnote">{$tj('contentDetail.live',{0:formatDate(w.observeFrom)})}</p>:null}
     {items.map(i=><p key={i.day} className="text-xs">{i.result?effectLine(i.result):$t('contentDetail.dayResultsExpected',{0:i.day,1:i.expected})}</p>)}
    </div>;})}
    
   </section>
  </div>
 </DetailDrawer>;
}
