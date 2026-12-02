import { fakeAgents, selectAgent, claim, finish } from './agents-fixture';
// @ts-nocheck
// Ported from the classic NocoReach unit tests (tests/unit/task-flow.test.cjs) with node:test replaced by vitest.
import { test as __vitest_test, vi } from 'vitest';
vi.setConfig({ testTimeout: 60000 });
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { TaskService } from '../../server/nocoreach/execution/service.js';
import { validateFlow, flowRunInput } from '../../server/nocoreach/execution/flow.js';
import { SYSTEM_PLAYBOOKS, stagesFor, validatePlaybook, defaultPlaybookId, normalize } from '../../server/nocoreach/execution/playbook.js';
import { repoInput, allowedPath } from '../../server/nocoreach/execution/agent.js';
import { systemMessageText } from '../../shared/i18n/messages.js';
import { MAX_TASK_PAGES } from '../../shared/task-start.js';
import * as __playbook from '../../server/nocoreach/execution/playbook.js';
import * as __members from '../../server/nocoreach/members.js';
import * as __effect from '../../server/nocoreach/execution/effect.js';
import * as __model from '../../server/nocoreach/execution/model.js';
import * as __snooze from '../../server/nocoreach/execution/snooze.js';
import * as __effectModel from '../../client/pages/effect-model.js';
const test=__vitest_test;

const signals=[{key:'gsc-low-ctr:/a',action:'optimize'},{key:'community-gap:q',action:'create'},{key:'github-release',action:'distribute'},{key:'gsc-site-impressions',action:null}];
function fixture(provider={prepare:async()=>({llmService:'test',model:'echo'}),invoke:async()=>({content:'AI draft'})},evidence={reason:'original'}){
 const state={nrTasks:[{id:1,projectId:'1',title:'Synthetic task',brief:'Supplied evidence only',status:'待处理',evidence}],nrSnapshots:[],users:[{id:1,username:'tester',roles:[{name:'admin'}]}]};let sequence=100;
 const match=(r,filter={})=>Object.entries(filter).every(([k,v])=>v&&typeof v==='object'?v.$startsWith!==undefined?String(r[k]).startsWith(v.$startsWith):Array.isArray(v.$in)&&v.$in.map(String).includes(String(r[k])):String(r[k])===String(v));
 const order=(rows,sort)=>{const keys=sort?[].concat(sort):[];return keys.length?[...rows].sort((a,b)=>{for(const key of keys){const desc=key.startsWith('-'),f=desc?key.slice(1):key,c=String(a[f]).localeCompare(String(b[f]),undefined,{numeric:true});if(c)return desc?-c:c;}return 0;}):rows;};
 const row=r=>r?{...r,get:k=>structuredClone(r[k]),toJSON:()=>structuredClone(r)}:null;
 const repo=name=>({findOne:async({filter,filterByTk})=>row(state[name].find(r=>filterByTk!==undefined?String(r.id)===String(filterByTk):match(r,filter))),find:async({filter,offset=0,limit=100,sort})=>order(state[name].filter(r=>match(r,filter)),sort).slice(offset,offset+limit).map(row),create:async({values})=>{const r={id:sequence++,...structuredClone(values)};state[name].push(r);return row(r);},update:async({filterByTk,values})=>{Object.assign(state[name].find(r=>String(r.id)===String(filterByTk)),structuredClone(values));}});
 let tail=Promise.resolve();const routes={};
 const p={agents:fakeAgents(),project:async id=>{if(id!=='1')throw Object.assign(Error('project'),{status:404});return {name:'Synthetic',writingStyle:'Plain'};},db:{getRepository:repo,sequelize:{query:async()=>{},transaction:fn=>{const result=tail.then(async()=>{const old=structuredClone(state);try{const after=[];const value=await fn({connection:{},afterCommit:cb=>after.push(cb)});for(const cb of after)await cb();return value;}catch(e){Object.assign(state,old);throw e;}});tail=result.catch(()=>{});return result;}}},app:{resourceManager:{define:r=>routes[r.name]=r.actions},acl:{allow:()=>{}}}};
 const s=new TaskService(p,provider);
 const command=async(command,body={},taskId='1')=>s.update('1',{taskId,revision:(await s.get('1',taskId)).work.revision,requestId:randomUUID(),command,...body},'1','Tester');
 const view=(taskId='1')=>s.get('1',taskId);
 const stage=async(taskId='1')=>{const d=await view(taskId);return d.work.flow.stages[d.work.stageIndex];};
 return {s,state,command,view,stage,routes};
}
const output=d=>d.work.results[d.work.stageIndex-1];


test('task agent overrides the project default, persists on runs and can be changed before a retry', async () => {
  const f = fixture();
  await selectAgent(f);
  const plugin = f.s.p.agents;
  plugin.definitions.set('other-agent', { ...plugin.agent, id: 'other-agent', name: 'Other Agent', online: false });
  let d = await f.command('setAgent', { agentId: 'other-agent' });
  assert.equal(d.work.agentId, 'other-agent');
  assert.equal(d.agent.agentId, 'other-agent');
  assert.equal(d.agent.defaultAgentId, 'shared-agent');
  assert.equal(d.agent.online, false, 'availability follows the chosen task agent');
  assert.equal((await f.s.agents.doc('1')).agentId, 'shared-agent');
  d = await f.command('startTask', { playbookId: 'change-research' });
  const first = d.runs[0];
  assert.equal(first.agentId, 'other-agent');
  assert.equal(first.agentName, 'Other Agent');
  assert.equal(plugin.records.get(first.pluginRunId).agentId, 'other-agent');
  await assert.rejects(f.command('setAgent', { agentId: 'shared-agent' }), /排队或执行/);
  await claim(f);
  await assert.rejects(f.command('setAgent', { agentId: null }), /排队或执行/);
  plugin.records.get(first.pluginRunId).status = 'failed';
  await f.s.runtime.sync((await f.view()).runs[0]);
  await f.command('setAgent', { agentId: null });
  d = await f.command('retryStage', { stageKey: 'analyze' });
  const retried = d.runs.find(r => r.id !== first.id);
  assert.equal(retried.agentId, 'shared-agent');
  assert.equal(plugin.records.get(retried.pluginRunId).agentId, 'shared-agent');
  assert.equal(d.runs.find(r => r.id === first.id).agentName, 'Other Agent');
});

test('a task can choose an agent without a project default or source repository', async () => {
  const f = fixture();
  const selected = await f.command('setAgent', { agentId: 'shared-agent' });
  assert.equal(selected.agent.defaultAgentId, null);
  assert.equal(selected.agent.repo, null);
  const started = await f.command('startTask', { playbookId: 'change-research' });
  assert.equal(started.runs[0].agentId, 'shared-agent');
});

test('task assignment rejects missing, pending and disabled agents and protects owner/revision', async () => {
  const f = fixture(undefined, { createdBy: { id: '1', name: 'Owner' } });
  const plugin = f.s.p.agents;
  plugin.definitions.set('pending', { ...plugin.agent, id: 'pending', status: 'pending' });
  plugin.definitions.set('disabled', { ...plugin.agent, id: 'disabled', status: 'disabled' });
  for (const agentId of ['missing', 'pending', 'disabled']) {
    await assert.rejects(f.command('setAgent', { agentId }), /已启用且可调用/);
  }
  for (const agentId of ['', undefined, 42]) {
    await assert.rejects(f.command('setAgent', { agentId }), /请选择/);
  }
  assert.deepEqual((await f.view()).agent.options.map(a => a.id), ['shared-agent']);
  const before = await f.view();
  f.state.users.push({ id: 2, username: 'reader', roles: [] });
  await assert.rejects(f.s.update('1', { taskId: '1', revision: before.work.revision, requestId: randomUUID(), command: 'setAgent', agentId: 'shared-agent' }, '2', 'Reader'), { status: 403 });
  const selected = await f.command('setAgent', { agentId: 'shared-agent' });
  await assert.rejects(f.s.update('1', { taskId: '1', revision: before.work.revision, requestId: randomUUID(), command: 'setAgent', agentId: null }, '1', 'Owner'), { status: 409 });
  assert.equal((await f.view()).work.revision, selected.work.revision);
  plugin.agent.status = 'disabled';
  await assert.rejects(f.command('startTask', { playbookId: 'change-research' }), /Agent 已失效/);
  assert.equal(plugin.records.size, 0);
});

test('manual takeover checks the official claim before the business timer catches up', async () => {
  const f = fixture();
  await selectAgent(f);
  const before = await f.command('startTask', { playbookId: 'change-research' });
  const run = before.runs[0];
  f.s.p.agents.records.get(run.pluginRunId).status = 'dispatched';
  await assert.rejects(f.command('recordManual', { stageKey: 'analyze', content: 'Manual report' }), /已领取/);
  const after = await f.view();
  assert.equal(after.work.revision, before.work.revision);
  assert.equal(after.artifacts.length, 0);
  assert.equal(after.runs[0].status, 'queued');
});

for (const unavailable of ['missing', 'database-error']) {
  test(`cancelling a task still succeeds when its PR cleanup Agent is ${unavailable}`, async () => {
    const f = fixture();
    await selectAgent(f);
    await f.s.agents.saveRepo('1', { repo: 'org/site', baseBranch: 'main', revision: 1 });
    await f.command('startTask', { playbookId: 'optimize-page' });
    const { run } = await claim(f);
    await finish(f, { taskId: '1', runId: run.id, ok: true, content: 'Changed', pr: {
      url: 'https://github.com/org/site/pull/1', number: 1, branch: 'nocoreach/task-1', headSha: 'abc1234', files: [],
    } });
    f.s.p.agents.agents.findWorkable = async () => {
      if (unavailable === 'database-error') throw new Error('Database unavailable');
      return null;
    };
    if (unavailable === 'database-error') {
      await assert.rejects(f.command('cancelTask'), /Database unavailable/);
      assert.equal((await f.view()).work.cancelledAt, undefined);
      return;
    }
    const cancelled = await f.command('cancelTask');
    assert.equal(cancelled.task.status, '已取消');
    assert.equal(cancelled.work.prClose.state, 'failed');
    assert.match(cancelled.work.prClose.error, /GitHub 手动关闭/);
    assert.equal(cancelled.runs.find(r => r.mode === 'close').error, 'agent_unavailable');
    await f.command('archiveTask');
  });
}

