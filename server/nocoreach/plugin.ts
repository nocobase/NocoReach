// @ts-nocheck
import { CollectorConnections } from './collector-connections.js';
import { articleNetwork } from './articles/network.js';
import { ArticleTargets } from './articles/targets.js';
import { ArticleDelivery } from './articles/delivery.js';
import { imageCheck } from './articles/image-check.js';
import { assertPristineMockDataset } from './mock-isolation.js';
import { systemMessageText } from '../../shared/i18n/messages.js';
import { createHash, createSign, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as g from './google-client.js';
import { ProxyProfiles } from './proxy-profiles.js';
import { OutboundNetwork, unreachableOf } from './outbound-network.js';
import type { MockHost } from '../../app-plugins/nocoreach-mock/server/types.js';
import type { LegacyDatabase } from './legacy/database.js';
import type { MockEngine } from '../../app-plugins/nocoreach-mock/server/engine.js';
import { createMockXiaohongshuAdapter, createMockBilibiliAdapter } from './mock-collectors.js';
import { mockBrowserCollectors } from '../../app-plugins/nocoreach-mock/server/collectors.js';
import { SyncService } from './sync-service.js';
import { googleOAuthCallback } from './google-oauth-callback.js';
import type { LegacyContext } from './legacy/context.js';
import { AiQuestions } from './ai-questions.js';
import { AiSearch } from './ai-search.js';
import { OnlineProvider } from './execution/provider.js';
import { EditingModel } from './cloud-models.js';
import { AutomaticSources } from './automatic-sources.js';
import { AnalysisRules } from './analysis-rules.js';
import { SiteAudit } from './audit.js';
import { ChatSource } from './chat-source.js';
import { CommunitySource } from './community-source.js';
import { CompetitorResearch } from './competitor-research.js';
import { CompetitorWatch } from './competitor-watch.js';
import { GitHubTrends } from './github-trends.js';
import { SearchIndex } from './search-index.js';
import type { DemoProjects } from './demo-data/upstream.js';
import type { DemoDataService, DemoModels } from '@nocobase/app-plugin-demo-mode/server/tokens';
import { DailyAnalysis } from './daily-analysis.js';
import { DataHealth } from './data-health.js';
import { DataViews, windowFor } from './data-views.js';
import { DomainService } from './domain-service.js';
import { BacklinksService } from './backlinks-service.js';
import { GitHubSource } from './github-source.js';
import { HackerNewsSource } from './hackernews-source.js';
import { InsightSummary } from './insight-summary.js';
import { KeywordService } from './keyword-service.js';
import { KeywordDetail } from './keyword-detail.js';
import { KeywordSuggest } from './keyword-suggest.js';
import { Knowledge } from './knowledge.js';
import { KnowledgeSuggest } from './knowledge-suggest.js';
import { Lighthouse } from './lighthouse.js';
import { Members } from './members.js';
import { MemoryUpdate } from './memory-update.js';
import { FollowedTopics } from './followed-topics.js';
import { Notifications } from './notifications.js';
import { OnlineAI } from './online-ai.js';
import { PackagesSource } from './packages-source.js';
import { ProjectIcon } from './project-icon.js';
import { Projects } from './projects.js';
import { BilibiliSource } from './bilibili-source.js';
import { PublicSources } from './public-sources.js';
import { RankTracking } from './rank-tracking.js';
import { XiaohongshuSource } from './xiaohongshu-source.js';
import { RedditSource } from './reddit-source.js';
import { SignalEngine } from './signals.js';
import { SiteContent } from './site-content.js';
import { Skills } from './skills.js';
import { SourceDiscovery } from './source-discovery.js';
import { StrategyService } from './strategy-service.js';
import { WorkshopService } from './workshop.js';
import { TaskData } from './task-data.js';
import { TrendsSource } from './trends-source.js';
import type { LegacyApp } from './legacy/app.js';
import { YouTubeSource } from './youtube-source.js';
import { XSource } from './x-source.js';
import { TopicWeeks } from './topic-weeks.js';
import { TopicDiscovery } from './topic-discovery.js';
import { GrowthSources } from './growth-sources.js';
import { TaskService } from './execution/service.js';
import { projectId, secretKey, requireAccess, callbackUri, CALLBACK_PATH } from './policy.js';
import { failedAttempt, lastedTestingWeek } from './google-authorization.js';

const CONFIG='NOREACH_GOOGLE_';
// The classic plugin's entry point (plugins/connections/server/index.js), run on the legacy layer: the same services in
// the same order, the same Google actions, the same timers, now named so the NocoBase 3 scheduler can keep them.
// Changed: settings live in nrVariables (legacy/variables.ts) instead of NocoBase environment variables; the tables come
// from a migration; NocoBase 3 has no generic table API to guard; redirects go to the app's own base path.
export class Connections{
 sync: SyncService;
 analysis: DailyAnalysis;
 youtube: YouTubeSource;
 youtubeCron?: ReturnType<LegacyApp['cronJobManager']['addJob']>;
 collectorCron?: ReturnType<LegacyApp['cronJobManager']['addJob']>;
 agents: import('@nocobase/app-plugin-agents/server/tokens').Agents;
 taskExecution: TaskService;
 knowledge: Knowledge;
 keywordSuggest: KeywordSuggest;
 backlinks: BacklinksService;
 skills: Skills;
 taskData: TaskData;
 strategy: StrategyService;
 workshop: WorkshopService;
 dataViews: DataViews;
 siteContent: SiteContent;
 members: Members;
 projects: Projects;
 network: OutboundNetwork;
 proxyProfiles: ProxyProfiles;
 collectors: CollectorConnections;
 articleTargets: ArticleTargets;
 articles: ArticleDelivery;
 bilibili?: BilibiliSource;
 xiaohongshu?: XiaohongshuSource;
 /** When this application instance started; see execution/restarts.ts. */
 startedAt?: string;
 /** The files attached to a task, for its runs' materials; set by the manual tasks provider. */
 taskAttachments?: import('./execution/task-materials.js').TaskAttachmentReader;
 constructor(app,variables,{basePath,publicOrigin,browserCollectors=[],mock,startedAt}: {basePath:string;publicOrigin?:string;browserCollectors?:unknown;mock?:MockEngine;startedAt?:string}){this.startedAt=startedAt;this.publicOrigin=publicOrigin;this.mock=mock;this.browserCollectors=mock?.enabled?mockBrowserCollectors:browserCollectors;this.basePath=basePath;this.app=app;this.db=app.db;this.variables=variables;this.proxyProfiles=new ProxyProfiles(variables);this.network=new OutboundNetwork(this.proxyProfiles,mock);this.RETURN=`${basePath}/connections`;}
 mock?: MockEngine;
 // The demo data's projects, answered in process, and its simulated model (demo-data/).
 demoProjects?: DemoProjects;
 demoModels?: DemoModels;
 demoAgent?: import('@nocobase/app-plugin-demo-mode/server/tokens').DemoAgentProxy<import('./demo-data/demo-agent.js').DemoAgentInput, import('./demo-data/demo-agent.js').DemoAgentResult>;
 demoConfiguration?: import('@nocobase/app-plugin-demo-mode/server/tokens').DemoConfigurationService;
 demoData?: DemoDataService;
 env(key){return this.app.environment.getVariables()[key]||'';}
 async variable(name,value,secret=false){await this.variables.set(name,value,secret);}
 config(id?){if(this.mock?.enabled||(id!==undefined&&this.demoProjects?.has(String(id))))return {clientId:'nocoreach-simulated.apps.googleusercontent.com',clientSecret:'mock-only-no-credential',redirectUri:(this.publicOrigin||'http://127.0.0.1')+CALLBACK_PATH()};const clientId=this.env(CONFIG+'CLIENT_ID'),clientSecret=this.env(CONFIG+'CLIENT_SECRET'),base=this.env(CONFIG+'BASE_URL');if(!clientId||!clientSecret||!base)throw Object.assign(new Error(systemMessageText('application.systemAdminNeedsSetUp')),{status:409});return {clientId,clientSecret,redirectUri:callbackUri(base)};}
 // Projects: project 1 in the original record, later ones in project:<id> (see projects.js).
 async project(id){return this.projects.get(String(id));}
 async projectIds(){return this.projects.ids();}
 async link(id){return this.db.getRepository('nrGoogleLinks').findOne({filter:{projectId:id}});}
 async metadata(id,values){const r=this.db.getRepository('nrGoogleLinks'),existing=await this.link(id);return existing?await r.update({filterByTk:existing.id,values}):await r.create({values:{projectId:id,...values}});}
 async serviceAccountToken(id,signal){
  const file=process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if(!file)return '';
  const key=JSON.parse(readFileSync(file,'utf8'));
  if(key.type!=='service_account'||!key.client_email||!key.private_key)return '';
  const now=Math.floor(Date.now()/1000);
  const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const header=b64({alg:'RS256',typ:'JWT'});
  const claim=b64({iss:key.client_email,scope:'https://www.googleapis.com/auth/analytics.readonly',aud:key.token_uri||g.GOOGLE_ENDPOINTS.token,iat:now,exp:now+3600});
  const unsigned=`${header}.${claim}`;
  const sig=createSign('RSA-SHA256').update(unsigned).sign(key.private_key,'base64url');
  const tokens=await this.googleJson(id,key.token_uri||g.GOOGLE_ENDPOINTS.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${unsigned}.${sig}`}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
  if(!tokens.access_token)throw new Error('No access token');
  return tokens.access_token;
 }
 async token(id,signal){const refresh=this.env(secretKey(id));if(!refresh){if(process.env.GOOGLE_APPLICATION_CREDENTIALS){const sa=await this.serviceAccountToken(id,signal);if(sa)return sa;}throw Object.assign(new Error(systemMessageText('application.authorizeGoogleAccountFirst')),{status:409});}const c=this.config(id);let tokens;try{tokens=await this.googleJson(id,g.GOOGLE_ENDPOINTS.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,refresh_token:refresh,grant_type:'refresh_token'}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});}catch(e){if(e?.code==='invalid_grant')await this.authFailed(id,refresh);throw e;}if(!tokens.access_token)throw new Error('No access token');return tokens.access_token;}
 // Every Google read gets its access through token() (sync, data views, Traffic, the search index), so a refused
 // authorization (invalid_grant: revoked, or ended after seven days in Testing) is recorded here, once, on the link:
 // Data sources › Google shows it, and the next authorization clears it (google-oauth-callback.ts). Only for the
 // authorization that was refused, never one saved while the request was out; recording never fails the read.
 async authFailed(id,refresh){try{if(this.env(secretKey(id))!==refresh)return;const link=await this.link(id);if(link&&link.get('status')!=='disconnected'&&!link.get('authFailedAt'))await this.metadata(id,{authFailedAt:new Date().toISOString()});}catch(e){this.app.logger.warn('NocoReach could not record the refused Google authorization',{message:e?.message});}}
 // The last authorization attempt that failed (google-oauth-callback.ts), kept with its callback reason until one
 // succeeds or the account is disconnected: Data sources › Google and Data health say when and why. Never fails.
 async authAttemptFailed(id: string,reason: string){try{await this.metadata(id,{authAttemptFailedAt:new Date().toISOString(),authAttemptReason:reason});}catch(e){this.app.logger.warn('NocoReach could not record the failed Google authorization',{message:e?.message});}}
 async resources(id){const token=await this.token(id),analytics=[];let pageToken='';do{const url=new URL(g.GOOGLE_ENDPOINTS.analyticsAdmin+'/accountSummaries');url.searchParams.set('pageSize','200');if(pageToken)url.searchParams.set('pageToken',pageToken);const result=await this.googleJson(id,url,{...g.jsonRequest(token),signal:AbortSignal.timeout(20000)});for(const account of result.accountSummaries||[])for(const property of account.propertySummaries||[])analytics.push({id:property.property.replace('properties/',''),name:property.displayName});pageToken=result.nextPageToken||'';if(analytics.length>10000)throw new Error('Resource limit');}while(pageToken);const sites=await this.googleJson(id,g.GOOGLE_ENDPOINTS.searchConsole+'/sites',{...g.jsonRequest(token),signal:AbortSignal.timeout(20000)});return {analytics,searchConsole:(sites.siteEntry||[]).filter(s=>s.permissionLevel!=='siteUnverifiedUser').map(s=>({id:s.siteUrl,name:s.siteUrl}))};}
 googleFetch(id){return (url,init)=>this.network.fetch('google',url,init,String(id));}
 googleJson(id,url,init){return g.googleJson(url,init,this.googleFetch(id));}
 async load(){
  this.proxyProfiles.register(this);
  this.projects=new Projects(this);this.projects.register();
  this.members=new Members(this);this.members.register();
  await this.mock?.attach({variables:this.variables as MockHost['variables'],app:this.app as MockHost['app'],project:(id)=>this.project(id),fixtureProject:async(id)=>{const project=await this.project(id);return {name:project.name,domain:project.domains[0]};},requireAccess,assertPristine:()=>assertPristineMockDataset(this.db as LegacyDatabase),projectSettings:(id,legacy)=>this.proxyProfiles.mockStatus(id,legacy)});
  await this.proxyProfiles.migrateMockSettings();
  // A broken proxy configuration must not stop the application; requests report it, and the move retries next start.
  await this.proxyProfiles.migrateDefaultProxy(()=>this.projectIds()).then(moved=>{if(moved.length)this.app.logger.warn('NocoReach moved connections from other proxies to the default proxy',{moved});},e=>this.app.logger.warn('NocoReach default proxy migration skipped',{message:e?.message}));
  this.notifications=new Notifications(this);
  this.taskData=new TaskData(this);
  // Editing and suggestions' own cloud model, which OnlineProvider reads for what a person asks for on a page.
  this.editingModel=new EditingModel(this.db);
  
  this.keywordService=new KeywordService(this);this.keywordService.register();
  this.keywordSuggest=new KeywordSuggest(this);this.keywordSuggest.register();
  new DomainService(this).register();
  this.backlinks=new BacklinksService(this);this.backlinks.register();
  this.rankTracking=new RankTracking(this);this.rankTracking.register();
  this.aiSearch=new AiSearch(this);this.aiSearch.register();
  this.sync=new SyncService(this);
  this.automaticSources=new AutomaticSources(this,(system,prompt)=>new OnlineProvider(this).complete(system,prompt,'content-source-map',AbortSignal.timeout(30000)));this.automaticSources.register();
  this.sources=new PublicSources(this);this.sources.register();
  this.siteContent=new SiteContent(this);this.siteContent.register();
  this.audit=new SiteAudit(this);this.audit.register();
  new Lighthouse(this).register();
  this.github=new GitHubSource(this);this.github.register();
  this.community=new CommunitySource(this);this.community.register();
  this.packages=new PackagesSource(this);this.packages.register();
  this.collectors=new CollectorConnections(this.variables,this.db,this.browserCollectors,this.mock?.enabled??false);this.collectors.register(this);
  // YouTube reads through DataForSEO (2026-11-02), which simulated mode answers like Reddit's searches.
  this.youtube=new YouTubeSource(this);this.youtube.register(windowFor);
  this.hackernews=new HackerNewsSource(this);this.hackernews.register();
  this.bilibili=new BilibiliSource(this,this.mock?.enabled?createMockBilibiliAdapter(id=>this.network.mockContext('bilibili',id)):undefined);this.bilibili.register(windowFor);
  this.xiaohongshu=new XiaohongshuSource(this,this.mock?.enabled?createMockXiaohongshuAdapter(id=>this.network.mockContext('xiaohongshu',id)):undefined);this.xiaohongshu.register(windowFor);
  this.network.bind(this.xiaohongshu,['test','search'],'xiaohongshu');
  this.collectors.attach('xiaohongshu',this.xiaohongshu,['connect','test','search','disconnect']);
  this.collectors.attach('bilibili',this.bilibili,['connect','test','sync','disconnect']);
  this.reddit=new RedditSource(this);this.reddit.register(windowFor);
  this.trends=new TrendsSource(this);this.trends.register();
  this.competitors=new CompetitorWatch(this);this.competitors.register();
  this.githubTrends=new GitHubTrends(this);this.githubTrends.register();
  this.competitorResearch=new CompetitorResearch(this);this.competitorResearch.register();
  this.aiQuestions=new AiQuestions(this);this.aiQuestions.register();
  this.xSource=new XSource(this);this.xSource.register(windowFor);
  this.chat=new ChatSource(this);this.chat.register(windowFor);
  this.insightSummary=new InsightSummary(this);this.insightSummary.register();
  new SourceDiscovery(this).register();
  new ProjectIcon(this).register();
  this.health=new DataHealth(this);this.health.register();
  this.analysisRules=new AnalysisRules(this);this.analysisRules.register();
  this.signals=new SignalEngine(this);this.signals.register();
  this.analysis=new DailyAnalysis(this);this.analysis.register();
  this.network.bind(this.analysis,['run','judge','judgeMissing']);
  new OnlineAI(this).register();
  this.knowledge=new Knowledge(this);this.knowledge.register();
  this.skills=new Skills(this);this.skills.register();
  new KnowledgeSuggest(this).register();
  this.memoryUpdates=new MemoryUpdate(this);this.memoryUpdates.register();
  // Followed topics (2026-11-10): the sources' own topic lists move into Memory once; a failure is retried next start.
  this.followedTopics=new FollowedTopics(this);
  // Opportunities' step 2b (2026-11-10): the followed topics' weekly counts, the AI's weekly reading of their discussions
  // and the first batch of new data (other-language markets, site search, People also ask, link gap).
  this.topicWeeks=new TopicWeeks(this);this.topicDiscovery=new TopicDiscovery(this);
  this.growthSources=new GrowthSources(this);this.growthSources.register();
  // Rank checks saved while Google hid result links (late October 2026) become uncertain once; see rank-tracking.ts.
  await this.rankTracking.reviewHiddenLinks().then(marked=>{if(marked)this.app.logger.info('NocoReach marked rank checks with hidden result links uncertain',{checks:marked});},e=>this.app.logger.warn('NocoReach rank check review skipped',{message:e?.message}));
  await this.followedTopics.migrate().then(moved=>{if(moved)this.app.logger.info('NocoReach moved followed topics into Memory',{projects:moved});},e=>this.app.logger.warn('NocoReach followed topics move skipped',{message:e?.message}));
  this.dataViews=new DataViews(this);this.dataViews.register();
  new KeywordDetail(this).register();
  this.searchIndex=new SearchIndex(this);this.searchIndex.register();
  // Article publishing targets (articles/): CMS and API calls use the project's website egress, repository calls GitHub's.
  const publishing=articleNetwork(this.network);
  this.articleTargets=new ArticleTargets(this.variables,publishing.fetcherFor,publishing.validateSite);this.articleTargets.register(this);
  this.articles=new ArticleDelivery(this.articleTargets,imageCheck(this.network));
  this.taskExecution=new (TaskService)(this);this.taskExecution.register();
  this.taskCron=this.app.cronJobManager.addJob({name:'taskCron',cronTime:'*/2 * * * * *',onTick:()=>this.taskExecution.tick().catch(e=>this.app.logger.warn('NocoReach task tick failed',{message:e?.message}))});
  // Snoozed tasks come back on their day (execution/snooze.ts); checked every minute, so a restart misses none.
  this.snoozeCron=this.app.cronJobManager.addJob({name:'snoozeCron',cronTime:'15 * * * * *',onTick:()=>this.taskExecution.wakeSnoozed().catch(e=>this.app.logger.warn('NocoReach snooze tick failed',{message:e?.message}))});
  this.strategy=new StrategyService(this);this.strategy.register();
  this.workshop=new WorkshopService(this);this.workshop.register();
  const wrap=fn=>async(ctx,next)=>{await requireAccess(ctx);try{const values=ctx.action.params.values||{},id=projectId(values.projectId||ctx.action.params.projectId||ctx.request.query.projectId);await this.project(id);ctx.body=await fn.call(this,ctx,id,values);await next();}catch(e){if(e.status&&e.status<500)ctx.throw(e.status,e.message);ctx.throw(502,unreachableOf(e)?.message||systemMessageText('application.connectionRequestNotCompleteCheck'));}};
  this.app.resourceManager.define({name:'nrGoogle',actions:{
   status:wrap(async function(this: Connections,ctx,id){const link=await this.link(id);const base=this.env(CONFIG+'BASE_URL'),authorized=Boolean(this.env(secretKey(id))||process.env.GOOGLE_APPLICATION_CREDENTIALS),authFailedAt=authorized&&link?.get('authFailedAt')||null;return {configured:Boolean(this.mock?.enabled||(this.env(CONFIG+'CLIENT_ID')&&this.env(CONFIG+'CLIENT_SECRET')&&base)||process.env.GOOGLE_APPLICATION_CREDENTIALS),redirectUri:this.mock?.enabled?CALLBACK_PATH():base?callbackUri(base):null,simulated:Boolean(this.mock?.enabled),authorized,authFailedAt,testingWeek:Boolean(authFailedAt)&&lastedTestingWeek(link.get('authorizedAt'),authFailedAt),failedAttempt:failedAttempt(link),connection:link?.toJSON()||null,ga4PropertyName:(await this.project(id)).analyticsPropertyName||null,syncEnabled:Boolean(link?.get('scheduleEnabled'))};}),
   configure:wrap(async function(ctx,id,v){const clientId=String(v.clientId||'').trim(),secret=ctx.request.headers['x-noreach-google-secret'];const redirectUri=callbackUri(String(v.baseUrl||''));if(!clientId.endsWith('.apps.googleusercontent.com')||!secret)ctx.throw(400,systemMessageText('application.provideValidClientIdClient'));if(this.env(CONFIG+'CLIENT_ID')&&this.env(CONFIG+'CLIENT_ID')!==clientId)ctx.throw(409,systemMessageText('application.migratingExistingConnectionsReviewedBefore'));await this.variable(CONFIG+'CLIENT_ID',clientId);await this.variable(CONFIG+'CLIENT_SECRET',String(secret),true);await this.variable(CONFIG+'BASE_URL',new URL(redirectUri).origin);return {configured:true,redirectUri};}),
   authorize:wrap(async function(this: Connections,ctx,id){if(this.mock?.enabled)this.network.mockContext('google',String(id));const c=this.config();const state=g.createOAuthState(),nonce=randomBytes(32).toString('hex');await ctx.cache.set(g.stateCacheKey(state),{id,userId:String(ctx.auth.user.id),nonceHash:createHash('sha256').update(nonce).digest('hex')},600000);ctx.cookies.set('nr_google_oauth',nonce,{httpOnly:true,sameSite:'lax',secure:c.redirectUri.startsWith('https:'),maxAge:600000,path:CALLBACK_PATH(),signed:false});return {authorizationUrl:this.mock?.enabled?`${CALLBACK_PATH()}?${new URLSearchParams({state,code:'simulated-local-consent'}).toString()}`:g.buildAuthorizationUrl({...c,state}),simulated:Boolean(this.mock?.enabled)};}),
   callback:(ctx: LegacyContext,next: () => Promise<unknown>)=>googleOAuthCallback(this,ctx,next),
   syncStatus:wrap(async function(ctx,id){return this.sync.status(id);}),
   syncNow:wrap(async function(this: Connections,ctx: LegacyContext,id: string | number,v: Record<string,unknown>){return v.scope?this.sync.enqueueHistory(id,v):this.sync.enqueue(id,Number(v.days||56));}),
   syncControl:wrap(async function(ctx,id,v){await this.sync.control(id,v.command);return this.sync.status(id);}),
   resources:wrap(async function(ctx,id){return await this.resources(id);}),
   select:wrap(async function(ctx,id,v){const r=await this.resources(id);const ga4=String(v.ga4||''),gsc=String(v.gsc||'');if(!r.analytics.some(x=>x.id===ga4)||!r.searchConsole.some(x=>x.id===gsc))ctx.throw(400,systemMessageText('application.pickResourcesAuthorizedAccountAccess'));const {changed}=await this.sync.select(id,ga4,gsc,r.analytics.find(x=>x.id===ga4)?.name||'');return {selected:true,changed,syncEnabled:false};}),
   disconnect:wrap(async function(ctx,id){await this.sync.disconnect(id);return {disconnected:true,historyRetained:true};})
  }});
  this.app.acl.allow('nrGoogle','callback','public');
  this.app.acl.allow('nrGoogle',['status','configure','authorize','resources','select','disconnect','syncStatus','syncNow','syncControl'],'loggedIn');
  this.syncCron=this.app.cronJobManager.addJob({name:'syncCron',cronTime:'*/15 * * * * *',onTick:()=>this.sync.tick().catch(e=>this.app.logger.warn('NocoReach sync tick failed',{message:e?.message}))});
  this.siteCron=this.app.cronJobManager.addJob({name:'siteCron',cronTime:'0 * * * * *',onTick:()=>this.siteContent.tick().catch(e=>this.app.logger.warn('NocoReach site content tick failed',{message:e?.message}))});
  this.githubCron=this.app.cronJobManager.addJob({name:'githubCron',cronTime:'0 */10 * * * *',onTick:()=>this.github.tick().catch(e=>this.app.logger.warn('NocoReach GitHub tick failed',{message:e?.message}))});
  // GitHub 热点 once a day per project (github-trends.ts); the tick skips projects already read today.
  this.githubTrendsCron=this.app.cronJobManager.addJob({name:'githubTrendsCron',cronTime:'0 7,37 * * * *',onTick:()=>this.githubTrends.tick().catch(e=>this.app.logger.warn('NocoReach GitHub trends tick failed',{message:e?.message}))});
  this.communityCron=this.app.cronJobManager.addJob({name:'communityCron',cronTime:'30 */10 * * * *',onTick:()=>this.community.tick().catch(e=>this.app.logger.warn('NocoReach community tick failed',{message:e?.message}))});
  this.packagesCron=this.app.cronJobManager.addJob({name:'packagesCron',cronTime:'45 */10 * * * *',onTick:()=>this.packages.tick().catch(e=>this.app.logger.warn('NocoReach packages tick failed',{message:e?.message}))});
  // 搜索表现 · 索引: up to 25 pages every ten minutes, 500 a day per project (search-index.ts).
  this.searchIndexCron=this.app.cronJobManager.addJob({name:'searchIndexCron',cronTime:'40 */10 * * * *',onTick:()=>this.searchIndex.tick().catch(e=>this.app.logger.warn('NocoReach search index tick failed',{message:e?.message}))});
  // Rank tracking reads the checks DataForSEO's Standard queue has done every 10 minutes and posts due ones hourly.
  this.rankCron=this.app.cronJobManager.addJob({name:'rankCron',cronTime:'0 5,15,25,35,45,55 * * * *',onTick:()=>this.rankTracking.tick().catch(e=>this.app.logger.warn('NocoReach rank tick failed',{message:e?.message}))});
  const youtubeApp=this.app as LegacyApp;
  this.youtubeCron=youtubeApp.cronJobManager.addJob({name:'youtubeCron',cronTime:'20 */10 * * * *',onTick:()=>this.youtube.tick().catch(()=>youtubeApp.logger.warn('NocoReach YouTube tick failed'))});
  // Collector sources: Bilibili's daily read, and the retry of a read a busy collector turned away (about ten minutes).
  this.collectorCron=youtubeApp.cronJobManager.addJob({name:'collectorCron',cronTime:'50 */2 * * * *',onTick:()=>Promise.all([this.bilibili?.tick(),this.xiaohongshu?.tick()]).catch(()=>youtubeApp.logger.warn('NocoReach collector tick failed'))});
  this.hackernewsCron=this.app.cronJobManager.addJob({name:'hackernewsCron',cronTime:'15 */10 * * * *',onTick:()=>this.hackernews.tick().catch(e=>this.app.logger.warn('NocoReach Hacker News tick failed',{message:e?.message}))});
  this.trendsCron=this.app.cronJobManager.addJob({name:'trendsCron',cronTime:'0 35 * * * *',onTick:()=>this.trends.tick().catch(e=>this.app.logger.warn('NocoReach trends tick failed',{message:e?.message}))});
  this.competitorCron=this.app.cronJobManager.addJob({name:'competitorCron',cronTime:'0 50 * * * *',onTick:()=>this.competitors.tick().catch(e=>this.app.logger.warn('NocoReach competitor tick failed',{message:e?.message}))});
  this.competitorResearchCron=this.app.cronJobManager.addJob({name:'competitorResearchCron',cronTime:'0 20 4 * * *',onTick:()=>this.competitorResearch.tick().catch(e=>this.app.logger.warn('NocoReach competitor research tick failed',{message:e?.message}))});
  this.aiQuestionsCron=this.app.cronJobManager.addJob({name:'aiQuestionsCron',cronTime:'0 40 4 * * *',onTick:()=>this.aiQuestions.tick().catch(e=>this.app.logger.warn('NocoReach AI questions tick failed',{message:e?.message}))});
  // Step 2b: each project's discussions read by the AI once a week, the new data for Opportunities once an hour (each
  // part only when due); both before the daily analysis reads them.
  this.topicDiscoveryCron=this.app.cronJobManager.addJob({name:'topicDiscoveryCron',cronTime:'0 25 * * * *',onTick:()=>this.topicDiscovery.tick().catch(e=>this.app.logger.warn('NocoReach topic discovery tick failed',{message:e?.message}))});
  this.growthSourcesCron=this.app.cronJobManager.addJob({name:'growthSourcesCron',cronTime:'0 45 * * * *',onTick:()=>this.growthSources.tick().catch(e=>this.app.logger.warn('NocoReach growth sources tick failed',{message:e?.message}))});
  this.xCron=this.app.cronJobManager.addJob({name:'xCron',cronTime:'0 55 * * * *',onTick:()=>this.xSource.tick().catch(e=>this.app.logger.warn('NocoReach X tick failed',{message:e?.message}))});
  this.chatCron=this.app.cronJobManager.addJob({name:'chatCron',cronTime:'0 15 * * * *',onTick:()=>this.chat.tick().catch(e=>this.app.logger.warn('NocoReach chat tick failed',{message:e?.message}))});
  this.memoryCron=this.app.cronJobManager.addJob({name:'memoryCron',cronTime:'0 40 * * * *',onTick:()=>this.memoryUpdates.tick().catch(e=>this.app.logger.warn('NocoReach memory tick failed',{message:e?.message}))});
  // Retries and the missed run of the daily analysis (see daily-analysis.js), checked every minute.
  this.analysisCron=this.app.cronJobManager.addJob({name:'analysisCron',cronTime:'10 * * * * *',onTick:()=>this.analysis.tick().catch(e=>this.app.logger.warn('NocoReach analysis tick failed',{message:e?.message}))});
  this.redditCron=this.app.cronJobManager.addJob({name:'redditCron',cronTime:'0 25 * * * *',onTick:()=>this.reddit.tick().catch(e=>this.app.logger.warn('NocoReach Reddit tick failed',{message:e?.message}))});
 }
 // Sources whose reads in flight would record a closed network as their failure stop first (the network closes after this).
 async afterDisable(){this.sync?.stop();this.githubTrends?.stop();await Promise.all([this.trends,this.community,this.reddit,this.hackernews,this.packages,this.xSource,this.chat].map(async(source:{close():Promise<void>}|undefined)=>{if(source)await source.close();}));if(this.youtube)await this.youtube.stop();if(this.youtubeCron)(this.app as LegacyApp).cronJobManager.removeJob(this.youtubeCron);if(this.collectorCron)(this.app as LegacyApp).cronJobManager.removeJob(this.collectorCron);this.bilibili?.stop();this.xiaohongshu?.stop();if(this.taskExecution)this.taskExecution.stop();if(this.taskCron)this.app.cronJobManager.removeJob(this.taskCron);if(this.snoozeCron)this.app.cronJobManager.removeJob(this.snoozeCron);if(this.syncCron)this.app.cronJobManager.removeJob(this.syncCron);if(this.siteCron)this.app.cronJobManager.removeJob(this.siteCron);if(this.githubCron)this.app.cronJobManager.removeJob(this.githubCron);if(this.githubTrendsCron)this.app.cronJobManager.removeJob(this.githubTrendsCron);if(this.communityCron)this.app.cronJobManager.removeJob(this.communityCron);if(this.packagesCron)this.app.cronJobManager.removeJob(this.packagesCron);if(this.hackernewsCron)this.app.cronJobManager.removeJob(this.hackernewsCron);if(this.redditCron)this.app.cronJobManager.removeJob(this.redditCron);if(this.memoryCron)this.app.cronJobManager.removeJob(this.memoryCron);if(this.trendsCron)this.app.cronJobManager.removeJob(this.trendsCron);if(this.competitorCron)this.app.cronJobManager.removeJob(this.competitorCron);if(this.competitorResearchCron)this.app.cronJobManager.removeJob(this.competitorResearchCron);if(this.aiQuestionsCron)this.app.cronJobManager.removeJob(this.aiQuestionsCron);if(this.xCron)this.app.cronJobManager.removeJob(this.xCron);if(this.chatCron)this.app.cronJobManager.removeJob(this.chatCron);if(this.rankCron)this.app.cronJobManager.removeJob(this.rankCron);}
}
