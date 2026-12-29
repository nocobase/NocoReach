// @ts-nocheck
// 访问 (GA4), rebuilt 2026-10-14 after GA4's own reports (user request: everything GA4 shows, not just views, sources
// and pages). Read live from the GA4 Data API instead of the synced days: users counted over a period are deduplicated
// by GA4, while adding up synced days counts a person once per day. Three parts, each cached:
// - period: the totals, the daily line and the tables the page shows before a tab is opened (FIRST_TABLES), for a window
//   that ends yesterday in the property's time zone; kept until midnight there, when yesterday moves on, except that a
//   report read in the night is read again in the morning, once GA4 has most of yesterday (MORNING_READ_HOUR). The sync
//   tick reads it ahead. `periodTables`, the other report tables (Landing pages, Pages, Geography, Tech…), follows the same rules but is
//   read when the page is opened, and by the tick only once a day for a project opened in the last day: they are most
//   of the rows, and most visits never open their tabs.
// - today: today so far against yesterday and the same weekday last week up to the same hour, per hour, and today's
//   sources (GA4's standard data, which lags; the realtime API has no source dimension). Ten minutes.
// - realtime: the last 30 minutes from the Realtime API — users, per minute, pages, countries, cities, devices, events.
//   One minute.
// A detail drawer reads one row's days on demand. Nothing here is written to the synced partitions. Every request goes
// through the project's Google connection (`googleFetch`), so proxy profiles and simulated data apply as for the sync.
import { AsyncLocalStorage } from 'node:async_hooks';
import { systemMessageText } from '../../shared/i18n/messages.js';
import { businessNow } from './business-clock.js';
import { GOOGLE_ENDPOINTS, googleJson, jsonRequest } from './google-client.js';
import { calendarDateInTimeZone, resolveGa4SyncRange } from './google-sync.js';
import { providerOf } from './ai-providers.js';
import { aiTrafficRequests, aiTrafficOf } from './ai-traffic.js';
import {
  andFilter,
  buildBotExpression,
  buildTrafficFilter,
  countFilterDimensions,
  detectBehavioralClusters,
  detectReferralSpam,
  detectResolutionClusters,
  isNonProdHost,
  normalizeHosts,
  normalizeTrafficMode,
  type TrafficMode,
} from './traffic-integrity.js';
import {
  AUTOMATIC_GA4_EVENTS,
  normalizeEventConfig,
  parseGa4CustomDimensions,
  suggestedDimensionsForEvent,
} from '../../shared/event-taxonomy.js';
import {
  buildEventAttribution,
  buildEventsOverview,
  resolveOrSessionGroups,
} from './website-events.js';
import { Ga4Requests } from './ga4-requests.js';
import { Ga4ReportCache } from './ga4-report-cache.js';
import { GA4_HISTORY_CACHE_MS, GA4_PARTIAL_CACHE_MS, GA4_TODAY_CACHE_MS, GA4_REALTIME_CACHE_MS } from '../../shared/ga4-cache.js';
import { GOOGLE_REFRESH_POLL_MS, GOOGLE_SAVED_REPORT_MS } from '../../shared/google-cache.js';
import type { LegacyDatabase } from './legacy/database.js';

const DATA=GOOGLE_ENDPOINTS.analyticsData,DATA_ALPHA=GOOGLE_ENDPOINTS.analyticsDataAlpha,MIN=60000,HOUR=3600000;
// GA4 answers 429 when the property's ten concurrent requests or its hourly tokens are used up, by this app's nine and
// by anything else using the property. A request is asked again three times, after these waits, before it fails. It
// waits outside the queue, so other reads of the property go on meanwhile.
const RETRY_429_MS=[10000,30000,60000];
// A reader that must answer within a time sets a deadline the waits may not pass: the online agent's reply stops after
// 90 seconds without output. GA4's hourly token quota does not come back within these waits, so that 429 fails at once.
const retryDeadline=new AsyncLocalStorage<number>();
const withGa4RetryDeadline=<T,>(deadline:number,read:()=>Promise<T>):Promise<T>=>retryDeadline.run(deadline,read);
// GA4's standard reports fill in an hour over the next couple of hours: the last two hours it has data for are still
// partial (on Studio, 63 and 10 views against 119 and 188 the day before), so 今天 compares only the hours before them.
const SETTLING_HOURS=2;
// Traffic's window ends yesterday, which GA4 is still filling in just after midnight. A period report read before this
// hour in the property's zone lives until it, so the next visit reads yesterday again nearly whole; a later one lasts until
// midnight. A read in the hour before it already has most of yesterday and lasts until midnight too, rather than minutes.
// The sync tick reads it again at this hour only for a project opened in the last day (sync-service.ts), so the
// morning's first visit sees yesterday whole: twice a day for a project in use, once for one nobody opens.
const MORNING_READ_HOUR=6;
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
// Google's own words for a failed request (its status and message), short enough to show on the page.
const googleReason=e=>e?.code==='google_api_error'&&e.message?`${e.status?`HTTP ${e.status} · `:''}${String(e.message)}`.slice(0,300):'';
// Session metrics for the totals and the session-scoped tables (GA4 Traffic acquisition, Landing page, User attributes, Tech).
const SESSION=['activeUsers','newUsers','sessions','engagedSessions','userEngagementDuration','screenPageViews','eventCount','keyEvents','sessionKeyEventRate'];
// GA4 Pages and screens; Events.
const PAGE=['screenPageViews','activeUsers','userEngagementDuration','eventCount','keyEvents'];
const EVENT=['eventCount','activeUsers','keyEvents'];
// The report tables: GA4 dimensions, metrics, the metric they are sorted by and how many rows are kept.
const TABLES={
 channel:{dims:['sessionDefaultChannelGroup'],limit:50},
 sourceMedium:{dims:['sessionSource','sessionMedium'],limit:500},
 campaign:{dims:['sessionCampaignName'],limit:200},
 landing:{dims:['landingPagePlusQueryString'],limit:500},
 page:{dims:['pagePath','pageTitle'],metrics:PAGE,order:'screenPageViews',limit:1000},
 event:{dims:['eventName'],metrics:EVENT,order:'eventCount',limit:200},
 newVsReturning:{dims:['newVsReturning'],limit:10},
 device:{dims:['deviceCategory'],limit:10},
 country:{dims:['countryId','country'],limit:250},
 city:{dims:['city','countryId'],limit:250},
 language:{dims:['languageCode','language'],limit:100},
 browser:{dims:['browser'],limit:50},
 browserVersion:{dims:['browser','browserVersion'],limit:100},
 os:{dims:['operatingSystem'],limit:50},
 osVersion:{dims:['operatingSystemWithVersion'],limit:100},
 resolution:{dims:['screenResolution','deviceCategory'],limit:150},
 deviceModel:{dims:['mobileDeviceBranding','mobileDeviceModel'],limit:100},
};
// Which dimensions identify a row for its detail (a page row is a path; its titles are merged).
const ROW_KEYS={page:['pagePath']};
const KEEP={sourceMedium:300,landing:300,page:300,city:200};
// The change sentence: channels, pages and landing pages read for both periods, so the page can say where a figure's
// change came from (views and key events by page; sessions and new users by landing page, where a session starts). TABLES
// read the current period only, but a table of a change's own dimension is read with it (PAIRED).
const CHANGES={
 channel:{dim:'sessionDefaultChannelGroup',metrics:['screenPageViews','sessions','keyEvents','newUsers','activeUsers'],order:'sessions',limit:200},
 page:{dim:'pagePath',metrics:['screenPageViews','keyEvents'],order:'screenPageViews',limit:2000},
 landing:{dim:'landingPagePlusQueryString',metrics:['sessions','newUsers'],order:'sessions',limit:2000},
};
const CHANGE_KEEP=500;
// The page's figures, Channels, New / returning, Devices, the change sentence's channels and the quality notes (events,
// source / medium) come from these; the other tables and the pages behind a change are read with `periodTables`.
const FIRST_TABLES=['channel','newVsReturning','device','event','sourceMedium'];
const REST_TABLES=Object.keys(TABLES).filter(n=>!FIRST_TABLES.includes(n));
// Tables read as one report over both periods with the change of the same dimension: Channel in the first part, and
// Landing pages in the other, which makes that part nine reports, one round of the nine reads at once (Ga4Requests).
// Pages are not paired: their table is by path and title. The changes left are read on their own (LONE_CHANGES). A
// paired report takes its change's order and limit, so a paired table must be sorted as its change: that order decides
// which rows the shared limit keeps. Do not unpair Channel instead, as the first part reads no change on its own. The
// whole period (`all`) has no period before it, so no changes: its paired tables are read for it alone, as the others.
const PAIRED=Object.keys(CHANGES).filter(n=>TABLES[n]?.dims.join()===CHANGES[n].dim);
const LONE_CHANGES=Object.keys(CHANGES).filter(n=>!PAIRED.includes(n));
const pairedIn=(w,n)=>PAIRED.includes(n)&&!w.all;
// A paired report keeps the current period's rows for its table. GA4 answers each period for every value seen in either,
// at zero where it had none, so a value seen only in the period before is dropped, as a report of the current period alone
// leaves it out. The rows are sorted again by the report's order once picked, so the table does not depend on how GA4
// orders rows over two periods. Its row limit is the change's and covers both periods; the table keeps the current
// period's first rows (KEEP), which only a period before with far more values ahead of them would push past it.
type Ga4Report={dimensionHeaders?:{name:string}[];metricHeaders?:{name:string}[];rows?:{dimensionValues?:{value?:string}[];metricValues?:{value?:string}[]}[]};
const currentOf=(report:Ga4Report|null|undefined,order:string)=>{const i=(report?.dimensionHeaders||[]).findIndex(h=>h.name==='dateRange');if(i<0)return report;
 const m=(report.metricHeaders||[]).findIndex(h=>h.name===order),rows=(report.rows||[]).filter(r=>r.dimensionValues?.[i]?.value==='current'&&(r.metricValues||[]).some(v=>Number(v?.value)));
 if(m>=0)rows.sort((a,b)=>num(b.metricValues?.[m]?.value)-num(a.metricValues?.[m]?.value));return {...report,rows};};