test('built-in playbooks: every step is the Agent or you, grouped by work; custom playbooks are checked before saving',()=>{
 assert.equal(SYSTEM_PLAYBOOKS.length,19);
 // 起草社区回复 (2026-10-08): drafts only, by the Agent without changing the repository, then you; can go on to a docs page.
 {const r=SYSTEM_PLAYBOOKS.find(p=>p.id==='community-reply');assert.equal(r.kind,'plan');assert.deepEqual(stagesFor(r).map(s=>[s.kind,s.mode]),[['agent','analyze'],['review',undefined]]);assert.deepEqual(r.next,['new-doc','optimize-page']);assert.match(r.steps[0].instruction,/### Reply/);assert.match(r.steps[0].instruction,/不发帖/);
  assert.equal(defaultPlaybookId({evidence:{insight:{signalIds:['community-unanswered']},context:{signals:{items:[{key:'community-unanswered',action:'reply'}]}}}}),'community-reply');}
 for(const p of SYSTEM_PLAYBOOKS){const st=stagesFor(p);validateFlow({name:p.name,stages:st});assert.ok(st.every(s=>s.kind!=='ai'),`${p.id} is run by the Agent`);assert.ok(['research','create','optimize','technical','repurpose'].includes(p.category));
  assert.equal(st.some(s=>s.kind==='release'),p.kind==='build',`${p.id}: only repository changes are released`);}
 assert.deepEqual(SYSTEM_PLAYBOOKS.filter(p=>p.category==='research').map(p=>p.id),['change-research','competitor-compare','keyword-research','community-summary']);
 // Content workshop (2026-11-13): one playbook per form, the Agent adapts and you approve, which completes the task;
 // nothing follows and nothing is saved to the knowledge base. Carousel (2026-11-24) adds Instagram's and LinkedIn's places.
 for(const [id,form,skill] of [['xhs-cards','xhs','xhs-cards'],['instagram-carousel','instagram','instagram-carousel'],['linkedin-carousel','linkedin-carousel','linkedin-carousel'],['x-posts','x','x-posts'],['linkedin-post','linkedin','linkedin-post'],['community-post','community','community-post']]){const p=SYSTEM_PLAYBOOKS.find(x=>x.id===id);
  assert.equal(p.category,'repurpose');assert.equal(p.form,form);assert.equal(p.kind,'plan');assert.deepEqual(p.next,[]);assert.deepEqual(stagesFor(p).map(s=>[s.kind,s.mode]),[['agent','analyze'],['review',undefined]]);assert.deepEqual(p.steps[0].skills,[skill]);
  for(const marker of form==='xhs'?['## Card 1','## Title','## Body','Layout: end','Sections:','task file','cards.images']:form==='instagram'?['## Card 1','## Body','## Hashtags','Layout: end','Sections:','1080×1350','task file','cards.images']:form==='linkedin-carousel'?['## Card 1','## Title','## Body','Layout: end','Sections:','1080×1350','PDF','cards.images']:form==='x'?['## Post 1','## Reply','Sections:']:form==='linkedin'?['## Post','Sections:']:['## Title','## Body','## Rules','Sections:'])assert.ok(p.steps[0].instruction.includes(marker),`${id} names ${marker}`);}
 assert.deepEqual(stagesFor(SYSTEM_PLAYBOOKS.find(p=>p.id==='competitor-compare')).map(s=>[s.kind,s.mode]),[['agent','analyze'],['review',undefined]],'research is an analysis by the Agent');
 assert.deepEqual(stagesFor(SYSTEM_PLAYBOOKS.find(p=>p.id==='optimize-page')).map(s=>s.key),['build','review','release','observe'],'page work goes straight to a change you look at');
 assert.deepEqual(stagesFor(SYSTEM_PLAYBOOKS.find(p=>p.id==='tech-fix')).map(s=>s.key),['plan','approve-plan','build','review','release','observe'],'technical fixes show a plan first');
 const ids=SYSTEM_PLAYBOOKS.map(p=>p.id),a={kind:'analyze',instruction:'compare'},c={kind:'change',instruction:'add it'};
 assert.throws(()=>validatePlaybook({name:'x',steps:[a]},ids),/分类/);
 assert.throws(()=>validatePlaybook({name:'x',category:'research',steps:[{kind:'robot'}]},ids),/类型无效/);
 assert.throws(()=>validatePlaybook({name:'x',category:'research',steps:[{kind:'analyze',instruction:''}]},ids),/完整内容/);
 assert.throws(()=>validatePlaybook({name:'x',category:'research',steps:[a],next:['missing']},ids),/不存在/);
 // Review steps have no items to tick (2026-11-15): a checklist an older client sends is dropped, however long.
 const older=validatePlaybook({name:'x',category:'research',steps:[a,{kind:'review',checklist:Array.from({length:11},(_,i)=>({label:'c'+i}))}]},ids);
 assert.deepEqual(older.steps[1],{key:'step-2',name:'审核',kind:'review'});
 for(const p of SYSTEM_PLAYBOOKS){assert.ok(p.steps.every(s=>!('checklist' in s)),p.id);assert.ok(stagesFor(p).every(s=>!('checklist' in s)),p.id);}
 assert.throws(()=>validatePlaybook({name:'x',category:'research',steps:[{kind:'review'},a]},ids),/第一步要由 Agent/);assert.throws(()=>validatePlaybook({name:'x',category:'research',steps:[a,{kind:'review'},{kind:'review'}]},ids),/要放在 Agent 的步骤之后/);
 const mixed=validatePlaybook({name:'竞品对比后补内容',category:'optimize',steps:[a,{kind:'review'},c],next:['new-doc']},ids);
 assert.deepEqual(mixed.steps.map(s=>[s.kind,s.name]),[['analyze','分析'],['review','审核'],['change','修改'],['review','审核']],'a review is added after the last change');
 assert.equal(mixed.kind,'build');assert.deepEqual(mixed.next,[],'a playbook that changes the repository is not handed on');
 assert.deepEqual(stagesFor(mixed).map(s=>s.kind),['agent','review','agent','review','release','observe']);
 assert.deepEqual(validatePlaybook({name:'只分析',category:'research',steps:[a]},ids).steps.map(s=>s.name),['分析','审核']);
 assert.deepEqual(normalize({id:'custom-1',name:'旧',kind:'plan',instructions:'outline',checklist:[],next:['new-doc'],version:2}).steps.map(s=>s.kind),['analyze','review'],'saved document playbooks become an analysis by the Agent');
 assert.deepEqual(normalize({id:'custom-2',name:'旧改',kind:'build',instructions:'edit',planFirst:true,checklist:[],next:[],version:1}).steps.map(s=>s.key),['plan','approve-plan','build','review']);
});

test('default playbook follows the signals behind the opportunity',()=>{
 const task=ids=>({evidence:{insight:{signalIds:ids},context:{signals:{items:signals}}}});
 assert.equal(defaultPlaybookId(task(['gsc-low-ctr:/a','community-gap:q'])),'optimize-page');
 assert.equal(defaultPlaybookId(task(['community-gap:q'])),'content-outline');
 assert.equal(defaultPlaybookId(task(['github-release'])),'release-notes');
 assert.equal(defaultPlaybookId(task(['gsc-site-impressions'])),'change-research');
 assert.equal(defaultPlaybookId({evidence:{reason:'manual'}}),'optimize-page');
});

test('Runner task input: memory, cited signals only, earlier output, feedback, notes and the handed-over document',()=>{
 const task={title:'T',brief:'B',evidence:{insight:{id:'i',signalIds:['gsc-low-ctr:/a']},context:{signals:{items:signals}},handoff:{content:'accepted outline'}}};
 const flow={id:'p',name:'P',version:1,stages:[{key:'draft',name:'撰写',kind:'agent',instruction:'x'},{key:'accept',name:'审核',kind:'review'},{key:'more',name:'补充',kind:'agent',instruction:'y'},{key:'r2',name:'再审',kind:'review'}]};
 const w={flow,playbook:{name:'关键词调研'},results:[{content:'first'},null,{content:'old',rejectedAt:'t'}],note:'keep tone',history:[{action:'comment',comment:'cite GSC'},{action:'runQueued'}]};
 const input=flowRunInput({name:'P',writingStyle:'Plain',secret:'no'},task,w,2,null,[{kind:'stage',stageKey:'more',decision:'requestChanges',comment:'shorter'}]);
 assert.equal(input.project['语气与风格'],'Plain');assert.equal(input.project['项目'],'P');assert.ok(!JSON.stringify(input.project).includes('no'),'only memory sections reach the executor');assert.equal(input.playbook,'关键词调研');
 assert.deepEqual(input.evidence.signals.map(s=>s.key),['gsc-low-ctr:/a']);assert.equal(input.evidence.context,undefined);
 assert.deepEqual(input.previousStages,[{stage:'撰写',output:'first'}]);assert.equal(input.rejectedDraft,'old');assert.deepEqual(input.feedback,['shorter']);
 assert.deepEqual(input.notes,['cite GSC']);assert.equal(input.handoff,'accepted outline');
});

// Saved ai stages keep their business input and execute only on an explicit retry.
const connectAgent=async f=>{const me=await selectAgent(f);await f.s.agents.saveRepo('1',{repo:'estheryo/website',baseBranch:'main',revision:1});return me;};
test('document task: the Agent analyzes without changing the repository, a change request reruns, acceptance hands over to a new build task',async()=>{
 let invoked=0;const f=fixture({prepare:async()=>({llmService:'test',model:'echo'}),invoke:async()=>{invoked++;return {content:'x'};}},{insight:{id:'op',signalIds:['community-gap:q']},context:{signals:{items:signals}},createdBy:{id:'1',name:'王磊'},entry:'/main/data/community'});const me=await connectAgent(f);
 let d=await f.view();assert.equal(d.playbookDefault,'content-outline');assert.equal(d.task.status,'待处理');
 d=await f.command('startTask',{note:'focus on blocks'});assert.equal(d.work.playbook.kind,'plan');assert.ok(d.runs[0].pluginRunId);assert.equal(d.task.status,'进行中');
 let c=await claim(f);assert.equal(c.run.mode,'plan','read-only for every Agent program version');assert.equal(c.run.input.step,'analyze');assert.equal(c.run.input.note,'focus on blocks');assert.deepEqual(c.run.capabilitySnapshot||['repo.read'],['repo.read']);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'outline 1'});d=await f.view();assert.equal((await f.stage()).key,'accept');assert.equal(d.task.status,'待确认');
 d=await f.command('requestStageChanges',{stageKey:'accept',artifactId:output(d).id,comment:'add examples'});
 c=await claim(f);assert.deepEqual(c.run.input.feedback,['add examples']);await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'outline 2'});d=await f.view();assert.equal(output(d).content,'outline 2');
 await assert.rejects(f.command('approveStage',{stageKey:'accept',artifactId:output(d).id,next:'tech-fix'}),e=>e.status===409);
 d=await f.command('approveStage',{stageKey:'accept',artifactId:output(d).id,next:'new-doc'});
 assert.equal(d.work.stage,'done');assert.equal(d.task.status,'已完成');assert.ok(d.work.nextTaskId);assert.deepEqual(d.related.map(r=>r.relation),['next']);assert.equal(invoked,0,'no online AI call');
 const child=f.state.nrTasks.find(t=>String(t.id)===d.work.nextTaskId);
 assert.match(child.title,/^新建文档页：/);assert.match(child.brief,/outline 2/);assert.equal(child.evidence.handoff.content,'outline 2');assert.equal(child.evidence.insight.id,'op');
 // The new task keeps who found the first one and where (2026-10-22).
 assert.deepEqual(child.evidence.createdBy,{id:'1',name:'王磊'});assert.equal(child.evidence.entry,'/main/data/community');
 // Accept and start (2026-10-24): the new task starts at once with the project's Agent and the repository, as its start
 // card would have; the old task names it with where it stands.
 const ch=await f.view(String(child.id));assert.equal(ch.playbookDefault,'new-doc');assert.equal(ch.task.status,'进行中');assert.deepEqual(ch.related.map(r=>[r.relation,String(r.id),r.state]),[['prev','1','done']]);
 assert.equal(ch.work.playbook.id,'new-doc');assert.equal(ch.work.flow.stages[ch.work.stageIndex].kind,'agent');assert.equal(ch.work.humanOwnerId,'1');assert.equal(ch.work.agentId,undefined,'the project default, not saved on the task');
 assert.deepEqual(ch.work.history.map(e=>e.action),['handoff','runQueued','startTask']);assert.equal(ch.runs.length,1);assert.equal(ch.runs[0].status,'queued');assert.equal(ch.runs[0].mode,'build');
 assert.deepEqual(d.related.map(r=>[r.relation,String(r.id),r.state]),[['next',String(child.id),'doing']],'the response already shows it started');
 child.evidence.no=44;assert.deepEqual((await f.view()).related.map(r=>[r.no,r.title,r.state]),[[44,child.title,'doing']]);
 c=await claim(f);assert.equal(c.run.taskId,String(child.id));assert.equal(c.run.input.handoff,'outline 2','the accepted document is its brief');
});
// Accept and start (2026-10-24): whatever its start card could not preselect leaves the new task waiting there.
const outlineAccepted=async(f,agentId)=>{
 if(agentId)await f.command('setAgent',{agentId});
 await f.command('startTask',{});const c=await claim(f);await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'outline'});
 const d=await f.view();return f.command('approveStage',{stageKey:'accept',artifactId:output(d).id,next:'new-doc'});
};
const outlineEvidence={insight:{id:'op',signalIds:['community-gap:q']},context:{signals:{items:signals}}};
test('Accept and start: with several Agents and no project default the new task waits for one to be chosen; the approval stands',async()=>{
 const f=fixture(undefined,outlineEvidence),plugin=f.s.p.agents;
 plugin.definitions.set('other-agent',{...plugin.agent,id:'other-agent',name:'Other Agent'});
 await f.s.agents.saveRepo('1',{repo:'estheryo/website',baseBranch:'main',revision:0});
 const d=await outlineAccepted(f,'shared-agent');
 assert.equal(d.work.stage,'done');assert.deepEqual(d.related.map(r=>[r.relation,r.state]),[['next','todo']]);
 const id=d.work.nextTaskId;let ch=await f.view(id);
 assert.equal(ch.task.status,'待处理');assert.equal(ch.work.flow,undefined);assert.equal(ch.runs.length,0);assert.equal(ch.work.playbookId,'new-doc');
 assert.deepEqual(ch.work.history.map(e=>e.action),['handoff'],'nothing was half done');assert.equal(ch.work.agentId,undefined,'the first task\'s Agent is not carried over');
 // Once someone chooses the Agent, the start card starts it as before.
 await f.command('setAgent',{agentId:'other-agent'},id);ch=await f.command('startTask',{playbookId:'new-doc'},id);assert.equal(ch.runs[0].agentId,'other-agent');
});
test('Accept and start: a change with no repository connected waits; an unexpected failure leaves the task to start by hand',async()=>{
 const f=fixture(undefined,outlineEvidence);await selectAgent(f);
 let d=await outlineAccepted(f);assert.equal(d.work.stage,'done');
 let ch=await f.view(d.work.nextTaskId);assert.equal(ch.task.status,'待处理');assert.equal(ch.work.flow,undefined);
 const g=fixture(undefined,outlineEvidence);await connectAgent(g);const warned=[];g.s.p.app={logger:{warn:(m,v)=>warned.push([m,v])}};
 await g.command('startTask',{});const c=await claim(g);await finish(g,{taskId:'1',runId:c.run.id,ok:true,content:'outline'});d=await g.view();
 g.s.p.agents.runs.enqueue=async()=>{throw Error('agents unavailable');};
 d=await g.command('approveStage',{stageKey:'accept',artifactId:output(d).id,next:'new-doc'});
 assert.equal(d.work.stage,'done');assert.ok(d.work.nextTaskId);
 ch=await g.view(d.work.nextTaskId);assert.equal(ch.task.status,'待处理');assert.equal(ch.work.flow,undefined,'the failed start was rolled back');
 assert.equal(warned.length,1);assert.equal(warned[0][1].taskId,d.work.nextTaskId);assert.match(warned[0][1].message,/agents unavailable/);
});
test('sharing (2026-10-08): an Agent run carries the page\'s data summary; an accepted document goes into the knowledge base',async()=>{
 const f=fixture(undefined,{insight:{id:'op',signalIds:['community-gap:q']},context:{signals:{items:signals}}});const me=await connectAgent(f);
 const asked=[],saved=[];f.s.p.taskData={forRun:async(project,v)=>{asked.push([project,v.url??null,v.taskId]);return '搜索（近 28 天）：点击 40';}};f.s.p.knowledge={forAgent:async()=>[],saveDelivery:async(project,v)=>{saved.push([project,v.taskId,v.title,v.text]);}};
 await f.command('startTask',{});let c=await claim(f);assert.equal(c.run.input.data,'搜索（近 28 天）：点击 40');assert.deepEqual(asked,[['1',null,'1']]);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'outline 1'});let d=await f.view();assert.deepEqual(saved,[],'not before it is accepted');
 d=await f.command('approveStage',{stageKey:'accept',artifactId:output(d).id});assert.equal(d.work.stage,'done');
 assert.deepEqual(saved,[['1','1','Synthetic task','outline 1']]);
});
test('without a repository: a document task still goes to the Agent; a playbook that changes the repository waits for one',async()=>{
 const f=fixture();const me=await selectAgent(f);
 let d=await f.command('startTask',{playbookId:'competitor-compare'});assert.equal(d.runs[0].status,'queued');assert.ok(d.runs[0].pluginRunId);
 const c=await claim(f);assert.equal(c.run.mode,'plan');assert.equal(c.run.input.step,'analyze');assert.equal(c.run.input.repo,null,'the program analyses without a working copy');
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'report'});assert.equal((await f.stage()).key,'accept');
 const g=fixture();d=await g.command('startTask',{playbookId:'tech-fix'});assert.equal(d.runs.length,0,'its plan step belongs to a repository change');
 await assert.rejects(g.command('retryStage',{stageKey:'plan'}),e=>e.status===409&&/网站源码/.test(e.message));
});
test('build task: Agent plan first, manual records until the Agent is connected, a change without a PR is confirmed live by you',async()=>{
 const f=fixture();
 let d=await f.command('startTask',{playbookId:'tech-fix'});
 assert.equal((await f.stage()).key,'plan');assert.equal(d.runs.length,0,'a local Agent stage never starts by itself');assert.equal(d.task.status,'进行中');
 d=await f.command('recordManual',{stageKey:'plan',content:'Change docs/en/a.md intro'});assert.equal((await f.stage()).key,'approve-plan');
 d=await f.command('approveStage',{stageKey:'approve-plan',artifactId:output(d).id});assert.equal((await f.stage()).key,'build');
 d=await f.command('recordManual',{stageKey:'build',content:'PR https://github.com/o/r/pull/1'});
 await assert.rejects(f.command('approveStage',{stageKey:'review',artifactId:output(d).id,next:'new-doc'}),e=>e.status===409);
 d=await f.command('approveStage',{stageKey:'review',artifactId:output(d).id,release:{note:'Fixed the broken links'}});assert.equal((await f.stage()).kind,'release');
 assert.equal(d.work.release.state,'not_seen');assert.equal(d.work.release.reason,'manual');assert.equal(d.runs.filter(r=>r.status==='queued').length,0,'nothing to merge');
 await assert.rejects(f.command('waitLonger',{stageKey:'release'}),e=>e.status===409);
 d=await f.command('confirmLive',{stageKey:'release'});assert.equal(d.work.stage,'done');assert.ok(d.work.observeFrom);assert.equal(d.work.receipt.note,'Fixed the broken links');
});

test('messages reach the next run; the playbook is fixed once started; removed commands do not apply',async()=>{
 const f=fixture();const me=await connectAgent(f);
 await assert.rejects(f.command('selectPlaybook',{playbookId:'missing'}),e=>e.status===404);
 let d=await f.command('selectPlaybook',{playbookId:'keyword-research'});assert.equal(d.playbookDefault,'keyword-research');
 d=await f.command('comment',{comment:'use last 90 days'});
 d=await f.command('startTask');assert.equal(d.work.playbook.id,'keyword-research');
 const c=await claim(f);assert.deepEqual(c.run.input.notes,['use last 90 days']);
 await assert.rejects(f.command('selectPlaybook',{playbookId:'new-doc'}),e=>e.status===409);
 await assert.rejects(f.command('startTask'),e=>e.status===409);
 await assert.rejects(f.command('startFlow'),e=>e.status===400);
 await assert.rejects(f.command('startSimple',{scope:'x',kind:'content'}),e=>e.status===409);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'report'});
 d=await f.view();d=await f.command('approveStage',{stageKey:'accept',artifactId:output(d).id});
 await assert.rejects(f.command('comment',{comment:'late'}),e=>e.status===409);
});

// Review steps listed items to tick until 2026-11-15 (T-79 waited at Accept with "Cited data and facts are accurate"
// required): a task started before is accepted without ticking anything, and the review no longer records them.
test('a review whose stage snapshot still requires checklist items is accepted without them',async()=>{
 const f=fixture();await connectAgent(f);
 await f.command('startTask',{playbookId:'keyword-research'});
 const c=await claim(f);await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'report'});
 const stored=f.state.nrTasks[0].evidence.work;assert.equal(stored.flow.stages[stored.stageIndex].key,'accept');
 stored.flow.stages[stored.stageIndex].checklist=[{key:'facts',label:'引用的数据与事实准确',required:true}];
 let d=await f.view();assert.equal(d.work.flow.stages[1].checklist.length,1,'the old snapshot is left as stored');
 d=await f.command('approveStage',{stageKey:'accept',artifactId:output(d).id,next:'blog-post'});
 assert.equal(d.work.stage,'done');assert.ok(d.work.nextTaskId);
 const review=d.reviews.find(r=>r.kind==='stage'&&r.decision==='approve');assert.ok(review);assert.equal('checklist' in review,false);
 // An older client still sending what it ticked is accepted the same way.
 const g=fixture();await connectAgent(g);await g.command('startTask',{playbookId:'keyword-research'});
 const c2=await claim(g);await finish(g,{taskId:'1',runId:c2.run.id,ok:true,content:'report'});
 g.state.nrTasks[0].evidence.work.flow.stages[1].checklist=[{key:'facts',label:'引用的数据与事实准确',required:true}];
 d=await g.view();d=await g.command('approveStage',{stageKey:'accept',artifactId:output(d).id,checked:['facts']});
 assert.equal(d.work.stage,'done');assert.equal('checklist' in d.reviews.find(r=>r.decision==='approve'),false);
 // A review recorded before keeps the items ticked then, and still reads.
 g.state.nrSnapshots.push({id:9999,key:'nr-task-review:1:1:old',payload:{kind:'stage',stageKey:'accept',stageIndex:1,decision:'approve',checklist:['facts'],reviewerId:'1',at:'2026-11-01T00:00:00.000Z'}});
 assert.deepEqual((await g.view()).reviews.find(r=>r.at==='2026-11-01T00:00:00.000Z').checklist,['facts']);
});

test('playbooks: built-in ones are edited in place and restored; copies and new ones; next-step references; started tasks keep their snapshot',async()=>{
 const f=fixture();await connectAgent(f);
 let list=await f.s.playbooks.list('1');assert.equal(list.playbooks.length,19);
 // A built-in playbook is edited where it is, marked as edited, and goes back to the original on restore.
 let r=await f.s.playbooks.save('1',{playbookId:'new-doc',revision:0,name:'新建文档页',category:'create',steps:[{kind:'change',instruction:'English only'}]});
 assert.equal(r.playbook.edited,true);assert.equal(r.playbook.system,true);assert.equal(r.playbook.version,4);assert.equal(r.playbooks.length,19);assert.equal(r.playbooks.find(p=>p.id==='new-doc').steps[0].instruction,'English only');
 await assert.rejects(f.s.playbooks.remove('1',{playbookId:'new-doc',revision:1}),e=>e.status===409&&/恢复默认/.test(e.message));
 r=await f.s.playbooks.restore('1',{playbookId:'new-doc',revision:1});assert.equal(r.playbooks.find(p=>p.id==='new-doc').edited,undefined);assert.match(r.playbooks.find(p=>p.id==='new-doc').steps[0].instruction,/新建一个文档页面/);
 await assert.rejects(f.s.playbooks.restore('1',{playbookId:'custom-x',revision:2}),e=>e.status===409);
 const copied=await f.s.playbooks.copy('1',{playbookId:'content-outline',revision:2});const id=copied.playbook.id;
 assert.equal(copied.playbook.name,'内容选题与大纲（副本）');assert.deepEqual(copied.playbook.next,['blog-post','new-doc']);assert.equal(copied.playbook.system,undefined);assert.equal(copied.playbook.category,'create');
 await assert.rejects(f.s.playbooks.copy('1',{playbookId:'content-outline',revision:2}),e=>e.status===409);
 let d=await f.command('startTask',{playbookId:id});assert.deepEqual(d.work.flow.stages.map(s=>s.kind),['agent','review']);
 const builder=await f.s.playbooks.save('1',{revision:3,name:'只改英文',category:'optimize',steps:[{kind:'change',instruction:'English only'}]});
 const saved=await f.s.playbooks.save('1',{playbookId:id,revision:4,name:'选题',category:'create',steps:[{kind:'analyze',instruction:'outline'}],next:[builder.playbook.id]});
 assert.equal(saved.playbook.version,2);assert.deepEqual(saved.playbook.next,[builder.playbook.id]);
 d=await f.view();assert.deepEqual(d.work.playbook.next,['blog-post','new-doc'],'running task keeps the playbook it started with');
 const removed=await f.s.playbooks.remove('1',{playbookId:builder.playbook.id,revision:5});
 assert.deepEqual(removed.playbooks.find(p=>p.id===id).next,[],'removing a playbook clears next-step references');
 // Playbooks saved before steps existed are read as steps.
 f.state.nrSnapshots.find(r=>r.key==='nr-playbooks:1').payload.playbooks.push({id:'custom-old',name:'旧做法',kind:'build',instructions:'edit',planFirst:false,checklist:[],next:[],version:1});
 assert.deepEqual((await f.s.playbooks.get('1','custom-old')).steps.map(s=>s.kind),['change','review']);
});

