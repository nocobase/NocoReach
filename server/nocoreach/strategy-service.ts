// @ts-nocheck
import {rowsFor,opportunityState,insightPending,leadPriority} from '../../shared/strategy-pending.js';
import {taskOwner,taskWaiting} from '../../shared/task-pending.js';
import { systemMessageText } from '../../shared/i18n/messages.js';
import { newPageOf } from '../../shared/growth.js';
// Ported from the classic NocoReach plugin (plugins/connections/server) with its logic unchanged; see docs/PORT-PLAN.md.
import { randomUUID } from 'node:crypto';
import * as watch from './watch.js';
import * as board from './opportunity-board.js';
import { settleVerdicts } from './verdict-coverage.js';
// The language a verdict's reason is written in: the project's analysis language, passed by daily analysis.
const localeOf=v=>typeof v?.locale==='string'&&/^en/i.test(v.locale)?'en-US':'zh-CN';
import * as periods from './evidence-period.js';
import { playbookTitle, subjectInput } from './execution/task-title.js';
import { projectId, requireAccess } from './policy.js';
import { memoryForAI, MEMORY_SECTIONS } from './execution/memory.js';
import { projectWork } from './execution/model.js';
import { splitOf, pageKey } from '../../shared/opportunity-parts.js';
import { pageIdentity } from '../../shared/page-identity.js';
import { distinctPages, pageUrlsOf } from '../../shared/task-start.js';
import { planOf, scopeText, taskPart } from './opportunity-hand-off.js';
import { strategyPageState, wantsPageView } from './page-views.js';
import { ARCHIVE_KEEP_MS, archiveKey, isSlim, slimBatch, taskContext, withoutCatalog } from './analysis-evidence.js';
import { pagesById } from './execution/task-scan.js';
// Who created a task: it becomes the task's owner (2026-10-08).
const creator=ctx=>{const u=ctx?.auth?.user;return u?.id!=null&&u.kind!=='service'?{createdBy:{id:String(u.id),name:String(u.nickname||u.username||u.id)}}:{};};
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
function text(value,max,required=false){if(typeof value!=='string'||value.length>max||(required&&!value.trim()))fail(systemMessageText('strategy.checkInputLength'));return value.trim();}
function goalInput(v){return {intent:text(v.intent,3000,true),audience:text(v.audience,2000,true),focus:text(v.focus,3000,true),progress:text(v.progress,2000,true)};}
// signalKey: the 最新变化 a task was handed off from directly (2026-10-05), so the change then shows 已交给 Agent.
// AI's verdict on each change (2026-10-05): do (worth doing — every change an opportunity cites), watch (look again next
// time) or skip (nothing to do, e.g. good news); a change that only informs cannot be "do". Keyed by signal. A watch
// also says what it waits for and the day to decide by (2026-10-08, see watch.js).
function reviewsOf(list,signals,cards){const keys=new Map(signals.map(s=>[s.key,s])),cited=new Set(cards.flatMap(c=>c.signalIds||[])),out={};
 for(const r of Array.isArray(list)?list:[]){const s=keys.get(r?.key);if(!s||!['do','watch','skip'].includes(r.verdict))continue;const verdict=r.verdict==='do'&&!s.actionable?'watch':r.verdict;out[s.key]={verdict,reason:typeof r.reason==='string'?r.reason.trim().slice(0,200):'',...(verdict==='watch'&&typeof r.waitingFor==='string'&&r.waitingFor.trim()?{waitingFor:r.waitingFor.trim().slice(0,120)}:{}),...(verdict==='watch'&&typeof r.decideBy==='string'?{decideBy:r.decideBy.slice(0,10)}:{})};}
 // A rise on one source alone (topic-signals.ts, watchOnly) is watched until another source follows, unless skipped.
 for(const s of signals)if(s.watchOnly&&!cited.has(s.key)&&out[s.key]?.verdict!=='skip')out[s.key]={verdict:'watch',reason:out[s.key]?.reason||'',...(s.waitingFor?{waitingFor:String(s.waitingFor).slice(0,120)}:{}),...(out[s.key]?.decideBy?{decideBy:out[s.key].decideBy}:{})};
 for(const k of cited)if(keys.has(k))out[k]={verdict:'do',reason:out[k]?.verdict==='do'?out[k].reason:''};
 return out;}
