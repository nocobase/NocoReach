// @ts-nocheck
import { systemMessageText } from '../../shared/i18n/messages.js';
import { lastActivityAt } from '../../shared/task-activity.js';
import { summary } from './execution/effect.js';
import { canonicalUrl, pageIdentity } from '../../shared/page-identity.js';
import { tasksInOrder } from './execution/task-scan.js';
import { linkedPagesOf } from '../../shared/linked-pages.js';
// Ported from the classic NocoReach plugin (plugins/connections/server) with its logic unchanged; see docs/PORT-PLAN.md.

// What the local Agent and the online AI know about each other's side (2026-10-08 user decision, see
// docs/research/agent-context-sharing-proposal.md): each Agent run carries a short data summary of the page it works on
// (search, visits, audit issues, tracked keywords, earlier tasks on that page and their effect), and the daily analysis
// reads the tasks of the last 30 days. Only synced or saved data is read; nothing is fetched, nothing costs money.
const DAY=86400000;
const n=v=>Number(v||0).toLocaleString('en-US');
const pathOf=u=>{let p;try{p=new URL(String(u)).pathname;}catch{p=String(u||'').split(/[?#]/)[0];}return p.replace(/\/+$/,'')||'/';};
const hostOf=u=>{try{return new URL(String(u)).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}};
// GA4 rows carry `host` and GSC rows a full URL; rows without a host (older syncs) match any site. Addresses compare as
// the project's page identity says (shared/page-identity.ts), so a row for another address of the page counts.
const samePage=(url,page,host,identity)=>{const row=canonicalUrl(host&&String(page||'').startsWith('/')?`https://${String(host)}${page}`:String(page||''),identity),own=canonicalUrl(String(url||''),identity),h=hostOf(row),o=hostOf(own);return pathOf(row)===pathOf(own)&&(!h||!o||h===o);};
// One line per effect checkpoint (day 7, day 28), worded as the task page writes it (execution/effect.ts summary).
function effectLines(w){return ((w?.observation?.results)||[]).map(summary);}
// Where a task stands, in a few words.
function taskState(task,w){
 if(!w)return '还没开始';if(w.cancelledAt)return systemMessageText('common.closed');if(w.revert&&w.revert.state!=='failed')return '已撤回';
 const stage=w.flow?.stages?.[w.stageIndex||0];
 if(w.stage==='done')return w.observeFrom?'已上线，效果观察结束':systemMessageText('common.completed');
 if(stage?.kind==='observe')return '已上线，正在观察效果';
 if(w.archivedAt)return systemMessageText('common.closed');
 // Snoozed (execution/snooze.ts): what it waits for, and the day it comes back.
 if(w.snooze)return systemMessageText('messages.snoozedState',{0:w.snooze.day,1:w.snooze.reason||''});
 if(!w.flow)return '还没开始';
 return `进行中：${stage?.name||''}`;}
class TaskData{
 constructor(p){this.p=p;}
 // The project's latest 2,000 tasks, newest first: the ids in this order, then the rows by key (execution/task-scan.ts).
 async tasks(project){return tasksInOrder(this.p.db.getRepository('nrTasks'),project,{sort:['-createdAt'],limit:2000});}
 // The Agent's data summary, as text lines; empty when nothing is known.
 async forRun(project,{url,taskId}={}){
  const lines=[];let snaps=[];try{snaps=await this.p.sync.snapshots(project);}catch{snaps=[];}
  const get=k=>snaps.find(s=>s.key===k)?.payload,end=[...(get('history-search')||[]),...(get('history-web')||[])].map(r=>r.date).sort().at(-1);
  // A page on a host GA4 does not track (no row names it while others do) takes no host-less GA4 row: those are another site's.
  if(url){const identity=pageIdentity(await this.p.siteContent?.state?.(project).catch(()=>null)),path=pathOf(canonicalUrl(String(url),identity)),samePath=u=>pathOf(canonicalUrl(String(u||''),identity))===path,web=get('pages-28')||[],tracked=new Set(web.filter(r=>r.host).map(r=>String(r.host).toLowerCase().replace(/^www\./,''))),untracked=tracked.size>0&&!tracked.has(hostOf(url));
   const queries=(get('queries-28')||[]).filter(r=>samePage(url,r.page,undefined,identity)),page=web.find(r=>samePage(url,r.page,r.host,identity)&&!(untracked&&!r.host));
   if(queries.length){const clicks=queries.reduce((s,r)=>s+(Number(r.clicks)||0),0),imp=queries.reduce((s,r)=>s+(Number(r.impressions)||0),0),pos=imp?queries.reduce((s,r)=>s+(Number(r.position)||0)*(Number(r.impressions)||0),0)/imp:null;
    lines.push(`搜索（近 28 天）：点击 ${n(clicks)}，曝光 ${n(imp)}，点击率 ${imp?(clicks/imp*100).toFixed(1):'0'}%${pos?`，平均排名 ${pos.toFixed(1)}`:''}`);
    lines.push(`主要搜索词：${queries.slice().sort((a,b)=>(b.impressions||0)-(a.impressions||0)).slice(0,8).map(r=>`${r.keyword}（曝光 ${n(r.impressions)}，点击 ${n(r.clicks)}${r.position?`，第 ${Number(r.position).toFixed(1)} 位`:''}）`).join('；')}`);}
   if(page)lines.push(`访问（近 28 天）：浏览 ${n(page.views)}${page.conversions?`，关键事件 ${n(page.conversions)}`:''}`);
   const audit=await this.p.audit?.report?.(project).catch(()=>null);
   const issues=(audit?.issues||[]).filter(i=>(i.pages||[]).some(p=>samePath(p?.url||p))).map(i=>`${i.title}${i.severity==='critical'?'（严重）':i.severity==='warning'?'（警告）':''}`);
   if(issues.length)lines.push(`网站审计里这页的问题：${issues.join('；')}`);
   const rank=await this.p.rankTracking?.status?.(project).catch(()=>null);
   const ranked=(rank?.keywords||[]).filter(k=>k.latest?.url&&samePath(k.latest.url)).slice(0,10).map(k=>`${k.keyword} 第 ${k.latest.position||'100+'} 位${k.previous?`（上次 ${k.previous.position||'100+'}）`:''}`);
   if(ranked.length)lines.push(`排名跟踪：${ranked.join('；')}`);
   const earlier=(await this.tasks(project).catch(()=>[])).filter(t=>String(t.id)!==String(taskId)&&linkedPagesOf(t.evidence?.work).some(p=>samePath(p.url))).slice(0,5)
    .map(t=>{const w=t.evidence.work,e=effectLines(w);return `${t.evidence?.no?`T-${t.evidence.no} `:''}${t.title}（${taskState(t,w)}${e.length?`；${e.join('；')}`:''}）`;});
   if(earlier.length)lines.push(`这页以前的任务：${earlier.join('；')}`);
   if(!lines.length)lines.push('这页在已同步的数据里没有找到搜索和访问记录（可能是新页面，或 Google 还没接入）。');
  }else{
   const view=await this.p.dataViews?.search?.(project,{range:'28'}).catch(()=>null),t=view?.totals,pv=view?.previous;
   if(t)lines.push(`全站搜索（近 28 天）：点击 ${n(t.clicks)}，曝光 ${n(t.impressions)}${pv?`（前 28 天点击 ${n(pv.clicks)}，曝光 ${n(pv.impressions)}）`:''}`);
   const web=get('pages-28')||[],hosts=new Set(web.map(r=>r.host).filter(Boolean));if(web.length)lines.push(`访问最多的页面：${web.slice(0,5).map(r=>`${hosts.size>1&&r.host?r.host:''}${pathOf(r.page)}（浏览 ${n(r.views)}）`).join('；')}`);
  }
  if(lines.length&&end)lines.unshift(`数据截至 ${end}，来自 NocoReach 已同步的数据，只用于参考。`);
  return lines.join('\n');}
 // Bounded, explicitly selected business fields for task commands; never expose connection snapshots wholesale.
 async agentSnapshot(project){
  const snaps=await this.p.sync.snapshots(project),get=k=>snaps.find(s=>s.key===k)?.payload||[];
  const queries=get('queries-28'),pages=get('pages-28'),history=[...get('history-search'),...get('history-web')];
  const audit=await this.p.audit?.report?.(project).catch(()=>null);
  return {availableThrough:history.map(r=>r.date).filter(Boolean).sort().at(-1)||null,
   keywords:{items:queries.slice(0,100).map(r=>({keyword:r.keyword,page:r.page,clicks:r.clicks,impressions:r.impressions,position:r.position})),truncated:queries.length>100},
   pages:{items:pages.slice(0,100).map(r=>({url:r.page,views:r.views,sessions:r.sessions,conversions:r.conversions})),truncated:pages.length>100},
   audit:{items:(audit?.issues||[]).slice(0,100).map(i=>({title:i.title,severity:i.severity,pages:(i.pages||[]).slice(0,20).map(p=>typeof p==='string'?p:p.url)})),truncated:(audit?.issues||[]).length>100}};
 }
 // The daily analysis: the tasks active in the last 30 days (by the latest activity the task page shows), and any
 // still under observation.
 async recent(project,now=Date.now()){
  const since=new Date(now-30*DAY).toISOString();
  return (await this.tasks(project)).filter(t=>(lastActivityAt(t)||'')>=since||t.evidence?.work?.flow?.stages?.[t.evidence.work.stageIndex||0]?.kind==='observe').slice(0,30)
   .map(t=>{const w=t.evidence?.work;return {no:t.evidence?.no?`T-${t.evidence.no}`:null,title:t.title,playbook:w?.playbook?.name||null,page:linkedPagesOf(w)[0]?.url||null,state:taskState(t,w),effects:effectLines(w),opportunity:t.evidence?.insight?.id||null};});}
}
export { TaskData, effectLines, taskState, pathOf };