// Review steps lost their items to tick on 2026-11-15: custom playbooks and edited built-ins saved with them read without
// them, a save from an older client that still sends them drops them, and any save cleans them out of storage.
test('playbooks saved with review checklists load and save without them',async()=>{
 const f=fixture();await connectAgent(f);
 const doc=()=>f.state.nrSnapshots.find(r=>r.key==='nr-playbooks:1');
 let r=await f.s.playbooks.save('1',{revision:0,name:'检查内容',category:'research',steps:[{kind:'analyze',instruction:'check'},{kind:'review',name:'审核',checklist:[{label:'数据准确'}]}]});
 const id=r.playbook.id;assert.equal('checklist' in r.playbook.steps[1],false);assert.equal('checklist' in doc().payload.playbooks[0].steps[1],false);
 const facts={key:'facts',label:'引用的数据与事实准确',required:true};
 doc().payload.playbooks[0].steps[1].checklist=[facts];
 doc().payload.playbooks.push({...structuredClone(SYSTEM_PLAYBOOKS.find(p=>p.id==='keyword-research')),steps:SYSTEM_PLAYBOOKS.find(p=>p.id==='keyword-research').steps.map(s=>s.kind==='review'?{...s,checklist:[facts]}:s),edited:true,version:4});
 const list=await f.s.playbooks.list('1');
 for(const p of [list.playbooks.find(p=>p.id===id),list.playbooks.find(p=>p.id==='keyword-research')])assert.ok(p.steps.every(s=>!('checklist' in s)),p.id);
 assert.equal((await f.s.playbooks.get('1','keyword-research')).edited,true);
 const d=await f.command('startTask',{playbookId:id});assert.ok(d.work.flow.stages.every(s=>!('checklist' in s)),'a task started from it has none either');
 r=await f.s.playbooks.save('1',{playbookId:id,revision:list.revision,name:'检查内容',category:'research',steps:[{kind:'analyze',instruction:'check'},{kind:'review',name:'审核',checklist:[facts]}]});
 assert.equal(r.playbook.version,2);
 for(const p of doc().payload.playbooks)assert.ok(p.steps.every(s=>!('checklist' in s)),'stored copies, the edited built-in too, lose them on any save');
});
test('AI drafts a playbook from one sentence; the draft is checked and not saved; an unusable answer says so',async()=>{
 const {draftPlaybook}=__playbook;const list={playbooks:SYSTEM_PLAYBOOKS};let asked;
 const answer='```json\n'+JSON.stringify({name:'同步更新日志',category:'create',description:'新版本发布后同步中英文更新日志',steps:[{kind:'analyze',name:'整理',instruction:'读 Release 说明，按新增、改进、修复整理'},{kind:'review',checklist:[{label:'版本号正确'}]},{kind:'change',instruction:'写入中英文更新日志页面'}]})+'\n```';
 const r=await draftPlaybook({request:'每个新版本发布后同步更新日志'},list,{name:'Synthetic'},async(system,user)=>{asked={system,user};return answer;});
 assert.equal(r.draft.name,'同步更新日志');assert.deepEqual(r.draft.steps.map(s=>s.kind),['analyze','review','change','review']);assert.equal(r.draft.steps[3].name,'审核');
 assert.ok(r.draft.steps.every(s=>!('checklist' in s)),'a checklist in the answer is dropped');assert.doesNotMatch(asked.system,/checklist/,'nor asked for');
 assert.match(asked.system,/Agent/);assert.ok(JSON.parse(asked.user).existing.includes('优化现有页面'));
 await assert.rejects(draftPlaybook({request:'x'},list,{},async()=>'抱歉'),e=>e.status===422);
 await assert.rejects(draftPlaybook({request:'x'},list,{},async()=>'{"name":"x","category":"nope","steps":[]}'),e=>e.status===422&&/手动填写/.test(e.message));
 await assert.rejects(draftPlaybook({request:''},list,{},async()=>answer),/完整内容/);
});


test('repository settings use revision checks and task assignment rejects disabled agents',async()=>{
 const f=fixture();await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'https://github.com/estheryo/website-test',baseBranch:'main',revision:1});
 await assert.rejects(f.s.agents.removeRepo('1',{revision:0}),e=>e.status===409);
 f.s.p.agents.agent.status='disabled';
 await assert.rejects(f.s.lock('1','1',tx=>f.s.agents.taskAgent('shared-agent','1',tx)),e=>e.status===409);
 assert.throws(()=>repoInput({repo:'o/r',baseBranch:'main',allowedPaths:['../x']}),/相对路径/);
 assert.equal(allowedPath({allowedPaths:['docs']},'docs/a.md'),true);
 assert.equal(allowedPath({allowedPaths:['docs']},'docs-other/a.md'),false);
});

test('build task with the local Agent: plan, approval, PR on the task branch only, change request on the same branch',async()=>{
 let invoked=0;const f=fixture({prepare:async()=>({llmService:'test',model:'echo'}),invoke:async()=>{invoked++;return {content:'x'};}});
 const me=await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'estheryo/website',baseBranch:'main',allowedPaths:['content'],revision:1});
 let d=await f.command('startTask',{playbookId:'tech-fix'});
 assert.equal(d.runs[0].status,'queued');assert.ok(d.runs[0].pluginRunId);assert.equal(d.agent.repo.repo,'estheryo/website');
 await f.s.tick();assert.equal(invoked,0,'the server never runs local Agent work itself');
 let c=await claim(f);assert.equal(c.run.mode,'plan');assert.equal(c.run.input.repo.repo,'estheryo/website');assert.equal(c.run.branch,'nocoreach/task-1');assert.ok(c.run.input.stage.instruction.includes('先不要做任何修改'));
 assert.deepEqual(await claim(f),{run:null});
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'Change content/articles/a/index.md intro'});
 d=await f.view();assert.equal((await f.stage()).key,'approve-plan');assert.equal(output(d).content,'Change content/articles/a/index.md intro');
 d=await f.command('approveStage',{stageKey:'approve-plan',artifactId:output(d).id});assert.equal(d.runs.filter(r=>r.status==='queued').length,1);
 c=await claim(f);assert.equal(c.run.mode,'build');assert.equal(c.run.input.previousStages[0].output,'Change content/articles/a/index.md intro');
 const pr=(url,extra={})=>({taskId:'1',runId:c.run.id,ok:true,content:'Opened PR',pr:{url,number:3,branch:'nocoreach/task-1',headSha:'abc1234',files:[{path:'content/articles/a/index.md',additions:12,deletions:2},{path:'src/pages/x.astro',additions:1,deletions:0}],checks:{ok:true,summary:'内容检查通过'},...extra}});
 await assert.rejects(finish(f,pr('https://github.com/nocobase/website/pull/3')),e=>e.status===400,'never accept a PR on the upstream repository');
 await assert.rejects(finish(f,pr('https://github.com/estheryo/website/pull/3',{branch:'main'})),e=>e.status===400);
 await assert.rejects(finish(f,pr('https://github.com/estheryo/website/pull/3',{number:4})),e=>e.status===400);
 await assert.rejects(finish(f,pr('https://github.com/estheryo/website/pull/3',{headSha:undefined})),e=>e.status===400);
 await finish(f,pr('https://github.com/estheryo/website/pull/3'));
 d=await f.view();assert.equal((await f.stage()).key,'review');assert.equal(output(d).pr.number,3);assert.deepEqual(output(d).pr.outOfScope,['src/pages/x.astro']);
 await assert.rejects(f.command('approveStage',{stageKey:'review',artifactId:output(d).id}),e=>e.status===409&&/超出允许范围/.test(e.message));
 d=await f.command('requestStageChanges',{stageKey:'review',artifactId:output(d).id,comment:'keep the original title'});
 c=await claim(f);assert.equal(c.run.branch,'nocoreach/task-1');assert.deepEqual(c.run.input.feedback,['keep the original title']);assert.equal(c.run.input.rejectedDraft,'Opened PR');
});

test('stopping, manual takeover and interrupted Agent runs',async()=>{
 const f=fixture();const me=await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'estheryo/website',baseBranch:'main',revision:1});
 let d=await f.command('startTask',{playbookId:'tech-fix'});const queued=d.runs[0];
 d=await f.command('recordManual',{stageKey:'plan',content:'I will do it myself'});assert.equal(d.runs.find(r=>r.id===queued.id).error,'replaced_by_manual');assert.equal((await f.stage()).key,'approve-plan');
 d=await f.command('approveStage',{stageKey:'approve-plan',artifactId:output(d).id});const build=d.runs.find(r=>r.status==='queued');
 const c=await claim(f);assert.equal(c.run.id,build.id);
 await assert.rejects(f.command('recordManual',{stageKey:'build',content:'x'}),e=>e.status===409);
 await f.command('cancelRun',{runId:build.id});await finish(f,{taskId:'1',runId:build.id,ok:false,error:'cancelled'});d=await f.view();assert.equal(d.runs.find(r=>r.id===build.id).error,'cancelled');assert.equal((await f.stage()).key,'build');
 d=await f.command('retryStage',{stageKey:'build'});const again=d.runs.find(r=>r.status==='queued');await claim(f);
 const row=f.state.nrSnapshots.find(r=>r.key.endsWith(again.id));f.s.p.agents.records.get(row.payload.pluginRunId).status='failed';
 await f.s.tick();d=await f.view();assert.equal(d.runs.find(r=>r.id===again.id).error,'agent_failed');assert.equal((await f.stage()).key,'build','an interrupted run is not retried by itself');
});

// 2026-10-22 user report: every deploy restarts NocoReach; the Agents sweep of the new instance failed the task's run as
// lost and the card blamed the Mac. Such a run is recorded as the restart's and started again once by the system.
const minutes=m=>new Date(Date.parse('2026-10-22T13:00:00Z')+m*60000).toISOString();
const lose=(f,run,failureReason,dispatched,failed)=>Object.assign(f.s.p.agents.records.get(run.pluginRunId),{status:'failed',failureReason,dispatchedAt:minutes(dispatched),finishedAt:minutes(failed)});
test('a run NocoReach\'s restart interrupted starts again once, as the system; other failures wait for you',async()=>{
 const f=fixture();await selectAgent(f);
 let d=await f.command('startTask',{playbookId:'change-research'});const first=d.runs[0];await claim(f);
 f.s.startedAt=minutes(10);lose(f,first,'leaseExpired',0,11);
 await f.s.tick();d=await f.view();
 assert.deepEqual(f.state.nrSnapshots.find(r=>r.key==='nr-app-starts').payload.starts,[minutes(10)],'the start is kept for later views and restarts');
 assert.deepEqual([d.runs.find(r=>r.id===first.id).status,d.runs.find(r=>r.id===first.id).restartedAt],['failed',minutes(10)]);
 const again=d.runs.find(r=>r.status==='queued');
 assert.deepEqual(again.autoRetry,{of:first.id,restartedAt:minutes(10)});assert.equal(again.actor,first.actor);assert.equal(again.stepId,'analyze');
 assert.deepEqual(d.work.history.filter(e=>e.action==='retryStage').map(e=>[e.actor,e.note,e.stageKey,e.runId]),[['system','serverRestart','analyze',again.id]]);
 assert.equal(d.work.latestRun.id,again.id);
 // At most once per step for each restart.
 await claim(f);lose(f,again,'runnerOffline',9,12);
 await f.s.tick();d=await f.view();
 assert.equal(d.runs.find(r=>r.id===again.id).restartedAt,minutes(10));assert.equal(d.runs.filter(r=>r.status==='queued').length,0);
 // The next deploy interrupts the step again: it starts once more.
 d=await f.command('retryStage',{stageKey:'analyze'});const third=d.runs.find(r=>r.status==='queued');await claim(f);
 f.s.startedAt=minutes(30);lose(f,third,'leaseExpired',20,31);
 await f.s.tick();d=await f.view();assert.equal(d.runs.find(r=>r.status==='queued')?.autoRetry?.restartedAt,minutes(30));
 // A computer that went away well after the start, or a tool that is not signed in, is not the restart's doing.
 const fourth=d.runs.find(r=>r.status==='queued');await claim(f);lose(f,fourth,'leaseExpired',20,45);
 await f.s.tick();d=await f.view();assert.equal(d.runs.find(r=>r.id===fourth.id).restartedAt,undefined);assert.equal(d.runs.filter(r=>r.status==='queued').length,0);
 d=await f.command('retryStage',{stageKey:'analyze'});const fifth=d.runs.find(r=>r.status==='queued');await claim(f);
 Object.assign(f.s.p.agents.records.get(fifth.pluginRunId),{status:'failed',failureReason:'toolAuth',dispatchedAt:minutes(20),finishedAt:minutes(31)});
 await f.s.tick();d=await f.view();assert.equal(d.runs.find(r=>r.id===fifth.id).restartedAt,undefined);assert.equal(d.runs.filter(r=>r.status==='queued').length,0);
 assert.equal(d.work.history.filter(e=>e.action==='retryStage'&&e.actor==='system').length,2);
});

test('a restart never starts again a run you stopped, nor publishing',async()=>{
 const f=fixture();await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'estheryo/website-test',baseBranch:'main',revision:1});
 let d=await f.command('startTask',{playbookId:'blog-post'});const build=d.runs[0];await claim(f);
 await f.command('cancelRun',{runId:build.id});f.s.startedAt=minutes(10);lose(f,build,'leaseExpired',0,11);
 await f.s.tick();d=await f.view();assert.equal(d.runs.filter(r=>r.status==='queued').length,0,'the run you asked to stop stays stopped');
 await f.command('retryStage',{stageKey:'build'});const c=await claim(f);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'Wrote it',pr:{url:'https://github.com/estheryo/website-test/pull/2',number:2,branch:'nocoreach/task-1',headSha:'abc1234',files:[],verifyText:'新文章',pages:['https://www.example.com/blog/new']}});
 d=await f.view();d=await f.command('approveStage',{stageKey:'review',artifactId:output(d).id});
 const merge=d.runs.find(r=>r.status==='queued');assert.equal(merge.mode,'merge');await claim(f);
 f.s.startedAt=minutes(30);lose(f,merge,'leaseExpired',20,31);
 await f.s.tick();d=await f.view();
 assert.equal(d.work.release.state,'merge_failed');assert.equal(d.runs.find(r=>r.id===merge.id).restartedAt,minutes(30),'the card can say why');
 assert.equal(d.runs.filter(r=>r.status==='queued').length,0,'publishing waits for you');
});

test('people and page: owner changes between runs, collaborators and linked pages come from real users and 网站内容',async()=>{
 const f=fixture();f.state.users.push({id:2,nickname:'Lin'},{id:3,nickname:'Mia'});
 // Lin has joined as 成员 in 设置 · 成员; Mia is a NocoBase user who has not joined, so she cannot own or join a task.
 f.state.users.find(user=>user.id===2).roles=[{name:'nr.member'}];
 f.state.nrSnapshots.push({id:9000,key:'site-content:1',payload:{pages:[{url:'https://example.com/docs/install',title:'安装指南',type:'docs'},{url:'https://example.com/blog/x',title:'X',type:'blog'}]}});
 assert.deepEqual((await f.s.members()).map(m=>m.name),['tester','Lin','Mia'],'without the members list: every user');
 f.s.p.members=new (__members.Members)(f.s.p);
 assert.deepEqual((await f.s.members()).map(m=>m.name),['tester','Lin'],'only people who joined can own a task');
 assert.deepEqual((await f.s.pages('1','安装')).map(p=>p.url),['https://example.com/docs/install']);assert.equal((await f.s.pages('1','')).length,2);
 await assert.rejects(f.command('linkPage',{url:'https://example.com/nope'}),e=>e.status===404);
 let d=await f.command('linkPage',{url:'https://example.com/docs/install'});assert.deepEqual(d.work.linkedPages,[{url:'https://example.com/docs/install',title:'安装指南'}]);
 await assert.rejects(f.command('setCollaborators',{userIds:['2','404']}),e=>e.status===404);
 await assert.rejects(f.command('setCollaborators',{userIds:['3']}),e=>e.status===409&&/还没有加入/.test(e.message));
 d=await f.command('setCollaborators',{userIds:['2','2']});assert.deepEqual(d.work.collaborators,[{id:'2',name:'Lin'}]);
 const me=await connectAgent(f);
 d=await f.command('startTask',{playbookId:'change-research'});const run=d.runs.find(r=>r.status==='queued');assert.ok(run,'Agent run queued');
 assert.equal(JSON.parse(f.state.nrSnapshots.find(r=>r.key.endsWith(run.id)).payload.input).content.url,'https://example.com/docs/install','the run reads the linked page');
 await assert.rejects(f.command('setOwner',{userId:'2'}),e=>e.status===409);
 const c=await claim(f);await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'report'});d=await f.view();assert.ok(!d.runs.some(r=>r.status==='queued'||r.status==='running'));
 d=await f.command('setOwner',{userId:'2'});assert.equal(d.work.humanOwnerName,'Lin');
 d=await f.command('linkPage',{url:''});assert.deepEqual(d.work.linkedPages,[]);
});

test('pages are found by their link, and a link on the site Website content has not read can be the task\'s page (Use this link)',async()=>{
 const f=fixture(),install='https://www.example.com/docs/install/',blog='https://www.example.com/blog/x';
 f.s.p.project=async()=>({name:'Synthetic',domains:['example.com']});
 f.state.nrSnapshots.push({id:9003,key:'site-content:1',payload:{sites:[{origin:'https://www.example.com'}],pages:[{url:install,title:'Install guide',type:'docs',canonical:install},{url:blog,title:'X',type:'blog',canonical:blog}],outsidePages:[{url:'https://www.example.com/en/blog/x',canonical:blog}]}});
 const found=async q=>(await f.s.pages('1',q)).map(p=>p.link?`link:${p.url}`:p.url);
 for(const q of ['https://example.com/docs/install','http://www.example.com/docs/install?utm_source=x','example.com/docs/install/','/docs/install'])assert.deepEqual(await found(q),[install],q);
 assert.deepEqual(await found('https://www.example.com/en/blog/x'),[blog],'without the language prefix the site drops');
 assert.deepEqual(await found('install guide'),[install],'titles are searched as before');
 assert.deepEqual(await found('https://www.example.com/en/blog/new-post?utm_source=x'),['link:https://www.example.com/en/blog/new-post'],'a link on the site no page has');
 assert.deepEqual(await found('/new-post'),['link:https://www.example.com/new-post'],'a path, on the site Website content reads');
 assert.deepEqual(await found('https://other.example/blog/new-post'),[],'never another site');
 let d=await f.command('linkPage',{url:'https://example.com/docs/install'});assert.deepEqual(d.work.linkedPages,[{url:install,title:'Install guide'}],'another address of a page links the page');
 d=await f.command('linkPage',{url:'https://www.example.com/en/blog/new-post'});assert.deepEqual(d.work.linkedPages.at(-1),{url:'https://www.example.com/en/blog/new-post',title:''});
 d=await f.command('linkPage',{url:'https://docs.example.com/guide?x=1#y'});assert.deepEqual(d.work.linkedPages.at(-1),{url:'https://docs.example.com/guide',title:''},'a host below the site\'s, without the query');
 await assert.rejects(f.command('linkPage',{url:'https://other.example/blog/new-post'}),e=>e.status===404);
 assert.deepEqual((await f.view()).work.linkedPages.map(p=>p.url),[install,'https://www.example.com/en/blog/new-post','https://docs.example.com/guide']);
});

