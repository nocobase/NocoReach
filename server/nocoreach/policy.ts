// @ts-nocheck
import { systemMessageText } from '../../shared/i18n/messages.js';
// Ported from the classic NocoReach plugin (plugins/connections/server) with its logic unchanged; see docs/PORT-PLAN.md.

function projectId(value){const v=String(value||'');if(!/^[1-9]\d{0,15}$/.test(v))throw Object.assign(new Error(systemMessageText('policy.invalidProjectId')),{status:400});return v;}
function secretKey(id){return `NOREACH_GOOGLE_REFRESH_${projectId(id)}`;}
// Roles (2026-10-08): NocoBase root/admin users are always 管理员; anyone else is 管理员 or 成员 once an admin picks a role
// in 设置 · 成员, and cannot use NocoReach before that (a NocoBase that allows sign-up must not open the data to strangers).
const NOCOBASE_ADMIN=['root','admin'];
async function roleOf(db,userId,currentRoles=[]){
 if(db?.access)return db.access.role(String(userId),db.transactionContext()?.connection);
 if(!userId)return null;if(currentRoles.some(r=>NOCOBASE_ADMIN.includes(r)))return 'admin';if(!db?.getRepository)return null;
 const row=await db.getRepository('users').findOne({filterByTk:userId,appends:['roles']}),user=row?.toJSON?row.toJSON():row;
 if(!user||user.disabledAt)return null;const names=(user.roles||[]).map(r=>r?.name);
 if(names.some(name=>NOCOBASE_ADMIN.includes(name)||name==='nr.admin'))return 'admin';
 return names.some(name=>typeof name==='string'&&name.startsWith('nr.'))?'member':null;
}
// Settings only 管理员 can change (数据接入, AI 团队, 分析规则, 成员, projects); members can do everything else, and a task's
// review steps are limited to its owner and 管理员 in the task service.
const ADMIN_ONLY={
 nrCollectors:['status','save'],
 nrAutomaticSources:['ingest','disconnect'],
 nrProxyProfiles:['list','get','save','remove','test','network','saveNetwork','selections','select','testConnection'],
 nrYouTube:['connect','sync','cancel','disconnect','clear'],
 nrGoogle:['configure','authorize','resources','select','disconnect','syncNow','syncControl'],
 nrCommunity:['preview','connect','sync','disconnect'],nrHackerNews:['preview','connect','sync','disconnect'],
 nrGitHub:['preview','connect','sync','backfill','setToken','removeToken','disconnect'],nrPackages:['preview','add','remove','sync'],
 nrSources:['preview','save','refresh','disconnect'],nrChat:['inspect','connect','disconnect','sync'],
 nrBilibili: ['connect','test','sync','cancel','disconnect','clear'],
  nrXiaohongshu:['connect','test','search','cancel','disconnect','clear'],
 nrReddit:['connect','disconnect'],nrX:['connect','disconnect'],nrTrends:['connect','disconnect'],
 nrSiteContent:['discover','confirm','remove','refresh'],nrDiscovery:['discover','connections'],nrKeywords:['configure','disconnect'],
 nrAgent:['saveDefault','saveRepo','removeRepo','checkRepo'],
 nrOnlineAI:['setModel'],
 nrArticles:['saveTarget','removeTarget','setDefaultTarget','savePlaybookTargets','testTarget'],
 nrPlaybooks:['save','copy','remove','restore','draft'],nrWorkshop:['saveBrand','styleModel','draftStyle','saveStyle','renameStyle','deleteStyle'],
 nrSkills:['create','import','readLink','importLink','edit','addFiles','removeFile','remove','setEnabled'],
 nrKnowledge:['add','edit','remove','saveMemory','followTopic'],nrGrowthSources:['setMarkets'],nrKnowledgeAdd:['suggest','confirm'],nrMemory:['sources','draft','check','accept','dismiss'],
 nrProjects:['create','edit'],nrAnalysisRules:['save','propose','apply','create','rename','activate','draft','addRule','updateRule','setSkill'],nrMembers:['setRole'],
};
const adminOnly=(resource,action)=>Boolean(ADMIN_ONLY[resource]?.includes(action));
async function requireAccess(ctx){
 if(!ctx.auth?.user?.id)ctx.throw(401,systemMessageText('classicImport.signFirst'));
 const access=(ctx.db||ctx.app?.db)?.access;
 if(access){
  const values=ctx.action?.params?.values||{};
  await access.require(ctx.action?.resourceName,ctx.action?.actionName,String(values.projectId||ctx.action?.params?.projectId||'')||undefined);
  if(ctx.action?.resourceName==='nrTaskWork'&&ctx.action?.actionName==='advance')await access.require('nrTaskWork',`command.${String(values.command||'')}`,String(values.projectId||ctx.action?.params?.projectId||'')||undefined);
  const role=await roleOf(ctx.db||ctx.app?.db,ctx.auth.user.id);
  if(!role)ctx.throw(403,systemMessageText('policy.notJoinedNocoreachYetAsk'));
  ctx.state.nrRole=role;return role;
 }
 const role=await roleOf(ctx.db||ctx.app?.db,ctx.auth.user.id,ctx.state?.currentRoles||[]);
 if(!role)ctx.throw(403,systemMessageText('policy.notJoinedNocoreachYetAsk'));
 if(role!=='admin'&&adminOnly(ctx.action?.resourceName,ctx.action?.actionName))ctx.throw(403,systemMessageText('policy.adminsChangeSettings'));
 ctx.state.nrRole=role;return role;
}
// Where Google sends the browser back after consent: the NocoReach route under the app's base path on NocoBase 3
// (classic: /api/nrGoogle:callback). Set once at start by the NocoReach provider.
let callbackPath='/main/api/nocoreach/nrGoogle/callback';
const CALLBACK_PATH=()=>callbackPath;
function setCallbackPath(path){callbackPath=path;}
function callbackUri(base){const u=new URL(base);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname))))throw Object.assign(new Error(systemMessageText('policy.callbackBaseHttpsOriginHttp')),{status:400});return u.origin+callbackPath;}
// An AI suggestion that did not come back: say so plainly when online AI is simply not connected yet (409 from the
// provider), otherwise the caller's message. Never retried.
const aiFail = (e: unknown, message: string): never => {
  const missingModel =
    typeof e === 'object' && e !== null && 'status' in e && e.status === 409;
  const hint = missingModel
    ? systemMessageText('messages.onlineAiNotConnectedYet')
    : message;
  throw Object.assign(new Error(hint), { status: missingModel ? 409 : 502 });
};
export { projectId, secretKey, requireAccess, roleOf, adminOnly, NOCOBASE_ADMIN, callbackUri, aiFail, CALLBACK_PATH, setCallbackPath };
