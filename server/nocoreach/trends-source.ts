// @ts-nocheck
import type { Connections } from './plugin.js';
import { ProjectRuns } from './project-runs.js';
import { systemMessageText } from '../../shared/i18n/messages.js';
// Ported from the classic NocoReach plugin (plugins/connections/server) with its logic unchanged; see docs/PORT-PLAN.md.
import { businessNow } from './business-clock.js';
import { createHash, randomUUID } from 'node:crypto';
import { projectId, requireAccess } from './policy.js';
import { DataForSeo } from './dataforseo.js';
import { TOPIC_PRICES, TOPICS_MAX } from '../../shared/followed-topics.js';
// 趋势 (SPEC §11 市场需求, Google Trends; 2026-10-04 user choice: weekly, automatic). Google's own Trends API is an alpha
// open by application only, so the data comes through the shared DataForSEO layer (Google Trends Explore, live): once a
// week one run of two requests — interest over the past 12 months for up to five terms (the product and competitors)
// and the searches related to the first term (top and rising). About $0.011 a request, inside the monthly budget; a run
// is reused for 6 days by the weekly check and an uncertain one is never retried; a click (Update now, saving the
// settings, adding a keyword) asks anew, as Update now promises (2026-11-02: it read nothing new for 6 days but showed
// the click's time). Values are Google's relative interest, 0–100 within one run.
// Followed topics (2026-10-04 user choice; since 2026-11-10 the project's followed topics in Project knowledge › Memory):
// up to ten topics, each queried on its own (its own 12-month line, 100 = its own busiest week, so topics are not
// compared with each other) with its related searches, one request of about $0.011 a topic a week; queried right after
// being added to Memory, then weekly with the rest. They are stored as `keywords`, the name they had on this page.
// 产品与竞品 (2026-10-05 user choice): the product name is set here, the competitors come from 竞品 (its list, kept in
// one place); with more than four, the user picks which four. A change in the list queries the comparison again.
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
// Google Trends live can take well over the default 45 s with five words (2026-10-05: a run cut off at 45 s was left
// uncertain), so it waits up to two minutes; the checks run in the background and the page polls.
const DAY=86400000,WEEK=7*DAY,PATH='keywords_data/google_trends/explore/live',MAX_KEYWORDS=TOPICS_MAX,MAX_RIVALS=4,TIMEOUT=120000;
const LOCATIONS=[[0,systemMessageText('common.worldwide')],[2840,systemMessageText('aiQuestions.unitedStates')],[2826,systemMessageText('competitorResearch.unitedKingdom')],[2276,systemMessageText('competitorResearch.germany')],[2250,systemMessageText('competitorResearch.france')],[2392,systemMessageText('competitorResearch.japan')],[2156,systemMessageText('competitorResearch.china')],[2356,systemMessageText('competitorResearch.india')],[2076,systemMessageText('competitorResearch.brazil')]];
// Google Trends' own two-letter region codes for the DataForSEO location codes above (0 is Worldwide, no geo).
const GEO={2840:'US',2826:'GB',2276:'DE',2250:'FR',2392:'JP',2156:'CN',2356:'IN',2076:'BR'};
// The link to the current Google Trends Explore page with the snapshot's own conditions: the same terms, the region and
// the dates the run was queried for (`today 12-m` would move with the day the link is opened), All categories and Web
// Search (DataForSEO's defaults, as the requests below set no category or type) and English, the requests' language.
// DataForSEO's check_url opens classic Explore, whose numbers did not match ours. Without a known region or dates there
// is no link, rather than one to other data.
// Trends separates the terms in `q` with commas and has no way to keep one inside a term, so a comma within a term
// becomes a space ("Acme, Inc." is searched as "Acme Inc.") rather than splitting it into two terms.
function trendsUrl(terms,locationCode,range){if(locationCode===null||locationCode===undefined||!range)return null;const geo=GEO[Number(locationCode)];
 const q=terms.map(t=>String(t).replace(/[,，]/g,' ').replace(/\s+/g,' ').trim()).join(',');
 return `https://trends.google.com/explore?${new URLSearchParams({q,date:`${range.from} ${range.to}`,...(geo?{geo}:{}),hl:'en'}).toString().replace(/\+/g,'%20')}`;}