test('the start records the pages it was started with: relinking the task\'s page afterwards leaves them',async()=>{
 const f=fixture(),install='https://example.com/docs/install',blog='https://example.com/blog/x';
 f.state.nrSnapshots.push({id:9002,key:'site-content:1',payload:{pages:[{url:install,title:'Install',type:'docs'},{url:blog,title:'X',type:'blog'}]}});
 await f.command('linkPage',{url:install});
 let d=await f.command('startTask',{playbookId:'optimize-page'});const started=d.work.startedPages;
 assert.equal(started[0],install);assert.ok(!started.includes(blog));
 d=await f.command('linkPage',{url:blog});assert.deepEqual(d.work.linkedPages,[{url:install,title:'Install'},{url:blog,title:'X'}]);
 assert.deepEqual(d.work.startedPages,started,'the related page changes, the pages it was started with stay');
 assert.deepEqual((await f.s.pagePlaces('1','1',false)).pages.map(p=>p.url),started,'its record on the task page reads them');
});

test('related pages: several are linked one at a time, each once, up to MAX_TASK_PAGES, and the Agent reads them all',async()=>{
 const f=fixture(),urls=Array.from({length:MAX_TASK_PAGES+1},(_,i)=>`https://example.com/docs/p${i}`);
 f.state.nrSnapshots.push({id:9004,key:'site-content:1',payload:{pages:urls.map((url,i)=>({url,title:`Page ${i}`,type:'docs'}))}});
 let d;for(const url of urls.slice(0,3))d=await f.command('linkPage',{url});
 assert.deepEqual(d.work.linkedPages.map(p=>p.title),['Page 0','Page 1','Page 2'],'in the order they were linked');
 await assert.rejects(f.command('linkPage',{url:'https://www.example.com/docs/p1/'}),e=>e.status===409,'a page is linked once, whatever address of it');
 d=await f.command('linkPage',{url:'https://www.example.com/docs/p1/',unlink:true});
 assert.deepEqual(d.work.linkedPages.map(p=>p.url),[urls[0],urls[2]],'Remove takes that page off, by any address of it');
 assert.deepEqual([d.work.history.at(-1).note,d.work.history.at(-1).unlinked],['Page 1',true],'Activity names the page removed');
 await assert.rejects(f.command('linkPage',{url:urls[1],unlink:true}),e=>e.status===409,'a page not linked cannot be removed');
 d=await f.command('linkPage',{url:urls[1]});
 assert.deepEqual(f.s.effectPages(d.work),[urls[0],urls[2],urls[1]],'the results compare every related page');
 await connectAgent(f);
 d=await f.command('startTask',{playbookId:'change-research'});const run=d.runs.find(r=>r.status==='queued');
 const input=JSON.parse(f.state.nrSnapshots.find(r=>r.key.endsWith(run.id)).payload.input);
 assert.deepEqual(input.pages,[urls[0],urls[2],urls[1]],'the run names every page the task was started with');
 assert.equal(input.content.url,urls[0],'and reads the first as before');
 const g=fixture();g.state.nrSnapshots.push({id:9005,key:'site-content:1',payload:{pages:urls.map((url,i)=>({url,title:`Page ${i}`,type:'docs'}))}});
 for(const url of urls.slice(0,MAX_TASK_PAGES))d=await g.command('linkPage',{url});
 assert.equal(d.work.linkedPages.length,MAX_TASK_PAGES);
 const released={...d.work,release:{pages:['https://example.com/index',urls[0]]},receipt:{url:'https://example.com/published'}};
 assert.deepEqual(g.s.effectPages(released),urls.slice(0,MAX_TASK_PAGES),'with every place taken by related pages, none is left out for a released page');
 assert.deepEqual(__effectModel.effectPages(released),urls.slice(0,MAX_TASK_PAGES),'the task page compares the same pages');
 assert.deepEqual(g.s.effectPages({...released,linkedPages:released.linkedPages.slice(0,2)}),[urls[0],urls[1],'https://example.com/index','https://example.com/published'],'released pages fill the places left');
 await assert.rejects(g.command('linkPage',{url:urls[MAX_TASK_PAGES]}),e=>e.status===409&&e.message===systemMessageText('taskExecution.relatedPagesFull'),'no more than MAX_TASK_PAGES');
});

test('the pages a hand-off links are read before the task exists: each once, a link on the site as it is, and none off the site',async()=>{
 const f=fixture(),install='https://www.example.com/docs/install/';
 f.s.p.project=async()=>({name:'Synthetic',domains:['example.com']});
 f.state.nrSnapshots.push({id:9007,key:'site-content:1',payload:{sites:[{origin:'https://www.example.com'}],pages:[{url:install,title:'Install guide',type:'docs',canonical:install}]}});
 assert.deepEqual(await f.s.linkablePages('1',['https://example.com/docs/install',install,'https://www.example.com/new-post?x=1']),[{url:install,title:'Install guide'},{url:'https://www.example.com/new-post',title:''}]);
 await assert.rejects(f.s.linkablePages('1',[install,'https://other.example/x']),e=>e.status===404&&e.message===systemMessageText('taskExecution.handOffPageNotLinkable'));
 await assert.rejects(f.s.linkablePages('1',Array.from({length:MAX_TASK_PAGES+1},(_,i)=>`${install}${i}`)),e=>e.status===400);
});

test('a task saved with one related page reads it as a list, and is saved as one',async()=>{
 const f=fixture(),install='https://example.com/docs/install',blog='https://example.com/blog/x';
 f.state.nrSnapshots.push({id:9006,key:'site-content:1',payload:{pages:[{url:install,title:'Install',type:'docs'},{url:blog,title:'X',type:'blog'}]}});
 f.state.nrTasks[0].evidence.work={...__model.projectWork(f.state.nrTasks[0]),page:{url:install,title:'Install'}};
 let d=await f.view();assert.deepEqual(d.work.linkedPages,[{url:install,title:'Install'}]);assert.equal(d.work.page,undefined);
 assert.deepEqual(f.s.effectPages(__model.projectWork(f.state.nrTasks[0])),[install]);
 d=await f.command('linkPage',{url:blog});
 const stored=f.state.nrTasks[0].evidence.work;
 assert.deepEqual(stored.linkedPages.map(p=>p.url),[install,blog]);assert.equal('page' in stored,false,'the single page is not kept beside the list');
});

test('roles: on a task with an owner, other members can only leave a message; the owner and 管理员 do the steps',async()=>{
 const f=fixture();f.state.users.push({id:2,nickname:'Lin'},{id:3,nickname:'Mia'});
 for(const user of f.state.users.filter(user=>[2,3].includes(user.id)))user.roles=[{name:'nr.member'}];
 let d=await f.command('setOwner',{userId:'2'});assert.equal(d.work.humanOwnerId,'2');
 const as=async(actor,command,body={})=>f.s.update('1',{taskId:'1',revision:(await f.view()).work.revision,requestId:randomUUID(),command,...body},actor,actor==='2'?'Lin':'Mia');
 await assert.rejects(as('3','startTask',{playbookId:'change-research'}),e=>e.status===403&&/由 Lin 把关/.test(e.message));
 await assert.rejects(as('3','setOwner',{userId:'3'}),e=>e.status===403);
 await assert.rejects(as('3','cancelTask'),e=>e.status===403);
 d=await as('3','comment',{comment:'看一下第二段'});assert.ok(d.work.history.some(h=>h.action==='comment'&&h.actor==='3'));
 d=await as('2','selectPlaybook',{playbookId:'change-research'});assert.equal(d.work.playbookId,'change-research');
 // 管理员 (user 1) can still act on Lin's task; someone with no role left cannot.
 d=await f.command('setOwner',{userId:'3'});assert.equal(d.work.humanOwnerName,'Mia');
 f.state.users.find(user=>user.id===3).roles=[];
 await assert.rejects(f.s.requireMember('3'),e=>e.status===403);await f.s.requireMember('2');
});

test('notifications: the owner hears of a step waiting for them, becoming owner and others\' messages — not of their own doings',async()=>{
 const f=fixture();f.state.users.push({id:2,nickname:'Lin',roles:[{name:'nr.member'}]},{id:3,nickname:'Mia',roles:[{name:'nr.member'}]});
 const told=[];f.s.p.notifications={taskEvents:async(task,w,events)=>{told.push(...events.map(e=>[e.kind,w.humanOwnerId,e.by||'',e.step||e.comment||'']));}};
 const as=async(actor,command,body={})=>f.s.update('1',{taskId:'1',revision:(await f.view()).work.revision,requestId:randomUUID(),command,...body},actor,'x');
 await f.command('setOwner',{userId:'2'});
 await as('3','comment',{comment:'看一下第二段'});await as('2','comment',{comment:'好的'});
 assert.deepEqual(told,[['owner','2','1',''],['comment','2','3','看一下第二段']]);
 told.length=0;await as('2','takeOwnership');assert.deepEqual(told,[],'nothing about what the owner did');
});
test('notifications: when the Agent finishes and the task waits for its owner, the owner hears which step',async()=>{
 const f=fixture();const told=[];f.s.p.notifications={taskEvents:async(task,w,events)=>{told.push(...events.map(e=>[e.kind,e.step||'']));}};
 const me=await connectAgent(f);await f.command('startTask',{playbookId:'change-research'});assert.deepEqual(told,[]);
 const c=await claim(f);await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'report'});
 const d=await f.view();assert.equal(d.work.flow.stages[d.work.stageIndex].kind,'review');assert.deepEqual(told,[['waiting',d.work.flow.stages[d.work.stageIndex].name]]);
});

test('notifications: once the task no longer waits for review its Waiting for you messages are closed, and only then',async()=>{
 const f=fixture();const told=[],closed=[];f.s.p.notifications={taskEvents:async(task,w,events)=>{told.push(...events.map(e=>e.kind));},close:async(taskId,action)=>{closed.push([String(taskId),action]);}};
 await connectAgent(f);await f.command('startTask',{playbookId:'change-research'});
 const c=await claim(f);await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'report'});
 assert.deepEqual(told,['waiting']);assert.deepEqual(closed,[],'waiting for review: nothing to close');
 await f.command('comment',{comment:'still reading'});assert.deepEqual(closed,[],'a comment leaves it waiting');
 await f.command('cancelTask');assert.deepEqual(closed,[['1','read']]);
});
test('a failed Agent run waits for its owner as Needs you, without a message; Try again puts it back in progress',async()=>{
 const f=fixture();f.state.users.push({id:2,nickname:'Lin',roles:[{name:'nr.member'}]});
 const told=[];f.s.p.notifications={taskEvents:async(task,w,events)=>{told.push(...events.map(e=>e.kind));}};
 await selectAgent(f);await f.command('setOwner',{userId:'2'});await f.command('startTask',{playbookId:'change-research'});told.length=0;
 const stored=()=>f.state.nrTasks[0];
 let {run}=await claim(f);await f.s.finish(await f.s.snapshot(f.s.key('run','1','1',run.id)),undefined,'agent_failed');
 // The raw record the task list and the Tasks badge read keeps the failed run, and the status text says Needs you.
 assert.equal(stored().evidence.work.latestRun.status,'failed');assert.equal(__model.boardState(stored().evidence.work),'review');
 assert.equal(stored().status,systemMessageText('common.needsConfirmation'));
 assert.deepEqual(told,[],'the waiting message names a step to do; a failed run sends none yet');
 // Moved to In progress by hand, then tried again and failed again: the failure is back in Needs you.
 await f.command('moveWork',{state:'doing'});assert.equal(__model.boardState(stored().evidence.work),'doing');
 await f.command('retryStage',{stageKey:(await f.stage()).key});assert.equal(__model.boardState(stored().evidence.work),'doing');
 ({run}=await claim(f));assert.equal(__model.boardState(stored().evidence.work),'doing');
 await f.s.finish(await f.s.snapshot(f.s.key('run','1','1',run.id)),undefined,'agent_failed');
 assert.equal(stored().evidence.work.boardState,undefined);assert.equal(__model.boardState(stored().evidence.work),'review');
 await f.command('retryStage',{stageKey:(await f.stage()).key});assert.equal(__model.boardState(stored().evidence.work),'doing');
 assert.equal(stored().status,systemMessageText('common.inProgress'));
});

test('a new task belongs to whoever created it; older tasks keep no owner',async()=>{
 const f=fixture(undefined,{reason:'original',createdBy:{id:'2',name:'Lin'}});
 assert.equal((await f.view()).work.humanOwnerName,'Lin');
 const g=fixture();assert.equal((await g.view()).work.humanOwnerId,undefined);
});

test('publish: the Agent merges the reviewed commit, the system checks the live page, then observation starts',async()=>{
 const f=fixture();const me=await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'https://github.com/estheryo/website-test',baseBranch:'main',revision:1});
 f.state.nrSnapshots.push({id:9100,key:'site-content:1',payload:{sites:[{origin:'https://www.example.com'}],pages:[{url:'https://www.example.com/cn/commercial',title:'商业服务',type:'page'}]}});
 let d=await f.command('startTask',{playbookId:'optimize-page'});assert.equal((await f.stage()).key,'build');
 let c=await claim(f);assert.equal(c.run.mode,'build');
 const change={path:'src/pages/cn/commercial.astro',before:'<h2>方案对比</h2>',after:'<h2>方案对比</h2>\n<a>立即体验 Demo</a>'};
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'Added the entry',pr:{url:'https://github.com/estheryo/website-test/pull/1',number:1,branch:'nocoreach/task-1',headSha:'abc1234',files:[{path:change.path,additions:1,deletions:0}],release:'在商业服务页新增体验入口',verifyText:'立即体验 Demo',pages:['/cn/commercial','javascript:alert(1)'],changes:[change,{path:'',before:'x',after:'y'}]}});
 d=await f.view();const out=output(d);assert.equal((await f.stage()).name,'审核');assert.equal(out.pr.release,'在商业服务页新增体验入口');assert.deepEqual(out.pr.changes,[change]);
 // preview links reported by the Agent program for PRs waiting for review
 d=await f.command('approveStage',{stageKey:'review',artifactId:out.id});
 assert.equal((await f.stage()).kind,'release');assert.equal(d.work.release.state,'merging');assert.deepEqual(d.work.release.pages,['https://www.example.com/cn/commercial']);assert.equal(d.work.release.note,'在商业服务页新增体验入口');
 c=await claim(f);assert.equal(c.run.mode,'merge');assert.deepEqual(c.run.input.pr,{number:1,url:'https://github.com/estheryo/website-test/pull/1',headSha:'abc1234'});
 await finish(f,{taskId:'1',runId:c.run.id,ok:false,error:'head_changed',message:'PR 在你看过之后又有新的提交'});
 d=await f.view();assert.equal(d.work.release.state,'merge_failed');assert.match(d.work.release.error,/新的提交/);
 d=await f.command('retryMerge',{stageKey:'release'});c=await claim(f);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,merged:{sha:'def5678'}});
 d=await f.view();assert.equal(d.work.release.state,'verifying');assert.equal(d.work.release.mergeSha,'def5678');
 const pages=[];let html='<html><body><h2>方案对比</h2></body></html>';const read=async url=>{pages.push(url);return {text:html};};
 await f.s.verifyReleases(read);d=await f.view();assert.equal(d.work.release.state,'verifying');assert.equal(d.work.release.checks,1);assert.ok(Date.parse(d.work.release.nextCheckAt)>Date.now(),'next look in half an hour');
 await f.s.verifyReleases(read);assert.equal(pages.length,1,'not due yet');
 const task=f.state.nrTasks[0];task.evidence.work.release.nextCheckAt=new Date(Date.now()-1).toISOString();html='<a class="x">立即体验&nbsp;Demo</a>';
 await f.s.verifyReleases(read);d=await f.view();assert.equal(d.work.release.state,'live');assert.equal(d.work.stage,'done');assert.ok(d.work.observeFrom);assert.equal(d.work.receipt.url,'https://www.example.com/cn/commercial');

 // 撤回: the Agent opens GitHub's revert of the merged PR; a PR on another repository is refused; a failure can be retried
 d=await f.command('revertRelease');assert.equal(d.work.revert.state,'opening');assert.equal(d.work.revert.of,1);
 await assert.rejects(f.command('revertRelease'),e=>e.status===409,'one revert at a time');
 c=await claim(f);assert.equal(c.run.mode,'revert');assert.deepEqual(c.run.input.pr,{number:1,url:'https://github.com/estheryo/website-test/pull/1'});assert.equal(c.run.input.repo.repo,'estheryo/website-test');
 await finish(f,{taskId:'1',runId:c.run.id,ok:false,error:'revert_failed',message:'GitHub 没有开出回退 PR'});d=await f.view();assert.equal(d.work.revert.state,'failed');assert.match(d.work.revert.error,/没有开出/);
 d=await f.command('revertRelease');c=await claim(f);
 await assert.rejects(finish(f,{taskId:'1',runId:c.run.id,ok:true,pr:{url:'https://github.com/nocobase/website/pull/9',number:9}}),e=>e.status===400);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,pr:{url:'https://github.com/estheryo/website-test/pull/2',number:2}});
 d=await f.view();assert.deepEqual([d.work.revert.state,d.work.revert.number,d.work.revert.url],['opened',2,'https://github.com/estheryo/website-test/pull/2']);assert.equal(d.work.stage,'done','the task stays done; observation continues');
 assert.ok(d.work.history.some(e=>e.action==='revertOpened'));
});

test('publish: not seen within a day asks you; you can wait longer, confirm it is live, or say you merged it yourself',async()=>{
 const f=fixture();const me=await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'estheryo/website-test',baseBranch:'main',revision:1});
 let d=await f.command('startTask',{playbookId:'blog-post'});let c=await claim(f);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'Wrote it',pr:{url:'https://github.com/estheryo/website-test/pull/2',number:2,branch:'nocoreach/task-1',headSha:'abc1234',files:[],verifyText:'新文章',pages:['https://www.example.com/blog/new']}});
 d=await f.view();d=await f.command('approveStage',{stageKey:'review',artifactId:output(d).id});
 c=await claim(f);await finish(f,{taskId:'1',runId:c.run.id,ok:false,error:'merge_failed',message:'GitHub 没有完成合并：checks pending'});
 d=await f.command('markMerged',{stageKey:'release'});assert.equal(d.work.release.state,'verifying');assert.equal(d.task.status,'进行中');
 const w=f.state.nrTasks[0].evidence.work.release;w.deadline=new Date(Date.now()-1).toISOString();w.nextCheckAt=w.deadline;
 await f.s.verifyReleases(async()=>({text:'old page'}));d=await f.view();assert.equal(d.work.release.state,'not_seen');assert.equal(d.task.status,'待确认','it waits for you on the board');
 d=await f.command('waitLonger',{stageKey:'release'});assert.equal(d.work.release.state,'verifying');assert.ok(Date.parse(d.work.release.deadline)>Date.now()+23*3600000);
 d=await f.command('confirmLive',{stageKey:'release'});assert.equal(d.work.stage,'done');
});