// The page a hand-off is about (an http(s) address), kept on the task so its article can be found before it starts.
function pageInput(v){if(typeof v!=='string'||!v.trim()||v.length>2000)return undefined;try{const u=new URL(v.trim());return u.protocol==='https:'||u.protocol==='http:'?u.href:undefined;}catch{return undefined;}}
// Every page a hand-off concerns (2026-10-29: an audit issue's affected pages, the pages ticked on a data page), kept on
// the task as `evidence.pages` so the start card knows where the change goes and Performance shows them all.
const pagesInput=v=>distinctPages((Array.isArray(v)?v.slice(0,100):[]).map(pageInput));
// `entry`: the page a person handed the task off from (a path such as /data/github), shown as where it was found.
// The task's short reason in one or two plain sentences (evidence.why, 2026-10-23): what the task page's Why card shows
// first. Optional; Markdown and line breaks are flattened, and anything past 300 characters is dropped.
const whyInput=v=>{if(typeof v!=='string')return '';const t=v.replace(/[*_`#>]/g,'').replace(/\s+/g,' ').trim();return t.length>300?'':t;};
function proposalInput(v){const page=pageInput(v.page),pages=pagesInput(v.pages),why=whyInput(v.why),subject=subjectInput(v.subject);return {title:text(v.title,200,true),brief:text(v.brief,20000,true),...(why?{why}:{}),...(subject?{subject}:{}),...(typeof v.signalKey==='string'&&v.signalKey.trim()?{signalKey:v.signalKey.trim().slice(0,200)}:{}),...(page?{page}:{}),...(pages.length?{pages}:{}),...(typeof v.entry==='string'&&/^\/[\w\-/]{1,200}$/.test(v.entry)?{entry:v.entry}:{})};}
// A new page has no address yet: it goes by the section and the pages to link from (shared/growth.ts newPageOf).
const newPageInput=v=>{const page=newPageOf(v.newPage);return page?{newPage:page,target:''}:{};};
// A change made off the site (a list, a review, a community) says where, in a line (2026-11-10).
const offsiteInput=v=>typeof v.offsite==='string'&&v.offsite.trim()&&!(typeof v.target==='string'&&v.target.trim())&&!newPageOf(v.newPage)?{offsite:v.offsite.trim().slice(0,200)}:{};
function insightInput(v){return {...board.assessment(v),...newPageInput(v),...offsiteInput(v),...(v.lead===true?{lead:true}:{}),signalIds:(Array.isArray(v.signalIds)?v.signalIds:[]).filter(x=>typeof x==='string').slice(0,10).map(x=>x.slice(0,200)),title:text(v.title,200,true),...(typeof v.reason==='string'&&v.reason.trim()?{reason:v.reason.trim().slice(0,300)}:{}),observation:text(v.observation,2000,true),meaning:text(v.meaning,2000,true),evidenceText:text(v.evidenceText,3000,true),limitation:text(v.limitation,2000,true),suggestion:text(v.suggestion,3000,true),objective:text(v.objective,1000,true),source:['website','search','market','mixed'].includes(v.source)?v.source:'mixed'};}
function initial(){return {revision:0,goal:null,goalHistory:[],proposals:[],operations:[]};}
function resultEvidence(source){return {capturedAt:source.capturedAt,availableThrough:null,periodDays:source.day||28,searchQueries:[],pages:[],industryCandidates:[],limitations:[systemMessageText('results.sourceEvidenceOnly')]};}
function evidenceFrom(snapshots,candidates,now,requestedDays=28){
 const days=periods.periodDays(requestedDays);
 const get=key=>snapshots.find(s=>s.key===key)?.payload;
 const p=get('project')||{};
 const summary=(key,fields)=>periods.summarize(get(key)||[],fields,p.end,days);
 const safeRows=(key,fields)=>{const rows=get(key);return (Array.isArray(rows)?rows:[]).slice(0,20).map(row=>Object.fromEntries(fields.filter(f=>typeof row[f]==='string'||typeof row[f]==='number').map(f=>[f,row[f]])));};
 return {analysisVersion:2,capturedAt:now,availableThrough:p.end||null,periodDays:days,githubReferral:summary('history-github-referral',['sessions','views','conversions']),summary:{web:summary('history-web',['views','sessions','conversions']),search:summary('history-search',['clicks','impressions'])},
  searchQueries:safeRows(`queries-${days}`,['keyword','page','clicks','impressions','position']),
  pages:safeRows(`pages-${days}`,['page','views','conversions']),
  industryCandidates:candidates.slice(0,20).map(c=>({keyword:c.keyword,source:c.payload?.source||'DataForSEO',retrievedAt:c.payload?.retrievedAt||null,market:c.payload?.spec?.locationCode||null,volume:c.payload?.item?.volume??null})),
  limitations:[systemMessageText('strategy.syncedDataSavedCandidatesUsed'),systemMessageText('strategy.up20Pages20Queries'),systemMessageText('strategy.metricsMetricsComparableTrueJudged'),systemMessageText('strategy.publicContentCoverageFollowsPublicsources'),systemMessageText('strategy.ga4KeyEventsNot')]};
}
// Project memory is user-maintained background shared by the online AI and, later, the local agent brief.
// 记忆 (项目知识): the shared reader gives section titles with their text; older projects are read from their fields.
const memoryFields=[systemMessageText('aiQuestions.project'),...MEMORY_SECTIONS.map(s=>s[1])];
const projectMemory=project=>memoryForAI(project);
// How old the latest analysis may be for a hand-off of one of its changes to stand on it instead of a new one: the
// daily analysis runs once a day.
const HAND_OFF_ANALYSIS_MS=36*60*60*1000;
class StrategyService{
 constructor(plugin){this.p=plugin;}
 repo(){return this.p.db.getRepository('nrSnapshots');}
 async row(id,transaction){return this.repo().findOne({filter:{key:`strategy:${id}`},transaction});}
 async state(id){return (await this.row(id))?.get('payload')||initial();}
 // `opts.skills`: the daily analysis runs the analysis scheme's Skills too (signals.ts current).
 async context(id,requestedDays=28,opts={}){
  const days=periods.periodDays(requestedDays);
  const project=await this.p.project(id);let snapshots=[],candidates=[],warnings=[];
  try{snapshots=await this.p.sync.snapshots(id);}catch{warnings.push(systemMessageText('strategy.syncedDataNotAvailableRight'));}
  try{candidates=(await this.p.db.getRepository('nrKeywordCandidates').find({filter:{projectId:id},sort:'-createdAt',limit:20})).map(r=>r.toJSON());}catch{warnings.push(systemMessageText('strategy.keywordCandidatesNotAvailableRight'));}
  const evidence=evidenceFrom(snapshots,candidates,new Date().toISOString(),days);evidence.limitations.push(...warnings);
  // Signals (SPEC §9) are the basis of analysis version 3; every suggestion must cite at least one of them.
  // Changes being watched are always passed on, whatever their size (watch.js).
  try{if(this.p.signals){const keep=new Set(watch.activeKeys(await this.state(id)));evidence.signals=await this.p.signals.current(id,keep,opts);evidence.analysisVersion=3;}}catch{evidence.limitations.push(systemMessageText('strategy.signalCalculationNotAvailableRight'));}
  try{evidence.publicSources=(await this.p.sources.state(id)).sources.filter(s=>s.status==='ready').slice(-8).map(s=>({id:s.id,kind:s.kind,url:s.url,title:s.title,capturedAt:s.capturedAt,revision:s.revision,warnings:s.warnings,...(s.kind==='github'?{marketing:periods.starEvidence(s,s.capturedAt?.slice(0,10),days)}:{}),items:s.items.filter(i=>s.kind!=='github'||i.type==='repository').slice(0,12).map(i=>({...i,text:i.text?.slice(0,2000)}))}));}catch{evidence.publicSources=[];evidence.limitations.push(systemMessageText('strategy.readingPublicSourcesNotAvailable'));}
  // Only when GitHub Traffic is really missing (it used to be said even with a token).
  const gh=await this.p.github?.state(id).catch(()=>null);if(gh?.repo&&!gh.token)evidence.limitations.push(systemMessageText('strategy.githubRepositoryViewsNotAuthorized'));
  evidence.limitations.push(systemMessageText('strategy.publicMaterialContextTakesUp'));
  return {project:{id:project.id,domains:project.domains,...projectMemory(project)},evidence};
 }
 async mutate(id,v,fn){return this.p.db.sequelize.transaction(async transaction=>{
  await this.p.db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))',{replacements:{key:`nocoreach-strategy:${id}`},transaction});
  const row=await this.row(id,transaction),state=row?.get('payload')||initial();
  if(typeof v.requestId!=='string'||!/^[-a-zA-Z0-9]{20,80}$/.test(v.requestId))fail(systemMessageText('strategy.invalidRequestIdMessage'));
  state.operations ||= [];
  if(state.operations.includes(v.requestId))return state;
  if(v.action==='approve'&&state.proposals.find(p=>p.id===v.proposalId)?.taskId)return state;
  if(!Number.isInteger(v.revision)||v.revision!==state.revision)fail(systemMessageText('strategy.contentUpdatedAnotherWindowRefresh'),409);
  await fn(state,transaction);board.number(state);state.revision++;state.operations.push(v.requestId);
  if(row)await this.repo().update({filterByTk:row.id,values:{payload:state},transaction});
  else await this.repo().create({values:{key:`strategy:${id}`,payload:state},transaction});
  return state;
 });}
 async saveGoal(id,v,ctx){const fields=goalInput(v);return this.mutate(id,v,async state=>{
  const goal={...fields,version:(state.goal?.version||0)+1,confirmedAt:new Date().toISOString(),confirmedBy:String(ctx.auth.user.id)};
  if(state.goal)state.goalHistory.push(state.goal);state.goal=goal;
 });}
 async saveProposal(id,v){const fields=proposalInput(v);return this.mutate(id,v,async state=>{
  if(!state.goal)fail(systemMessageText('strategy.confirmGoalFirst'),409);
  if(state.proposals.length>=100)fail(systemMessageText('strategy.currentPilotSavesUp100'),409);
  state.proposals.unshift({...fields,id:randomUUID(),status:'review',goalVersion:state.goal.version,goal:state.goal,createdAt:new Date().toISOString()});
 });}
 async saveInsights(id,v,ctx,trustedContext){
  if(!Array.isArray(v.insights)||v.insights.length>12)fail(systemMessageText('strategy.insightFormatIncompleteGenerateAgain'));
  const cards=v.insights.map(insightInput);let context;
  if(trustedContext){context=trustedContext;}else if(v.evidenceToken){context=await ctx?.cache.get(`nr-analysis:${id}:${ctx.auth.user.id}:${v.evidenceToken}`);if(!context)fail(systemMessageText('strategy.analysisBasisExpiredAnalyzeAgain'),409);}else context=await this.context(id,v.periodDays);
  const available=new Set([...(context.evidence.summary?.web.days?['ga4']:[]),...(context.evidence.summary?.search.days?['gsc']:[]),...(context.evidence.industryCandidates?.length?['keywords']:[]),...(context.evidence.publicSources||[]).map(s=>s.id)]);
  const signalKeys=new Set((context.evidence.signals?.items||[]).map(s=>s.key));for(const s of context.evidence.signals?.items||[])available.add(s.source);
  for(const c of cards)c.sources=c.sources.filter(s=>available.has(s));
  // An opportunity is a growth point (2026-11-10): it must cite a growth change, and carries the growth of the first one
  // it cites, as the server computed it (shared/growth.ts); the model's own figures are never stored as growth.
  if(context.evidence.signals){const growthBy=new Map((context.evidence.signals.items||[]).filter(s=>s.actionable&&s.growth).map(s=>[s.key,s.growth])),skillBy=new Map((context.evidence.signals.items||[]).filter(s=>s.skill?.id).map(s=>[s.key,{id:String(s.skill.id),name:String(s.skill.name||'')}]));
   // One a Skill found names it (skill-analysis.ts): its detail links to the Skill, and the Skill goes to the Agent with it.
   for(const c of cards){c.signalIds=c.signalIds.filter(k=>signalKeys.has(k));const first=c.signalIds.find(k=>growthBy.has(k));if(first){c.growth=growthBy.get(first);if(skillBy.has(first))c.skill=skillBy.get(first);}}
   cards.splice(0,cards.length,...cards.filter(c=>c.growth));}
  const observations=(Array.isArray(v.observations)?v.observations:[]).filter(o=>typeof o==='string'&&o.trim()).slice(0,5).map(o=>o.trim().slice(0,300));
  const reviews=(Array.isArray(v.sourceReviews)?v.sourceReviews:[]).filter(r=>available.has(r.sourceId)&&typeof r.reason==='string').slice(0,12).map(r=>({sourceId:r.sourceId,reason:r.reason.slice(0,1000),result:['opportunity','no_signal','insufficient'].includes(r.result)?r.result:'insufficient'}));
  const signalReviews=reviewsOf(v.signalReviews,context.evidence.signals?.items||[],cards),maxDays=context.evidence.signals?.analysisSnapshot?.config?.watchDays??(await this.p.analysisRules?.config(id).catch(()=>null))?.watchDays;
  return this.mutate(id,v,async(state,transaction)=>{const now=new Date().toISOString(),items=board.withoutIgnored(state,board.mergeCards(state,cards,now,randomUUID));state.insightHistory ||= [];if(state.insights){await this.archive(id,state.insights,transaction);state.insightHistory.unshift(slimBatch(state.insights));}
   const signals=context.evidence.signals?.items||[];watch.enforceDeadlines(state,signalReviews,now);
   // The opportunity the first observation is about (the model marks it `lead`), shown beside it on Insights. It ranks
   // first among the batch's trending opportunities on Opportunities too: it takes the highest priority they have.
   const lead=observations.length?items.find(c=>c.lead):null;for(const c of items)delete c.lead;
   const raised=lead?leadPriority(lead,items):undefined;if(raised)lead.priority=raised;
   state.insights={generatedAt:now,evidence:withoutCatalog(context.evidence),items,sourceReviews:reviews,observations,signalReviews,...(lead?{leadId:lead.id}:{})};
   settleVerdicts(state,await this.coverTasks(id,transaction),now,randomUUID,localeOf(v),await this.pageIdentity(id,transaction));
   watch.applyVerdicts(state,{signals,reviews:signalReviews,cards:state.insights.items,now,maxDays});watch.endMissing(state,{signals,missing:context.evidence.signals?.missing||[],now});});
 }
 // One change judged on request (洞察 › 最新变化 › 让 AI 现在判断) for an analysis made before every change got a verdict.
 async reviewSignal(id,v){const fallbackDays=(await this.p.analysisRules?.config(id).catch(()=>null))?.watchDays;return this.mutate(id,v,async(state,transaction)=>{const maxDays=state.insights?.evidence?.signals?.analysisSnapshot?.config?.watchDays??fallbackDays;const s=(state.insights?.evidence?.signals?.items||[]).find(x=>x.key===v.signalKey);if(!s)fail(systemMessageText('dailyAnalysis.changeNoLongerLatestAnalysis'),404);
  const now=new Date().toISOString(),got=watch.enforceDeadlines(state,reviewsOf([{key:s.key,verdict:v.verdict,reason:v.reason,waitingFor:v.waitingFor,decideBy:v.decideBy}],[s],[]),now),r=got[s.key];if(!r)fail(systemMessageText('strategy.incompleteVerdictFormat'));state.insights.signalReviews={...(state.insights.signalReviews||{}),[s.key]:r};
  settleVerdicts(state,await this.coverTasks(id,transaction),now,randomUUID,localeOf(v),await this.pageIdentity(id,transaction));
  watch.applyVerdicts(state,{signals:[s],reviews:{[s.key]:state.insights.signalReviews[s.key]},cards:state.insights.items||[],now,maxDays});});}
 // Several at once: the changes the analysis left without a verdict, filled in afterwards.
 async reviewSignals(id,v){const fallbackDays=(await this.p.analysisRules?.config(id).catch(()=>null))?.watchDays;return this.mutate(id,v,async(state,transaction)=>{const maxDays=state.insights?.evidence?.signals?.analysisSnapshot?.config?.watchDays??fallbackDays;const signals=state.insights?.evidence?.signals?.items||[];const now=new Date().toISOString(),known=state.insights?.signalReviews||{},got=reviewsOf((Array.isArray(v.reviews)?v.reviews:[]).map(r=>({key:r?.signalKey??r?.key,verdict:r?.verdict,reason:r?.reason,waitingFor:r?.waitingFor,decideBy:r?.decideBy})),signals,[]);
  for(const k of Object.keys(got))if(known[k])delete got[k];watch.enforceDeadlines(state,got,now);
  if(state.insights){state.insights.signalReviews={...got,...known};settleVerdicts(state,await this.coverTasks(id,transaction),now,randomUUID,localeOf(v),await this.pageIdentity(id,transaction));
   const settled=Object.fromEntries(Object.keys(got).map(k=>[k,state.insights.signalReviews[k]]));watch.applyVerdicts(state,{signals,reviews:settled,cards:state.insights.items||[],now,maxDays});}});}
 // Which of the project's addresses are one page (shared/page-identity.ts), from what Website content read.
 async pageIdentity(id,transaction){try{return pageIdentity((await this.repo().findOne({filter:{key:`site-content:${id}`},transaction}))?.get('payload'));}catch{return null;}}
 // The project's tasks, for what already covers a change (verdict-coverage.ts); none when they cannot be read.
 async coverTasks(id,transaction){try{return (await this.p.db.getRepository('nrTasks').find({filter:{projectId:id},limit:5000,transaction})).map(t=>t.toJSON?t.toJSON():t);}catch{return [];}}
 // 忽略 on a change judged worth doing that has no opportunity of its own (2026-10-08, user: those rows had 交给 Agent but
 // no 忽略). The decision is kept by the change's key, which stays the same from day to day: later analyses show it as
 // 已忽略 and raise no opportunity on it alone; status pending (恢复) takes the decision back.
 async decideSignal(id,v){return this.mutate(id,v,async state=>{const key=typeof v.signalKey==='string'?v.signalKey.slice(0,300):'';
  if(!key||!(state.insights?.evidence?.signals?.items||[]).some(s=>s.key===key))fail(systemMessageText('dailyAnalysis.changeNoLongerLatestAnalysis'),404);if(!['ignored','pending'].includes(v.status))fail(systemMessageText('strategy.invalidStatus'));
  state.signalMeta ||= {};const now=new Date().toISOString();if(v.status==='ignored'){state.signalMeta[key]={status:'ignored',at:now};watch.ignore(state,key,now);}else{delete state.signalMeta[key];watch.restore(state,key);}});}
 async reviewOpportunity(id,v){return this.mutate(id,v,async state=>{if(!board.allCards(state).some(c=>c.id===v.insightId))fail(systemMessageText('strategy.opportunityNotFound'),404);if(v.priority!==undefined&&!board.priorities.includes(v.priority))fail(systemMessageText('strategy.invalidPriority'));if(v.status!==undefined&&!board.statuses.includes(v.status))fail(systemMessageText('strategy.invalidStatus'));if(v.priority===undefined&&v.status===undefined)fail(systemMessageText('strategy.pickWhatAdjust'));state.opportunityMeta ||= {};const old=state.opportunityMeta[v.insightId]||{},at=new Date().toISOString();state.opportunityMeta[v.insightId]={...old,...(v.priority!==undefined?{priority:v.priority}:{}),...(v.status!==undefined?{status:v.status,...(v.status==='pending'?{restoredAt:at}:{ignoredAt:at})}:{}),reviewedAt:at};});}
 // The places of an opportunity to hand off one by one (opportunity-hand-off.ts); empty when it is one task. Reads
 // with the caller's transaction, if any.
 async planFor(id,state,card,batch,ctx,transaction){
  const signals=batch?.evidence?.signals?.items||[];if(card?.resultSource||!splitOf(card,signals).length)return [];
  const site=await this.repo().findOne({filter:{key:`site-content:${id}`},transaction}).then(r=>r?.get('payload')||null,()=>null);
  const ids=[...new Set(state.proposals.filter(p=>p.taskId&&p.insight?.id===card.id).map(p=>String(p.taskId)))];
  const tasks=(await Promise.all(ids.map(t=>this.p.db.getRepository('nrTasks').findOne({filter:{id:t,projectId:id},transaction})))).filter(Boolean).map(t=>t.toJSON?t.toJSON():t);
  let targets=[];try{targets=this.p.articleTargets?.list(String(id))?.targets||[];}catch{targets=[];}
  // Each place's task is titled by its playbook (task-title.ts).
  const playbooks=await this.p.taskExecution?.playbooks.list(String(id),transaction).then(l=>l.playbooks,()=>[])||[];
  return planOf({card,signals,site,proposals:state.proposals,tasks,targets,playbooks,locale:ctx?.getCurrentLocale?.()||'zh-CN'});
 }
 // What a hand-off without an opportunity stands on (keyword, search and data-page hand-offs, a change on Insights): the
 // latest analysis when it holds the change, else the analysis computed now. A task keeps only the change it cites, so a
 // hand-off that cites none needs nothing, and an opportunity's hand-off takes its batch's evidence inside the transaction
 // (computing an analysis can call the model for custom rules).
 async handOffContext(id,v,fields){if(v.insightId||!fields.signalKey)return null;const latest=await this.state(id).then(s=>s?.insights,()=>null);
  const holds=e=>(e?.signals?.items||[]).some(s=>s.key===fields.signalKey),recent=Math.abs(Date.now()-Date.parse(latest?.generatedAt||''))<HAND_OFF_ANALYSIS_MS;
  if(recent&&holds(latest?.evidence))return {evidence:latest.evidence};
  // An analysis computed now that no longer holds the change the person handed off (it faded) leaves the task the one
  // they saw on Insights, whatever its age.
  const fresh=await this.context(id);return holds(fresh?.evidence)||!holds(latest?.evidence)?fresh:{evidence:latest.evidence};}
 // An analysis leaving the state keeps its whole evidence here, once; older archives than ARCHIVE_KEEP_MS go.
 async archive(id,batch,transaction){if(!batch?.generatedAt||!batch.evidence||isSlim(batch.evidence))return;
  const key=archiveKey(id,batch.generatedAt),old=await this.repo().findOne({filter:{key},transaction});
  if(!old)await this.repo().create({values:{key,payload:batch.evidence},transaction});
  const cutoff=new Date(Date.now()-ARCHIVE_KEEP_MS).toISOString();
  for(const row of await this.repo().find({filter:{key:{$like:`${archiveKey(id,'')}%`}},fields:['id','key'],transaction}))if(String(row.get('key')).slice(archiveKey(id,'').length)<cutoff)await this.repo().destroy({filterByTk:row.get('id'),transaction});}
 /** An earlier analysis's whole evidence, while it is kept. */
 async archived(id,generatedAt){return (await this.repo().findOne({filter:{key:archiveKey(id,generatedAt)}}))?.get('payload')||null;}
 // One-time slimming after an upgrade, idempotent, runs at start (analysis-evidence.ts): each earlier analysis archived
 // and cut down, the current one without its rule catalog, plans without evidence, tasks with their cited signals only.
 async slimAll(){for(const id of await this.p.projectIds()){try{await this.slimProject(String(id));}catch(e){this.p.app?.logger?.warn('NocoReach analysis evidence not slimmed',{projectId:String(id),message:e.message});}}}
 async slimProject(id){
  await this.p.db.sequelize.transaction(async transaction=>{
   await this.p.db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))',{replacements:{key:`nocoreach-strategy:${id}`},transaction});
   const row=await this.row(id,transaction),state=row?.get('payload');
   if(!state)return;let changed=false;const cutoff=new Date(Date.now()-ARCHIVE_KEEP_MS).toISOString();
   // Analyses older than the archive keeps are cut down without an archive, as they would have been pruned.
   const history=[];for(const b of state.insightHistory||[]){if(b?.evidence&&!isSlim(b.evidence)){if(String(b.generatedAt||'')>=cutoff)await this.archive(id,b,transaction);history.push(slimBatch(b));changed=true;}else history.push(b);}
   if(changed)state.insightHistory=history;
   if(state.insights?.evidence){const e=withoutCatalog(state.insights.evidence);if(e!==state.insights.evidence){state.insights.evidence=e;changed=true;}}
   for(const p of state.proposals||[])if(p&&'evidence' in p){delete p.evidence;changed=true;}
   if(changed)await this.repo().update({filterByTk:row.id,values:{payload:state},transaction});
  });
  // Each task in a short transaction of its own under its task lock, read again inside it, so a step a runner or timer
  // saves meanwhile is never written back over; `silent` keeps updatedAt, which orders Agent queues and Done.
  const tasks=this.p.db.getRepository('nrTasks'),due=[];
  for await(const page of pagesById(tasks,{filter:{projectId:id},fields:['id','evidence']}))for(const t of page){const e=t.get?t.get('evidence'):t.evidence;if(e?.context&&!isSlim(e.context)&&e.context.signals)due.push(String(t.get?t.get('id'):t.id));}
  if(due.length)this.p.app?.logger?.info('NocoReach analysis evidence slimmed',{projectId:String(id),tasks:due.length});
  for(const taskId of due)await this.p.taskExecution.lock(String(id),taskId,async tx=>{const t=await tasks.findOne({filter:{id:taskId,projectId:id},transaction:tx});const e=t?.get?t.get('evidence'):t?.evidence;if(!e?.context||isSlim(e.context))return;const context=taskContext(e.context,e);if(context!==e.context)await tasks.update({filterByTk:taskId,values:{evidence:{...e,context}},silent:true,transaction:tx});});
 }
 // Hand off to agent on an opportunity with several places: what the confirmation dialog lists.
 async handOffPlan(id,v,ctx){const state=await this.state(id);const batch=[state.insights,...(state.insightHistory||[])].find(b=>b?.items.some(i=>i.id===v.insightId));const card=batch?.items.find(i=>i.id===v.insightId);if(!card)fail(systemMessageText('strategy.opportunityNotFound'),404);return {parts:await this.planFor(id,state,card,batch,ctx)};}
 // `linkPages` (2026-12-02, a hand-off from a page of Website content): the pages picked, saved with the new task as its
 // related pages; one that cannot be linked refuses the hand-off before anything is created, so it can be sent again.
 async confirmDirection(id,v,ctx){const fields=proposalInput(v),objective=text(v.objective,1000,true),context=await this.handOffContext(id,v,fields);
  // Only the list read here is saved: nothing in the request names the related pages the task is created with.
  const linked=v.linkPages!==undefined&&!v.insightId?await this.p.taskExecution.linkablePages(String(id),v.linkPages):[];
  return this.mutate(id,v,async(state,transaction)=>{
  const batch=[state.insights,...(state.insightHistory||[])].find(b=>b?.items.some(i=>i.id===v.insightId));
  const insight=v.insightId?state.resultOpportunities?.find(i=>i.id===v.insightId)||batch?.items.find(i=>i.id===v.insightId):null;
  if(v.insightId&&!insight)fail(systemMessageText('strategy.opportunityNotExistCheckOpportunity'),409);
  // An opportunity with several places becomes one task per place: the ones ticked in the dialog (`parts`), or every
  // place without a task when none are named (a conversation's hand-off). Each task gets its place's title, page and
  // playbook, and a brief that says it is one of several; its proposal keeps no copy of the evidence.
  const plan=insight?await this.planFor(id,state,insight,batch,ctx,transaction):[];
  if(plan.length){
   if(v.parts!==undefined&&(!Array.isArray(v.parts)||v.parts.length>20||v.parts.some(k=>typeof k!=='string')))fail(systemMessageText('strategy.checkInputLength'));
   const open=plan.filter(p=>!p.task),chosen=v.parts===undefined?open:open.filter(p=>v.parts.includes(p.key));
   if(!chosen.length)fail(systemMessageText('opportunityTasks.nothingToHandOff'),409);
   if(state.proposals.length+chosen.length>100)fail(systemMessageText('strategy.currentPilotSavesUp100'),409);
   const locale=ctx?.getCurrentLocale?.()||'zh-CN',siblings=plan.filter(p=>p.task||chosen.includes(p)),{page:_page,pages:_pages,...rest}=fields;
   for(const part of chosen){const at=new Date().toISOString(),scope=scopeText(insight,part,siblings.filter(p=>p!==part),locale);
    const proposal={...rest,title:part.title,subject:part.label,brief:`${scope}\n\n${fields.brief}`.slice(0,20000),objective,id:randomUUID(),status:'approved',goalVersion:null,goal:null,insight,evidence:batch.evidence,part:taskPart(part),...(part.url?{page:part.url}:{}),createdAt:at};
    const task=await this.createDirectionTask(id,proposal,{...v,playbookId:part.playbookId},ctx,transaction);
    const {evidence:_evidence,...slim}=proposal;state.proposals.unshift({...slim,taskId:task.id,taskNo:task.get?.('evidence')?.no,approvedAt:at});}
   return;
  }
  if(state.proposals.length>=100)fail(systemMessageText('strategy.currentPilotSavesUp100'),409);
  const proposal={...fields,objective,id:randomUUID(),status:'approved',goalVersion:null,goal:null,insight:insight||null,evidence:insight?.resultSource?resultEvidence(insight.resultSource):insight?batch.evidence:context?.evidence,...(insight?.resultSource?{resultSource:insight.resultSource}:{}),createdAt:new Date().toISOString()};
  const task=await this.createDirectionTask(id,proposal,v,ctx,transaction,linked);
  const {evidence:_evidence,...slim}=proposal;state.proposals.unshift({...slim,taskId:task.id,taskNo:task.get?.('evidence')?.no,approvedAt:new Date().toISOString()});
 });}
 // Pages in two places (2026-10-29): a task changes where most of its pages are, and its start card's Create separate
 // tasks hands the rest off, one task per group the card names (each article alone, the site's pages together), with
 // the task's brief, opportunity and playbook. They are siblings through their proposals (`group`, the first task's
 // proposal or `task:<id>`); the task itself is not changed and, when it starts, names the pages it keeps.
 async splitTask(id,v,ctx){const source=await this.p.taskExecution.task(String(id),String(v.taskId)),e=source.evidence||{},w=projectWork(source);
  if(w.flow||w.plan||w.stage!=='plan'||w.cancelledAt||w.archivedAt)fail(systemMessageText('taskExecution.taskStarted'),409);
  const identity=await this.pageIdentity(id),own=new Set(pageUrlsOf({task:source,work:w,pageIdentity:identity}).map(u=>pageKey(u,identity))),groups=Array.isArray(v.groups)?v.groups:[];
  const lists=groups.slice(0,10).map(g=>({pages:distinctPages(Array.isArray(g?.pages)?g.pages:[],undefined,identity),subject:subjectInput(g?.subject)}));
  if(!lists.length||lists.length!==groups.length||lists.some(g=>!g.pages.length))fail(systemMessageText('strategy.checkInputLength'));
  if(lists.some(g=>g.pages.some(u=>!own.has(pageKey(u,identity)))))fail(systemMessageText('taskPages.notOwnPages'),409);
  return this.mutate(id,v,async(state,transaction)=>{
   if(state.proposals.length+lists.length>100)fail(systemMessageText('strategy.currentPilotSavesUp100'),409);
   const from=state.proposals.find(p=>p.id===e.proposalId),group=from?(from.group||from.id):`task:${source.id}`,locale=ctx?.getCurrentLocale?.()||'zh-CN';
   const objective=String(from?.objective||e.objective||source.title||'').slice(0,1000),brief=String(from?.brief||source.brief||'');
   for(const g of lists){const at=new Date().toISOString(),scope=systemMessageText('taskPages.splitScope',{0:Number.isInteger(e.no)?`T-${e.no}`:source.title},locale);
    const proposal={title:String(source.title||'').slice(0,200),...(g.subject?{subject:g.subject}:{}),brief:`${scope}\n${g.pages.map(u=>`- ${u}`).join('\n')}\n\n${brief}`.slice(0,20000),objective,...(e.why?{why:e.why}:{}),id:randomUUID(),status:'approved',goalVersion:null,goal:null,insight:e.insight||null,evidence:from?.evidence||e.context||null,...(e.resultSource?{resultSource:e.resultSource}:{}),page:g.pages[0],pages:g.pages,group,...(e.entry?{entry:e.entry}:{}),createdAt:at};
    const task=await this.createDirectionTask(id,proposal,{playbookId:v.playbookId},ctx,transaction);
    const {evidence:_evidence,...slim}=proposal;state.proposals.unshift({...slim,taskId:task.id,taskNo:task.get?.('evidence')?.no,approvedAt:at});}
  });}
 // A hand-off that names its subject gets an automatic title, "<playbook>: <subject>" in the request's language, and
 // keeps the subject so another playbook chosen before the start retitles it (task-title.ts); without a playbook the
 // title it was sent stays.
 // `linked`: the related pages TaskService.linkablePages read for the hand-off, never taken from the request.
 async createDirectionTask(id,proposal,v,ctx,transaction,linked=[]){const locale=ctx?.getCurrentLocale?.()||undefined,playbookId=typeof v.playbookId==='string'&&/^[a-z0-9-]{1,60}$/.test(v.playbookId)?v.playbookId:'';
  const playbook=proposal.subject&&playbookId?await this.p.taskExecution?.playbooks.get(String(id),playbookId,transaction).catch(()=>null):null;
  if(playbook)proposal.title=playbookTitle(playbook,proposal.subject,locale);
  // The related pages picked at the hand-off are the task's from its start, each a line in Activity as Related pages
  // writes it.
  const by=creator(ctx),work=linked.length?(()=>{const w=projectWork({status:systemMessageText('common.pending'),evidence:by}),at=new Date().toISOString();w.linkedPages=linked;w.history.push(...linked.map(p=>({at,actor:by.createdBy?.id,action:'linkPage',stage:w.stage,step:w.step,note:p.title||p.url})));return w;})():null;
  return this.p.db.getRepository('nrTasks').create({values:{projectId:id,taskKey:`strategy:${proposal.id}`,title:proposal.title,brief:systemMessageText('messages.goal',{0:proposal.objective,1:proposal.brief},ctx?.getCurrentLocale?.()),status:systemMessageText('common.pending'),evidence:{source:systemMessageText('strategy.aiOpportunityActionConfirmedPerson'),objective:proposal.objective,...((proposal.why||whyInput(proposal.insight?.reason))?{why:proposal.why||whyInput(proposal.insight?.reason)}:{}),insight:proposal.insight,context:taskContext(proposal.evidence,proposal),proposalId:proposal.id,...(proposal.signalKey?{signalKey:proposal.signalKey}:{}),...(proposal.page?{page:proposal.page}:{}),...(proposal.pages?.length?{pages:proposal.pages}:{}),...(proposal.part?{part:proposal.part}:{}),...(proposal.entry?{entry:proposal.entry}:{}),...(proposal.resultSource?{resultSource:proposal.resultSource}:{}),...(proposal.subject?{autoTitle:{subject:proposal.subject,...(locale?{locale}:{})}}:{}),...by,...(work?{work}:{}),...(typeof v.playbookId==='string'&&/^[a-z0-9-]{1,60}$/.test(v.playbookId)?{suggestedPlaybook:v.playbookId}:{})}},transaction});}
 // Short task numbers (T-1, T-2 …): task record ids are long generated numbers, so each new task gets the next number
 // of its project when it is created — one hook for every place that creates tasks; kept in evidence.no.
 async numberTask(model,options){
  const e=model.get('evidence')||{};if(Number.isInteger(e.no))return;const project=String(model.get('projectId')||'');if(!project)return;const transaction=options?.transaction;
  if(transaction)await this.p.db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))',{replacements:{key:`nocoreach-taskno:${project}`},transaction});
  const key=`task-numbers:${project}`,row=await this.repo().findOne({filter:{key},transaction});let next=row?.get('payload')?.next;
  if(!Number.isInteger(next))next=1+Math.max(0,...(await this.p.db.getRepository('nrTasks').find({filter:{projectId:project},limit:5000,transaction})).map(t=>Number((t.get?t.get('evidence'):t.evidence)?.no)||0));
  model.set('evidence',{...e,no:next});
  if(row)await this.repo().update({filterByTk:row.id,values:{payload:{next:next+1}},transaction});else await this.repo().create({values:{key,payload:{next:next+1}},transaction});
 }
 // One-time backfill after an upgrade, idempotent, runs at start: task numbers by creation order; opportunity numbers;
 // the opportunity number on the copy each task keeps (“来自 O-27”) and the task number on each handed-off proposal.
 async numberAll(){for(const id of await this.p.projectIds())await this.numberProject(String(id));}
 async numberProject(id){
  await this.p.db.sequelize.transaction(async transaction=>{
   for(const k of [`nocoreach-strategy:${id}`,`nocoreach-taskno:${id}`])await this.p.db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))',{replacements:{key:k},transaction});
   const get=(t,k)=>t.get?t.get(k):t[k],tasks=(await this.p.db.getRepository('nrTasks').find({filter:{projectId:id},limit:5000,transaction})).map(t=>({id:get(t,'id'),at:new Date(get(t,'createdAt')||0).getTime(),e:get(t,'evidence')||{},changed:false}));
   let next=1+Math.max(0,...tasks.map(t=>Number(t.e.no)||0));
   for(const t of tasks.filter(t=>!Number.isInteger(t.e.no)).sort((a,b)=>a.at-b.at||String(a.id).length-String(b.id).length||String(a.id).localeCompare(String(b.id)))){t.e={...t.e,no:next++};t.changed=true;}
   const key=`task-numbers:${id}`,counter=await this.repo().findOne({filter:{key},transaction});
   if(!counter)await this.repo().create({values:{key,payload:{next}},transaction});else if(counter.get('payload')?.next!==next&&!(counter.get('payload')?.next>next))await this.repo().update({filterByTk:counter.id,values:{payload:{next}},transaction});
   const row=await this.row(id,transaction),state=row?.get('payload');
   if(state){let changed=board.number(state);const byId=new Map(tasks.map(t=>[String(t.id),t]));
    for(const pr of state.proposals||[]){const t=pr.taskId!=null&&byId.get(String(pr.taskId));if(t&&pr.taskNo!==t.e.no){pr.taskNo=t.e.no;changed=true;}}
    if(changed)await this.repo().update({filterByTk:row.id,values:{payload:state},transaction});
    const nos=new Map(board.allCards(state).map(c=>[c.id,c.no]));
    for(const t of tasks){const ins=t.e.insight;if(ins?.id&&nos.get(ins.id)&&ins.no!==nos.get(ins.id)){t.e={...t.e,insight:{...ins,no:nos.get(ins.id)}};t.changed=true;}}}
   for(const t of tasks.filter(t=>t.changed))await this.p.db.getRepository('nrTasks').update({filterByTk:t.id,values:{evidence:t.e},transaction});
  });}
 // Project menu counts reuse the page predicates; personal tasks use the same raw-record owner fallback as home and the
 // rule of Tasks › Waiting for me (taskWaiting).
 async badges(id,ctx){
  const rows=await this.p.taskExecution.pageTasks(id) as import('../../shared/task-pending.js').PendingTask[];
  const me=ctx?.auth?.user?.id!=null?String(ctx.auth.user.id):null;
  const tasks=rows.filter(t=>{const owner=taskOwner(t);return me!==null&&(owner?String(owner)===me:ctx?.state?.nrRole==='admin')&&taskWaiting(t.evidence?.work,t.status);}).length;
  const state=await this.state(id) as import('../../shared/strategy-model.js').StrategyState;
  return {tasks,opportunities:rowsFor(state).filter(r=>opportunityState(r,state).state==='pending').length,insights:insightPending(state,rows)};
 }
 // A plan keeps no evidence (analysis-evidence.ts), so the task of an approved plan has none either: no task reader needs
 // one without an opportunity or a change it cites.
 async approve(id,v,ctx){return this.mutate(id,{...v,action:'approve'},async(state,transaction)=>{
  const proposal=state.proposals.find(p=>p.id===v.proposalId);if(!proposal)fail(systemMessageText('strategy.planNotFound'),404);
  if(proposal.goalVersion!==state.goal?.version)fail(systemMessageText('strategy.goalUpdatedReviewAgainSave'),409);
  const task=await this.p.db.getRepository('nrTasks').create({values:{projectId:id,taskKey:`strategy:${proposal.id}`,title:proposal.title,brief:proposal.brief,status:systemMessageText('common.pending'),evidence:{source:systemMessageText('strategy.aiCoWrittenPlanConfirmed'),goal:proposal.goal,context:taskContext(proposal.evidence,proposal),proposalId:proposal.id,...creator(ctx)}},transaction});
  proposal.status='approved';proposal.taskId=task.id;proposal.taskNo=task.get?.('evidence')?.no;proposal.approvedAt=new Date().toISOString();
 });}
 register(){const wrap=fn=>async(ctx,next)=>{await requireAccess(ctx);try{const {view,...v}=ctx.action.params.values||{},id=projectId(v.projectId);await this.p.project(id);const body=await fn(id,v,ctx);ctx.body=wantsPageView({view})?strategyPageState(body):body;await next();}catch(e){if(e.status&&e.status<500)ctx.throw(e.status,e.message);ctx.throw(502,systemMessageText('strategy.workspaceRequestNotCompleteEdits'));}};
  this.p.app.resourceManager.define({name:'nrStrategy',actions:{state:wrap(id=>this.state(id)),handOffPlan:wrap((id,v,c)=>this.handOffPlan(id,v,c)),reviewOpportunity:wrap((id,v)=>this.reviewOpportunity(id,v)),saveInsights:wrap((id,v,c)=>this.saveInsights(id,v,c)),context:wrap(async(id,v,c)=>{const context=await this.context(id,v.periodDays),evidenceToken=randomUUID();await c.cache.set(`nr-analysis:${id}:${c.auth.user.id}:${evidenceToken}`,context,86400000);return {...context,evidenceToken};}),saveGoal:wrap((id,v,c)=>this.saveGoal(id,v,c)),saveProposal:wrap((id,v)=>this.saveProposal(id,v)),approve:wrap((id,v,c)=>this.approve(id,v,c)),confirmDirection:wrap((id,v,c)=>this.confirmDirection(id,v,c)),splitTask:wrap((id,v,c)=>this.splitTask(id,v,c)),decideSignal:wrap((id,v)=>this.decideSignal(id,v)),badges:wrap((id,v,c)=>this.badges(id,c))}});
  this.p.db.on('nrTasks.beforeCreate',(model,options)=>this.numberTask(model,options));
  this.p.app.on('afterStart',()=>this.numberAll().catch(e=>this.p.app.logger.warn('NocoReach opportunity numbers not filled',{message:e.message})).then(()=>this.slimAll()).catch(e=>this.p.app.logger.warn('NocoReach analysis evidence not slimmed',{message:e.message})));
  this.p.app.acl.allow('nrStrategy',['state','handOffPlan','context','reviewOpportunity','saveGoal','saveProposal','approve','confirmDirection','splitTask','decideSignal','saveInsights','badges'],'loggedIn');
 }
}
export { StrategyService, goalInput, proposalInput, insightInput, evidenceFrom, projectMemory, memoryFields };