const DATE=/^\d{4}-\d{2}-\d{2}$/;
// The past 12 months as dates, ending on the given day: what DataForSEO's past_12_months means and what it takes when
// date_from is left out ("the current day and month of the preceding year"). A run fixes them before it asks, and the
// request, the snapshot and the link all use the same two dates.
function pastYear(ms){const d=new Date(ms),to=d.toISOString().slice(0,10),from=new Date(Date.UTC(d.getUTCFullYear()-1,d.getUTCMonth(),d.getUTCDate())).toISOString().slice(0,10);return {from,to};}
// Time range (2026-12-02 user choice): next to the weekly 12 months, the past 30 or 90 days, asked for on a click only
// (Google Trends answers them by day) and reused for the rest of that day; the days end on the same day as the weekly
// run's 12 months.
const PERIODS={'30d':30,'90d':90};
const periodOf=v=>Object.hasOwn(PERIODS,String(v))?String(v):null;
const isoDay=ms=>new Date(ms).toISOString().slice(0,10);
function pastDays(ms,days){const to=isoDay(ms);return {from:isoDay(Date.parse(to)-(days-1)*DAY),to};}
// The window Google Trends compares rising searches with: the same length right before the range (the year before
// for 12 months, the same number of days for 30 and 90).
function previousRange(r){if(!r)return null;const from=Date.parse(r.from),days=Math.round((Date.parse(r.to)-from)/DAY)+1;
 if(days>120){const d=new Date(from);return {from:isoDay(Date.UTC(d.getUTCFullYear()-1,d.getUTCMonth(),d.getUTCDate())),to:isoDay(from-DAY)};}
 return {from:isoDay(from-days*DAY),to:isoDay(from-DAY)};}
// The dates of a run handed back: its own, kept with its result; one saved before they were kept (reused from then)
// covered the 12 months up to the day it was made.
const ranOn=(run,range)=>run?.reused&&Number.isFinite(Date.parse(run?.createdAt))?pastYear(Date.parse(run.createdAt)):range;
const rangeIn=r=>r&&DATE.test(String(r.from))&&DATE.test(String(r.to))&&r.from<r.to?{from:r.from,to:r.to}:null;
const placeName=code=>(LOCATIONS.find(([c])=>c===Number(code||0))||LOCATIONS[0])[1];
// What a snapshot saved before its region and dates were kept says about them: the check_url DataForSEO returned with it
// names the region (`geo`, none for Worldwide) and the dates when absolute. A relative or missing date is past_12_months
// counted back from the day it was queried, as DataForSEO counts it.
function legacyQuery(latest){let url=null;try{url=latest?.checkUrl?new URL(latest.checkUrl):null;}catch{url=null;}
 const trends=Boolean(url&&/(^|\.)trends\.google\.[a-z.]+$/.test(url.hostname)),geo=trends?String(url.searchParams.get('geo')||'').toUpperCase():null;
 const locationCode=!trends?null:!geo?0:(Number(Object.keys(GEO).find(k=>GEO[k]===geo))||null);
 const [from,to]=trends?String(url.searchParams.get('date')||'').split(' '):[];
 return {locationCode,range:rangeIn({from,to})||(latest?.at&&Number.isFinite(Date.parse(latest.at))?pastYear(Date.parse(latest.at)):null)};}
// The conditions a saved run was queried with, so the page and the link describe the list shown, not today's settings,
// also after a region switch not yet queried again or a refresh that failed. An older snapshot's region comes from its
// check_url; when that cannot tell, the region is unknown (place null) and there is no link.
function snapshotQuery(latest){const old=latest?.locationCode===undefined||!latest?.range?legacyQuery(latest):null;
 const locationCode=latest?.locationCode!==undefined?latest.locationCode:old.locationCode,range=rangeIn(latest?.range)||old?.range||null;
 return {locationCode,place:locationCode===null?null:placeName(locationCode),range};}