test('effect observation: day 7 and day 28 compare the page with the days before it went live',()=>{
 const {compare,windows,pageKey,summary}=__effect;
 assert.deepEqual(windows('2026-09-10',7),{baseline:{start:'2026-09-03',end:'2026-09-09'},after:{start:'2026-09-11',end:'2026-09-17'}});
 assert.equal(pageKey('https://www.example.com/docs/install/?a=1#x'),pageKey('http://example.com/docs/install'));
 const days=(start,n)=>Array.from({length:n},(_,i)=>new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10));
 const parts=(clicks,views,dates=days('2026-09-03',15),impressions=[100,100])=>dates.flatMap(d=>[{source:'gsc',grain:'query_page',date:d,payload:[{keyword:'install',page:'https://www.example.com/docs/install',clicks:d<'2026-09-10'?clicks[0]:clicks[1],impressions:d<'2026-09-10'?impressions[0]:impressions[1],position:d<'2026-09-10'?9:7},{keyword:'x',page:'https://www.example.com/other',clicks:99,impressions:999,position:1}]},{source:'ga4',grain:'page',date:d,payload:[{page:'/docs/install',views:d<'2026-09-10'?views[0]:views[1],conversions:1}]}]);
 const page=['https://www.example.com/docs/install'];
 let r=compare(7,'2026-09-10',page,parts([10,15],[50,50]),'t');
 assert.equal(r.primary,'clicks');assert.deepEqual(r.gsc.clicks,[70,105]);assert.deepEqual(r.gsc.position,[9,7]);assert.deepEqual(r.ga4.views,[350,350]);assert.equal(r.conclusion,'up');assert.equal(r.change,0.5);
 assert.equal(summary(r),'第 7 天：上升 · 搜索点击 70 → 105 · ↑ 50%','worded as the task page writes it');
 assert.equal(summary(compare(7,'2026-09-10',page,parts([0,10],[50,50]),'t')),'第 7 天：上升 · 搜索点击 0 → 70 · ↑ 70','from nothing before: the count it rose to');
 assert.equal(compare(7,'2026-09-10',page,parts([10,11],[50,50]),'t').conclusion,'flat','10% is no clear change');
 // The first metric with enough data decides (2026-11-02): search clicks (40 in both windows together), then search
 // impressions (200), then views (40); under 15% or under the metric's floor (10, 50, 10) is no clear change.
 const all=days('2026-09-03',15);
 r=compare(7,'2026-09-10',page,parts([1,2],[50,70],all,[100,70]),'t');assert.equal(r.primary,'impressions','few clicks: impressions decide');assert.deepEqual(r.gsc.impressions,[700,490]);assert.equal(r.conclusion,'down');assert.equal(r.change,-0.3);assert.equal(r.rule,2);
 assert.equal(summary(r),'第 7 天：下降 · 搜索曝光 700 → 490 · ↓ 30%');
 assert.equal(compare(7,'2026-09-10',page,parts([1,2],[50,70],all,[100,106]),'t').conclusion,'flat','6% more impressions is no clear change');
 assert.equal(compare(7,'2026-09-10',page,parts([1,2],[50,50],all,[30,38]),'t').conclusion,'up','210 → 266 impressions: 27% and 56 more');
 assert.equal(compare(7,'2026-09-10',page,parts([1,2],[50,50],all,[30,36]),'t').conclusion,'flat','210 → 252 impressions: 20% but under 50 more');
 r=compare(7,'2026-09-10',page,parts([1,2],[50,70],all,[10,15]),'t');assert.equal(r.primary,'views','few clicks and impressions: views decide');assert.equal(r.conclusion,'up');
 r=compare(7,'2026-09-10',page,parts([1,2],[2,3],all,[10,15]),'t');assert.equal(r.conclusion,'insufficient','too little of all three');assert.equal(r.primary,null);
 assert.deepEqual(r.notes,['上线前后 7 天搜索点击 21、搜索曝光 175、浏览量 35，太少判断不了'],'the note gives the totals there were, as Results writes them');
 r=compare(7,'2026-09-10',page,parts([10,15],[50,50],days('2026-09-03',9)),'t');assert.equal(r.conclusion,'insufficient');assert.ok(r.notes.some(n=>/缺/.test(n)),'missing days are named');
 r=compare(7,'2026-09-10',['https://www.example.com/no-data'],parts([10,15],[50,50]),'t');assert.equal(r.conclusion,'insufficient');
});

test('effect observation runs for finished tasks once the data covers the day, and names other changes to the page',async()=>{
 const f=fixture();f.state.nrSyncPartitions=[];
 f.state.nrSnapshots.push({id:9300,key:'site-content:1',payload:{pages:[{url:'https://www.example.com/docs/install',title:'安装',type:'docs'}]}});
 f.s.p.link=async()=>({get:k=>({gscSiteUrl:'sc-domain:example.com',ga4PropertyId:'p1'})[k]});
 let d=await f.command('linkPage',{url:'https://www.example.com/docs/install'});
 d=await f.command('startTask',{playbookId:'optimize-page'});d=await f.command('recordManual',{stageKey:'build',content:'Rewrote the intro'});
 d=await f.command('approveStage',{stageKey:'review',artifactId:output(d).id});d=await f.command('confirmLive',{stageKey:'release'});assert.equal(d.work.stage,'done');
 f.state.nrTasks[0].evidence.work.observeFrom='2026-09-10T08:00:00Z';
 f.state.nrTasks.push({id:2,projectId:'1',title:'Another change',brief:'',status:'已完成',evidence:{work:{...structuredClone(f.state.nrTasks[0].evidence.work),observeFrom:'2026-09-14T08:00:00Z',observation:{results:[{day:7},{day:28}]}}}});
 let id=1;const add=(source,grain,resource,date,payload)=>f.state.nrSyncPartitions.push({id:id++,projectId:'1',source,grain,resource,date,payload});
 for(let i=0;i<14;i++){const date=new Date(Date.parse('2026-09-03')+i*86400000).toISOString().slice(0,10),before=date<'2026-09-10';
  add('gsc','query_page','sc-domain:example.com',date,[{keyword:'install',page:'https://www.example.com/docs/install',clicks:before?10:16,impressions:100,position:8}]);
  add('ga4','page','p1',date,[{page:'/docs/install',views:40,conversions:0}]);add('ga4','page','other-property',date,[{page:'/docs/install',views:9999,conversions:0}]);}
 await f.s.observeEffects();d=await f.view();assert.equal(d.work.observation,undefined,'day 7 needs data through 9/17; GSC ends 9/16');
 add('gsc','query_page','sc-domain:example.com','2026-09-17',[{keyword:'install',page:'https://www.example.com/docs/install',clicks:16,impressions:100,position:8}]);add('ga4','page','p1','2026-09-17',[{page:'/docs/install',views:40,conversions:0}]);
 await f.s.observeEffects();d=await f.view();
 assert.equal(d.work.observation.results.length,1);const r=d.work.observation.results[0];
 assert.equal(r.day,7);assert.deepEqual(r.gsc.clicks,[70,112]);assert.deepEqual(r.ga4.views,[280,280],'only the connected property counts');assert.equal(r.conclusion,'up');
 assert.ok(r.notes.some(n=>n.includes('Another change')),'another change to the same page in the window is named');
 await f.s.observeEffects();d=await f.view();assert.equal(d.work.observation.results.length,1,'computed once');
});

test('results judged by the earlier rule are judged again once, from their stored numbers, with no line in Activity',async()=>{
 const f=fixture();f.state.nrSyncPartitions=[];
 f.s.p.link=async()=>({get:k=>({gscSiteUrl:'sc-domain:example.com',ga4PropertyId:'p1'})[k]});
 // T-33 and T-34 on Studio (day 7, 2026-11-01): too few views, so “not enough data” under clicks-or-else-views, while
 // their search impressions fell and rose.
 const stored=(views,impressions,notes)=>({day:7,baseline:{start:'2026-10-15',end:'2026-10-21'},after:{start:'2026-10-23',end:'2026-10-29'},pages:['https://www.example.com/a'],gsc:{clicks:[2,1],impressions,ctr:[0,0],position:[22.9,23.7]},ga4:{views,conversions:[0,0]},primary:'views',change:null,conclusion:'insufficient',notes,computedAt:'2026-11-01T09:09:59.451Z',coverage:{gsc:{baselineDays:7,afterDays:7},ga4:{baselineDays:7,afterDays:7}}});
 const other='Another change also went live on this page on 2026-10-25';
 f.state.nrTasks[0].evidence.work={...__model.projectWork(f.state.nrTasks[0]),stage:'done',observeFrom:'2026-10-22T10:03:36.435Z',observation:{results:[stored([4,7],[6071,4318],['浏览太少（共 11 次），不做判断',other])]}};
 f.state.nrTasks.push({id:2,projectId:'1',title:'T-34',brief:'',status:'已完成',evidence:{work:{...__model.projectWork({}),stage:'done',observeFrom:'2026-10-22T10:03:36.435Z',observation:{results:[stored([22,17],[170,524],['浏览太少（共 39 次），不做判断'])]}}}});
 await f.s.observeEffects();
 const t33=f.state.nrTasks[0].evidence.work,t34=f.state.nrTasks[1].evidence.work,[r33]=t33.observation.results,[r34]=t34.observation.results;
 assert.equal(r33.primary,'impressions');assert.equal(r33.conclusion,'down');assert.equal(r33.change,-0.289);assert.equal(r33.rule,2);
 assert.equal(r34.primary,'impressions');assert.equal(r34.conclusion,'up');assert.equal(r34.change,2.082);
 // The same checkpoint: windows, numbers and time; the old rule's note gives way, any other note stays.
 assert.equal(r33.computedAt,'2026-11-01T09:09:59.451Z');assert.deepEqual(r33.after,{start:'2026-10-23',end:'2026-10-29'});assert.deepEqual(r33.ga4.views,[4,7]);
 assert.deepEqual(r33.notes,[other]);assert.deepEqual(r34.notes,[]);
 assert.equal(t33.history.length,0,'Activity gets no new line');
 const revision=t33.revision;
 await f.s.observeEffects();assert.equal(f.state.nrTasks[0].evidence.work.revision,revision,'once');
});

test('the task page reads each page\'s numbers: the latest 28 days before going live, the 28 days before it after',async()=>{
 const f=fixture({prepare:async()=>({llmService:'test',model:'echo'}),invoke:async()=>({content:'AI draft'})},{insight:{target:'https://www.example.com/docs/start/'}});f.state.nrSyncPartitions=[];
 f.state.nrSnapshots.push({id:9301,key:'site-content:1',payload:{pages:[{url:'https://www.example.com/docs/install',title:'安装',type:'docs'}]}});
 f.s.p.link=async()=>({get:k=>({gscSiteUrl:'sc-domain:example.com',ga4PropertyId:'p1'})[k]});
 await f.command('linkPage',{url:'https://www.example.com/docs/install'});
 let id=1;const add=(source,grain,resource,date,payload)=>f.state.nrSyncPartitions.push({id:id++,projectId:'1',source,grain,resource,date,payload});
 for(let i=0;i<40;i++){const date=new Date(Date.parse('2026-08-10')+i*86400000).toISOString().slice(0,10);
  add('gsc','query_page','sc-domain:example.com',date,[{keyword:'install',page:'https://www.example.com/docs/install',clicks:2,impressions:10,position:8},{keyword:'start',page:'https://example.com/docs/start',clicks:1,impressions:10,position:20}]);
  add('ga4','page','p1',date,[{page:'/docs/install',views:5,conversions:0}]);}
 // Data ends 9/18: the latest 28 days are 8/22-9/18; the opportunity's page counts once whatever its slash or host.
 let n=await f.s.numbers('1','1');
 assert.deepEqual(n.range,{start:'2026-08-22',end:'2026-09-18'});assert.equal(n.live,false);
 assert.deepEqual(n.pages,[{page:'https://www.example.com/docs/install',clicks:56,position:8,views:140},{page:'https://www.example.com/docs/start/',clicks:28,position:20,views:0}]);
 f.state.nrTasks[0].evidence.work.observeFrom='2026-09-01T08:00:00Z';
 n=await f.s.numbers('1','1');assert.equal(n.live,true);assert.deepEqual(n.range,{start:'2026-08-04',end:'2026-08-31'});assert.equal(n.pages[0].clicks,44,'only the days with data before going live');
 // Reading the days gives way to other requests (SQLite answers synchronously): one waiting meanwhile is served first.
 const order=[];const reading=f.s.numbers('1','1').then(()=>order.push('numbers'));setImmediate(()=>order.push('other request'));await reading;
 assert.deepEqual(order,['other request','numbers']);
});

test('cancel and archive: a cancelled task stops, its PR is closed by the Agent, late results never apply; archive hides and reopen resumes',async()=>{
 const f=fixture();const me=await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'estheryo/website-test',baseBranch:'main',revision:1});
 let d=await f.command('startTask',{playbookId:'optimize-page'});let c=await claim(f);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'Changed',pr:{url:'https://github.com/estheryo/website-test/pull/4',number:4,branch:'nocoreach/task-1',headSha:'abc1234',files:[]}});
 await assert.rejects(f.command('archiveTask'),e=>e.status===409&&/先停止/.test(e.message));
 d=await f.command('cancelTask',{reason:'不做了'});assert.ok(d.work.cancelledAt);assert.equal(d.task.status,'已取消');assert.equal(d.work.prClose.state,'closing');
 const close=d.runs.find(r=>r.status==='queued');assert.equal(close.mode,'close');
 await assert.rejects(f.command('approveStage',{stageKey:'review',artifactId:output(d).id}),e=>e.status===409&&/已取消/.test(e.message));
 c=await claim(f);assert.equal(c.run.mode,'close');assert.deepEqual(c.run.input.pr,{number:4,url:'https://github.com/estheryo/website-test/pull/4'});
 await finish(f,{taskId:'1',runId:c.run.id,ok:true});d=await f.view();assert.equal(d.work.prClose.state,'closed');
 d=await f.command('archiveTask');assert.ok(d.work.archivedAt);
 await assert.rejects(f.command('linkPage',{url:''}),e=>e.status===409&&/归档/.test(e.message));
 d=await f.command('unarchiveTask');assert.equal(d.work.archivedAt,undefined);assert.equal(d.work.cancelledAt,undefined,'reopening a stopped task resumes it (2026-10-29)');assert.equal((await f.stage()).key,'build','its withdrawn change is made again');
});

test('cancelling stops a running Agent and its late result is kept only as a candidate; not-started tasks archive directly',async()=>{
 const f=fixture();const me=await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'estheryo/website-test',baseBranch:'main',revision:1});
 let d=await f.command('startTask',{playbookId:'optimize-page'});const c=await claim(f);
 await f.command('cancelTask');await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'late',pr:{url:'https://github.com/estheryo/website-test/pull/5',number:5,branch:'nocoreach/task-1',headSha:'abc1234',files:[]}});
 d=await f.view();assert.equal(d.runs.find(r=>r.id===c.run.id).error,'candidate_only_context_changed');assert.equal(d.work.results[0],undefined);
 f.state.nrTasks.push({id:2,projectId:'1',title:'Not started',brief:'',status:'待处理',evidence:{}});
 d=await f.command('archiveTask',{},'2');assert.ok(d.work.archivedAt);
 // A change that is live and being observed counts as done: closing puts it away without stopping anything.
 const live={schemaVersion:2,revision:1,stage:'flow',plan:null,planVersion:0,step:0,results:[],history:[],operations:[],flow:{id:'optimize-page',name:'x',version:1,stages:stagesFor(SYSTEM_PLAYBOOKS.find(p=>p.id==='optimize-page'))},stageIndex:3,observeFrom:'2026-09-20T00:00:00Z'};
 f.state.nrTasks.push({id:5,projectId:'1',title:'Live',brief:'',status:'已完成',evidence:{work:live}});
 d=await f.command('archiveTask',{},'5');assert.ok(d.work.archivedAt);assert.equal(d.work.cancelledAt,undefined);
});

test('tasks of the earlier flows are archived once by the system',async()=>{
 const f=fixture();
 await f.command('startSimple',{kind:'content',scope:'Old simple task'});
 const flowTask={id:3,projectId:'1',title:'Early playbook task',brief:'',status:'待处理',evidence:{work:{schemaVersion:2,revision:1,stage:'flow',plan:null,planVersion:0,step:0,results:[],history:[],operations:[],flow:{id:'x',name:'x',version:1,stages:[{key:'build',name:'b',kind:'agent'},{key:'review',name:'r',kind:'review'},{key:'publish',name:'p',kind:'publish'},{key:'observe',name:'o',kind:'observe'}]},stageIndex:0}}};
 f.state.nrTasks.push(flowTask,{id:4,projectId:'1',title:'Not started',brief:'',status:'待处理',evidence:{}});
 assert.equal(await f.s.archiveLegacy(),2);
 assert.ok((await f.view('1')).work.archivedAt);assert.ok((await f.view('3')).work.archivedAt);assert.equal((await f.view('4')).work.archivedAt,undefined);
 assert.equal(await f.s.archiveLegacy(),0,'runs once');
});