// One row per value with its current and previous figures; the largest in either period first. A page is its path:
// GA4 counts /cn and /cn/ (and a landing page with each query string) apart, which would split one page's change.
const pathKey=v=>{const p=String(v).split(/[?#]/)[0].replace(/\/+$/,'');return p||(String(v).startsWith('/')?'/':String(v));};
function changeRows(name,report){const c=CHANGES[name],by=new Map();
 for(const r of rowsOf(report)){const k=name==='channel'?r[c.dim]:pathKey(r[c.dim]);if(!by.has(k))by.set(k,{key:k,current:{},previous:{}});const o=by.get(k)[r.dateRange==='previous'?'previous':'current'];for(const [f,v] of Object.entries(values(Object.fromEntries(c.metrics.filter(m=>m in r).map(m=>[m,r[m]])))))o[f]=(o[f]||0)+v;}
 const size=r=>Math.max(...Object.values(r.current),...Object.values(r.previous),0);
 return [...by.values()].sort((a,b)=>size(b)-size(a)).slice(0,CHANGE_KEEP);}
// A day (YYYY-MM-DD) within a range.
const inWindow=(date:string,from:string,to:string)=>date>=from&&date<=to;
// Whether `zone` names a time zone Intl knows.
const knownZone=(zone:unknown):zone is string=>{if(typeof zone!=='string'||!zone)return false;try{new Intl.DateTimeFormat('en-US',{timeZone:zone});return true;}catch{return false;}};
// Milliseconds from `now` to the next midnight in `zone` (UTC when the zone is unknown to Intl).
function untilMidnight(zone:string,now:number){let clock;try{clock=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));}catch{return 24*HOUR-now%(24*HOUR);}
 return 24*HOUR-((Number(clock.hour)*60+Number(clock.minute))*60+Number(clock.second))*1000-now%1000;}
const range=(startDate,endDate,name)=>({startDate,endDate,...(name?{name}:{})});
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
function rowsOf(report){const dims=(report?.dimensionHeaders||[]).map(h=>h.name),mets=(report?.metricHeaders||[]).map(h=>h.name);
 return (report?.rows||[]).map(r=>{const o={};dims.forEach((d,i)=>{o[d]=r.dimensionValues?.[i]?.value??'';});mets.forEach((m,i)=>{o[m]=num(r.metricValues?.[i]?.value);});return o;});}
// GA4 names → the page's names. Users of a row are GA4's own count for that row; rows of one table do not add up to the total.
function values(r){const o={};for(const [to,from] of [['users','activeUsers'],['newUsers','newUsers'],['sessions','sessions'],['engaged','engagedSessions'],['duration','userEngagementDuration'],['views','screenPageViews'],['events','eventCount'],['keyEvents','keyEvents'],['keyEventRate','sessionKeyEventRate']])if(from in r)o[to]=r[from];return o;}
const aiOf=(source,medium)=>providerOf(String(source||''),String(medium||''));
const request=(dims,metrics,dateRanges,order,limit,filter)=>({dateRanges,dimensions:dims.map(name=>({name})),metrics:metrics.map(name=>({name})),...(order?{orderBys:[{metric:{metricName:order},desc:true}]}:{}),...(limit?{limit:String(limit)}:{}),...(filter?{dimensionFilter:filter}:{}),keepEmptyRows:false});
const exact=pairs=>({andGroup:{expressions:pairs.map(([fieldName,value])=>({filter:{fieldName,stringFilter:{matchType:'EXACT',value,caseSensitive:true}}}))}});
// A row's identity: its key dimensions joined, so the page can ask for that row's days.
function tableRows(name,report){const t=TABLES[name];const rows=rowsOf(report);
 if(name==='page'){const by=new Map();for(const r of rows){const k=r.pagePath;const o=by.get(k);if(!o){by.set(k,{key:k,dims:{pagePath:k},title:r.pageTitle,top:r.screenPageViews,...values(r)});continue;}
   for(const [f,v] of Object.entries(values(r)))o[f]=(o[f]||0)+v;if(r.screenPageViews>o.top){o.top=r.screenPageViews;o.title=r.pageTitle;}}
  return [...by.values()].map(({top,...o})=>o).sort((a,b)=>b.views-a.views).slice(0,KEEP.page);}
 return rows.map(r=>{const dims=Object.fromEntries(t.dims.map(d=>[d,r[d]]));const o={key:t.dims.map(d=>r[d]).join('\u0001'),dims,...values(r)};
  if(name==='sourceMedium'){const ai=aiOf(r.sessionSource,r.sessionMedium);if(ai)o.ai=ai;}return o;}).slice(0,KEEP[name]||t.limit);}

class WebsiteReport{
 requests=new Ga4Requests();
 tokenPending=new Map<string|number,Promise<string>>();
 zonePending=new Map<string,Promise<string>>();
 tokens=new Map<string|number,{at:number;token:string}>();
 history:Ga4ReportCache;
 constructor(plugin){this.p=plugin;this.history=new Ga4ReportCache((plugin as {db?:LegacyDatabase}).db,'ga4-reports',(plugin as {app?:{logger?:{warn(message:string,meta?:Record<string,unknown>):void}}}).app?.logger);this.zones=new Map();this.liveCache=new Map();this.liveSummaryCache=new Map();this.metaCache=new Map();}
 // The project's Google connection (proxy profile or simulated upstream), the same one the sync uses.
 json(id,url,init){return googleJson(url,init,this.p.googleFetch?.(id));}
 // Access tokens last an hour; keep one for 45 minutes so the per-minute realtime view does not refresh it every time.
 async token(id:string|number):Promise<string>{const hit=this.tokens.get(id);if(hit&&Date.now()-hit.at<45*MIN)return hit.token;
  if(this.tokenPending.has(id))return this.tokenPending.get(id);
  const plugin=this.p as {token:(id:string|number)=>Promise<string>};
  const pending=Promise.resolve().then(()=>plugin.token(id)).then(token=>{this.tokens.set(id,{at:Date.now(),token});return token;},e=>this.explain(e)).finally(()=>this.tokenPending.delete(id));this.tokenPending.set(id,pending);return pending;}
 // Google's errors become a reason people can act on; NocoReach's own (such as 请先授权 Google 账号) pass through.
 explain(e){if(e?.code==='invalid_grant')fail(systemMessageText('google.authorizationExpired'),409);
  if(e?.code==='invalid_client')fail(systemMessageText('google.googleRejectedClientAskAdmin'),409);
  if(e?.code==='google_api_error'&&(e?.status===401||e?.status===403))fail(systemMessageText('dataViews.ga4PropertyAccessDenied'),409);
  if(!e?.code&&e?.status&&e.status<500)throw e;
  this.p.app?.logger?.warn('NocoReach GA4 report failed',{message:e?.message,code:e?.code,status:e?.status});const reason=googleReason(e);
  fail(reason?systemMessageText('dataViews.ga4ReadFailedReason',{0:reason}):systemMessageText('dataViews.ga4ReadFailed'),502);}
 scope(id:string|number,property:string){const plugin=this.p as {network?:{mockCacheKey?:(connection:'google',projectId:string)=>string|undefined}};return [String(id),property,plugin.network?.mockCacheKey?.('google',String(id))];}
 async post(id,property,method,body,baseUrl=DATA){for(let attempt=0;;attempt++){try{return await this.requests.run(this.scope(id,property),property,method,body,async()=>{const token=await this.token(id);
  try{return await this.json(id,`${baseUrl}/properties/${property}:${method}`,{...jsonRequest(token,body),signal:AbortSignal.timeout(30000)});}
  catch(e){if(e?.code==='invalid_grant'||e?.status===401)this.tokens.delete(id);throw e;}});}
  catch(e){const deadline=retryDeadline.getStore();if(e?.status!==429||/tokens/i.test(String(e?.message||''))||attempt>=RETRY_429_MS.length||(deadline!==undefined&&Date.now()+RETRY_429_MS[attempt]>deadline))throw e;
   this.p.app?.logger?.warn('NocoReach GA4 rate limited, asking again',{property,method,attempt:attempt+1,message:e?.message});await new Promise(resolve=>{const timer=setTimeout(resolve,RETRY_429_MS[attempt]);timer.unref?.();});}}}
 // Up to five reports per call. A report GA4 refuses (an incompatible combination) is left out on its own, logged,
 // instead of failing the page.
 async batch(id,property,requests){// GA4 takes five reports a request and the lane runs nine at once, so reports go nine at a time, as five and four.
  const parts=[];for(let i=0;i<requests.length;i+=9){const chunk=requests.slice(i,i+9);parts.push(chunk.slice(0,5));if(chunk.length>5)parts.push(chunk.slice(5));}
  const refused=e=>e?.status===400&&e?.code==='google_api_error';
  const one=async r=>{try{return await this.post(id,property,'runReport',r);}catch(x){if(!refused(x))this.explain(x);this.p.app?.logger?.warn('NocoReach GA4 report left out',{message:x?.message,dimensions:r.dimensions?.map(d=>d.name)});return null;}};
  const done=await Promise.all(parts.map(async part=>{try{const reports=(await this.post(id,property,'batchRunReports',{requests:part})).reports||[];return part.map((_,i)=>reports[i]||null);}
   catch(e){if(!refused(e))this.explain(e);const out=[];for(const r of part)out.push(await one(r));return out;}}));
  return done.flat();}
 // The property's time zone, kept a day. A failed lookup keeps the last known zone (or UTC, unconfirmed) for five minutes
 // only, so one timeout does not leave the Today card on the wrong hours for a day. Callers at the same time share one lookup, so a
 // late failure cannot overwrite a zone another lookup has just confirmed. With none known yet (after a restart), the zone
 // the GA4 sync kept on the project answers at once: a page with a saved report does not wait on the Admin API, and an
 // Admin API failing then cannot end Traffic's windows in UTC-12 and replace that report with a day-short one.
 timeZone(id,property){const hit=this.zones.get(property);if(hit&&Date.now()-hit.at<hit.ttl)return Promise.resolve(hit.zone);
  if(!this.zonePending.has(property))this.zonePending.set(property,(hit?this.lookupZone(id,property):this.savedZone(id,property).then(zone=>zone||this.lookupZone(id,property))).finally(()=>this.zonePending.delete(property)));return this.zonePending.get(property);}
 // The zone kept on the project for this property (sync-service.ts, `rememberProperty`), trusted for a day like a lookup.
 async savedZone(id,property){let project;try{project=await this.p.project?.(id);}catch{return '';}
  const zone=String(project?.analyticsPropertyId)===String(property)?project?.analyticsPropertyTimeZone:'';if(!knownZone(zone))return '';
  this.zones.set(property,{at:Date.now(),zone,confirmed:true,ttl:24*HOUR});return zone;}
 async lookupZone(id,property){let zone='UTC',confirmed=true,ok=true;
  try{zone=(await this.json(id,`${GOOGLE_ENDPOINTS.analyticsAdmin}/properties/${property}`,{...jsonRequest(await this.token(id)),signal:AbortSignal.timeout(20000)})).timeZone||'UTC';}
  catch(e){ok=false;const known=this.zones.get(property);zone=known?.zone||'UTC';confirmed=Boolean(known?.confirmed);this.p.app?.logger?.warn('NocoReach GA4 time zone lookup failed',{message:e?.message,code:e?.code,status:e?.status});}
  this.zones.set(property,{at:Date.now(),zone,confirmed,ttl:ok?24*HOUR:5*MIN});return zone;}

 // The zone Traffic's windows end in: the property's own unless the lookup failed with none confirmed, then UTC-12,
 // the last zone to finish a day, so the window may end a day early but never on a day still under way.
 endZone(property:string,zone=this.zones.get(property)?.zone){return this.zones.get(property)?.confirmed===false?'Etc/GMT+12':zone||'UTC';}
 // Yesterday in that zone: the last full day GA4 can report, and the end of every Traffic window. A zone already
 // looked up is used even past its time while a new lookup runs, so the page waits on the Admin API only the first time.
 async yesterday(id:string|number,property:string){const hit=this.zones.get(property);if(hit&&Date.now()-hit.at>=hit.ttl)void this.timeZone(id,property).catch(()=>{});
  const zone=this.endZone(property,hit?hit.zone:await this.timeZone(id,property)),now=new Date(businessNow(this.p,id,'google'));
  try{return resolveGa4SyncRange({},zone,now).targetEnd;}catch{return resolveGa4SyncRange({},'Etc/GMT+12',now).targetEnd;}}
 // The totals, the daily line and the tables all cover the window `w`, which ends yesterday: GA4 is still processing its
 // last two days, so a report read in the night is read again at MORNING_READ_HOUR, and any lasts at most until midnight
 // where it ends, when yesterday moves on and the same range names other days. The browser keys the page by range, not by window, so the expiry it gets
 // is cut to this instance's own midnight (a stored copy may come from another zone), and to five minutes while the zone
 // is unconfirmed: it then asks again and moves to the property's own yesterday once the lookup succeeds. A new day's
 // window is answered from the view's previous one while it is read, so the report keeps the window it holds, and the
 // `settledThrough` of the day it was read: its days after that were still being processed when GA4 gave them.
 // Whether a period report read at `now` is a night read, which lives only until MORNING_READ_HOUR: one read before the
 // hour before it. The sync tick reads `periodTables` ahead only when it is not, so once a day, with yesterday whole.
 nightRead(property:string,now:number){return 24*HOUR-untilMidnight(this.endZone(property),now)<(MORNING_READ_HOUR-1)*HOUR;}
 // Whether a period report read now lasts until midnight. With no zone held yet it is looked up first, as `yesterday` does,
 // so the hour is the property's rather than UTC's; one held past its time is used while it is refreshed. A project with
 // no GA4 property has nothing to read ahead, and no zone to look up.
 async dayRead(id:string|number,property:string){if(!property)return false;if(!this.zones.has(property))await this.timeZone(id,property);return !this.nightRead(property,businessNow(this.p,id,'google'));}
 period(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('period',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readPeriod(id,property,w,filter);
  });}
 // The other report tables of the same window, with the same lifetime; their own family, so neither part's copy retires
 // the other's.
 periodTables(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('period-tables',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readTables(id,property,w,filter);
  });}
 // Traffic integrity & bot radar: detects non-production hosts, headless viewports, bad browsers,
 // referral spam and statistically anomalous clusters, then returns clean human vs bot summaries,
 // daily trends, per-host split and top bot-targeted landing pages.
 integrity(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[]}={}){
  return this.periodPart('integrity',id,property,w,options,()=>this.readIntegrity(id,property,w));}
 async resolveTrafficFilterSpec(id:string|number,property:string,w:unknown,{trafficMode,hosts,cutoff,settledThrough,view}:{trafficMode:TrafficMode;hosts:string[];cutoff?:string;settledThrough?:string;view?:unknown[]}){
  if(trafficMode==='all'&&!hosts.length)return null;
  if(trafficMode==='all')return {trafficMode:'all' as const,hosts,nonProdHosts:[] as string[],behavioralClusters:[]};
  const info=await this.integrity(id,property,w,{cutoff,settledThrough,view});
  const spec=info?.filterSpec||{nonProdHosts:[],behavioralClusters:[]};
  return {trafficMode,hosts,nonProdHosts:spec.nonProdHosts||[],behavioralClusters:spec.behavioralClusters||[]};}
 async resolveTrafficFilter(id:string|number,property:string,w:unknown,{trafficMode,hosts,cutoff,settledThrough,view,queryDimensions}:{trafficMode:TrafficMode;hosts:string[];cutoff?:string;settledThrough?:string;view?:unknown[];queryDimensions?:readonly string[]}){
  if(trafficMode==='all'&&!hosts.length)return undefined;
  const spec=await this.resolveTrafficFilterSpec(id,property,w,{trafficMode,hosts,cutoff,settledThrough,view});
  return spec?buildTrafficFilter({...spec,queryDimensions}):undefined;}
 async readIntegrity(id:string|number,property:string,w:any){
  let projectDomains:string[]=[];
  try{const proj=await this.p.project?.(id);if(Array.isArray(proj?.domains))projectDomains=proj.domains;}catch{}
  const current=[range(w.start,w.end)];
  const probeMets=['sessions','activeUsers','newUsers','engagedSessions','userEngagementDuration','screenPageViews','keyEvents'];
  const [hostRep,resRep,clusterRep,sourceRep]=await this.batch(id,property,[
   request(['hostName'],probeMets,current,'sessions',50),
   request(['screenResolution'],probeMets,current,'sessions',80),
   request(['screenResolution','sessionDefaultChannelGroup','country','operatingSystemWithVersion','browser','newVsReturning'],probeMets,current,'sessions',80),
   request(['sessionSource','sessionMedium'],probeMets,current,'sessions',60),
  ]);
  const hostRows=rowsOf(hostRep),resRows=rowsOf(resRep),clusterRows=rowsOf(clusterRep),sourceRows=rowsOf(sourceRep);
  const nonProdHosts=hostRows.map(r=>String(r.hostName||'')).filter(h=>h&&isNonProdHost(h,projectDomains));
  const {specs:behavioralClusters,summaries:behSummaries}=detectBehavioralClusters(clusterRows);
  const resSummaries=detectResolutionClusters(resRows);
  const refSummaries=detectReferralSpam(sourceRows);
  const clusters=[...resSummaries,...behSummaries,...refSummaries].sort((a,b)=>b.sessions-a.sessions).slice(0,12);
  const humanFilter=buildTrafficFilter({trafficMode:'human',hosts:[],nonProdHosts,behavioralClusters});
  const botFilter=buildTrafficFilter({trafficMode:'bot',hosts:[],nonProdHosts,behavioralClusters});
  const totalFilter=nonProdHosts.length?{notExpression:{filter:{fieldName:'hostName',inListFilter:{values:nonProdHosts,caseSensitive:true}}}}:undefined;
  const dayLimit=Math.max(1000,(w.days||Math.ceil((Date.parse(w.end)-Date.parse(w.start))/86400000)+1)*2);
  const [totalTotRep,humanTotRep,botTotRep,humanDailyRep,botDailyRep,botHostRep,botLandingRep]=await this.batch(id,property,[
   request([],SESSION,current,null,null,totalFilter),
   request([],SESSION,current,null,null,humanFilter),
   request([],SESSION,current,null,null,botFilter),
   request(['date'],['sessions','activeUsers','screenPageViews','engagedSessions'],current,null,dayLimit,humanFilter),
   request(['date'],['sessions','activeUsers','screenPageViews','engagedSessions'],current,null,dayLimit,botFilter),
   request(['hostName'],['sessions','activeUsers','screenPageViews','engagedSessions','keyEvents'],current,'sessions',50,botFilter),
   request(['hostName','landingPagePlusQueryString'],['sessions','userEngagementDuration','engagedSessions','keyEvents'],current,'sessions',15,botFilter),
  ]);
  const total=values(rowsOf(totalTotRep)[0]||{}),human=values(rowsOf(humanTotRep)[0]||{}),bot=values(rowsOf(botTotRep)[0]||{});
  const nonProdSet=new Set(nonProdHosts);
  const nonProd=hostRows.filter(r=>nonProdSet.has(String(r.hostName||''))).reduce((acc,r)=>({sessions:acc.sessions+(r.sessions||0),users:acc.users+(r.activeUsers||0),views:acc.views+(r.screenPageViews||0)}),{sessions:0,users:0,views:0});
  const botByHost=new Map(rowsOf(botHostRep).map(r=>[String(r.hostName||''),r]));
  const hosts=hostRows.map(r=>{
   const host=String(r.hostName||''),isNonProd=nonProdSet.has(host),totalSessions=r.sessions||0,botRow=botByHost.get(host),botSessions=isNonProd?0:(botRow?.sessions||0);
   const humanSessions=isNonProd?0:Math.max(0,totalSessions-botSessions);
   const humanEngaged=isNonProd?0:Math.max(0,(r.engagedSessions||0)-(botRow?.engagedSessions||0));
   return {host,isNonProd,totalSessions,humanSessions,botSessions,botShare:totalSessions&&!isNonProd?botSessions/totalSessions:0,humanEngagementRate:humanSessions?humanEngaged/humanSessions:0,views:r.screenPageViews||0,keyEvents:r.keyEvents||0};
  }).filter(h=>h.host&&h.totalSessions>0).sort((a,b)=>b.totalSessions-a.totalSessions);
  const fmtDay=d=>`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`;
  const hByDate=new Map(rowsOf(humanDailyRep).map(r=>[fmtDay(r.date),r]));
  const bByDate=new Map(rowsOf(botDailyRep).map(r=>[fmtDay(r.date),r]));
  const dates=[...new Set([...hByDate.keys(),...bByDate.keys()])].filter(d=>inWindow(d,w.start,w.end)).sort();
  const daily=dates.map(date=>{
   const hr=hByDate.get(date),br=bByDate.get(date),hs=hr?.sessions||0,bs=br?.sessions||0,ts=hs+bs;
   return {date,humanSessions:hs,botSessions:bs,totalSessions:ts,botShare:ts?bs/ts:0,humanUsers:hr?.activeUsers||0,botUsers:br?.activeUsers||0};
  });
  const botLandingPages=rowsOf(botLandingRep).map(r=>{
   const s=r.sessions||0;
   return {host:String(r.hostName||''),path:String(r.landingPagePlusQueryString||'/'),sessions:s,avgEngSec:s?(r.userEngagementDuration||0)/s:0,engagementRate:s?(r.engagedSessions||0)/s:0,keyEvents:r.keyEvents||0};
  });
  const denomSess=(human.sessions||0)+(bot.sessions||0)||total.sessions||0;
  const denomUsers=(human.users||0)+(bot.users||0)||total.users||0;
  const denomKey=(human.keyEvents||0)+(bot.keyEvents||0)||total.keyEvents||0;
  return {
   summary:{total,human,bot,nonProd,botShare:denomSess?(bot.sessions||0)/denomSess:0,botUserShare:denomUsers?(bot.users||0)/denomUsers:0,botKeyEventShare:denomKey?(bot.keyEvents||0)/denomKey:0},
   daily,hosts,clusters,botLandingPages,
   filterSpec:{nonProdHosts,behavioralClusters},
   missing:[],complete:Boolean(totalTotRep&&humanTotRep&&botTotRep),
  };}
 // Extended acquisition tables: first-user attribution (firstUser*), external full referrer URLs, and UTM content/term.
 acquisitionExtra(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('acquisition-extra',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readAcquisitionExtra(id,property,w,filter,hosts);
  });}
 async readAcquisitionExtra(id,property,w,extraFilter?,selectedHosts=[]){
  let projectDomains:string[]=[];
  try{const proj=await this.p.project?.(id);if(Array.isArray(proj?.domains))projectDomains=proj.domains;}catch{}
  const internalSet=new Set([...projectDomains,...selectedHosts].map(d=>String(d||'').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,'').replace(/^www\./,'')).filter(Boolean));
  const isInternalUrl=(raw:string)=>{try{const h=new URL(raw).hostname.toLowerCase().replace(/^www\./,'');for(const d of internalSet){if(h===d||h.endsWith(`.${d}`))return true;}return false;}catch{return false;}};
  const current=[range(w.start,w.end)];
  const FIRST_METRICS=['activeUsers','newUsers','sessions','engagedSessions','userEngagementDuration','screenPageViews','eventCount','keyEvents'];
  const [fCh,fSm,fCmp,refRep,utmContRep,utmTermRep]=await this.batch(id,property,[
   request(['firstUserDefaultChannelGroup'],FIRST_METRICS,current,'sessions',50,extraFilter),
   request(['firstUserSource','firstUserMedium'],FIRST_METRICS,current,'sessions',250,extraFilter),
   request(['firstUserCampaignName'],FIRST_METRICS,current,'sessions',150,extraFilter),
   request(['pageReferrer'],SESSION,current,'sessions',300,extraFilter),
   request(['sessionManualAdContent'],SESSION,current,'sessions',150,extraFilter),
   request(['sessionManualTerm'],SESSION,current,'sessions',150,extraFilter),
  ]);
  const mapRows=(rep,dims:string[],extra?:(r:any)=>Record<string,unknown>)=>rowsOf(rep).map(r=>({key:dims.map(d=>r[d]).join('\u0001'),dims:Object.fromEntries(dims.map(d=>[d,r[d]])),...values(r),...(extra?extra(r):{})}));
  const firstChannel=mapRows(fCh,['firstUserDefaultChannelGroup']);
  const firstSourceMedium=mapRows(fSm,['firstUserSource','firstUserMedium'],r=>{const ai=aiOf(r.firstUserSource,r.firstUserMedium);return ai?{ai}:{};});
  const firstCampaign=mapRows(fCmp,['firstUserCampaignName']);
  const referrerUrl=mapRows(refRep,['pageReferrer']).filter(r=>{const u=String(r.dims.pageReferrer||'').trim();return u&&/^https?:\/\//i.test(u)&&!isInternalUrl(u);}).slice(0,200);
  const utmContent=mapRows(utmContRep,['sessionManualAdContent']).filter(r=>{const v=String(r.dims.sessionManualAdContent||'').trim();return v&&v!=='(not set)';});
  const utmTerm=mapRows(utmTermRep,['sessionManualTerm']).filter(r=>{const v=String(r.dims.sessionManualTerm||'').trim();return v&&v!=='(not set)';});
  return {
   tables:{firstChannel,firstSourceMedium,firstCampaign,referrerUrl,utmContent,utmTerm},
   missing:[],
   complete:Boolean(fCh&&fSm&&refRep),
  };}

 // Page navigation flow graph: top (pageReferrer -> pagePath) transitions for upstream/downstream exploration.
 pageFlow(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('page-flow',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readPageFlow(id,property,w,filter,hosts);
  });}
 async readPageFlow(id,property,w,extraFilter?,selectedHosts=[]){
  let projectDomains:string[]=[];
  try{const proj=await this.p.project?.(id);if(Array.isArray(proj?.domains))projectDomains=proj.domains;}catch{}
  const internalHosts=[...new Set([...projectDomains,...selectedHosts].map(d=>String(d||'').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,'').replace(/^www\./,'')).filter(Boolean))];
  const current=[range(w.start,w.end)];
  const [rep]=await this.batch(id,property,[
   request(['pageReferrer','pagePath'],['screenPageViews','activeUsers','sessions'],current,'screenPageViews',500,extraFilter),
  ]);
  const edges=rowsOf(rep).map(r=>({
   referrer:String(r.pageReferrer||'').trim(),
   path:pathKey(r.pagePath||'/'),
   views:r.screenPageViews||0,
   users:r.activeUsers||0,
   sessions:r.sessions||0,
  })).filter(e=>e.views>0||e.sessions>0);
  return {edges,internalHosts,missing:[],complete:Boolean(rep)};}

 // Retention, stickiness (daily DAU/WAU/MAU), cohort matrices (weekly + daily), and 7x24 day-of-week x hour heatmap.
 retention(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('retention',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readRetention(id,property,w,filter);
  });}
 async readRetention(id,property,w,extraFilter?){
  const current=[range(w.start,w.end)];
  const dayLimit=Math.max(500,(w.days||30)*2);
  const [stickRep,heatRep]=await this.batch(id,property,[
   request(['date'],['active1DayUsers','active7DayUsers','active28DayUsers','dauPerMau','wauPerMau','dauPerWau'],current,null,dayLimit,extraFilter),
   request(['dayOfWeek','hour'],['sessions','activeUsers','screenPageViews','engagedSessions'],current,null,200,extraFilter),
  ]);
  const stickiness=rowsOf(stickRep).map(r=>({
   date:`${r.date.slice(0,4)}-${r.date.slice(4,6)}-${r.date.slice(6,8)}`,
   dau:r.active1DayUsers||0,
   wau:r.active7DayUsers||0,
   mau:r.active28DayUsers||0,
   dauPerMau:r.dauPerMau||0,
   wauPerMau:r.wauPerMau||0,
   dauPerWau:r.dauPerWau||0,
  })).sort((a,b)=>a.date.localeCompare(b.date));
  const heatmap=rowsOf(heatRep).map(r=>({
   dayOfWeek:parseInt(r.dayOfWeek,10),
   hour:parseInt(r.hour,10),
   sessions:r.sessions||0,
   users:r.activeUsers||0,
   views:r.screenPageViews||0,
   engaged:r.engagedSessions||0,
  })).filter(c=>c.dayOfWeek>=0&&c.dayOfWeek<=6&&c.hour>=0&&c.hour<=23);
  const shiftDate=(base:string,deltaDays:number)=>new Date(Date.parse(base+'T00:00:00Z')+deltaDays*86400000).toISOString().slice(0,10);
  const buildCohortReq=(granularity:'WEEKLY'|'DAILY',countCohorts:number,endOffset:number)=>{
   const span=granularity==='WEEKLY'?7:1;
   const cohorts=[];
   for(let i=countCohorts-1;i>=0;i--){
    const endDate=shiftDate(w.end,-i*span);
    const startDate=shiftDate(endDate,-(span-1));
    cohorts.push({name:granularity==='WEEKLY'?`${startDate}~${endDate}`:endDate,dimension:'firstSessionDate',dateRange:{startDate,endDate}});
   }
   return {
    dimensions:[{name:'cohort'},{name:granularity==='WEEKLY'?'cohortNthWeek':'cohortNthDay'}],
    metrics:[{name:'cohortActiveUsers'},{name:'cohortTotalUsers'}],
    cohortSpec:{cohorts,cohortsRange:{granularity,startOffset:0,endOffset}},
    ...(extraFilter?{dimensionFilter:extraFilter}:{}),
    limit:'500',
   };
  };
  const parseCohort=(rep,nthDim:string,maxOffset:number)=>{
   const by=new Map();
   for(const r of rowsOf(rep)){
    const name=String(r.cohort||''),nth=parseInt(r[nthDim],10);
    if(!name||!Number.isFinite(nth)||nth<0||nth>maxOffset)continue;
    let entry=by.get(name);
    if(!entry){entry={cohort:name,total:0,offsets:Array(maxOffset+1).fill(null)};by.set(name,entry);}
    if(r.cohortTotalUsers>entry.total)entry.total=r.cohortTotalUsers;
    entry.offsets[nth]=r.cohortActiveUsers||0;
   }
   return [...by.values()].sort((a,b)=>a.cohort.localeCompare(b.cohort));
  };
  const safeCohort=async(req)=>{
   try{return await this.post(id,property,'runReport',req);}
   catch(e){
    // Retry without extraFilter if GA4 refuses cohort + dimensionFilter combo.
    if(req.dimensionFilter&&e?.status===400){const {dimensionFilter:_,...plain}=req;try{return await this.post(id,property,'runReport',plain);}catch{return null;}}
    return null;
   }
  };
  const [weeklyRep,dailyRep]=await Promise.all([
   safeCohort(buildCohortReq('WEEKLY',6,5)),
   safeCohort(buildCohortReq('DAILY',8,7)),
  ]);
  return {
   stickiness,
   heatmap,
   weeklyCohort:parseCohort(weeklyRep,'cohortNthWeek',5),
   dailyCohort:parseCohort(dailyRep,'cohortNthDay',7),
   missing:[],
   complete:Boolean(stickRep&&heatRep),
  };}

 // Audience demographics & interests (subject to Google Signals / privacy thresholding).
 demographics(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('demographics',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readDemographics(id,property,w,filter);
  });}
 async readDemographics(id,property,w,extraFilter?){
  const current=[range(w.start,w.end)];
  const DEMO_METRICS=['activeUsers','newUsers','sessions','engagedSessions','userEngagementDuration','keyEvents'];
  const [ageRep,genderRep,interestRep]=await this.batch(id,property,[
   request(['userAgeBracket'],DEMO_METRICS,current,'sessions',20,extraFilter),
   request(['userGender'],DEMO_METRICS,current,'sessions',10,extraFilter),
   request(['brandingInterest'],DEMO_METRICS,current,'sessions',50,extraFilter),
  ]);
  const mapDemo=(rep,dim:string)=>rowsOf(rep).map(r=>({key:r[dim],dims:{[dim]:r[dim]},...values(r)}));
  const thresholded=Boolean(ageRep?.metadata?.subjectToThresholding||genderRep?.metadata?.subjectToThresholding||interestRep?.metadata?.subjectToThresholding);
  return {
   tables:{age:mapDemo(ageRep,'userAgeBracket'),gender:mapDemo(genderRep,'userGender'),interest:mapDemo(interestRep,'brandingInterest')},
   thresholded,
   missing:[],
   complete:Boolean(ageRep||genderRep||interestRep),
  };}

 // Google Ads spend/clicks/impressions/keywords + Revenue & channel ROI.
 adsRevenue(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('ads-revenue',id,property,w,{...options,keyExtra},async()=>{
   const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readAdsRevenue(id,property,w,filter);
  });}
 async readAdsRevenue(id,property,w,extraFilter?){
  const current=[range(w.start,w.end)];
  const ADS_METRICS=['advertiserAdCost','advertiserAdClicks','advertiserAdImpressions','sessions','engagedSessions','keyEvents','totalRevenue'];
  const [sumRep,campRep,adGrpRep,kwRep,revChRep]=await this.batch(id,property,[
   request([],['advertiserAdCost','advertiserAdClicks','advertiserAdImpressions','advertiserAdCostPerClick','returnOnAdSpend','totalRevenue','purchaseRevenue','transactions','sessions','keyEvents'],current,null,null,undefined),
   request(['sessionGoogleAdsCampaignName'],ADS_METRICS,current,'advertiserAdCost',100,undefined),
   request(['sessionGoogleAdsAdGroupName'],ADS_METRICS,current,'advertiserAdCost',100,undefined),
   request(['sessionGoogleAdsKeyword'],ADS_METRICS,current,'advertiserAdCost',100,undefined),
   request(['sessionDefaultChannelGroup'],['sessions','activeUsers','transactions','totalRevenue','purchaseRevenue','keyEvents'],current,'totalRevenue',50,extraFilter),
  ]);
  const sRow=rowsOf(sumRep)[0]||{};
  const currencyCode=sumRep?.metadata?.currencyCode||'USD';
  const mapAds=(rep,dim:string)=>rowsOf(rep).filter(r=>{const name=String(r[dim]||'').trim();return name&&name!=='(not set)'||(r.advertiserAdCost>0||r.advertiserAdClicks>0||r.advertiserAdImpressions>0);}).map(r=>{
   const cost=r.advertiserAdCost||0,clicks=r.advertiserAdClicks||0,impressions=r.advertiserAdImpressions||0,revenue=r.totalRevenue||0;
   return {
    key:String(r[dim]||'(not set)'),
    cost,clicks,impressions,
    cpc:clicks?cost/clicks:null,
    ctr:impressions?clicks/impressions:null,
    sessions:r.sessions||0,
    engaged:r.engagedSessions||0,
    keyEvents:r.keyEvents||0,
    revenue,
    roas:cost>0?revenue/cost:null,
   };
  });
  const revenueByChannel=rowsOf(revChRep).map(r=>({
   channel:String(r.sessionDefaultChannelGroup||'(not set)'),
   sessions:r.sessions||0,
   users:r.activeUsers||0,
   transactions:r.transactions||0,
   revenue:r.totalRevenue||0,
   purchaseRevenue:r.purchaseRevenue||0,
   keyEvents:r.keyEvents||0,
  }));
  return {
   currencyCode,
   summary:{
    cost:sRow.advertiserAdCost||0,
    clicks:sRow.advertiserAdClicks||0,
    impressions:sRow.advertiserAdImpressions||0,
    cpc:sRow.advertiserAdClicks?(sRow.advertiserAdCost||0)/sRow.advertiserAdClicks:null,
    ctr:sRow.advertiserAdImpressions?(sRow.advertiserAdClicks||0)/sRow.advertiserAdImpressions:null,
    revenue:sRow.totalRevenue||0,
    purchaseRevenue:sRow.purchaseRevenue||0,
    transactions:sRow.transactions||0,
    roas:(sRow.advertiserAdCost||0)>0?(sRow.totalRevenue||0)/sRow.advertiserAdCost:null,
    keyEvents:sRow.keyEvents||0,
   },
   campaigns:mapAds(campRep,'sessionGoogleAdsCampaignName'),
   adGroups:mapAds(adGrpRep,'sessionGoogleAdsAdGroupName'),
   keywords:mapAds(kwRep,'sessionGoogleAdsKeyword'),
   revenueByChannel,
   missing:[],
   complete:Boolean(sumRep||revChRep),
  };}

 // Strict sequential funnel via GA4 Data API v1alpha:runFunnelReport.
 eventFunnel(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];steps?:{name:string;events:string[]}[];breakdown?:string;openFunnel?:boolean;hosts?:string[]}={}){
  const steps=(options.steps||[]).filter(s=>s&&s.name&&Array.isArray(s.events)&&s.events.length).slice(0,8);
  const breakdown=['deviceCategory','country','sessionDefaultChannelGroup'].includes(String(options.breakdown||''))?String(options.breakdown):'';
  const openFunnel=options.openFunnel===true;
  const hosts=normalizeHosts(options.hosts);
  const keyExtra=[steps,breakdown,openFunnel,hosts];
  return this.periodPart('event-funnel',id,property,w,{...options,keyExtra},()=>this.readEventFunnel(id,property,w,{steps,breakdown,openFunnel,hosts}));}
 async readEventFunnel(id,property,w,{steps,breakdown,openFunnel,hosts}:{steps:{name:string;events:string[]}[];breakdown:string;openFunnel:boolean;hosts:string[]}){
  if(steps.length<2)return {steps:[],breakdowns:[],nextActions:{},missing:[],complete:true};
  const funnelSteps=steps.map(s=>({
   name:s.name,
   isDirectlyFollowedBy:false,
   filterExpression:s.events.length===1
    ?{funnelEventFilter:{eventName:s.events[0]}}
    :{orGroup:{expressions:s.events.map(eventName=>({funnelEventFilter:{eventName}}))}},
  }));
  const body:Record<string,unknown>={
   dateRanges:[range(w.start,w.end)],
   funnel:{isOpenFunnel:openFunnel,steps:funnelSteps},
   funnelNextAction:{nextActionDimension:{name:'eventName'},limit:5},
  };
  if(breakdown)body.funnelBreakdown={breakdownDimension:{name:breakdown},limit:8};
  if(hosts.length){
   body.dimensionFilter={filter:{fieldName:'hostName',inListFilter:{values:hosts,caseSensitive:false}}};
  }
  const res=await this.post(id,property,'runFunnelReport',body,DATA_ALPHA);
  const tableRowsRaw=res?.funnelTable?.rows||[];
  const stepMap=new Map<string,{name:string;users:number;completionRate:number;abandonments:number;abandonmentRate:number;breakdown:Record<string,{users:number;completionRate:number}>}>();
  const breakdownKeys=new Set<string>();
  for(const r of tableRowsRaw){
   const stepName=String(r.dimensionValues?.[0]?.value||'');
   const bdVal=breakdown?String(r.dimensionValues?.[1]?.value||'RESERVED_TOTAL'):'RESERVED_TOTAL';
   const users=num(r.metricValues?.[0]?.value);
   const compRate=num(r.metricValues?.[1]?.value);
   const aband=num(r.metricValues?.[2]?.value);
   const abandRate=num(r.metricValues?.[3]?.value);
   if(!stepMap.has(stepName))stepMap.set(stepName,{name:stepName,users:0,completionRate:0,abandonments:0,abandonmentRate:0,breakdown:{}});
   const entry=stepMap.get(stepName)!;
   if(bdVal==='RESERVED_TOTAL'){
    entry.users=users;entry.completionRate=compRate;entry.abandonments=aband;entry.abandonmentRate=abandRate;
   }else{
    breakdownKeys.add(bdVal);
    entry.breakdown[bdVal]={users,completionRate:compRate};
   }
  }
  const nextActions:Record<string,{action:string;users:number}[]>={};
  for(const r of (res?.funnelVisualization?.rows||[])){
   const stepName=String(r.dimensionValues?.[0]?.value||'');
   const action=String(r.dimensionValues?.[1]?.value||'');
   const users=num(r.metricValues?.[0]?.value);
   if(!stepName||!action||action==='RESERVED_TOTAL')continue;
   if(!nextActions[stepName])nextActions[stepName]=[];
   nextActions[stepName].push({action,users});
  }
  const parsedSteps=[...stepMap.values()];
  const firstUsers=parsedSteps[0]?.users||0;
  return {
   steps:parsedSteps.map((s,idx)=>({...s,rateFromStart:firstUsers?s.users/firstUsers:0,nextActions:nextActions[s.name]||[],stepIndex:idx})),
   breakdowns:[...breakdownKeys],
   breakdownDimension:breakdown||null,
   openFunnel,
   missing:[],
   complete:true,
  };}

 // AI Search › AI traffic over the same window, with the same lifetime and its own family (ai-traffic.ts).
 aiTraffic(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[]}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.periodPart('ai-traffic',id,property,w,{...options,keyExtra},async()=>{
   const filterSpec=await this.resolveTrafficFilterSpec(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readAiTraffic(id,property,w,filterSpec);
  });}
 async readAiTraffic(id,property,w,filterSpec?){
  const reqs=aiTrafficRequests(w).map(r=>{
   if(!filterSpec)return r;
   const queryDimensions=[...(r.dimensions||[]).map(d=>d.name),...countFilterDimensions(r.dimensionFilter)];
   const extraFilter=buildTrafficFilter({...filterSpec,queryDimensions});
   return extraFilter?{...r,dimensionFilter:andFilter(r.dimensionFilter,extraFilter)}:r;
  });
  const reports=await this.batch(id,property,reqs);if(!reports[1])fail(systemMessageText('dataViews.ga4ReadFailed'),502);
  return aiTrafficOf(w,reports.map(r=>r?rowsOf(r):null));}
 // GA4 property metadata (registered custom dimensions and metrics), cached per property.
 async metadata(id:string|number,property:string){
  const key=JSON.stringify(this.scope(id,property)),hit=this.metaCache.get(key);
  if(hit&&Date.now()-hit.at<hit.ttl)return {data:hit.data,ok:hit.ok};
  try{
   const data=await this.json(id,`${DATA}/properties/${property}/metadata`,{...jsonRequest(await this.token(id)),signal:AbortSignal.timeout(15000)});
   this.metaCache.set(key,{at:Date.now(),data,ok:true,ttl:24*HOUR});
   return {data,ok:true};
  }catch(e){
   this.p.app?.logger?.warn('NocoReach GA4 metadata lookup failed',{property,message:e?.message,code:e?.code,status:e?.status});
   this.metaCache.set(key,{at:Date.now(),data:null,ok:false,ttl:5*MIN});
   return {data:null,ok:false};
  }
 }
 // Events & conversions overview: caches raw GA4 event aggregates per window and traffic filter,
 // then applies the project's current event taxonomy config and GA4 metadata so config edits
 // take effect immediately without extra GA4 requests.
 async eventsOverview(id:string|number,property:string,w:unknown,options:{cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[];config?:unknown}={}){
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  const [raw,meta]=await Promise.all([
   this.periodPart('events-overview',id,property,w,{...options,keyExtra},async()=>{
    const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
    return this.readEventsOverview(id,property,w,filter);
   }),
   this.metadata(id,property),
  ]);
  // Query OR-deduplicated sessions per active tier / custom funnel step (`eventName IN [...]`)
  // so each stage counts how many unique sessions completed at least one event in that stage.
  const orGroups=resolveOrSessionGroups({eventRows:raw.eventRows||[],config:options.config});
  let groupSessions={};
  if(orGroups.length){
   const groupsSig=orGroups.map(g=>g.key);
   try{
    const dedup=await this.periodPart('events-or-sessions',id,property,w,{...options,keyExtra:[...keyExtra,groupsSig]},async()=>{
     const filter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
     return this.readEventGroupSessions(id,property,w,orGroups,filter);
    });
    groupSessions=dedup?.groups||{};
   }catch(e){
    this.p.app?.logger?.warn('NocoReach GA4 OR-deduplicated funnel sessions skipped',{property,message:e?.message});
   }
  }
  const built=buildEventsOverview({
   window:raw.window||w,
   totalsRows:raw.totalsRows||[],
   eventRows:raw.eventRows||[],
   dailySessionRows:raw.dailySessionRows||[],
   dailyEventRows:raw.dailyEventRows||[],
   hostSessionRows:raw.hostSessionRows||[],
   hostEventRows:raw.hostEventRows||[],
   groupSessions,
   metadata:meta.data,
   metadataAvailable:meta.ok,
   config:options.config,
   complete:raw.complete!==false,
  });
  return {
   ...built,
   window:raw.window||w,
   ...(raw.cutoff?{cutoff:raw.cutoff}:{}),
   ...(raw.settledThrough?{settledThrough:raw.settledThrough}:{}),
   ...(raw.cacheExpiresAt?{cacheExpiresAt:raw.cacheExpiresAt}:{}),
   ...(raw.savedAt?{savedAt:raw.savedAt}:{}),
   ...(raw.refreshing?{refreshing:raw.refreshing}:{}),
   ...(trafficMode!=='all'?{trafficMode}:{}),
   ...(hosts.length?{hosts}:{}),
  };
 }
 async readEventsOverview(id,property,w,extraFilter?){
  const both=w.all?[range(w.start,w.end,'current')]:[range(w.start,w.end,'current'),range(w.previousStart,w.previousEnd,'previous')];
  const current=[range(w.start,w.end)];
  const dayLimit=Math.max(1000,(w.days||Math.ceil((Date.parse(w.end)-Date.parse(w.start))/86400000)+1)*2);
  const customOnlyFilter={notExpression:{filter:{fieldName:'eventName',inListFilter:{values:[...AUTOMATIC_GA4_EVENTS],caseSensitive:true}}}};
  const [totalsRep,eventsRep,dailySessRep,dailyEventsRep,hostSessRep,hostEventsRep]=await this.batch(id,property,[
   request([],['sessions','engagedSessions','activeUsers','keyEvents'],both,null,null,extraFilter),
   request(['eventName'],EVENT,both,'eventCount',250,extraFilter),
   request(['date'],['sessions','engagedSessions','keyEvents'],current,null,dayLimit,extraFilter),
   request(['date','eventName'],['eventCount'],current,null,Math.min(10000,dayLimit*15),andFilter(customOnlyFilter,extraFilter)),
   request(['hostName'],['sessions','activeUsers'],current,'sessions',40,extraFilter),
   request(['hostName','eventName'],['eventCount'],current,'eventCount',400,andFilter(customOnlyFilter,extraFilter)),
  ]);
  if(!totalsRep||!eventsRep)fail(systemMessageText('dataViews.ga4ReadFailed'),502);
  return {
   totalsRows:rowsOf(totalsRep),
   eventRows:rowsOf(eventsRep),
   dailySessionRows:rowsOf(dailySessRep),
   dailyEventRows:rowsOf(dailyEventsRep),
   hostSessionRows:rowsOf(hostSessRep),
   hostEventRows:rowsOf(hostEventsRep),
   missing:[...(!dailySessRep?['dailySessions']:[]),...(!dailyEventsRep?['dailyEvents']:[])],
   complete:Boolean(totalsRep&&eventsRep&&dailySessRep&&dailyEventsRep),
  };
 }
 async readEventGroupSessions(id,property,w,groups,extraFilter?){
  const both=w.all?[range(w.start,w.end,'current')]:[range(w.start,w.end,'current'),range(w.previousStart,w.previousEnd,'previous')];
  const reqs=groups.map(g=>{
   const inFilter={filter:{fieldName:'eventName',inListFilter:{values:g.events,caseSensitive:true}}};
   return request([],['sessions','activeUsers'],both,null,null,andFilter(inFilter,extraFilter));
  });
  const reps=await this.batch(id,property,reqs);
  const out={};
  groups.forEach((g,i)=>{
   const rep=reps[i];
   if(!rep)return;
   let curSess=0,prevSess=0,curUsers=0,prevUsers=0,hasPrev=false;
   for(const r of rowsOf(rep)){
    if(r.dateRange==='previous'){prevSess+=r.sessions||0;prevUsers+=r.activeUsers||0;hasPrev=true;}
    else{curSess+=r.sessions||0;curUsers+=r.activeUsers||0;}
   }
   out[g.key]={currentSessions:curSess,previousSessions:w.all?null:(hasPrev?prevSess:0),currentUsers:curUsers,previousUsers:w.all?null:(hasPrev?prevUsers:0)};
  });
  return {groups:out,missing:[],complete:reps.every(Boolean)};
 }
 // Single-event attribution: channels (with channel session denominators for conversion rate),
 // sources/AI assistants, landing pages, triggering pages, and optional custom parameter breakdown.
 async eventAttribution(id:string|number,property:string,w:unknown,options:{eventName:string;paramDimension?:string;cutoff?:string;settledThrough?:string;view?:unknown[];trafficMode?:TrafficMode;hosts?:string[];config?:unknown}){
  const eventName=String(options.eventName||'').trim();
  if(!eventName||eventName.length>150)fail(systemMessageText('dataViews.ga4RowMissing'),400);
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const meta=await this.metadata(id,property);
  const registered=parseGa4CustomDimensions(meta.data);
  const availableParams=suggestedDimensionsForEvent(eventName,registered);
  const requestedParam=typeof options.paramDimension==='string'?options.paramDimension.trim():'';
  const activeParam=requestedParam==='none'?null:(availableParams.find(d=>d.apiName===requestedParam||d.parameterName===requestedParam)||availableParams[0]||null);
  const keyExtra=[eventName,activeParam?.apiName||'',...(trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts])];
  const raw=await this.periodPart('event-attribution',id,property,w,{...options,keyExtra},async()=>{
   const filterSpec=await this.resolveTrafficFilterSpec(id,property,w,{trafficMode,hosts,cutoff:options.cutoff,settledThrough:options.settledThrough,view:options.view});
   return this.readEventAttribution(id,property,w,{eventName,filterSpec,activeParam});
  });
  const built=buildEventAttribution({
   eventName,
   window:raw.window||w,
   totalsRows:raw.totalsRows||[],
   dailyRows:raw.dailyRows||[],
   channelRows:raw.channelRows||[],
   channelSessionRows:raw.channelSessionRows||[],
   sourceRows:raw.sourceRows||[],
   landingRows:raw.landingRows||[],
   pageRows:raw.pageRows||[],
   paramRows:raw.paramRows||[],
   availableParams,
   activeParam,
   config:normalizeEventConfig(options.config),
  });
  return {
   ...built,
   window:raw.window||w,
   ...(raw.cutoff?{cutoff:raw.cutoff}:{}),
   ...(raw.settledThrough?{settledThrough:raw.settledThrough}:{}),
   ...(raw.cacheExpiresAt?{cacheExpiresAt:raw.cacheExpiresAt}:{}),
   ...(raw.savedAt?{savedAt:raw.savedAt}:{}),
   ...(raw.refreshing?{refreshing:raw.refreshing}:{}),
  };
 }
 async readEventAttribution(id,property,w,{eventName,filterSpec,activeParam}){
  const both=w.all?[range(w.start,w.end,'current')]:[range(w.start,w.end,'current'),range(w.previousStart,w.previousEnd,'previous')];
  const current=[range(w.start,w.end)];
  const extraFilter=filterSpec?buildTrafficFilter(filterSpec):undefined;
  const eventFilter=andFilter(exact([['eventName',eventName]]),extraFilter);
  const sourceFilter=andFilter(
   exact([['eventName',eventName]]),
   filterSpec?buildTrafficFilter({...filterSpec,queryDimensions:['eventName','sessionSource','sessionMedium']}):undefined,
  );
  const dayLimit=Math.max(1000,(w.days||Math.ceil((Date.parse(w.end)-Date.parse(w.start))/86400000)+1)*2);
  const reqs=[
   request([],EVENT,both,null,null,eventFilter),
   request(['date'],EVENT,both,null,dayLimit,eventFilter),
   request(['sessionDefaultChannelGroup'],EVENT,current,'eventCount',25,eventFilter),
   request(['sessionDefaultChannelGroup'],['sessions','activeUsers'],current,'sessions',25,extraFilter),
   request(['sessionSource','sessionMedium'],EVENT,current,'eventCount',30,sourceFilter),
   request(['landingPagePlusQueryString'],EVENT,current,'eventCount',25,eventFilter),
   request(['hostName','pagePath'],EVENT,current,'eventCount',25,eventFilter),
  ];
  if(activeParam){
   const paramFilter=andFilter(
    exact([['eventName',eventName]]),
    filterSpec?buildTrafficFilter({...filterSpec,queryDimensions:['eventName',activeParam.apiName]}):undefined,
   );
   reqs.push(request([activeParam.apiName],EVENT,current,'eventCount',30,paramFilter));
  }
  const [totalsRep,dailyRep,chRep,chSessRep,srcRep,landRep,pageRep,paramRep]=await this.batch(id,property,reqs);
  if(!totalsRep||!dailyRep)fail(systemMessageText('dataViews.ga4ReadFailed'),502);
  return {
   totalsRows:rowsOf(totalsRep),
   dailyRows:rowsOf(dailyRep),
   channelRows:rowsOf(chRep),
   channelSessionRows:rowsOf(chSessRep),
   sourceRows:rowsOf(srcRep),
   landingRows:rowsOf(landRep),
   pageRows:rowsOf(pageRep),
   paramRows:paramRep?rowsOf(paramRep):[],
   missing:[],
   complete:Boolean(totalsRep&&dailyRep&&chRep&&chSessRep&&srcRep&&landRep&&pageRep),
  };
 }
 periodPart(part:string,id:string|number,property:string,w:unknown,{cutoff,settledThrough,view,keyExtra=[]}:{cutoff?:string;settledThrough?:string;view?:unknown[];keyExtra?:unknown[]},read:()=>Promise<unknown>){const now=businessNow(this.p,id,'google'),guessed=this.zones.get(property)?.confirmed===false;
  return this.history.load(String(id),[part,...this.scope(id,property),w,...keyExtra],async()=>({...await read(),window:w,...(cutoff?{cutoff}:{}),...(settledThrough?{settledThrough}:{})}),value=>{const left=untilMidnight(this.endZone(property),now),since=24*HOUR-left;return value.complete===false||value.missing.length?Math.min(GA4_PARTIAL_CACHE_MS,left):this.nightRead(property,now)?MORNING_READ_HOUR*HOUR-since:left;},
   (value,cacheExpiresAt,saved)=>({...value,cacheExpiresAt:Math.min(cacheExpiresAt,Date.now()+(guessed?GA4_PARTIAL_CACHE_MS:untilMidnight(this.endZone(property),now))),...saved}),view?{family:[part,...this.scope(id,property),...view,...keyExtra]}:{});}
 async readPeriod(id,property,w,extraFilter?){const both=[range(w.start,w.end,'current'),range(w.previousStart,w.previousEnd,'previous')];
  const reports=await this.batch(id,property,[
   request([],SESSION,both,null,null,extraFilter),
   request(['date'],SESSION,both,null,Math.max(1000,(w.days||Math.ceil((Date.parse(w.end)-Date.parse(w.start))/86400000)+1)*2),extraFilter),
   ...this.tableRequests(w,FIRST_TABLES,[],extraFilter),
  ]);
  const [totalsReport,dailyReport,...rest]=reports;if(!totalsReport)fail(systemMessageText('dataViews.ga4ReadFailed'),502);
  const totals=Object.fromEntries(rowsOf(totalsReport).map(r=>[r.dateRange,values(r)]));
  const daily=rowsOf(dailyReport).map(r=>({period:r.dateRange,date:`${r.date.slice(0,4)}-${r.date.slice(4,6)}-${r.date.slice(6,8)}`,...values(r)}));
  // With two date ranges and the date dimension GA4 answers every day of both ranges for each range, zeros outside
  // it: keep each range's own days, or the line runs over the other period's days at zero (UI review 2026-10-21).
  const out={totals:{current:totals.current||null,previous:totals.previous||null},daily:daily.filter(r=>r.period==='current'&&inWindow(r.date,w.start,w.end)).map(({period,...r})=>r).sort((a,b)=>a.date.localeCompare(b.date)),
   previousDaily:daily.filter(r=>r.period==='previous'&&inWindow(r.date,w.previousStart,w.previousEnd)).map(({period,...r})=>r).sort((a,b)=>a.date.localeCompare(b.date)),
   ...this.tablesOf(w,FIRST_TABLES,[],rest),complete:reports.every(Boolean)};
  if(w.all){out.totals.previous=null;out.previousDaily=[];}
  return out;}
 // The whole period has no changes, so it reads none: eight reports.
 async readTables(id,property,w,extraFilter?){const changes=w.all?[]:LONE_CHANGES,reports=await this.batch(id,property,this.tableRequests(w,REST_TABLES,changes,extraFilter));
  return {...this.tablesOf(w,REST_TABLES,changes,reports),complete:reports.every(Boolean)};}
 // A table's report, over both periods with the order and limit of its change when paired, then the changes read alone.
 tableRequests(w,names,changeNames,extraFilter?){const both=[range(w.start,w.end,'current'),range(w.previousStart,w.previousEnd,'previous')],current=[range(w.start,w.end)];
  return [...names.map(n=>{const t=TABLES[n],c=CHANGES[n];return pairedIn(w,n)?request(t.dims,t.metrics||SESSION,both,c.order,c.limit,extraFilter):request(t.dims,t.metrics||SESSION,current,t.order||'sessions',t.limit,extraFilter);}),
   ...changeNames.map(n=>{const c=CHANGES[n];return request([c.dim],c.metrics,both,c.order,c.limit,extraFilter);})];}
 // `missing` names the tables GA4 refused, a paired one with its change; a change report read alone that it refuses only
 // leaves that part out of the explanation.
 tablesOf(w,names,changeNames,reports){const out={tables:{},missing:[],changes:{}};
  names.forEach((n,i)=>{const r=reports[i];if(!r){out.missing.push(n);return;}const paired=pairedIn(w,n);out.tables[n]=tableRows(n,paired?currentOf(r,CHANGES[n].order):r);if(paired)out.changes[n]=changeRows(n,r);});
  if(!w.all)changeNames.forEach((n,i)=>{const r=reports[names.length+i];if(r)out.changes[n]=changeRows(n,r);});
  return out;}

 // One row of a table over the window: its days against the period before, and its totals for both (deduplicated users).
 // Like the period report, it keeps the `settledThrough` of the day it was read.
 async row(id,property,w,v){const table=String(v.table||''),t=TABLES[table];if(!t)fail(systemMessageText('dataViews.unknownGa4Report'),400);const dims=v.dims||{};
  const pairs=(ROW_KEYS[table]||t.dims).map(k=>{const x=dims[k];if(typeof x!=='string'||x.length>2000)fail(systemMessageText('dataViews.ga4RowMissing'),400);return [k,x];});
  const trafficMode=normalizeTrafficMode(v.trafficMode),hosts=normalizeHosts(v.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  const dates=[w.start,w.end,w.previousStart,w.previousEnd,Boolean(w.all)];// A new window answers from the same row's previous one while it is read, so the row keeps the window it holds,
  // and the `settledThrough` of the day it was read.
  return this.history.load(String(id),['row',...this.scope(id,property),dates,table,pairs,...keyExtra],async()=>{
   const queryDimensions=['date',...pairs.map(([k])=>k)];
   const extraFilter=await this.resolveTrafficFilter(id,property,w,{trafficMode,hosts,cutoff:w.end,settledThrough:v.settledThrough,view:v.view,queryDimensions});
   return {...await this.readRow(id,property,w,{table,pairs,extraFilter}),window:w,...(v.settledThrough?{settledThrough:v.settledThrough}:{})};
  },()=>v.settled===true?GOOGLE_SAVED_REPORT_MS:GA4_HISTORY_CACHE_MS,(value,cacheExpiresAt,saved)=>({...value,cacheExpiresAt,...saved}),Array.isArray(v.view)?{family:['row',...this.scope(id,property),table,pairs,...v.view,Math.round((Date.parse(w.end)-Date.parse(w.start))/86400000)+1,Boolean(w.all),...keyExtra]}:{});}
 async readRow(id,property,w,{table,pairs,extraFilter}){const t=TABLES[table];
  const metrics=t.metrics||SESSION,both=[range(w.start,w.end,'current'),range(w.previousStart,w.previousEnd,'previous')],filter=andFilter(exact(pairs),extraFilter);
  const reqs=[request(['date'],metrics,both,null,Math.max(1000,(w.days||Math.ceil((Date.parse(w.end)-Date.parse(w.start))/86400000)+1)*2),filter),request([],metrics,both,null,null,filter)];
  if(table==='event'){
   const current=[range(w.start,w.end)];
   reqs.push(
    request(['hostName','pagePath'],EVENT,current,'eventCount',10,filter),
    request(['sessionDefaultChannelGroup'],EVENT,current,'eventCount',10,filter),
   );
  }
  const [daysReport,totalsReport,eventPagesRep,eventChannelsRep]=await this.batch(id,property,reqs);
  if(!daysReport||!totalsReport)fail(systemMessageText('dataViews.ga4ReadFailed'),502);
  const day=d=>`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`,days=rowsOf(daysReport),totals=Object.fromEntries(rowsOf(totalsReport).map(r=>[r.dateRange,values(r)]));
  const value={daily:days.filter(r=>r.dateRange==='current'&&inWindow(day(r.date),w.start,w.end)).map(r=>({date:day(r.date),...values(r)})).sort((a,b)=>a.date.localeCompare(b.date)),
   previousDaily:days.filter(r=>r.dateRange==='previous'&&inWindow(day(r.date),w.previousStart,w.previousEnd)).map(r=>({date:day(r.date),...values(r)})).sort((a,b)=>a.date.localeCompare(b.date)),
   totals:{current:totals.current||null,previous:totals.previous||null},
   ...(table==='event'?{
    topPages:rowsOf(eventPagesRep).map(r=>({host:String(r.hostName||''),path:String(r.pagePath||'/'),events:r.eventCount||0,users:r.activeUsers||0,keyEvents:r.keyEvents||0})),
    topChannels:rowsOf(eventChannelsRep).map(r=>({channel:String(r.sessionDefaultChannelGroup||''),events:r.eventCount||0,users:r.activeUsers||0,keyEvents:r.keyEvents||0})),
   }:{})};
  if(w.all){value.totals.previous=null;value.previousDaily=[];}
  return value;}

 // Today: today so far against yesterday and the same weekday last week, up to the same hour in the property's time
 // zone. GA4 has data up to `reached` (never past the clock hour, unless the zone is unconfirmed and the clock would
 // be guessed); the last SETTLING_HOURS of those are still filling in, so the totals, the comparison and the sources
 // all stop at `through`, before them. The hourly line still draws the partial hours, marked from `through`.
 // Supports optional trafficMode ('human' | 'bot' | 'all') and host filtering using the same integrity rules.
 async today(id:string|number,property:string,options:{trafficMode?:TrafficMode;hosts?:string[]}={}){
  const zone=await this.timeZone(id,property),date=calendarDateInTimeZone(zone,new Date(businessNow(this.p,id,'google')));
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  const keyExtra=trafficMode==='all'&&!hosts.length?[]:[trafficMode,hosts];
  return this.history.load(String(id),['today',...this.scope(id,property),date,...keyExtra],()=>this.readToday(id,property,{trafficMode,hosts}),()=>GA4_TODAY_CACHE_MS,
   // A copy being replaced is asked for again soon, so the card shows the new read within seconds.
   (value,cacheExpiresAt,saved)=>({...value,cacheExpiresAt:saved?.refreshing?Date.now()+GOOGLE_REFRESH_POLL_MS:cacheExpiresAt,...saved}));}
 async readToday(id,property,options:{trafficMode?:TrafficMode;hosts?:string[]}={}){
  const zone=await this.timeZone(id,property),now=new Date(businessNow(this.p,id,'google')),date=calendarDateInTimeZone(zone,now);
  const trafficMode=normalizeTrafficMode(options.trafficMode),hosts=normalizeHosts(options.hosts);
  let extraFilter,sourceExtraFilter;
  if(trafficMode!=='all'||hosts.length){
   let spec={nonProdHosts:[],behavioralClusters:[]};
   if(trafficMode!=='all'){
    try{
     const end=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
     const start=new Date(Date.parse(end+'T00:00:00Z')-27*86400000).toISOString().slice(0,10);
     const prevStart=new Date(Date.parse(start+'T00:00:00Z')-28*86400000).toISOString().slice(0,10);
     const prevEnd=new Date(Date.parse(start+'T00:00:00Z')-86400000).toISOString().slice(0,10);
     const info=await this.integrity(id,property,{start,end,days:28,previousStart:prevStart,previousEnd:prevEnd},{cutoff:end,view:['28','','']});
     if(info?.filterSpec)spec=info.filterSpec;
    }catch{
     // Fall back to deterministic Layer 1 rules if integrity probe is unavailable.
    }
   }
   extraFilter=buildTrafficFilter({trafficMode,hosts,nonProdHosts:spec.nonProdHosts||[],behavioralClusters:spec.behavioralClusters||[]});
   // Today's source breakdown queries sessionSource + sessionMedium + hour; substitute
   // Direct channel with sessionSource='(direct)' so both Layer 1 and Layer 2 filters stay within GA4's 9-dimension limit.
   sourceExtraFilter=buildTrafficFilter({trafficMode,hosts,nonProdHosts:spec.nonProdHosts||[],behavioralClusters:spec.behavioralClusters||[],sourceQuery:true,queryDimensions:['hour','sessionSource','sessionMedium']});
  }
  const clock=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const hourNow=Number(clock.hour),days=[range('today','today','today'),range('yesterday','yesterday','yesterday'),range('7daysAgo','7daysAgo','lastWeek')];
  const confirmed=this.zones.get(property)?.confirmed!==false;
  const [hourly]=await this.batch(id,property,[request(['hour'],['screenPageViews','sessions','keyEvents'],days,null,100,extraFilter)]);
  const hours=Array.from({length:24},(_,h)=>({hour:h,today:null,yesterday:0,lastWeek:0}));let last=-1;
  for(const r of rowsOf(hourly)){const h=parseInt(r.hour,10);if(!(h>=0&&h<24))continue;const slot=hours[h];
   if(r.dateRange==='today'){slot.today=r.screenPageViews;if(r.screenPageViews||r.sessions)last=Math.max(last,h);}else slot[r.dateRange]=r.screenPageViews;}
  for(const s of hours)if(s.today===null&&s.hour<=last)s.today=0;
  const reached=confirmed?Math.min(hourNow,last+1):last+1,through=Math.max(0,reached-SETTLING_HOURS),sum=(name,upTo)=>hours.filter(s=>s.hour<upTo).reduce((n,s)=>n+(s[name]||0),0);
  // Users up to that hour, deduplicated by GA4 (adding up hours would count a returning visitor again), and today's
  // sources over the same hours, so they add up to no more than the sessions beside them.
  let totals={today:null,yesterday:null,lastWeek:null},sources=[];
  if(through>0){const hoursIn=[...new Set(Array.from({length:through},(_,h)=>[String(h),String(h).padStart(2,'0')]).flat())],upToHour={filter:{fieldName:'hour',inListFilter:{values:hoursIn}}};
   const [upTo,bySource]=await this.batch(id,property,[request([],['activeUsers','screenPageViews','sessions','keyEvents'],days,null,null,andFilter(upToHour,extraFilter)),
    request(['sessionSource','sessionMedium'],['sessions','activeUsers'],[range('today','today')],'sessions',10,andFilter(upToHour,sourceExtraFilter))]);
   for(const r of rowsOf(upTo))totals[r.dateRange]={users:r.activeUsers,views:r.screenPageViews,sessions:r.sessions,keyEvents:r.keyEvents};sources=rowsOf(bySource);}
  const lastWeekDate=new Date(Date.parse(date+'T00:00:00Z')-7*86400000).toISOString().slice(0,10);
  const value={timeZone:zone,timeZoneConfirmed:confirmed,date,lastWeekDate,time:`${clock.hour}:${clock.minute}`,through,reached,hours,totals,
   fullDay:{yesterday:sum('yesterday',24),lastWeek:sum('lastWeek',24)},
   sources:sources.map(r=>({source:r.sessionSource||'(direct)',medium:r.sessionMedium||'',sessions:r.sessions,users:r.activeUsers,ai:aiOf(r.sessionSource,r.sessionMedium)})),
   ...(trafficMode!=='all'?{trafficMode}:{}),...(hosts.length?{hosts}:{}),
   fetchedAt:now.toISOString()};
  return value;}

 // 实时: GA4's last 30 minutes. The Realtime API has no source dimension, so where these visitors came from is not here.
 // Events are counted only: the Realtime API refuses eventName with activeUsers ("Selected dimensions and metrics cannot be
 // queried together").
 // Each query stands alone: one GA4 refuses is left out and named in `missing` with Google's reason. Only a failed totals
 // query or an authorization problem fails the view, and then with Google's reason.
 // `summary` is what Traffic's Today card shows with its details closed (the users, the minutes and the figures): two of
 // the seven requests. A full read still fresh answers it too.
 realtime(id:string|number,property:string,summary=false){return this.requests.share<unknown>(['realtime',summary?'summary':'full',...this.scope(id,property)],()=>this.readRealtime(id,property,summary));}
 async readRealtime(id,property,summary=false){const key=JSON.stringify(this.scope(id,property)),cache=summary?this.liveSummaryCache:this.liveCache,full=this.liveCache.get(key),hit=summary&&full&&Date.now()<full.cacheExpiresAt?full:cache.get(key);if(hit&&Date.now()<hit.cacheExpiresAt)return hit;
  const ask=(dims,metrics,order,limit)=>this.post(id,property,'runRealtimeReport',{dimensions:dims.map(name=>({name})),metrics:metrics.map(name=>({name})),...(order?{orderBys:[{metric:{metricName:order},desc:true}]}:{}),...(limit?{limit:String(limit)}:{})});
  const queries=[['totals',[],['activeUsers','screenPageViews','eventCount','keyEvents']],['minutes',['minutesAgo'],['activeUsers'],null,30],['pages',['unifiedScreenName'],['activeUsers','screenPageViews'],'activeUsers',20],
   ['countries',['countryId','country'],['activeUsers'],'activeUsers',20],['cities',['city','countryId'],['activeUsers'],'activeUsers',20],['devices',['deviceCategory'],['activeUsers'],'activeUsers',10],['events',['eventName'],['eventCount'],'eventCount',20]];
  if(summary)queries.length=2;
  const settled=await Promise.allSettled(queries.map(([,...q])=>ask(...q))),errors=settled.map(r=>r.status==='rejected'?r.reason:null);
  const denied=errors.find(e=>e&&(e.code==='invalid_grant'||e.code==='invalid_client'||e.status===401||e.status===403));if(denied)this.explain(denied);
  if(errors[0])this.explain(errors[0]);
  const missing=queries.flatMap(([part],i)=>errors[i]?[{part,reason:googleReason(errors[i])||systemMessageText('dataViews.ga4ReadFailed')}]:[]);
  for(const [i,e] of errors.entries())if(e)this.p.app?.logger?.warn('NocoReach GA4 realtime part left out',{part:queries[i][0],message:e.message,code:e.code,status:e.status});
  const [totals,minutes,pages=[],countries=[],cities=[],devices=[],events=[]]=settled.map(r=>r.status==='fulfilled'?rowsOf(r.value):[]),t=totals[0]||{};
  const perMinute=Array(30).fill(0);for(const r of minutes){const m=parseInt(r.minutesAgo,10);if(m>=0&&m<30)perMinute[29-m]=r.activeUsers;}
  const value={fetchedAt:new Date(businessNow(this.p,id,'google')).toISOString(),users:t.activeUsers||0,views:t.screenPageViews||0,eventCount:t.eventCount||0,keyEvents:t.keyEvents||0,perMinute,
   pages:pages.map(r=>({title:r.unifiedScreenName,users:r.activeUsers,views:r.screenPageViews})),
   countries:countries.map(r=>({id:r.countryId,name:r.country,users:r.activeUsers})),cities:cities.map(r=>({name:r.city,countryId:r.countryId,users:r.activeUsers})),
   devices:devices.map(r=>({name:r.deviceCategory,users:r.activeUsers})),events:events.map(r=>({name:r.eventName,count:r.eventCount})),...(missing.length?{missing}:{}),...(summary?{summary:true}:{})};
  value.cacheExpiresAt=Date.now()+GA4_REALTIME_CACHE_MS;cache.set(key,value);return value;}
}
export { WebsiteReport, TABLES, CHANGES, FIRST_TABLES, REST_TABLES, tableRows, changeRows, rowsOf, values, RETRY_429_MS, withGa4RetryDeadline };