// The query a run is, for DataForSEO's reuse, uncertain-run and repeated-request checks: the spec without its dates,
// which move every day. A run at 23:59 UTC whose result is uncertain still blocks an ordinary click at 00:01, and a
// double click is still answered from the run of a few minutes before. Each request sends its own dates, and the
// snapshot and the link use the dates of the run actually shown. The shape is the spec before dates were sent
// (time_range past_12_months, the same window), so runs saved before then are still recognized.
const undated=body=>{const {date_from,date_to,...rest}=body||{};return {keywords:rest.keywords,time_range:'past_12_months',...rest};};
// A 30- or 90-day run keeps its dates: the same range asked again on the same day is that day's run, the next day is
// another query.
function identity(spec){const {range,...rest}=spec||{};if(rest.period)return rest;return {...rest,...(rest.requests?{requests:rest.requests.map(q=>({...q,body:undated(q.body)}))}:{}),...(rest.request?{request:undated(rest.request)}:{})};}
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:null;};
// Up to five terms, each a phrase of 2–60 characters, the first being the product.
function termsOf(input){const list=(Array.isArray(input)?input:String(input||'').split(/[,，、\n]/)).map(t=>String(t).trim().replace(/\s+/g,' ')).filter(Boolean),seen=new Set(),out=[];
 for(const t of list){if(t.length<2||t.length>60||/["\\]/.test(t))fail(systemMessageText('messages.invalidSearchTerm', { 0: t.slice(0,20) }));if(!seen.has(t.toLowerCase())){seen.add(t.toLowerCase());out.push(t);}}
 if(!out.length)fail(systemMessageText('trendsSource.enterLeastOneTermLike'));if(out.length>5)fail(systemMessageText('trendsSource.compareUp5Terms'));return out;}
function specification(v){const terms=termsOf(v.terms),location=Number(v.locationCode||0),period=periodOf(v.period),range=rangeIn(v.range)||(period?pastDays(Date.now(),PERIODS[period]):pastYear(Date.now()));if(!LOCATIONS.some(([c])=>c===location))fail(systemMessageText('trendsSource.regionNotSupported'));
 const base={date_from:range.from,date_to:range.to,language_code:'en',...(location?{location_code:location}:{})};
 return {kind:'trends',terms,locationCode:location||null,range,...(period?{period}:{}),requests:[{path:PATH,body:{keywords:terms,...base,item_types:['google_trends_graph']}},{path:PATH,body:{keywords:[terms[0]],...base,item_types:['google_trends_queries_list']}}],
  estimatedUsd:0.022,reservationUsd:0.05,timeoutMs:TIMEOUT,priceVersion:'official-list-2026-07'};}
// Weekly points with one value per term (null where Google has none) and the related searches of the first term.
function result(raws,spec){const tasks=raws.map(r=>(Array.isArray(r?.tasks)?r.tasks[0]:null)||{}),costs=raws.map((r,i)=>num(r?.cost)??num(tasks[i].cost));
 const costUsd=costs.every(c=>c!==null&&c>=0)?Number(costs.reduce((a,b)=>a+b,0).toFixed(6)):null;
 if(raws.some((r,i)=>r?.status_code!==20000||tasks[i].status_code!==20000))return {status:'failed',errorCode:systemMessageText('trendsSource.googleTrendsCheckFailed'),result:null,costUsd};
 const items=i=>tasks[i].result?.[0]?.items||[],graph=items(0).find(x=>x?.type==='google_trends_graph'),lists=items(1).find(x=>x?.type==='google_trends_queries_list')?.data||{};
 const points=(graph?.data||[]).filter(d=>d?.date_from).map(d=>({date:String(d.date_from).slice(0,10),values:spec.terms.map((_,i)=>d.missing_data?null:num(d.values?.[i]))}));
 const list=a=>(Array.isArray(a)?a:[]).map(x=>({query:String(x?.query||'').trim().slice(0,120),value:num(x?.value)||0})).filter(x=>x.query).slice(0,25);
 return {status:'completed',errorCode:null,result:{terms:spec.terms,locationCode:spec.locationCode||0,range:spec.range,points,top:list(lists.top),rising:list(lists.rising)},costUsd};}
// One watched keyword: interest over 12 months and its related searches in one request.
function keywordSpecification(v){const [keyword]=termsOf([v.keyword]),location=Number(v.locationCode||0),period=periodOf(v.period),range=rangeIn(v.range)||(period?pastDays(Date.now(),PERIODS[period]):pastYear(Date.now()));if(!LOCATIONS.some(([c])=>c===location))fail(systemMessageText('trendsSource.regionNotSupported'));
 return {kind:'trends-keyword',keyword,locationCode:location||null,range,...(period?{period}:{}),path:PATH,request:{keywords:[keyword],date_from:range.from,date_to:range.to,language_code:'en',...(location?{location_code:location}:{}),item_types:['google_trends_graph','google_trends_queries_list']},
  estimatedUsd:TOPIC_PRICES.trendsUsd,reservationUsd:0.025,timeoutMs:TIMEOUT,priceVersion:'official-list-2026-07'};}
function keywordResult(raw,spec){const task=(Array.isArray(raw?.tasks)?raw.tasks[0]:null)||{},costUsd=num(raw?.cost)??num(task.cost);
 if(raw?.status_code!==20000||task.status_code!==20000)return {status:'failed',errorCode:systemMessageText('trendsSource.googleTrendsCheckFailed'),result:null,costUsd};
 const items=task.result?.[0]?.items||[],graph=items.find(x=>x?.type==='google_trends_graph'),lists=items.find(x=>x?.type==='google_trends_queries_list')?.data||{};
 const list=a=>(Array.isArray(a)?a:[]).map(x=>({query:String(x?.query||'').trim().slice(0,120),value:num(x?.value)||0})).filter(x=>x.query).slice(0,25);
 return {status:'completed',errorCode:null,result:{locationCode:spec?.locationCode||0,range:spec?.range||null,points:(graph?.data||[]).filter(d=>d?.date_from).map(d=>({date:String(d.date_from).slice(0,10),value:d.missing_data?null:num(d.values?.[0])})),top:list(lists.top),rising:list(lists.rising)},costUsd};}
const keywordId=k=>createHash('sha1').update(k.toLowerCase()).digest('hex').slice(0,10);
const KEYWORD_NOTES=[systemMessageText('trendsSource.followedTopicCheckedSeparately')];
const avg=list=>{const v=list.filter(x=>x!==null);return v.length?v.reduce((a,b)=>a+b,0)/v.length:null;};
// Per term: the range's average and its last `span` points against the `span` before them: four weeks of the 12-month
// weekly line, seven days of 30 days, 28 days (four weeks) of 90 days.
const SPANS={'30d':7,'90d':28};
// How long a short-range failure that left no run stays readable by the pages polling for it.
const PERIOD_ERROR_MS=10*60000;
function summary(latest,span=4){const p=latest?.points||[];return (latest?.terms||[]).map((term,i)=>{const vals=p.map(x=>x.values[i]),now=avg(vals.slice(-span)),before=avg(vals.slice(-2*span,-span));
 return {term,average:avg(vals)===null?null:Math.round(avg(vals)),recent:now===null?null:Math.round(now),change:now!==null&&before?Number(((now-before)/before).toFixed(3)):null};});}
// A watched keyword's numbers: the last four weeks (or `span` points), their change against the ones before, the average.
function keywordSummary(k,span=4){const vals=(k.latest?.points||[]).map(x=>x.value),now=avg(vals.slice(-span)),before=avg(vals.slice(-2*span,-span)),all=avg(vals);
 return {recent:now===null?null:Math.round(now),change:now!==null&&before?Number(((now-before)/before).toFixed(3)):null,average:all===null?null:Math.round(all)};}
const newSince=(seen,q,since)=>Boolean(seen?.[q.query.toLowerCase()])&&Date.parse(seen[q.query.toLowerCase()])>=since;
class TrendsSource{
 readonly runs: ProjectRuns;
 constructor(p){this.p=p;this.runs=new ProjectRuns();(this.p as Connections).network?.bind(this,['connect', 'check', 'checkKeyword', 'checkAll', 'runPeriod'], 'dataforseo');this.d4s=new DataForSeo(p,{trends:{specification,result,identity,reuseMs:6*DAY},'trends-keyword':{specification:keywordSpecification,result:keywordResult,identity,reuseMs:6*DAY}});this.keywordChecks=new Set();this.periodChecks=new Map();this.periodErrors=new Map();this.runs.bindRequest(this.d4s,'run');}
 repo(){return this.p.db.getRepository('nrSnapshots');}
 key(id){return `trends:${id}`;}
 async state(id){return (await this.repo().findOne({filter:{key:this.key(id)}}))?.get('payload')||null;}
 async mutate(id,fn){this.runs.assertActive();return this.p.db.sequelize.transaction(async transaction=>{await this.p.db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))',{replacements:{key:this.key(id)},transaction});const row=await this.repo().findOne({filter:{key:this.key(id)},transaction});this.runs.assertActive();const state=await fn(row?.get('payload')||null);this.runs.assertActive();if(row)await this.repo().update({filterByTk:row.id,values:{payload:state},transaction});else if(state)await this.repo().create({values:{key:this.key(id),payload:state},transaction});return state;});}
 async connect(id,v){return this.runs.run(id,async()=>{if(!this.d4s.config(id)?.verifiedAt)fail(systemMessageText('trendsSource.trendsUsesDataforseoCheckGoogle'),409);
  const [product]=termsOf([String(v.product??(Array.isArray(v.terms)?v.terms[0]:String(v.terms||'').split(/[,，、\n]/)[0])??'')]),cur=await this.state(id),{terms}=await this.rivals(id,{...cur,product}),spec=specification({terms,locationCode:v.locationCode});
  await this.mutate(id,old=>{const same=old&&JSON.stringify([old.terms,old.locationCode])===JSON.stringify([spec.terms,spec.locationCode]);return {...(same?old:{latest:null,risingSeen:{},lastRun:null,keywords:old?.keywords||[],pick:old?.pick}),product,terms:spec.terms,locationCode:spec.locationCode,status:'active',connectedAt:same?old.connectedAt:new Date().toISOString()};});
  this.start(id);return this.status(id);},`connect:${JSON.stringify(v)}`);}
 // The comparison's words: the product, then the competitors in 竞品 (the picked four when there are more).
 async rivals(id,s){const product=s?.product||s?.terms?.[0]||'',list=((await this.p.competitors?.state(id).catch(()=>null))?.list||[]).filter(c=>{const n=String(c.name||'').trim();return n.length>=2&&n.length<=60&&!/["\\]/.test(n)&&n.toLowerCase()!==product.toLowerCase();});
  const picked=(s?.pick||[]).filter(pid=>list.some(c=>c.id===pid)).slice(0,MAX_RIVALS),chosen=list.length>MAX_RIVALS?[...picked,...list.map(c=>c.id).filter(cid=>!picked.includes(cid))].slice(0,MAX_RIVALS):list.map(c=>c.id);
  return {terms:[product,...list.filter(c=>chosen.includes(c.id)).map(c=>c.name.trim())].filter(Boolean),competitors:list.map(c=>({id:c.id,name:c.name.trim(),included:chosen.includes(c.id)}))};}
 // Keeps the comparison in step with 竞品: a different set of words is queried again (about $0.022).
 async sync(id){const s=await this.state(id);if(!s?.terms?.length||s.status==='disconnected')return false;const {terms}=await this.rivals(id,s);if(!terms.length||JSON.stringify(terms)===JSON.stringify(s.terms))return false;
  await this.mutate(id,cur=>cur?{...cur,product:cur.product||cur.terms[0],terms,latest:null,risingSeen:{},lastRun:null}:cur);this.start(id);return true;}
 async pick(id,v){return this.runs.run(id,async()=>{const ids=(Array.isArray(v.competitorIds)?v.competitorIds:[]).map(String).slice(0,MAX_RIVALS);await this.mutate(id,cur=>cur?{...cur,pick:ids}:cur);await this.sync(id);return this.view(id);},`pick:${JSON.stringify(v)}`);}
 start(id,force=true){this.runs.start(id,()=>this.check(id,{force}),'brand');}
 async disconnect(id){await this.runs.cancel(id,()=>this.mutate(id,cur=>cur?{...cur,status:'disconnected'}:cur));return this.status(id);}
 check(id,options={}){return this.runs.run(id,()=>this.collect(id,options),'brand');}
 async collect(id,{force=false,retry=false}={}){const s=await this.state(id);if(!s?.terms?.length||s.status==='disconnected')fail(systemMessageText('trendsSource.connectTrendsFirst'),409);
  if(!force&&s.lastRun&&Date.now()-Date.parse(s.lastRun.at)<WEEK-6*3600000)return {skipped:true};
  const today=businessNow(this.p,id,'dataforseo'),now=new Date(today).toISOString(),at=new Date().toISOString(),range=pastYear(today);let run,error='';
  this.runs.assertActive();try{run=await this.d4s.run(id,'trends',{terms:s.terms,locationCode:s.locationCode||0,range,requestKey:`trends-${id}-${Date.now()}`,retryUncertain:retry,forceRefresh:force});if(run.status!=='completed')error=run.errorCode||systemMessageText('common.notComplete');}catch(e){error=e.message;}
  await this.mutate(id,cur=>{if(!cur||JSON.stringify(cur.terms)!==JSON.stringify(s.terms))return cur;if(error)return {...cur,lastRun:{at,ok:false,errors:[error],...(run?.status==='unknown'?{uncertain:true}:{})}};
   const r=run.result,seen={...(cur.risingSeen||{})},first=!cur.latest;for(const q of r.rising){const k=q.query.toLowerCase();if(!(k in seen))seen[k]=first?'':now;}
   return {...cur,latest:{at:run.reused&&cur.latest?.at||now,...r,locationCode:r.locationCode??Number(s.locationCode||0),range:r.range||ranOn(run,range)},risingSeen:Object.fromEntries(Object.entries(seen).slice(-500)),lastRun:{at,ok:true,errors:[]}};});
  return {ok:!error,error};}
 // Followed topics: the topics in Memory, in their order (the first MAX_KEYWORDS). A topic kept keeps its line and
 // searches, a new one waits for its first check, a removed one is forgotten with its data. Returns the new topics' ids;
 // nothing changes until the project's own lists were moved into Memory (followed-topics.ts).
 async syncTopics(id){const topics=await this.p.followedTopics?.of(id);if(!topics)return [];
  const list=topics.map(t=>{try{return termsOf([t])[0];}catch{return null;}}).filter(Boolean).slice(0,MAX_KEYWORDS);
  const next=cur=>{const old=new Map((cur?.keywords||[]).map(k=>[k.id,k]));return list.map(k=>{const was=old.get(keywordId(k));return was?{...was,keyword:k}:{id:keywordId(k),keyword:k,addedAt:new Date().toISOString(),latest:null,risingSeen:{},lastRun:null};});};
  const same=cur=>JSON.stringify((cur?.keywords||[]).map(k=>[k.id,k.keyword]))===JSON.stringify(next(cur).map(k=>[k.id,k.keyword]));
  if(same(await this.state(id)))return [];let added=[];
  await this.mutate(id,cur=>{if(same(cur))return cur;const old=new Set((cur?.keywords||[]).map(k=>k.id)),keywords=next(cur);added=keywords.filter(k=>!old.has(k.id)).map(k=>k.id);
   return {...(cur||{terms:[],status:'disconnected',latest:null,risingSeen:{},lastRun:null}),keywords};});
  return added;}
 // The list changed in Memory: new topics are queried at once in the background when DataForSEO is connected.
 async topicsChanged(id){const added=await this.syncTopics(id);if(!this.d4s.config(id)?.verifiedAt)return;for(const kid of added){try{this.startKeyword(id,kid);}catch{/* a closing source reads them next week */}}}
 startKeyword(id,kid,{retry=false}={}){this.runs.assertCanRun(id);const key=`${id}:${kid}`;if(this.keywordChecks.has(key))return;this.keywordChecks.add(key);this.keywordRun=this.checkKeyword(id,kid,{force:true,retry}).catch(()=>undefined).finally(()=>this.keywordChecks.delete(key));}
 checkKeyword(id,kid,options={}){return this.runs.run(id,()=>this.collectKeyword(id,kid,options),`keyword:${kid}`);}
 async collectKeyword(id,kid,{force=false,retry=false}={}){const s=await this.state(id),k=(s?.keywords||[]).find(x=>x.id===kid);if(!k)return {skipped:true};
  if(!force&&k.lastRun&&Date.now()-Date.parse(k.lastRun.at)<WEEK-6*3600000)return {skipped:true};
  const today=businessNow(this.p,id,'dataforseo'),now=new Date(today).toISOString(),at=new Date().toISOString(),range=pastYear(today);let run,error='';
  this.runs.assertActive();try{run=await this.d4s.run(id,'trends-keyword',{keyword:k.keyword,locationCode:s.locationCode||0,range,requestKey:`trends-kw-${id}-${kid}-${Date.now()}`,retryUncertain:retry,forceRefresh:force});if(run.status!=='completed')error=run.errorCode||systemMessageText('common.notComplete');}catch(e){error=e.message;}
  await this.mutate(id,cur=>{if(!cur)return cur;return {...cur,keywords:(cur.keywords||[]).map(x=>{if(x.id!==kid)return x;if(error)return {...x,lastRun:{at,ok:false,errors:[error],...(run?.status==='unknown'?{uncertain:true}:{})}};
   const r=run.result,seen={...(x.risingSeen||{})},first=!x.latest;for(const q of r.rising){const key=q.query.toLowerCase();if(!(key in seen))seen[key]=first?'':now;}
   return {...x,latest:{at:run.reused&&x.latest?.at||now,...r,locationCode:r.locationCode??Number(s.locationCode||0),range:r.range||ranOn(run,range)},risingSeen:Object.fromEntries(Object.entries(seen).slice(-300)),lastRun:{at,ok:true,errors:[]}};})};});
  return {ok:!error,error};}
 async checkKeywords(id,{force=false}={}){const errors=[];for(const k of (await this.state(id))?.keywords||[]){const key=`${id}:${k.id}`;if(this.keywordChecks.has(key))continue;this.keywordChecks.add(key);
  try{const r=await this.checkKeyword(id,k.id,{force});if(r.error)errors.push(`${k.keyword}：${r.error}`);}finally{this.keywordChecks.delete(key);}}return errors;}
 // 立即查询 and the weekly tick: the product comparison when it is on, then every watched keyword.
 checkAll(id,options={}){return this.runs.run(id,()=>this.collectAll(id,options),'all');}
 async collectAll(id,{force=false}={}){const s=await this.state(id),brand=Boolean(s?.terms?.length&&s.status!=='disconnected');if(!brand&&!(s?.keywords||[]).length)fail(systemMessageText('trendsSource.connectTrendsAddKeywordsFirst'),409);
  const errors=[];if(brand){const r=await this.check(id,{force});if(r.error)errors.push(r.error);}errors.push(...await this.checkKeywords(id,{force}));return {ok:!errors.length,error:errors[0]||''};}
 // 立即查询 and 重新查询 start in the background; the page polls `checking`.
 runAll(id,run:()=>Promise<unknown>,key='all'){this.runs.assertCanRun(id);return this.runs.run(id,run,key).catch(()=>undefined);}
 async status(id){const s=await this.state(id),dataforseo=Boolean(this.d4s.config(id)?.verifiedAt);if(!s?.terms?.length)return {connected:false,checking:this.runs.has(id),dataforseo,competitors:(await this.rivals(id,s)).competitors,maxRivals:MAX_RIVALS,locations:LOCATIONS.map(([code,name])=>({code,name}))};
  const {competitors}=await this.rivals(id,s);
  return {connected:s.status!=='disconnected',checking:this.runs.has(id),dataforseo,product:s.product||s.terms[0],competitors,maxRivals:MAX_RIVALS,terms:s.terms,locationCode:s.locationCode||0,place:placeName(s.locationCode),locations:LOCATIONS.map(([code,name])=>({code,name})),lastRun:s.lastRun||null,checkedAt:s.latest?.at||null,
   nextCheckAt:s.lastRun?new Date(Date.parse(s.lastRun.at)+WEEK).toISOString():null,summary:summary(s.latest)};}
 // The 趋势 page: the 12-month lines, each term's recent change, related searches (rising ones first seen this week marked).
 async view(id){await this.sync(id).catch(()=>false);await this.syncTopics(id).catch(()=>[]);const s=await this.state(id),week=businessNow(this.p,id,'dataforseo')-8*DAY,dataforseo=Boolean(this.d4s.config(id)?.verifiedAt);
  const keywords=(s?.keywords||[]).map(k=>{const q=k.latest?snapshotQuery(k.latest):null;return {id:k.id,keyword:k.keyword,addedAt:k.addedAt,checking:this.keywordChecks.has(`${id}:${k.id}`),lastRun:k.lastRun||null,checkedAt:k.latest?.at||null,
   place:q?q.place:placeName(s?.locationCode),range:q?.range??null,compareRange:previousRange(q?.range),checkUrl:q?trendsUrl([k.keyword],q.locationCode,q.range):null,
   points:k.latest?.points||[],...keywordSummary(k),top:k.latest?.top||[],rising:(k.latest?.rising||[]).map(x=>({...x,isNew:newSince(k.risingSeen,x,week)}))};});
  const shared={dataforseo,checking:this.runs.has(id),keywords,maxKeywords:MAX_KEYWORDS,keywordPlace:placeName(s?.locationCode)};
  if(!s?.terms?.length||s.status==='disconnected')return {connected:false,...shared,notes:keywords.length?KEYWORD_NOTES:undefined};const l=s.latest,seen=s.risingSeen||{};
  const {competitors}=await this.rivals(id,s),q=l?snapshotQuery(l):null;
  return {connected:true,...shared,product:s.product||s.terms[0],competitors,maxRivals:MAX_RIVALS,terms:s.terms,place:placeName(s.locationCode),checking:this.runs.has(id),lastRun:s.lastRun||null,checkedAt:l?.at||null,queryPlace:q?q.place:placeName(s.locationCode),range:q?.range??null,compareRange:previousRange(q?.range),checkUrl:q?trendsUrl(l.terms||s.terms,q.locationCode,q.range):null,relatedUrl:q?trendsUrl([(l.terms||s.terms)[0]],q.locationCode,q.range):null,
   points:l?.points||[],summary:summary(l),top:l?.top||[],rising:(l?.rising||[]).map(q=>({...q,isNew:Boolean(seen[q.query.toLowerCase()])&&Date.parse(seen[q.query.toLowerCase()])>=week})),
   notes:[systemMessageText('trendsSource.valuesGoogleTrendsRelativeInterest'),systemMessageText('trendsSource.relatedSearchesUseFirstTerm'),...(keywords.length?KEYWORD_NOTES:[])]};}
 // A 30- or 90-day range (`v.period`) of the comparison, or of one followed topic (`v.keywordId`): a click (`v.start`)
 // asks DataForSEO once in the background (about $0.022 for the comparison, $0.011 for a topic, inside the monthly
 // budget), unless that day's run of the same range exists; the page then reads it again (no `start`), which never asks.
 // A failure that left no run (the budget is spent) is kept for every page waiting on it, until the next click or
 // PERIOD_ERROR_MS, so a second tab reads the same error instead of an empty answer.
 async period(id,v){const period=periodOf(v.period);if(!period)fail(systemMessageText('trendsSource.timeRangeNotSupported'));
  if(!this.d4s.config(id)?.verifiedAt)fail(systemMessageText('trendsSource.trendsUsesDataforseoCheckGoogle'),409);
  const s=await this.state(id),kid=v.keywordId?String(v.keywordId):null,k=kid?(s?.keywords||[]).find(x=>x.id===kid):null;
  if(kid&&!k)fail(systemMessageText('trendsSource.topicNotFound'),404);if(!kid&&!(s?.terms?.length&&s.status!=='disconnected'))fail(systemMessageText('trendsSource.connectTrendsFirst'),409);
  const range=pastDays(businessNow(this.p,id,'dataforseo'),PERIODS[period]),locationCode=s.locationCode||0,kind=kid?'trends-keyword':'trends',
   input=kid?{keyword:k.keyword,locationCode,range,period}:{terms:s.terms,locationCode,range,period};
  const {queryHash}=await this.d4s.preview(id,kind,input),key=`${id}:${queryHash}`,latest=()=>this.d4s.repo().findOne({filter:{projectId:id,queryHash},sort:'-createdAt'});
  let row=await latest();
  if(v.start&&!this.periodChecks.has(key)&&row?.get('status')!=='completed'){this.runs.assertCanRun(id);this.periodErrors.delete(key);
   this.periodChecks.set(key,this.runPeriod(id,kind,input).then(()=>undefined,e=>{const now=Date.now();for(const [k,f] of this.periodErrors)if(now-f.at>PERIOD_ERROR_MS)this.periodErrors.delete(k);this.periodErrors.set(key,{message:e.message,at:now});}).finally(()=>this.periodChecks.delete(key)));row=null;}
  const base={period,range,compareRange:previousRange(range),queryPlace:placeName(locationCode)},status=row?.get('status');
  if(this.periodChecks.has(key)||status==='running'||status==='queued'||(v.start&&!row))return {...base,checking:true};
  const f=this.periodErrors.get(key),failed=f&&Date.now()-f.at<=PERIOD_ERROR_MS?f.message:null;const error=failed||(status&&status!=='completed'?row.get('errorCode')||systemMessageText('common.notComplete'):null);if(error)return {...base,checking:false,error};
  if(!row)return {...base,checking:false};
  const r=row.get('result')||{},span=SPANS[period],checkedAt=row.get('completedAt')||row.get('createdAt');
  if(kid)return {...base,checking:false,checkedAt,points:r.points||[],...keywordSummary({latest:r},span),top:r.top||[],rising:r.rising||[],checkUrl:trendsUrl([k.keyword],locationCode,range)};
  const terms=r.terms||s.terms;return {...base,checking:false,checkedAt,terms,points:r.points||[],summary:summary({...r,terms},span),top:r.top||[],rising:r.rising||[],checkUrl:trendsUrl(terms,locationCode,range),relatedUrl:trendsUrl([terms[0]],locationCode,range)};}
 runPeriod(id,kind,input){return this.d4s.run(id,kind,{...input,requestKey:`trends-period-${randomUUID()}`});}
 async tick(){if(this.busy)return;this.busy=true;try{for(const id of await this.p.projectIds()){try{if(this.runs.has(String(id)))continue;await this.syncTopics(String(id));const t=await this.state(String(id));if((!t?.terms?.length||t.status==='disconnected')&&!(t?.keywords||[]).length)continue;await this.sync(String(id));if(!this.runs.has(String(id)))await this.checkAll(String(id));}catch(e){this.p.app?.logger?.warn?.('NocoReach trends check failed',{projectId:id,message:e.message});}}}finally{this.busy=false;}}
 async close(){await this.runs.close();}
 register(){const wrap=fn=>async(ctx,next)=>{await requireAccess(ctx);ctx.set('Cache-Control','no-store');try{const v=ctx.action.params.values||{},id=projectId(v.projectId);await this.p.project(id);ctx.body=await fn(id,v);await next();}catch(e){ctx.throw(e.status||502,e.status?e.message:systemMessageText('trendsSource.notLoadTrendsTryAgain'));}};
  const actions={status:wrap(id=>this.status(id)),connect:wrap((id,v)=>this.connect(id,v)),check:wrap(async id=>{const s=await this.state(id);if(!(s?.terms?.length&&s.status!=='disconnected')&&!(s?.keywords||[]).length)fail(systemMessageText('trendsSource.connectTrendsAddKeywordsFirst'),409);void this.runAll(id,()=>this.checkAll(id,{force:true}));return this.status(id);}),
   // 重新查询 after an uncertain run: the user's own click, so the block on the same query is lifted once.
   retry:wrap(async(id,v)=>{if(v.keywordId)this.startKeyword(id,String(v.keywordId),{retry:true});else void this.runAll(id,()=>this.check(id,{force:true,retry:true}),'brand');return this.view(id);}),disconnect:wrap(id=>this.disconnect(id)),view:wrap(id=>this.view(id)),
   pick:wrap((id,v)=>this.pick(id,v)),period:wrap((id,v)=>this.period(id,v))};
  this.p.app.resourceManager.define({name:'nrTrends',actions});this.p.app.acl.allow('nrTrends',Object.keys(actions),'loggedIn');}
}
export { TrendsSource, termsOf, specification, result, summary, keywordSummary, keywordSpecification, keywordResult, trendsUrl, pastYear, pastDays, previousRange, snapshotQuery, identity, LOCATIONS };