test('after go-live the observing task counts as done for you; release problems wait for you',()=>{
 const {boardState}=__model;
 const stages=stagesFor(SYSTEM_PLAYBOOKS.find(p=>p.id==='optimize-page')),w=(i,extra={})=>({stage:'flow',flow:{stages},stageIndex:i,results:[],...extra});
 const at=k=>stages.findIndex(s=>s.kind===k);
 assert.equal(boardState(w(at('observe'))),'done');assert.equal(boardState(w(at('agent'))),'doing');assert.equal(boardState(w(at('review'))),'review');
 assert.equal(boardState(w(at('release'),{release:{state:'merging'}})),'doing');assert.equal(boardState(w(at('release'),{release:{state:'merge_failed'}})),'review');
});
test('the project 知识库 comes with a claimed Agent run, included in the immutable input',async()=>{
 const f=fixture();const me=await connectAgent(f);let asked=0;f.s.p.knowledge={forAgent:async p=>{asked++;assert.equal(p,'1');return [{id:'k1',title:'Retool 对比',category:'competitor',text:'按人数收费'}];}};
 await f.command('startTask',{playbookId:'competitor-compare'});const c=await claim(f);
 assert.deepEqual(c.run.input.knowledge,[{id:'k1',title:'Retool 对比',category:'competitor',text:'按人数收费'}]);assert.equal(asked,1);
 const stored=f.state.nrSnapshots.find(r=>r.key.endsWith(c.run.id)).payload;assert.ok(JSON.stringify(stored).includes('按人数收费'),'the authorized input is reproducible');
});
test('Skills: a step names the Skills it uses; they and the ones turned on come with the claimed run, included in the input',async()=>{
 const ids=SYSTEM_PLAYBOOKS.map(p=>p.id);
 const p=validatePlaybook({name:'改标题',category:'optimize',steps:[{kind:'change',instruction:'改标题',skills:['seo-title-description','seo-title-description','sk-1a2b3c4d']}]},ids);
 assert.deepEqual(p.steps[0].skills,['seo-title-description','sk-1a2b3c4d'],'duplicates are dropped');assert.equal(p.steps[1].skills,undefined,'reviews have none');
 assert.deepEqual(stagesFor(p)[0].skills,['seo-title-description','sk-1a2b3c4d']);assert.equal(validatePlaybook({name:'x',category:'optimize',steps:[{kind:'change',instruction:'y',skills:[]}]},ids).steps[0].skills,undefined);
 assert.throws(()=>validatePlaybook({name:'x',category:'optimize',steps:[{kind:'change',instruction:'y',skills:['a','b','c','d','e','f']}]},ids),/最多指定 5 个 Skill/);
 assert.throws(()=>validatePlaybook({name:'x',category:'optimize',steps:[{kind:'change',instruction:'y',skills:['../x']}]},ids),/Skill/);
 assert.deepEqual(validateFlow({name:'x',stages:stagesFor(p)}).stages[0].skills,['seo-title-description','sk-1a2b3c4d']);
 const f=fixture();const me=await connectAgent(f);const asked=[];f.s.p.skills={forAgent:async(project,required)=>{asked.push([project,required]);return [{name:'seo-title-description',description:'改标题时用',required:true,body:'标题 30–60 字符',files:[]}];}};
 await f.s.playbooks.save('1',{playbookId:'optimize-page',revision:0,name:'优化现有页面',category:'optimize',steps:[{kind:'change',instruction:'优化',skills:['seo-title-description']}]});
 await f.command('startTask',{playbookId:'optimize-page'});const c=await claim(f);
 assert.deepEqual(c.run.input.stage.skills,['seo-title-description']);assert.deepEqual(asked,[['1',['seo-title-description']]]);assert.equal(c.run.input.skills[0].body,'标题 30–60 字符');
 const stored=f.state.nrSnapshots.find(r=>r.key.endsWith(c.run.id)).payload;assert.ok(JSON.stringify(stored).includes('标题 30–60 字符'),'the authorized input is reproducible');
});

// The Skill of the daily analysis that found the opportunity goes to the agent with the step's own (2026-11-17).
test('a task from an opportunity a Skill found hands that Skill to the agent with the step\'s',async()=>{
 const f=fixture(undefined,{reason:'original',insight:{id:'i',signalIds:['skill:content-strategy:demand-gap:abc'],skill:{id:'content-strategy',name:'content-strategy'}}});const me=await connectAgent(f);const asked=[];
 f.s.p.skills={forAgent:async(project,required)=>{asked.push([project,required]);return [];}};
 await f.s.playbooks.save('1',{playbookId:'optimize-page',revision:0,name:'优化现有页面',category:'optimize',steps:[{kind:'change',instruction:'优化',skills:['seo-title-description']}]});
 await f.command('startTask',{playbookId:'optimize-page'});await claim(f);
 assert.deepEqual(asked,[['1',['seo-title-description','content-strategy']]]);void me;
});

test('discovered Runner agents deliver drafts through official runs without a repository', async () => {
  const f = fixture();
  const researcher = { ...f.s.p.agents.agent, id: 'researcher', name: 'Researcher' };
  f.s.p.agents.definitions.set(researcher.id, researcher);
  await f.command('setAgent', { agentId: researcher.id });
  const started = await f.command('startTask', { playbookId: 'community-reply' });
  const run = started.runs[0];
  assert.ok(run.pluginRunId);
  assert.ok(run.pluginRunId);
  const official = f.s.p.agents.records.get(run.pluginRunId);
  official.status = 'completed';
  official.summary = JSON.stringify({ ok: true, content: 'Draft with evidence', report: { kind: 'communityReply', sources: [{ title:'Topic',url:'https://forum.example.com/t/1' }], asOf:'2026-10-10', uncertainties:['Version is unknown'] } });
  await f.s.runtime.sync(f.state.nrSnapshots.find(row => row.payload.id === run.id).payload);
  const finished = await f.view();
  assert.equal(finished.runs[0].status, 'succeeded');
  assert.equal(finished.artifacts[0].report.kind, 'communityReply');
  assert.equal(finished.work.flow.stages[finished.work.stageIndex].kind, 'review');

});

test('startTask preserves playbook origin on both immutable snapshots', async () => {
  for (const variant of ['system', 'edited', 'copied', 'custom']) {
    const f = fixture();
    await selectAgent(f);
    const original = SYSTEM_PLAYBOOKS.find(p => p.id === 'change-research');
    let selected = original;
    if (variant === 'edited') {
      selected = (await f.s.playbooks.save('1', { ...original, playbookId: original.id, revision: 0, name: '分析。任务。 {0}' })).playbook;
    } else if (variant === 'copied') {
      selected = (await f.s.playbooks.copy('1', { playbookId: original.id, revision: 0 })).playbook;
    } else if (variant === 'custom') {
      selected = (await f.s.playbooks.save('1', { ...original, playbookId: undefined, revision: 0, name: '任务 {0}' })).playbook;
    }
    const started = await f.command('startTask', { playbookId: selected.id, system: true, edited: false });
    for (const snapshot of [started.work.flow, started.work.playbook]) {
      assert.equal(snapshot.system, variant === 'system' || variant === 'edited', variant);
      assert.equal(snapshot.edited, variant === 'edited', variant);
      assert.equal(snapshot.name, selected.name, 'stored names remain original');
    }
    assert.deepEqual(started.work.flow.stages, stagesFor(selected));
    const saved = structuredClone(started.work.flow);
    if (variant === 'edited') await f.s.playbooks.restore('1', { playbookId: original.id, revision: 1 });
    else if (variant === 'system') await f.s.playbooks.save('1', { ...original, playbookId: original.id, revision: 0, name: '后来改名' });
    assert.deepEqual((await f.view()).work.flow, saved, 'later edits/restoration do not rewrite a started snapshot');
  }
});

test('an imported older edited built-in can collide with the current canonical snapshot version', async () => {
  const f = fixture();
  await selectAgent(f);
  const original = SYSTEM_PLAYBOOKS.find(p => p.id === 'change-research');
  // nrImport preserves nrSnapshots payloads; merge/normalize preserve their version.
  f.state.nrSnapshots.push({ id: 90, key: 'nr-playbooks:1', payload: {
    revision: 0, playbooks: [{ ...structuredClone(original), edited: true, version: 2 }],
  } });
  const edited = (await f.s.playbooks.save('1', { ...original, playbookId: original.id, revision: 0 })).playbook;
  assert.equal(edited.version, original.version);
  assert.equal(edited.edited, true);
  assert.deepEqual(stagesFor(edited), stagesFor(original));
  const started = await f.command('startTask', { playbookId: original.id });
  assert.equal(started.work.flow.edited, true);
  const { system, edited: flag, ...legacyFlow } = started.work.flow;
  assert.equal(system, true);
  assert.equal(flag, true);
  assert.deepEqual(legacyFlow, { id: original.id, name: original.name, version: original.version, stages: stagesFor(original) });
});

test('demo runs the configured Agent and completes review without merging, publishing or verifying live pages',async()=>{
 const f=fixture();f.s.p.mock={enabled:true,guardExternal:()=>{throw Object.assign(new Error('blocked'),{code:'NR_MOCK_UNSUPPORTED_OPERATION'});}};await selectAgent(f);
 await f.s.agents.saveRepo('1',{repo:'https://github.com/estheryo/website-test',baseBranch:'main',revision:1});
 f.state.nrSnapshots.push({id:9100,key:'site-content:1',payload:{sites:[{origin:'https://www.example.com'}],pages:[{url:'https://www.example.com/cn/commercial',title:'商业服务',type:'page'}]}});
 await f.command('startTask',{playbookId:'optimize-page'});assert.equal((await f.stage()).key,'build');
 const c=await claim(f);assert.equal(c.run.mode,'build');
 const change={path:'src/pages/cn/commercial.astro',before:'<h2>方案对比</h2>',after:'<h2>方案对比</h2>\n<a>立即体验 Demo</a>'};
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'Added the entry',pr:{url:'https://github.com/estheryo/website-test/pull/1',number:1,branch:'nocoreach/task-1',headSha:'abc1234',files:[{path:change.path,additions:1,deletions:0}],release:'在商业服务页新增体验入口',verifyText:'立即体验 Demo',pages:['/cn/commercial','javascript:alert(1)'],changes:[change,{path:'',before:'x',after:'y'}]}});
 let d=await f.view();const out=output(d);assert.equal((await f.stage()).name,'审核');assert.equal(out.pr.release,'在商业服务页新增体验入口');assert.deepEqual(out.pr.changes,[change]);

 d=await f.command('approveStage',{stageKey:'review',artifactId:out.id});
 assert.equal(d.work.stage,'done');
 assert.equal(d.work.release.state,'simulated');
 assert.equal(d.work.release.pr.number,1);
 assert.equal(d.work.release.mergedAt,undefined);
 assert.equal(d.work.observeFrom,undefined);
 assert.equal(d.runs.length,1);
 assert.equal(f.s.p.agents.records.size,1);
 const read=vi.fn();await f.s.verifyReleases(read);assert.equal(read.mock.calls.length,0);
 await assert.rejects(f.command('revertRelease'),e=>e.status===409);
 await assert.rejects(f.s.runtime.enqueue({mode:'merge'},{}),e=>e.code==='NR_MOCK_UNSUPPORTED_OPERATION');
 await assert.rejects(f.s.runtime.enqueue({mode:'revert'},{}),e=>e.code==='NR_MOCK_UNSUPPORTED_OPERATION');
});

test('retired defaults remain explicit and cancelled queued work can be reassigned without rewriting history', async () => {
  const f = fixture();
  await selectAgent(f);
  const started = await f.command('startTask', {
    playbookId: 'change-research',
  });
  const oldRun = started.runs[0];
  const plugin = f.s.p.agents;
  plugin.records.get(oldRun.pluginRunId).status = 'cancelled';
  plugin.definitions.delete('shared-agent');
  await f.s.runtime.sync(oldRun);
  let view = await f.view();
  assert.equal(view.runs[0].status, 'failed');
  assert.equal(view.agent.defaultAgentId, 'shared-agent');
  assert.deepEqual(view.agent.options, []);
  await assert.rejects(
    f.command('retryStage', { stageKey: 'analyze' }),
    /Agent 已失效/,
  );
  plugin.definitions.set('replacement', {
    ...plugin.agent,
    id: 'replacement',
    name: 'Replacement',
  });
  await f.command('setAgent', { agentId: 'replacement' });
  view = await f.command('retryStage', { stageKey: 'analyze' });
  assert.equal(
    view.runs.find((run) => run.id === oldRun.id).agentId,
    'shared-agent',
  );
  assert.equal(
    view.runs.find((run) => run.id !== oldRun.id).agentId,
    'replacement',
  );
});

test('flow validation rejects online AI stages', () => {
 assert.throws(() => validateFlow({ name: 'Invalid online task', stages: [
  { key: 'draft', name: 'Draft', kind: 'ai', instruction: 'Write' },
  { key: 'review', name: 'Review', kind: 'review' },
 ] }));
});

test('recovery rejects stale and superseded runs, and never replays repository changes', async () => {
  for (const change of ['mode', 'active', 'owner', 'artifact', 'cancelled', 'superseded']) {
    const f = fixture();
    await selectAgent(f);
    await f.command('startTask', { playbookId: 'change-research' });
    const { run } = await claim(f);
    await f.s.finish(run, undefined, 'invalid_agent_result', 'Old format error');
    const official = f.s.p.agents.records.get(run.pluginRunId);
    official.status = 'completed';
    official.summary = JSON.stringify({ ok: true, content: 'Preserved draft', report: { kind: 'research', sources: [], asOf: '', uncertainties: [] } });
    const work = f.state.nrTasks[0].evidence.work;
    const stored = f.state.nrSnapshots.find(row => row.key === f.s.key('run', '1', '1', run.id)).payload;
    if (change === 'mode') stored.mode = 'build';
    if (change === 'active') stored.status = 'running';
    if (change === 'owner') work.humanOwnerId = 'other';
    if (change === 'artifact') work.results[0] = { id: 'new-artifact' };
    if (change === 'cancelled') work.cancelledAt = new Date().toISOString();
    if (change === 'superseded') work.latestRun = { id: 'new-run', status: 'failed' };
    await assert.rejects(f.command('recoverResult', { stageKey: 'analyze', runId: run.id }));
    assert.equal((await f.view()).artifacts.length, change === 'artifact' ? 1 : 0);
    assert.equal((await f.view()).work.stageIndex, 0);
  }
});

test('a submitted result cannot turn a failed or cancelled Runner into success', async () => {
  for (const status of ['failed', 'cancelled']) {
    const f = fixture();
    await selectAgent(f);
    await f.command('startTask', { playbookId: 'change-research' });
    const { run } = await claim(f);
    await f.s.lock('1', '1', tx => f.s.put(f.s.key('result', '1', '1', run.id), { value: { ok: true, content: 'Staged result', report: { kind: 'research', sources: [], asOf: '', uncertainties: [] } }, savedAt: new Date().toISOString() }, tx));
    f.s.p.agents.records.get(run.pluginRunId).status = status;
    await f.s.runtime.sync(await f.s.snapshot(f.s.key('run', '1', '1', run.id)));
    const view = await f.view();
    assert.equal(view.artifacts.length, 0);
    assert.equal(view.runs[0].status, 'failed');
    assert.equal(view.work.stageIndex, 0);
  }
});


test('project default can be saved and cleared without changing repositories or task overrides', async () => {
  const f = fixture();
  await f.s.agents.saveDefault('1', { revision: 0, agentId: 'shared-agent' }, '1');
  assert.equal((await f.view()).agent.defaultAgentId, 'shared-agent');
  await assert.rejects(f.s.agents.saveDefault('1', { revision: 0, agentId: null }, '1'), e => e.status === 409);
  await assert.rejects(f.s.agents.saveDefault('1', { revision: 1, agentId: 'missing' }, '1'), e => e.status === 409);
  await assert.rejects(f.s.agents.saveDefault('1', { revision: 1 }, '1'), e => e.status === 400);
  f.s.p.agents.definitions.set('disabled', { id: 'disabled', status: 'disabled' });
  await assert.rejects(f.s.agents.saveDefault('1', { revision: 1, agentId: 'disabled' }, '1'), e => e.status === 409);
  await f.s.agents.saveRepo('1', { revision: 1, repo: 'org/site', baseBranch: 'main' });
  await f.command('setAgent', { agentId: 'shared-agent' });
  await f.s.agents.saveDefault('1', { revision: 2, agentId: null }, '1');
  const view = await f.view();
  assert.equal(view.agent.defaultAgentId, null);
  assert.equal(view.agent.agentId, 'shared-agent');
  assert.equal(view.agent.repo.repo, 'org/site');
  assert.equal((await f.s.agents.doc('2')).agentId, null);
});

test('a task handed off with other tasks of its opportunity lists them, and its numbers cover its own place only',async()=>{
 // O-43 handed off one task per place (2026-10-22): T-41 is this task, T-42 is under way and T-43 was closed.
 const top11='https://www.example.com/en/blog/top-11',top15='https://www.example.com/en/blog/top-15';
 const signals=[{key:'rank:top11',url:top11,action:'optimize'},{key:'rank:top15',url:top15,action:'optimize'}];
 const insight={id:'o43',no:43,target:top11,signalIds:['rank:top11','rank:top15']};
 const f=fixture(undefined,{no:41,insight,part:{key:'page:example.com/en/blog/top-15',kind:'page',url:top15,label:'Top 15',signalIds:['rank:top15']},page:top15,context:{signals:{items:signals}}});
 f.state.nrTasks.push({id:2,projectId:'1',title:'Update Top 11',status:'待处理',evidence:{no:42,insight,work:{stage:'flow',flow:{stages:[{kind:'agent'}]},stageIndex:0}}},{id:3,projectId:'1',title:'Reply to unanswered community posts',status:'待处理',evidence:{no:43,insight,work:{stage:'plan',archivedAt:'2026-10-22T00:00:00Z'}}},{id:4,projectId:'1',title:'Elsewhere',status:'待处理',evidence:{no:44,insight:{id:'o44'}}});
 f.state.nrSnapshots.push({id:9401,key:'strategy:1',payload:{proposals:[{id:'p3',insight,taskId:3},{id:'p2',insight,taskId:2},{id:'p1',insight,taskId:1},{id:'p4',insight:{id:'o44'},taskId:4}]}});
 const d=await f.view();
 assert.deepEqual(d.related.map(r=>[r.relation,r.id,r.no,r.state]),[['sibling',2,42,'doing'],['sibling',3,43,'closed']]);
 assert.deepEqual(f.s.numberPages(d.task,d.work),[top15],'not the opportunity\'s target or its other page');
 // A task handed off as a whole still shows every page the opportunity cites.
 const whole={...d.task,evidence:{...d.task.evidence,part:undefined,page:undefined}};
 assert.deepEqual(f.s.numberPages(whole,d.work),[top11,top15]);
});

// T-35 on Studio (2026-10-24): Codex finished its research, then failed the step for a tool a Skill on the computer
// asked for, and the research was dropped. A failed run keeps what it got; the step's next run continues from it.
test('a step the Agent could not finish keeps what it got and hands it to the next run',async()=>{
 const f=fixture();
 await selectAgent(f);
 await f.command('startTask',{playbookId:'change-research'});
 const {run}=await claim(f);
 const report={kind:'research',sources:[{title:'Repo',url:'https://github.com/a/b'}],asOf:'2026-10-24',uncertainties:[]};
 await finish(f,{runId:run.id,taskId:'1',ok:false,error:'missing_tool',message:'没有安装 gh',content:'# 研究\n已读完 22 个项目',report});
 let d=await f.view();
 assert.equal(d.runs[0].status,'failed');
 assert.equal(d.runs[0].error,'missing_tool');
 assert.equal(d.runs[0].errorDetail,'没有安装 gh');
 assert.ok(d.runs[0].partialAt);
 assert.equal(d.partial.content,'# 研究\n已读完 22 个项目');
 assert.deepEqual(d.partial.report,report);
 assert.equal(d.artifacts.length,0,'never a result to review');
 d=await f.command('retryStage',{stageKey:'analyze'});
 const next=await claim(f);
 assert.equal(next.run.input.unfinished.content,'# 研究\n已读完 22 个项目');
 // A run that failed without content passes the earlier content on; one someone stopped starts the step over.
 await f.s.finish(await f.s.snapshot(f.s.key('run','1','1',next.run.id)),undefined,'agent_failed');
 await f.command('retryStage',{stageKey:'analyze'});
 const third=await claim(f);
 assert.equal(third.run.input.unfinished.content,'# 研究\n已读完 22 个项目');
 await f.s.finish(await f.s.snapshot(f.s.key('run','1','1',third.run.id)),undefined,'cancelled');
 await f.command('retryStage',{stageKey:'analyze'});
 assert.equal((await claim(f)).run.input.unfinished,undefined);
});

test('a run the Agents plugin failed keeps its reason and the result it had submitted',async()=>{
 const f=fixture();
 await selectAgent(f);
 await f.command('startTask',{playbookId:'change-research'});
 const {run}=await claim(f);
 await f.s.lock('1','1',tx=>f.s.put(f.s.key('result','1','1',run.id),{value:{ok:true,content:'Submitted before the tool stopped',report:{kind:'research',sources:[],asOf:'',uncertainties:[]}},savedAt:new Date().toISOString()},tx));
 const official=f.s.p.agents.records.get(run.pluginRunId);
 official.status='failed';official.failureReason='idleTimeout';
 await f.s.runtime.sync(await f.s.snapshot(f.s.key('run','1','1',run.id)));
 const d=await f.view();
 assert.equal(d.runs[0].failureReason,'idleTimeout');
 assert.equal(d.partial.content,'Submitted before the tool stopped');
 assert.equal(d.artifacts.length,0);
 // A draft saved with `task draft` is what a run without kept content got.
 const g=fixture();
 await selectAgent(g);
 await g.command('startTask',{playbookId:'change-research'});
 const other=(await claim(g)).run;
 await g.s.lock('1','1',tx=>g.s.put(g.s.key('draft','1','1',other.id),{content:'Draft so far',savedAt:'2026-10-24T02:00:00.000Z',runId:other.id},tx));
 g.s.p.agents.records.get(other.pluginRunId).status='failed';
 await g.s.runtime.sync(await g.s.snapshot(g.s.key('run','1','1',other.id)));
 assert.deepEqual((await g.view()).partial,{content:'Draft so far',savedAt:'2026-10-24T02:00:00.000Z',draft:true});
});

// 2026-10-27 user report (T-49): a task handed off as "Write content about …" was started with Keyword research and
// kept its title. An automatic title follows the playbook chosen before the start; a title a person wrote never does.
test('an automatic title follows the playbook the task starts with, and a written one stays', async () => {
  const auto = fixture(undefined, { autoTitle: { subject: 'ai governance framework', locale: 'zh-CN' }, suggestedPlaybook: 'content-outline' });
  auto.state.nrTasks[0].title = '内容选题与大纲：ai governance framework';
  await selectAgent(auto);
  const d = await auto.command('startTask', { playbookId: 'keyword-research' });
  assert.equal(auto.state.nrTasks[0].title, '关键词调研：ai governance framework');
  assert.equal(d.task.title, '关键词调研：ai governance framework');
  const events = d.work.history.map(e => e.action);
  assert.deepEqual(events.slice(events.indexOf('startTask'), events.indexOf('startTask') + 2), ['startTask', 'retitle']);
  assert.equal(d.work.history.find(e => e.action === 'retitle').note, '关键词调研：ai governance framework');
  // The title's language is the one it was written in, whoever starts it.
  const english = fixture(undefined, { autoTitle: { subject: 'ai governance framework', locale: 'en-US' } });
  await selectAgent(english);
  await english.command('startTask', { playbookId: 'keyword-research' });
  assert.equal(english.state.nrTasks[0].title, 'Keyword research: ai governance framework');
  // Started with the playbook it was titled by: nothing to record.
  const same = fixture(undefined, { autoTitle: { subject: 'ai governance framework', locale: 'zh-CN' } });
  same.state.nrTasks[0].title = '关键词调研：ai governance framework';
  await selectAgent(same);
  const kept = await same.command('startTask', { playbookId: 'keyword-research' });
  assert.equal(kept.work.history.some(e => e.action === 'retitle'), false);
  const written = fixture();
  await selectAgent(written);
  const w = await written.command('startTask', { playbookId: 'keyword-research' });
  assert.equal(written.state.nrTasks[0].title, 'Synthetic task');
  assert.equal(w.work.history.some(e => e.action === 'retitle'), false);
});

// 2026-10-28 user report (T-49): a Keyword research task started before Write blog post was among its next steps could
// not hand on to it. The next steps are the playbook's as they are now; the start's copy once the playbook is gone.
test('a research task hands on to its playbook\'s current next steps, or to the start\'s once the playbook is gone', async () => {
  const run = async (playbookId, snapshotNext) => {
    const f = fixture();
    await connectAgent(f);
    await f.command('startTask', { playbookId });
    f.state.nrTasks[0].evidence.work.playbook.next = snapshotNext;
    const c = await claim(f);
    await finish(f, { taskId: '1', runId: c.run.id, ok: true, content: 'keyword map' });
    return f;
  };
  const f = await run('keyword-research', ['optimize-page', 'new-doc']);
  let d = await f.view();
  d = await f.command('approveStage', { stageKey: 'accept', artifactId: output(d).id, next: 'blog-post' });
  assert.equal(d.work.stage, 'done');
  assert.equal(f.state.nrTasks.find(t => String(t.id) === d.work.nextTaskId).evidence.work.playbookId, 'blog-post');
  // A copy removed after the start: its own list at the start decides.
  const g = fixture();
  await connectAgent(g);
  const copy = (await g.s.playbooks.copy('1', { playbookId: 'keyword-research', revision: 0 })).playbook;
  await g.command('startTask', { playbookId: copy.id });
  g.state.nrTasks[0].evidence.work.playbook.next = ['new-doc'];
  const c = await claim(g);
  await finish(g, { taskId: '1', runId: c.run.id, ok: true, content: 'keyword map' });
  await g.s.playbooks.remove('1', { playbookId: copy.id, revision: 1 });
  d = await g.view();
  await assert.rejects(g.command('approveStage', { stageKey: 'accept', artifactId: output(d).id, next: 'blog-post' }), e => e.status === 409);
  d = await g.command('approveStage', { stageKey: 'accept', artifactId: output(d).id, next: 'new-doc' });
  assert.ok(d.work.nextTaskId);
});

// 2026-10-28 user request: Snooze a task until a day (execution/snooze.ts), as Gmail does.
const snoozeDayIn = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
test('snoozing puts a task aside until a day, a new day or Unsnooze changes it, and acting on its card ends it', async () => {
  const f = fixture();
  const { taskStanding } = __model;
  let d = await f.command('snoozeTask', { day: snoozeDayIn(7), reason: 'the permissions docs' });
  assert.equal(d.work.snooze.day, snoozeDayIn(7));
  assert.equal(d.work.snooze.reason, 'the permissions docs');
  assert.ok(Date.parse(d.work.snooze.until) > Date.now());
  assert.equal(taskStanding(d.work), 'snoozed');
  assert.deepEqual(d.work.history.at(-1), { ...d.work.history.at(-1), action: 'snoozeTask', note: snoozeDayIn(7), comment: 'the permissions docs' });
  d = await f.command('snoozeTask', { day: snoozeDayIn(14), reason: 'the permissions docs' });
  assert.equal(d.work.history.at(-1).action, 'snoozeChanged');
  assert.equal(d.work.history.at(-1).comment, undefined, 'the same reason is not repeated');
  // Only a day after today.
  await assert.rejects(f.command('snoozeTask', { day: '2020-01-01' }));
  await assert.rejects(f.command('snoozeTask', { day: 'soon' }));
  d = await f.command('unsnoozeTask');
  assert.equal(d.work.snooze, null);
  assert.equal(d.work.history.at(-1).action, 'unsnoozeTask');
  await assert.rejects(f.command('unsnoozeTask'), e => e.status === 409);
  // A comment keeps it; starting the task ends it, recorded before the start.
  await f.command('snoozeTask', { day: snoozeDayIn(7) });
  d = await f.command('comment', { comment: 'still waiting' });
  assert.ok(d.work.snooze);
  await selectAgent(f);
  d = await f.command('startTask', { playbookId: 'change-research' });
  assert.equal(d.work.snooze, null);
  const actions = d.work.history.map(e => e.action);
  assert.ok(actions.includes('snoozeEnded') && actions.indexOf('snoozeEnded') < actions.indexOf('startTask'));
  // Not while an Agent run is queued, nor once closed.
  await assert.rejects(f.command('snoozeTask', { day: snoozeDayIn(7) }), e => e.status === 409);
  await f.command('cancelTask');
  await assert.rejects(f.command('snoozeTask', { day: snoozeDayIn(7) }), e => e.status === 409);
});

test('a snoozed task comes back on its day once, and its owner gets one message', async () => {
  const f = fixture();
  const sent = [];
  f.s.p.projectIds = async () => ['1'];
  f.s.p.notifications = { snoozeDue: async (task, w, snooze) => { sent.push({ title: task.title, owner: w.humanOwnerId, reason: snooze.reason }); return 1; } };
  await f.command('snoozeTask', { day: snoozeDayIn(7), reason: 'the permissions docs' });
  // Not due yet.
  assert.equal(await f.s.wakeSnoozed(), 0);
  const work = f.state.nrTasks[0].evidence.work;
  work.humanOwnerId = '1';
  work.snooze.until = new Date(Date.now() - 60000).toISOString();
  assert.equal(await f.s.wakeSnoozed(), 1);
  const d = await f.view();
  assert.equal(d.work.snooze, null);
  assert.equal(d.work.history.at(-1).action, 'snoozeDue');
  assert.equal(d.work.history.at(-1).actor, 'system');
  assert.deepEqual(sent, [{ title: 'Synthetic task', owner: '1', reason: 'the permissions docs' }]);
  // Checked again, after a restart for instance: nothing more.
  assert.equal(await f.s.wakeSnoozed(), 0);
  assert.equal(sent.length, 1);
});

test('a snooze comes back at 09:00 of its day in the daily analysis time zone', () => {
  const { snoozeInstant } = __snooze;
  assert.equal(snoozeInstant('2026-11-11', 'Asia/Shanghai').toISOString(), '2026-11-11T01:00:00.000Z');
  assert.equal(snoozeInstant('2026-11-11', 'America/Los_Angeles').toISOString(), '2026-11-11T17:00:00.000Z');
  assert.equal(snoozeInstant('2026-03-08', 'America/New_York').toISOString(), '2026-03-08T13:00:00.000Z', 'after the change to daylight saving');
  assert.equal(snoozeInstant('2026-11-31', 'UTC'), null);
  assert.equal(snoozeInstant('next week', 'UTC'), null);
});

test('a snooze comes back in the daily analysis time zone, read before the task is locked', async () => {
  const f = fixture();
  let locked = false;
  const lock = f.s.lock.bind(f.s);
  f.s.lock = (...args) => { locked = true; return lock(...args).finally(() => { locked = false; }); };
  f.s.p.analysis = { workflow: async () => { assert.equal(locked, false, 'outside the lock'); return { get: () => ({ timezone: 'America/Los_Angeles' }) }; } };
  const d = await f.command('snoozeTask', { day: '2099-11-11' });
  assert.equal(d.work.snooze.until, '2099-11-11T17:00:00.000Z');
});

// Website source in several repositories (2026-10-29, shared/repo-routing.ts).
const legacyRepo={revision:1,agentId:'shared-agent',repo:{repo:'org/site',baseBranch:'main',allowedPaths:[],contentCheck:true}};
const sites=f=>f.state.nrSnapshots.push({id:900,key:'site-content:1',payload:{sites:[{origin:'https://www.example.com'},{origin:'https://docs.example.com'}],pages:[]}});
test('repositories: a project with one repository keeps it, serving every address of its website',async()=>{
 const f=fixture();sites(f);
 await f.s.lock('1','agent',tx=>f.s.put('nr-task-agent:1',legacyRepo,tx));
 let doc=await f.s.agents.doc('1');
 assert.deepEqual(doc.repos,[{id:'website',repo:'org/site',baseBranch:'main',allowedPaths:[],contentCheck:true,urls:['www.example.com','docs.example.com']}]);
 // An address belongs to one repository: the second takes the docs from the first.
 doc=await f.s.agents.saveRepo('1',{revision:1,repo:'org/docs',baseBranch:'main',urls:['https://docs.example.com/']});
 assert.deepEqual(doc.repos.map(r=>[r.repo,r.urls]),[['org/site',['www.example.com']],['org/docs',['docs.example.com']]]);
 const stored=f.state.nrSnapshots.find(r=>r.key==='nr-task-agent:1').payload;
 assert.equal(stored.repo,undefined,'saved in the new shape');assert.equal(stored.repos.length,2);
 await assert.rejects(f.s.agents.saveRepo('1',{revision:doc.revision,repo:'https://github.com/org/site',baseBranch:'main'}),e=>e.status===409,'one entry per repository');
 await assert.rejects(f.s.agents.saveRepo('1',{revision:doc.revision,repo:'org/x',baseBranch:'main',urls:['not an address']}),e=>e.status===400);
 doc=await f.s.agents.saveRepo('1',{revision:doc.revision,id:'website',repo:'org/site',baseBranch:'main',urls:['www.example.com','docs.example.com']});
 assert.deepEqual(doc.repos.map(r=>r.urls),[['www.example.com','docs.example.com'],[]],'editing moves an address back');
 doc=await f.s.agents.removeRepo('1',{revision:doc.revision,id:doc.repos[1].id});
 assert.deepEqual(doc.repos.map(r=>r.repo),['org/site']);
 await assert.rejects(f.s.agents.removeRepo('1',{revision:doc.revision,id:'gone'}),e=>e.status===409);
});
test('repositories: a task changes the one serving its page, kept from its start for every later step',async()=>{
 const f=fixture({prepare:async()=>({llmService:'test',model:'echo'}),invoke:async()=>({content:'x'})},{page:'https://docs.example.com/guide/start'});
 await selectAgent(f);
 let doc=await f.s.agents.saveRepo('1',{revision:1,repo:'org/site',baseBranch:'main',urls:['www.example.com']});
 doc=await f.s.agents.saveRepo('1',{revision:doc.revision,repo:'org/docs',baseBranch:'main',allowedPaths:['content'],urls:['docs.example.com']});
 const docs=doc.repos[1];
 let d=await f.view();
 assert.equal(d.agent.repo.repo,'org/docs','the start card shows where it goes');assert.deepEqual(d.agent.repos.map(r=>r.repo),['org/site','org/docs']);
 d=await f.command('startTask',{playbookId:'optimize-page'});
 assert.deepEqual(d.work.repo,{id:docs.id,repo:'org/docs',baseBranch:'main',allowedPaths:['content'],contentCheck:true});
 let c=await claim(f);assert.equal(c.run.input.repo.repo,'org/docs');
 // Settings changed afterwards do not move a started task: its pull request has to be in the repository it was given.
 doc=await f.s.agents.removeRepo('1',{revision:doc.revision,id:docs.id});
 assert.equal((await f.view()).agent.repo.repo,'org/docs');
 await assert.rejects(finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'changed',pr:{url:'https://github.com/org/site/pull/7',number:7,branch:'nocoreach/task-1',headSha:'abc1234',files:[]}}),e=>e.status===400);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:'changed',pr:{url:'https://github.com/org/docs/pull/7',number:7,branch:'nocoreach/task-1',headSha:'abc1234',files:[{path:'content/a.md',additions:1,deletions:0}]}});
 d=await f.view();assert.equal(output(d).pr.url,'https://github.com/org/docs/pull/7');assert.deepEqual(output(d).pr.outOfScope,[]);
});
test('repositories: pages served by none of several, or by different ones, need a person to choose',async()=>{
 const f=fixture(undefined,{page:'https://forum.example.com/t/1'});
 await selectAgent(f);
 let doc=await f.s.agents.saveRepo('1',{revision:1,repo:'org/site',baseBranch:'main',urls:['www.example.com']});
 doc=await f.s.agents.saveRepo('1',{revision:doc.revision,repo:'org/docs',baseBranch:'main',urls:['docs.example.com']});
 assert.equal((await f.view()).agent.repo,null);
 await assert.rejects(f.command('startTask',{playbookId:'optimize-page'}),e=>e.status===409&&e.message===systemMessageText('taskExecution.chooseTaskRepository'));
 await assert.rejects(f.command('startTask',{playbookId:'optimize-page',repoId:'gone'}),e=>e.status===409);
 const d=await f.command('startTask',{playbookId:'optimize-page',repoId:doc.repos[0].id});
 assert.equal(d.work.repo.repo,'org/site');const c=await claim(f);assert.equal(c.run.input.repo.repo,'org/site');
 // An analysis that changes nothing needs none.
 const g=fixture(undefined,{page:'https://forum.example.com/t/1'});await selectAgent(g);
 doc=await g.s.agents.saveRepo('1',{revision:1,repo:'org/site',baseBranch:'main',urls:['www.example.com']});
 await g.s.agents.saveRepo('1',{revision:doc.revision,repo:'org/docs',baseBranch:'main',urls:['docs.example.com']});
 assert.equal((await g.command('startTask',{playbookId:'change-research'})).work.repo,null);
});
test('repositories: a check asks GitHub for the repository and branch and says whether a runner is online',async()=>{
 const f=fixture();await selectAgent(f);const asked=[];
 f.s.p.github={token:()=> 'ghp_token',gh:async(path,token)=>{asked.push([path,token]);if(path==='/repos/org/site'||path==='/repos/org/site/branches/main')return {};if(path==='/repos/org/flaky')throw Object.assign(Error('GitHub is unreachable'),{status:502});throw Object.assign(Error('Not Found'),{status:404});}};
 let doc=await f.s.agents.saveRepo('1',{revision:1,repo:'org/site',baseBranch:'main'});
 doc=await f.s.agents.checkRepo('1',{id:doc.repos[0].id},'1');
 assert.deepEqual(asked,[['/repos/org/site','ghp_token'],['/repos/org/site/branches/main','ghp_token']]);
 assert.deepEqual({...doc.repos[0].check,at:undefined},{at:undefined,repo:'ok',branch:'ok',runner:'online'});
 assert.equal(doc.revision,2,'a check leaves the settings revision as it was');
 f.s.p.agents.agent.online=false;
 doc=await f.s.agents.saveRepo('1',{revision:doc.revision,id:doc.repos[0].id,repo:'org/site',baseBranch:'release'});
 assert.equal(doc.repos[0].check,null,'another branch needs a new check');
 doc=await f.s.agents.checkRepo('1',{id:doc.repos[0].id},'1');
 assert.deepEqual([doc.repos[0].check.repo,doc.repos[0].check.branch,doc.repos[0].check.runner],['ok','missing','offline']);
 doc=await f.s.agents.saveRepo('1',{revision:doc.revision,repo:'org/flaky',baseBranch:'main'});
 doc=await f.s.agents.checkRepo('1',{id:doc.repos[1].id},'1');
 assert.deepEqual([doc.repos[1].check.repo,doc.repos[1].check.branch,doc.repos[1].check.detail],['unknown','unknown','GitHub is unreachable']);
 await assert.rejects(f.s.agents.checkRepo('1',{id:'gone'},'1'),e=>e.status===409);
});

// Content workshop PR 2 (2026-11-16): a Xiaohongshu cards run gets the source's numbered sections, the brand kit's
// style and the template drawn in it; the Agent uploads each card with `task file` (manual-tasks.ts agentImage, faked
// here), lists the images in its result, and NocoReach keeps them with the result and checks the set: sections used,
// cover heading, number of cards, colors read from the images, overflow as the Agent reported it, length of each card.
function fakeCardImages(height=1440){
 const files=new Map();
 return {files,
  agentImage:async(run,file)=>{const id=randomUUID(),n=files.size+1;files.set(id,{run:run.id,taskId:null,name:file.name,colors:n===1?['#1e40af','#f8fafc']:['#f8fafc','#0f172a','#1e40af']});return {id,filename:file.name,size:file.size,width:1080,height:/@3x4\./.test(file.name)?1440:height,colors:files.get(id).colors};},
  runImages:async(run,ids)=>ids.every(id=>files.get(id)?.run===run.id&&[null,run.taskId].includes(files.get(id).taskId)),
  linkImages:async(_conn,actor,_project,taskId,ids)=>ids.map(id=>{const file=files.get(id);if(!file||`run:${file.run}`!==actor||(file.taskId&&file.taskId!==taskId))throw Object.assign(Error('unavailable'),{reason:'TASK_IMAGE_UNAVAILABLE'});file.taskId=taskId;return {id,name:file.name,ref:`/uploads/task-media/${id}.png`};}),
  // A person's card images, drawn by Edit directly in their browser and uploaded as theirs (manual-tasks.ts cardImage).
  personImage:(actor,name,height=1440)=>{const id=randomUUID();files.set(id,{owner:`cards:${actor}`,taskId:null,name,height,colors:['#f8fafc','#0f172a']});return id;},
  cardImages:async(_conn,actor,_project,taskId,ids)=>ids.map(id=>{const file=files.get(id);if(!file||file.owner!==`cards:${actor}`||(file.taskId&&file.taskId!==taskId))throw Object.assign(Error('unavailable'),{status:409,reason:'TASK_IMAGE_UNAVAILABLE'});file.taskId=taskId;return {id,name:file.name,ref:`/uploads/task-media/${id}.png`,colors:file.colors,height:file.height};}),
  forAgent:async()=>[]};
}
const xhsResult=(cards=7)=>['## Title','Tickets in an afternoon','## Body','Sections: 1–4','We moved support to two tables. #support',
 ...Array.from({length:cards},(_,i)=>i===0?['## Card 1','Sections: 1–4','# Tickets in a day','From one inbox to two tables']:i===cards-1?[`## Card ${cards}`,'Layout: end','# Follow Acme','acme.example']:[`## Card ${i+1}`,`Sections: ${Math.min(i,4)}`,`# Step ${i}`,'One owner for every request.']).flat()].join('\n');
test('Xiaohongshu cards: sections, style and template in the run; images uploaded with task file are kept with the result and checked; Edit directly saves the text with images drawn again',async()=>{
 const repurpose={form:'xhs',source:{kind:'article',url:'https://example.com/blog/tickets',title:'Tickets in an afternoon'}},createdBy={id:'1',name:'Tester'};
 const f=fixture(undefined,{createdBy,work:{...__model.projectWork({evidence:{createdBy}}),repurpose}});await connectAgent(f);
 f.state.nrSnapshots.push({id:9001,key:f.s.key('source','1','1'),payload:{body:'## Why\nOne inbox.\n\n## How\nTwo tables.\n\n## What broke\nOwners.\n\n## Again\nThe form.',locale:'en-US',readAt:'2026-11-16T00:00:00Z'}});
 f.s.p.workshop={brand:async()=>({revision:1,community:null,cards:{template:'checklist',color:'#1e40af',ending:{heading:'Follow Acme',text:'acme.example'}}})};
 const media=fakeCardImages();f.s.p.taskAttachments=media;
 await f.command('startTask',{playbookId:'xhs-cards'});
 const c=await claim(f),input=c.run.input;
 assert.equal(input.resultKind,'xhsCards');
 assert.deepEqual(input.repurpose.sections,[{no:1,heading:'Why'},{no:2,heading:'How'},{no:3,heading:'What broke'},{no:4,heading:'Again'}]);
 assert.deepEqual([input.repurpose.style.template,input.repurpose.style.color,input.repurpose.style.ending,input.repurpose.style.logo],['checklist','#1e40af',{heading:'Follow Acme',text:'acme.example'},false]);
 assert.match(input.cardTemplate,/^<!doctype html>/);assert.match(input.cardTemplate,/"template":"checklist","color":"#1e40af"/);
 const identity={kind:'run',userId:'1',displayName:'Team Agent',agent:f.s.p.agents.agent,run:{run:{id:c.run.pluginRunId,subjectKind:'nocoreachTask',subjectId:`1:1:${c.run.id}`}}};
 const ids=[];for(let i=1;i<=7;i++)ids.push((await f.s.business.file(identity,new File([Buffer.from('png')],`card-${i}.png`,{type:'image/png'}))).id);
 // The result has to name one uploaded image per card, its own run's.
 const submit=v=>f.s.business.submit(identity,JSON.stringify({ok:true,report:{kind:'xhsCards',sources:[],asOf:'2026-11-16',uncertainties:[]},...v}));
 await assert.rejects(submit({content:xhsResult(),cards:{images:ids.slice(1)}}),e=>e.status===422&&/\b7\b.*\b6\b/.test(e.message));
 await assert.rejects(submit({content:xhsResult(),cards:{images:[...ids.slice(1),randomUUID()]}}),e=>e.status===422);
 await assert.rejects(submit({content:'## Title\nOnly a title',cards:{images:ids}}),e=>e.status===422);
 await assert.rejects(submit({content:xhsResult(),cards:{images:ids,overflow:[9]}}),e=>e.status===422);
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:xhsResult(),cards:{images:ids,overflow:[]}});
 let d=await f.view();const out=output(d);
 assert.deepEqual(out.cards.images.map(x=>x.id),ids);assert.equal(out.cards.sections,4);assert.deepEqual(out.cards.colors,['#1e40af','#f8fafc','#0f172a']);assert.deepEqual(out.cards.overflow,[]);
 assert.deepEqual(d.work.images,ids);assert.ok([...media.files.values()].every(x=>x.taskId==='1'),'linked to the task');
 // The set is in English, so its cards are counted in words (2026-11-24).
 assert.deepEqual(d.repurpose.checks[out.id].map(x=>[x.key,x.ok]),[['workshop.check.sectionsAll',true],['workshop.check.coverWithinWords',true],['workshop.check.cardsWithin',true],['workshop.check.colorsWithin',true],['workshop.check.noOverflow',true],['workshop.check.cardWordsWithin',true]]);
 // The set keeps the style it was drawn in; the task page gets the brand kit's style now, with its logo, to draw edits.
 assert.deepEqual([out.cards.style.template,out.cards.style.color,out.cards.style.logo],['checklist','#1e40af',false]);
 assert.deepEqual([d.repurpose.cardStyle.template,d.repurpose.cardStyle.color],['checklist','#1e40af']);
 // Edit directly: the text of card 2 changes and the reviewer's browser draws every card again.
 const editedText=xhsResult().replace('# Step 1\nOne owner for every request.','# Step 1\nEvery request has one owner.'),drawn=Array.from({length:7},(_,i)=>media.personImage('1',`card-0${i+1}.png`));
 const edit=body=>f.command('editStageOutput',{stageKey:'accept',artifactId:out.id,...body});
 await assert.rejects(edit({content:xhsResult(6),cards:{images:drawn.slice(1)}}),e=>e.status===409,'a card fewer');
 await assert.rejects(edit({content:editedText.replace('# Follow Acme','Layout: text\n# Follow Acme').replace('Layout: end\n',''),cards:{images:drawn}}),e=>e.status===409,'another layout');
 await assert.rejects(edit({content:editedText,cards:{images:drawn.slice(1)}}),e=>e.status===409,'an image short');
 await assert.rejects(edit({content:editedText,cards:{images:ids}}),e=>e.status===409,'the Agent’s images');
 await assert.rejects(edit({content:editedText}),e=>e.status===409,'no images');
 await assert.rejects(edit({content:editedText,cards:{images:Array.from({length:7},(_,i)=>media.personImage('1',`card-4-5-0${i+1}.png`,1350))}}),e=>e.status===409,'drawn at 4:5 for a Xiaohongshu set');
 d=await edit({content:editedText,cards:{images:drawn,overflow:[2,9]}});
 const second=output(d);assert.notEqual(second.id,out.id);
 assert.deepEqual(second.cards.images.map(x=>x.id),drawn);assert.deepEqual(second.cards.edited,[2]);assert.deepEqual(second.cards.overflow,[2]);
 assert.deepEqual(second.cards.colors,['#f8fafc','#0f172a']);assert.equal(second.cards.sections,4);assert.equal(second.cards.style.template,'checklist');
 assert.ok(d.work.images.includes(drawn[0])&&d.work.images.includes(ids[0]),'both versions’ images readable');
 assert.deepEqual(d.work.history.filter(e=>e.action==='editStageOutput').map(e=>e.cards),[[2]]);
 assert.deepEqual(d.repurpose.checks[second.id].find(x=>x.key==='workshop.check.overflow')?.params,{0:'2'});
 d=await f.command('approveStage',{stageKey:'accept',artifactId:second.id});assert.equal(d.work.stage,'done');
 // A run of another form cannot upload images.
 const g=fixture(undefined,{createdBy,work:{...__model.projectWork({evidence:{createdBy}}),repurpose:{...repurpose,form:'x'}}});await connectAgent(g);g.s.p.taskAttachments=fakeCardImages();
 await g.command('startTask',{playbookId:'x-posts'});const gc=await claim(g);
 await assert.rejects(g.s.business.file({...identity,run:{run:{id:gc.run.pluginRunId,subjectKind:'nocoreachTask',subjectId:`1:1:${gc.run.id}`}}},new File([Buffer.from('png')],'card.png',{type:'image/png'})),e=>e.status===409);
});

// Carousel (2026-11-24): Instagram's and LinkedIn's places run their own playbook with the template drawn at 4:5, keep
// the set's ratio from the images' height, turn down a set of two sizes, check the place's own text, and Edit directly
// takes only 4:5 images for them.
test('Carousel places: Instagram and LinkedIn draw at 4:5, keep the ratio, check their own text and edit at 4:5',async()=>{
 const caption='Five people or fewer? Start with how your team works.\n\nThe full comparison is at the link in bio.';
 const cards=n=>Array.from({length:n},(_,i)=>i===n-1?[`## Card ${n}`,'Layout: end','# Follow Acme','acme.example']:[`## Card ${i+1}`,`Sections: ${Math.min(i+1,2)}`,`# Step ${i+1}`,'One owner for every request.']).flat();
 for(const [form,playbookId,kind,content,n] of [['instagram','instagram-carousel','instagramCards',['## Body',caption,'## Hashtags','#projectmanagement #smallteams #acme',...cards(8)].join('\n'),8],['linkedin-carousel','linkedin-carousel','linkedinCards',['## Title','Picking a PM tool','## Body','Most small teams pick a tool by its feature list.',...cards(6)].join('\n'),6]]){
  const repurpose={form,source:{kind:'article',url:'https://example.com/blog/tools',title:'Picking a PM tool'}},createdBy={id:'1',name:'Tester'};
  const f=fixture(undefined,{createdBy,work:{...__model.projectWork({evidence:{createdBy}}),repurpose}});await connectAgent(f);
  f.state.nrSnapshots.push({id:9001,key:f.s.key('source','1','1'),payload:{body:'## Why\nOne inbox.\n\n## How\nTwo tables.',locale:'en-US',readAt:'2026-11-24T00:00:00Z'}});
  f.s.p.workshop={brand:async()=>({revision:1,community:null,cards:{template:'editorial',color:'#1e40af'}})};
  const media=fakeCardImages(1350);f.s.p.taskAttachments=media;
  await assert.rejects(f.command('startTask',{playbookId:'xhs-cards'}),e=>e.status===409,`${form}: another place's playbook`);
  await f.command('startTask',{playbookId});
  const c=await claim(f),input=c.run.input;
  assert.equal(input.resultKind,kind);assert.match(input.cardTemplate,/<meta name="card-size" content="1080x1350">/);
  const identity={kind:'run',userId:'1',displayName:'Team Agent',agent:f.s.p.agents.agent,run:{run:{id:c.run.pluginRunId,subjectKind:'nocoreachTask',subjectId:`1:1:${c.run.id}`}}};
  const upload=name=>f.s.business.file(identity,new File([Buffer.from('png')],name,{type:'image/png'})).then(x=>x.id);
  const ids=[];for(let i=1;i<=n;i++)ids.push(await upload(`card-${i}.png`));
  // One image drawn at 3:4 among 4:5 ones: the set has two sizes.
  await assert.rejects(f.s.acceptAgentResult('1',c.run.pluginRunId,{taskId:'1',runId:c.run.id,ok:true,content,cards:{images:[await upload('card-1@3x4.png'),...ids.slice(1)]}}),e=>e.status===409&&/1080×1350/.test(e.message),`${form}: two sizes`);
  await finish(f,{taskId:'1',runId:c.run.id,ok:true,content,cards:{images:ids,overflow:[]}});
  const d=await f.view(),out=output(d);
  assert.equal(out.cards.ratio,'4:5');assert.equal(out.cards.images.length,n);
  const checks=d.repurpose.checks[out.id].map(x=>[x.key,x.ok]);
  assert.ok(checks.every(([,ok])=>ok),`${form}: ${JSON.stringify(checks)}`);
  assert.deepEqual(checks.map(([k])=>k).filter(k=>/hashtags|caption|docTitle|postText|pages|cards(Within|Out)/.test(k)),form==='instagram'?['workshop.check.cardsWithin','workshop.check.hashtagsWithin','workshop.check.captionNoLink']:['workshop.check.pagesWithin','workshop.check.docTitleWithin','workshop.check.postTextWithin']);
  // Edit directly: drawn again at 4:5, never at 3:4.
  const edit=images=>f.command('editStageOutput',{stageKey:'accept',artifactId:out.id,content:content.replace('# Step 1\n','# Step one\n'),cards:{images}});
  await assert.rejects(edit(Array.from({length:n},(_,i)=>media.personImage('1',`card-0${i+1}.png`,1440))),e=>e.status===409,`${form}: 3:4 images`);
  const second=output(await edit(Array.from({length:n},(_,i)=>media.personImage('1',`card-0${i+1}.png`,1350))));
  assert.deepEqual([second.cards.ratio,second.cards.edited],['4:5',[1]]);
 }
});

// Content workshop (2026-11-13): a task made from an article runs its form's playbook only, the Agent gets the source
// and the place, NocoReach checks the text itself, approving completes it (no knowledge, no next playbook), and
// Reopen for review takes it back to the review step.
test('Content workshop task: the form playbook only, source in the run, checks from the text, approval completes, reopen returns to review',async()=>{
 const repurpose={form:'community',source:{kind:'article',url:'https://example.com/blog/tickets',title:'Tickets in an afternoon'},destination:{kind:'reddit',subreddit:'selfhosted',discussions:12,weeks:4}},createdBy={id:'1',name:'Tester'};
 const f=fixture(undefined,{createdBy,work:{...__model.projectWork({evidence:{createdBy}}),repurpose}});await connectAgent(f);
 f.state.nrSnapshots.push({id:9001,key:f.s.key('source','1','1'),payload:{body:'## Why\nOne inbox for everything.\n\n## How\nTwo tables and a form.',locale:'en-US',readAt:'2026-11-13T00:00:00Z'}});
 await assert.rejects(f.command('startTask',{playbookId:'x-posts'}),e=>e.status===409,'another form');
 await assert.rejects(f.command('startTask',{playbookId:'change-research'}),e=>e.status===409,'not a workshop playbook');
 await assert.rejects(f.command('reopenReview'),e=>e.status===409,'nothing to reopen yet');
 let d=await f.command('startTask',{playbookId:'community-post'});assert.equal(d.work.playbook.form,'community');
 const c=await claim(f);assert.equal(c.run.input.resultKind,'communityPost');assert.equal(c.run.input.repurpose.destination.subreddit,'selfhosted');assert.match(c.run.input.repurpose.body,/Two tables/);
 const body='I work on Synthetic, so take this with that in mind. Our support team of four answered every request from one shared inbox, and nothing had an owner. We moved it to two tables and a public form in an afternoon; here is the setup, what broke in the first week and what we would do again.';
 await finish(f,{taskId:'1',runId:c.run.id,ok:true,content:['## Title','We replaced our support inbox with a self-hosted ticket table','','## Body','Sections: 1-2',body,'','## Rules','- Disclose your affiliation','- No link-only posts'].join('\n')});
 d=await f.view();assert.equal((await f.stage()).key,'accept');
 assert.deepEqual(d.repurpose.checks[output(d).id].map(x=>[x.key,x.ok]),[['workshop.check.bodyComplete',true],['workshop.check.identityBrand',true],['workshop.check.titleWithin',true],['workshop.check.rulesRead',true]]);
 await assert.rejects(f.command('approveStage',{stageKey:'accept',artifactId:output(d).id,next:'new-doc'}),e=>e.status===409,'nothing follows');
 const saveDelivery=vi.fn();f.s.p.knowledge={saveDelivery};
 d=await f.command('approveStage',{stageKey:'accept',artifactId:output(d).id});
 assert.equal(d.work.stage,'done');assert.equal(d.work.nextTaskId,undefined);assert.equal(saveDelivery.mock.calls.length,0,'not saved to the knowledge base');
 d=await f.command('reopenReview');assert.equal(d.work.stage,'flow');assert.equal((await f.stage()).key,'accept');assert.equal(output(d).approvedAt,undefined);
 d=await f.command('approveStage',{stageKey:'accept',artifactId:output(d).id});assert.equal(d.work.stage,'done');
 // A task from anywhere else never runs a Content workshop playbook.
 const g=fixture();await connectAgent(g);await assert.rejects(g.command('startTask',{playbookId:'x-posts'}),e=>e.status===409);
});
