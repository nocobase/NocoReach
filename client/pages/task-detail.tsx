import { formatDate, formatDateTime, joinList } from '#lib/format';
import { Skeleton } from '#components/ui/skeleton';
import {matchesObservation} from '../../shared/result-comparison.js';
import {shownInActivity} from '../../shared/task-activity.js';
import {languageRestoreProblem,nextVersion,previousVersion,writtenByHand,type RestoredFrom} from '../../shared/article-versions.js';
import {RESTART_ACTION,attemptOf,playbookChangeBlock,sameAttempt,sinceRestart} from '../../shared/playbook-change.js';
import { mockSettingsAvailable } from '../../app-plugins/nocoreach-mock/client/index.js';
import { localizeWorkSnapshots, namedPlaybook, recordedStages, type PlaybookOrigin } from './playbook-snapshot';
import { reportDate } from './task-detail/material-notices.js';
import { TechnicalDetails } from './task-detail/technical-details.js';
import { useTechnicalDetails, type TechnicalTab } from './task-detail/technical-state.js';
import { failureOf, failureStreak, sentences } from './task-detail/failure-model.js';
import { EvidenceDialog } from './task-detail/evidence.js';
import { taskEvidence, whyText } from './task-detail/evidence-model.js';
import { VisibleChanges } from './task-detail/visible-changes.js';
import { DeliveryDialog, DeliverySummary, HandoffLanguage, PageList, PrimaryLanguage, WhereField } from './task-detail/article-start.js';
import { defaultLocales, inPlaceLocales } from '../../shared/article-publishing.js';
import { PagePicker, RestNotice } from './task-detail/start-pages.js';
import { linkText, type SiteHit } from './task-detail/page-hits.js';
import { request } from './strategy/service';
import type { StrategyState } from './strategy/model';
import { PlaybookDrawer } from './task-detail/playbook-drawer.js';
import { choicePlace } from './task-detail/step-place.js';
import { StartedCard } from './task-detail/started-card.js';
import { startBrief } from './task-detail/started-model.js';
import { ArticleReview } from './task-detail/article-review.js';
import { ArticleEditActions, ArticleEditFields, RequestChangesBox } from './task-detail/article-edit.js';
import { editedLine, editsLine, reviewedArticle, shownLocale, unversionedEdits, unversionedLine } from './task-detail/article-edit-model.js';
import { articleBarSteps, articleProgress, languageName, languageNames, restoreReason, versionText, writingLocales, type ArticleBarStep } from './task-detail/article-step-model.js';
import { CardHint, LanguageFoot, PrimaryChangedBanner } from './task-detail/article-card.js';
import { ArticleEditContext, useArticleEdit, useArticleEditSession, useArticleSubmit, type ArticleEditSession } from './task-detail/article-edit-session.js';
import { CmsRows, ConflictBody, DriftNotice, PendingButton, TargetRows } from './task-detail/article-release.js';
import { againstPrevious, articleLanguages, canRebase, cmsLink, conflictHeading, defaultDelivery, handoffTarget, deliveryPlan, exportingNames, failedSub, fieldLabel, joinNames, missingDrafts, otherLanguages, pageUrlsOf, pagesToStart, publishingTitle, pushesDraft, reviewRound, soleConflict, startPages, type ArticleFound, type DeliveryChoice, type PageGroup } from './task-detail/article-model.js';
import { localeName } from './article-targets-api';
import { TaskMedia } from './task-detail/media.js';
import { RepurposeResult } from './task-detail/repurpose-result.js';
import { XhsCardEditor, XhsDoneTools, carouselDoneNote, type CardSelection } from './task-detail/xhs-cards.js';
import { drawnBySkill } from '../../shared/xhs-card.js';
import { cardToEdit, isCarouselForm } from '../../shared/repurpose.js';
import { repurposeReviewTitle } from './workshop/model.js';
import { TaskProperties } from './task-detail/task-properties.js';
import { TaskNumbers } from './task-detail/task-numbers.js';
import { Card, Clamped, Field } from './task-detail/layout.js';
import { GAP, text } from './task-detail/styles.js';
import { TaskStatusTag, TaskStandingTag } from './task-status-tag';
import { choiceRepo, MAX_TASK_PAGES, startAgent, startBlockers, type StartBlocker } from '../../shared/task-start.js';
import { linkedPagesOf } from '../../shared/linked-pages.js';
import { pageKey } from '../../shared/page-identity.js';
import { MarkdownEditor } from './task-detail/markdown-editor.js';
import { AttachButton, ComposerDocuments, ComposerImages, ImageProblem, MessageDocuments, MessageImages } from './task-detail/task-images.js';
import { TaskImageContext, readMessageFiles, useComposerFiles } from './task-detail/task-images-model.js';
import { TASK_FILES_PER_MESSAGE } from '../../shared/task-images.js';
import { hasTaskAgent, type PartialResult } from './task-execution-types';
import { SnoozeDialog, SnoozedCard } from './task-detail/task-snooze.js';
import { useMessageState, getCurrentLocale, $t, $tj, $legacyText } from "#i18n";
import {createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {refreshNavBadges} from '#components/app-shell/nav-badges';
import {Outlet,useNavigate,useSearchParams} from 'react-router';
import {createUuid,useNavigationGuard,usePageBreadcrumb} from '@nocobase/app-client';
import {Comparison} from './results/comparison.js';
import {nocobaseClient as api,NocoReachHttpError} from "#lib/nocoreach-api";
import {Shapes,History,Languages,BookOpen,CirclePlay,Lock,Archive,ArchiveRestore,Play,Bot,Check,RotateCcw,AlertCircle,Link2,UserRound,Rocket,Pencil,ArrowRightLeft,Move,FileText,GitMerge,Globe,Search,ExternalLink,Users,Square,Undo2,Loader2,MoreHorizontal,Code2,ChevronRight,TriangleAlert,CircleCheck,Sparkles,CircleAlert,Hand,Clock,ChartLine,Upload} from 'lucide-react';
import {ActorAvatar} from '#components/reach/actor';
import {Tag} from '#components/reach/tag';
import {InfoTip} from '#components/reach/info-tip';
import {PageContainer} from '#components/reach/page';
import {Reveal} from '#components/reach/reveal';
import {Button} from '#components/ui/button';
import {Input} from '#components/ui/input';
import {Textarea} from '#components/ui/textarea';
import {InputGroup,InputGroupAddon,InputGroupTextarea} from '#components/ui/input-group';
import {Select,SelectContent,SelectGroup,SelectItem,SelectLabel,SelectTrigger,SelectValue} from '#components/ui/select';
import {cn} from '#lib/utils';
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '#components/ui/dialog';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuCheckboxItem,DropdownMenuItem,DropdownMenuSeparator,DropdownMenuSub,DropdownMenuSubTrigger,DropdownMenuSubContent} from '#components/ui/dropdown-menu';
import {TaskDraftScope,TaskDraftRecovery} from './task-detail/drafts.js';
import type {TaskPageContext} from './task-detail/reader-context.js';
import {useTaskDraft,useTaskDraftStatus} from './task-detail/draft-store.js';
import {DocReader,Markdown} from './doc-view';
import {effectItems,effectLine,effectPages,type EffectResult} from './effect-model';
import {closeCommand,canReopen,closedWhen,reopenHint,restartOf,getCloseConfirm,closedLabel,isClosed,isSnoozed,type TaskData as Data,type Work,type Artifact,type PullRequestInfo} from './task-execution-types';
import {playbookRequest,playbookNameOf,localizePlaybookList,getCategories,startableCategories,getStageExecutor,stageName as displayStageName,stageLabel,stagesFor,readsOnly,withoutRepo,eventText,type PlaybookList,type Stage} from './playbook-model';
import {translatesArticle} from '../../shared/playbook-catalog';
import './strategy/strategy.css';
import './reach-workspace.css';
import './task-execution.css';
import './task-detail.css';
import {confirmAction} from '#components/reach/confirm';
import {CONTENT_WORKSHOP} from '#lib/features';
import {useMe} from './me';
import {parseReplies,ReplyDrafts,REPLY_PLAYBOOK} from './reply-drafts';
// Community reply drafts: the drafts as cards with Copy reply (reply-drafts.tsx); other documents as text.
const repliesOf=(w:Work,content?:string)=>(w.playbook?.id===REPLY_PLAYBOOK||w.flow?.id===REPLY_PLAYBOOK)&&content?parseReplies(content):[];
// Whether you can do this task's steps (2026-10-08): its owner and administrators can; other members read it and leave a message.
const TaskAccess=createContext<{allowed:boolean;self:boolean;owner:string}>({allowed:true,self:true,owner:''});
type Update=(command:string,body?:object)=>Promise<Data|undefined>;
// What the cards can ask of the rest of the page (2026-10-23 user request: actions instead of directions such as "change
// the Agent above"): open the Agent picker in Properties, focus the message to the Agent, choose the related page, and
// complete the current step by hand (asked from the task menu, carried out by the card that holds the form), go to
// the task an accepted document was handed over to, and change the playbook while it can change.
// The version open in the version reader (`viewing`, from Activity, a language's versions or a done step) and the
// article card's language tab (2026-11-30): a done step in the header opens the card on its language.
type Viewing={artifact:Artifact;locale?:string};
const TaskActions=createContext<{pickAgent:()=>void;messageAgent:()=>void;choosePage:()=>void;askManual:()=>void;manualAsk:number;handedOver:(taskId:string)=>void;snooze:()=>void;showVersions:()=>void;versionsAsk:number;changePlaybook?:()=>void;viewing?:Viewing;openVersion:(v?:Viewing)=>void;articleTab:string;setArticleTab:(locale:string)=>void}>({pickAgent:()=>undefined,messageAgent:()=>undefined,choosePage:()=>undefined,askManual:()=>undefined,manualAsk:0,handedOver:()=>undefined,snooze:()=>undefined,showVersions:()=>undefined,versionsAsk:0,openVersion:()=>undefined,articleTab:'',setArticleTab:()=>undefined});
type Member={id:string;name:string};
type Run=Data['runs'][number];
// Why a run failed and what to do (task-detail/failure-model.ts). Trying again cannot help these until someone signs in,
// fixes the setup or picks another Agent (2026-10-21 user report: the card pushed Try again for a tool that was not
// signed in), so it stays available but not as the main action.
const NO_RETRY=new Set(['toolLogin','setup','model','missingTool','toolSignIn']);
const call=<T,>(projectId:number,taskId:string,action:string,body:object={})=>api.action<T>('nrTaskWork',action,{method:'POST',body:{projectId:String(projectId),taskId,...body},unwrap:'data'});
// Tasks run by a playbook (new tasks, and tasks started with a flow) use this page; older step-plan tasks keep theirs.
export function isPlaybookTask(d:Data){const w=d.work;return Boolean(w.playbook||w.flow)||(w.stage==='plan'&&!w.plan&&!w.simple);}
const when=(iso?:string)=>iso&&!Number.isNaN(Date.parse(iso))?formatDateTime(iso):'';
// Agent text often carries machine timestamps (2026-10-16T10:03:33.905Z); show them as the rest of the page does.
const humanTimes=(text:string)=>text.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g,m=>when(m)||m);
const active=(r:Run)=>r.status==='queued'||r.status==='running';
function since(iso:string){const m=Math.max(0,Math.round((Date.now()-Date.parse(iso))/60000));return Number.isNaN(m)||m<1?$t('taskDetail.under1Min'):$t('taskDetail.min',{0:m});}
const pathOf=(u:string)=>{try{const x=new URL(u);return x.pathname+x.search;}catch{return u;}};
const PageLinks=({pages}:{pages:string[]})=>pages.length?<ul className="nr-td-live-pages">{pages.map(u=><li key={u}><a className="nr-link" href={u} target="_blank" rel="noreferrer">{pathOf(u)}<ExternalLink aria-hidden="true"/></a></li>)}</ul>:null;
// A long document is read at a comfortable line length inside the full-width card.
const Reading=({children}:{children:ReactNode})=><div className="max-w-[45em] min-w-0">{children}</div>;
// Task page for the people who run marketing (2026-10-16 user decision): it answers three questions, each once —
// why the task exists (header), what it needs from you now (the stage card, which changes with the step and becomes
// the result after going live), and what has happened (activity). Developer material — pull requests, code, checks,
// Runner and model details, the execution transcript — is behind Technical details.
export function TaskDetail({projectId,taskId,initial}:{projectId:number;taskId:string;initial:Data}){
 const images=useMemo(()=>({projectId,taskId}),[projectId,taskId]);
 return <TaskImageContext.Provider value={images}><TaskDraftScope scope={`${projectId}:${taskId}`}><TaskDetailContent key={`${projectId}:${taskId}`} projectId={projectId} taskId={taskId} initial={initial}/></TaskDraftScope></TaskImageContext.Provider>;
}
function TaskDetailContent({projectId,taskId,initial}:{projectId:number;taskId:string;initial:Data}){
 const {dirty,clear}=useTaskDraftStatus();
 const [storedData,setStoredData]=useState<Data>(initial),[busy,setBusy]=useState(false),[error,setError]=useMessageState(''),[rawPlaybooks,setRawPlaybooks]=useState<PlaybookList>(),[members,setMembers]=useState<Member[]>([]),[membersLoaded,setMembersLoaded]=useState(false);
 const [resultParams]=useSearchParams();
 const data={...storedData,work:localizeWorkSnapshots(storedData.work)};
 const list=localizePlaybookList(rawPlaybooks);
 // Keep the submitting instance mounted so its response updates the visible task revision.
 useNavigationGuard(()=>!busy);
 const pending=useRef(false),op=useRef({key:'',id:''});
 const w=data.work,runActive=data.runs.some(active);
 // An article release moves on in the background (publishing, export): keep the card current while it does.
 const releasePolling=w.release?.state==='publishing'||w.release?.state==='exporting';
 // The playbook chosen in the start card; the header's steps follow it before the task starts.
 const [pick,setPick]=useState(w.playbookId||data.playbookDefault||'optimize-page');
 const [evidenceOpen,setEvidenceOpen]=useState(false),[snoozeOpen,setSnoozeOpen]=useState(false),[pageOpen,setPageOpen]=useState(false),[agentPicker,setAgentPicker]=useState(false),[manualAsk,setManualAsk]=useState(0),[versionsAsk,setVersionsAsk]=useState(0),[handedTo,setHandedTo]=useState<string>();
 const [viewing,openVersion]=useState<Viewing>(),[articleTab,setArticleTab]=useState('');
 // Change playbook (shared/playbook-change.ts): the playbook chosen on the start card shown in place of the current one.
 const [changing,setChanging]=useState(false),[repick,setRepick]=useState('');
 // Accept and start lands on the new task (2026-10-24 user report: the person stayed on the old one and could not tell
 // whether the next one had started), once the request has settled so the page's leave guard lets it go.
 const navigate=useNavigate();
 useEffect(()=>{if(handedTo&&!busy)void navigate(`/actions/${handedTo}`);},[handedTo,busy,navigate]);
 useEffect(()=>{void playbookRequest<PlaybookList>('list',projectId).then(setRawPlaybooks).catch(()=>undefined);void call<Member[]>(projectId,taskId,'members').then(m=>setMembers(Array.isArray(m)?m:[])).catch(()=>undefined).finally(()=>setMembersLoaded(true));},[projectId]);
 useEffect(()=>{if(!runActive&&!releasePolling)return;const t=setInterval(()=>{if(!pending.current)void call<Data>(projectId,taskId,'get').then(next=>{setStoredData(next);setError('');}).catch(()=>setError(() => ($t('taskDetail.runStatusTemporarilyUnavailableRetry'))));},2500);return()=>clearInterval(t);},[runActive, releasePolling, projectId, taskId, setError]);
 // A message the box at the bottom of Activity failed to send says why beside the box, where the person is writing.
 const [composerFailed,setComposerFailed]=useState(false);
 const update:Update=async(command,body={})=>{if(pending.current)return;pending.current=true;setBusy(true);setError('');setComposerFailed(false);const key=JSON.stringify([data.work.revision,command,body]);if(op.current.key!==key)op.current={key,id:crypto.randomUUID()};
  try{const d=await call<Data>(projectId,taskId,'advance',{revision:data.work.revision,requestId:op.current.id,command,...body});setStoredData(d);refreshNavBadges();return d;}catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('common.operationFailed')));
   // A conflict means the page is behind the server (an Agent removed, another window's change): reload the task so
   // what it offers next is current. The message stays until the next command succeeds.
   if(e instanceof NocoReachHttpError&&e.status===409)void call<Data>(projectId,taskId,'get').then(setStoredData).catch(()=>undefined);}finally{pending.current=false;setBusy(false);}};
 const index=w.stageIndex||0,stage=w.flow?.stages[index],started=Boolean(w.flow),done=w.stage==='done';
 const draftScope=!started?'start':JSON.stringify([w.flow?.id,w.flow?.version,index,stage?.key,w.results[index-1]?.id]);
 const runs=[...data.runs].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
 const {me,can}=useMe(),creator=(data.task.evidence as {createdBy?:{id?:string;name?:string}}|undefined)?.createdBy,ownerId=w.humanOwnerId||creator?.id;
 const access={allowed:can(ownerId),self:!ownerId||!me?.id||String(ownerId)===me.id,owner:w.humanOwnerName||creator?.name||$t('common.owner')};
 // Offered to whoever may start the task while no Agent run is queued or running and nothing is published; the start
 // card comes back with the playbook started with preselected, and Cancel changes nothing.
 const original=w.playbook?.id||w.flow?.id||'',changeable=access.allowed&&!playbookChangeBlock(w,data.runs),restarting=changing&&changeable;
 useEffect(()=>{if(!changeable)setChanging(false);},[changeable]);
 const actions=useMemo(()=>({manualAsk,askManual:()=>setManualAsk(n=>n+1),choosePage:()=>setPageOpen(true),
  pickAgent:()=>{document.getElementById('task-agent-menu')?.scrollIntoView?.({block:'center'});setAgentPicker(true);},
  messageAgent:()=>{const box=document.getElementById('nr-composer');box?.scrollIntoView?.({block:'center'});box?.focus();},handedOver:setHandedTo,snooze:()=>setSnoozeOpen(true),
  // The article's versions are Activity's lines (2026-11-04): all of them shown, and Activity brought into view.
  versionsAsk,showVersions:()=>setVersionsAsk(n=>n+1),
  changePlaybook:changeable?()=>{setRepick(original);setChanging(true);}:undefined,viewing,openVersion,articleTab,setArticleTab}),[manualAsk,versionsAsk,changeable,original,viewing,articleTab]);
 // The edits to an article under review, shared by its card, its full-screen page and Activity's message box.
 const articleEdit=useArticleEditSession({projectId,taskId,data,allowed:access.allowed,update});
 const title=restarting?shownTitle(data,list?.playbooks.find(x=>x.id===repick),w.playbook):shownTitle(data,started?undefined:list?.playbooks.find(x=>x.id===pick));
 const no=(data.task.evidence as {no?:number}|undefined)?.no,heading=no?`T-${no} ${title}`:title;
 // The trail leads back the way the user came: from Results with its filters, otherwise to the task board.
 usePageBreadcrumb(resultParams.has('resultDay')?[{label:$t('results.title'),to:`/results/${taskId}${resultParams.get('resultQuery')||`?day=${resultParams.get('resultDay')==='28'?28:7}`}`},{label:heading}]:[{label:$t('common.tasks'),to:'/actions'},{label:heading}]);
 // One skeleton for every state (2026-10-22 user decision): the two-line header, then the card for what to do now and
 // the activity on the left, and on the right why the task exists, its properties and its performance, always in that
 // order. Below 1280px the two columns become one: why, properties, now (with what the task was started with under it
// once it has started), performance, activity.
 return <TaskAccess.Provider value={access}><TaskActions.Provider value={actions}><ArticleEditContext.Provider value={articleEdit}><PageContainer className="nr-task-page">
  <TaskHeading data={data} title={title} list={list} pick={restarting?repick:pick} fresh={restarting} busy={busy} members={members} update={update} onPage={()=>setPageOpen(true)}/>
  <div className={cn('flex flex-col xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start',GAP)}>
   <div className={cn('contents xl:flex xl:min-w-0 xl:flex-col',GAP)}>
    <div className={cn('order-3 flex min-w-0 flex-col',GAP)}>
     {dirty&&<p role='status' className={cn(text.muted,'flex flex-wrap items-center gap-x-2')}>{$t('taskDetail.draftRetained')} <Button size='sm' variant='ghost' disabled={busy} onClick={()=>{void confirmAction({title:()=>($t('taskDetail.discardTaskDrafts',{0:data.task.title})),description:()=>($t('taskDetail.discardDraftWarning')),action:'taskDetail.discardDrafts'}).then(confirmed=>{if(confirmed)clear();});}}>{$t('taskDetail.discardDrafts')}</Button></p>}
     <TaskDraftRecovery activeScope={w.cancelledAt||w.archivedAt||done?undefined:draftScope}/>
     {error&&!composerFailed&&<p role="alert" className="nr-error">{error}</p>}
     {/* Snoozed (task-detail/task-snooze.tsx): named first; the card below stays usable and acting on it ends it. */}
     {isSnoozed(w)&&<SnoozedCard data={data} busy={busy} allowed={access.allowed} onChange={()=>setSnoozeOpen(true)} update={update}/>}
     {w.cancelledAt||w.archivedAt?<ClosedCard data={data} update={update} busy={busy}/>:!started?<TaskDraftScope scope='start'><StartCard data={data} list={list} pick={pick} setPick={setPick} update={update} reload={()=>call<Data>(projectId,taskId,'get').then(setStoredData)} busy={busy} projectId={projectId} taskId={taskId} onEvidence={()=>setEvidenceOpen(true)}/></TaskDraftScope>
      :restarting?<TaskDraftScope scope='restart'><StartCard data={data} list={list} pick={repick} setPick={setRepick} update={update} reload={()=>call<Data>(projectId,taskId,'get').then(setStoredData)} busy={busy} projectId={projectId} taskId={taskId} onEvidence={()=>setEvidenceOpen(true)} restart={{from:w.playbook?.name||w.flow?.name||'',original,onCancel:()=>setChanging(false),onDone:()=>setChanging(false)}}/></TaskDraftScope>
      :done?<DoneCard data={data} update={update} busy={busy}/>:<TaskDraftScope scope={draftScope}><CurrentCard key={draftScope} data={data} update={update} busy={busy} list={list} members={members}/></TaskDraftScope>}
     {/* What the task was started with (task-detail/started-card.tsx), read-only under the card for now, closed or not;
         left out while the start card is back for a change of playbook. */}
     {started&&!restarting&&<StartedCard data={data} list={list} projectId={projectId} taskId={taskId} onChangePlaybook={actions.changePlaybook}/>}
    </div>
    <ActivityCard data={data} update={update} busy={busy} members={members} membersLoaded={membersLoaded} error={composerFailed?error:''} onFailed={()=>setComposerFailed(true)}/>
   </div>
   <div className={cn('contents xl:flex xl:min-w-0 xl:flex-col',GAP)}>
    <WhyCard data={data} onEvidence={()=>setEvidenceOpen(true)}/>
    <TaskProperties data={data} members={members} allowed={access.allowed} busy={busy} runActive={runActive} className="order-2"
     agentLocked={!access.allowed?$t('taskDetail.ownerAdminChange'):closedLabel(w)?$t('taskDetail.taskClosed'):w.stage==='done'?$t('taskDetail.taskDone'):runActive?$t('taskDetail.taskQueuedRunningWaitFinish'):undefined}
     onOwner={userId=>void update('setOwner',{userId})} onAgent={async agentId=>Boolean(await update('setAgent',{agentId}))} agentPicker={agentPicker} onAgentPicker={setAgentPicker}/>
    {/* A Content workshop post has no page of its own to measure. */}
    {!w.repurpose&&<TaskNumbers data={data} projectId={projectId} taskId={taskId} className="order-4"/>}
   </div>
  </div>
  <TechnicalDetails data={data} projectId={projectId} taskId={taskId} runs={runs}/>
  <EvidenceDialog open={evidenceOpen} onClose={()=>setEvidenceOpen(false)} data={data} projectId={projectId} taskId={taskId}/>
  <SnoozeDialog projectId={projectId} open={snoozeOpen} onClose={()=>setSnoozeOpen(false)} data={data} busy={busy} update={update}/>
  {/* The article's reading page (task-detail/article-reader.tsx) covers this page and keeps its scroll position. */}
  <Outlet context={{data,update,busy,error,allowed:access.allowed,draftScope,crumb:no?`T-${no}`:data.task.title,heading} satisfies TaskPageContext}/>
  <Dialog open={pageOpen} onOpenChange={o=>{if(!o)setPageOpen(false);}}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{$t('taskDetail.relatedPages')}</DialogTitle></DialogHeader><PageLinkEditor data={data} projectId={projectId} taskId={taskId} busy={busy} update={update}/></DialogContent></Dialog>
 </PageContainer></ArticleEditContext.Provider></TaskActions.Provider></TaskAccess.Provider>;
}
// The header, two lines (2026-10-22 user decision): the title with its number in grey, the status and the task's menu;
// then the playbook's steps, the current one highlighted.
// An automatic title follows the playbook chosen on the start card, as the steps do, and is saved so when the task
// starts (server task-title.ts); previewed only in the language it was written in, so the two read the same. On a
// change of playbook, only while the title is still the one the playbook replaced (`from`) gave.
function shownTitle(data:Data,pb?:{name:string},from?:{name:string}){
 const auto=(data.task.evidence as {autoTitle?:{subject?:string;locale?:string}}|undefined)?.autoTitle;
 const titled=(p:{name:string})=>$t('taskTitle.auto',{0:p.name,1:auto?.subject||''}).slice(0,200);
 return pb&&auto?.subject&&(auto.locale||'zh-CN')===getCurrentLocale()&&(!from||data.task.title===titled(from))?titled(pb):data.task.title;
}
// While the start card is back for a change of playbook (`fresh`), the steps are the playbook chosen there, none started.
function TaskHeading({data,title,list,pick,fresh=false,busy,members,update,onPage}:{data:Data;title:string;list?:PlaybookList;pick:string;fresh?:boolean;busy:boolean;members:Member[];update:Update;onPage:()=>void}){
 const no=(data.task.evidence as {no?:number}|undefined)?.no,w=data.work,shown=fresh?unstarted(w):w,started=Boolean(shown.flow);
 const pb=started?undefined:list?.playbooks.find(x=>x.id===pick),stages=started?shown.flow!.stages:pb?stagesFor(pb):[];
 return <header className="flex flex-col gap-1.5">
  <div className="flex items-start justify-between gap-3">
   <h1 className={cn(text.title,'min-w-0 break-words')}>{no?<span className="mr-2 text-muted-foreground">T-{no}</span>:null}{title}</h1>
   <div className="flex shrink-0 items-center gap-1 pt-1.5"><TaskStatusTag work={w} status={(data.task as {status?:string}).status||''}/><MoreMenu data={data} busy={busy} members={members} update={update} onPage={onPage}/></div>
  </div>
  {stages.length>0&&<StepBar stages={stages} w={shown} draft={pushesDraft(data,shown.delivery)} data={fresh?undefined:data}/>}
 </header>;
}
// The playbook's steps as a row of tags, as before #241 (restored 2026-10-24 at the user's request): done ones ticked in
// green, the current one outlined (violet for a person's step, blue for the Agent's), the rest grey.
function StepBar({stages,w,draft,data}:{stages:Stage[];w:Work;draft:boolean;data?:Data}){
 const {self,owner}=useContext(TaskAccess),{openVersion,setArticleTab}=useContext(TaskActions),started=Boolean(w.flow),done=w.stage==='done',index=w.stageIndex||0,closed=Boolean(closedLabel(w)),snoozed=isSnoozed(w);
 const label=(s:Stage)=>{const text=stageLabel(s,w,draft);if(s.kind!=='review'||self)return text;
  // A space where a Latin owner name meets Chinese or Japanese text ("Super Admin" before the review step).
  if(!text.startsWith($t('common.you')))return `${text} · ${owner}`;const rest=text.slice($t('common.you').length);
  return `${owner}${/[A-Za-z0-9]$/.test(owner)&&/^[\u3040-\u30ff\u3400-\u9fff]/.test(rest)?' ':''}${rest}`;};
 // An article task in several languages (2026-11-30): its primary and its other languages as steps of their own, named
 // with their languages; a done one opens the card, or the version reader, on its language and version.
 const split=data?articleBarSteps(stages,w):null;
 if(split&&data){
  const L=w.delivery?.locales||[],update=inPlaceLocales(w.delivery,w.article?.locales).length>0,A=split.find(x=>x.part==='primary')!.index;
  const cur=data.runs.filter(r=>r.stepId===stages[index]?.key&&sameAttempt(r,w)&&!r.planVersion).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  const failed=cur?.status==='failed'&&cur.error!=='cancelled';
  const who=self?$t('common.you'):owner;
  const name=(x:ArticleBarStep)=>{const langs=languageNames(x.locales||[]);if(!x.part)return stageLabel(stages[x.index],w,draft);
   if(x.kind==='agent')return $t('articleCard.agentStep',{0:x.part==='others'?$t(update?'articleCard.updateStep':'articleTask.translateStep'):x.name,1:langs});
   return $t('articleCard.reviewStep',{0:`${who}${/[A-Za-z0-9]$/.test(who)&&/^[\u3040-\u30ff\u3400-\u9fff]/.test(x.name)?' ':''}`,1:x.name,2:langs});};
  const artifacts=[...(data.artifacts||[]),...w.results.filter(Boolean) as Artifact[]],shownId=reviewedArticle(data)?.out.id;
  const jump=(x:ArticleBarStep)=>{const locale=x.locales?.[0]||L[0],id=x.part==='primary'?w.delivery?.translateFrom?.artifactId:w.release?.article?.artifactId||w.results[A]?.id,v=artifacts.find(a=>a.id===id);
   if(v&&v.id!==shownId){openVersion({artifact:v,locale});return;}
   setArticleTab(locale);document.getElementById(ARTICLE_REVIEW_ID)?.scrollIntoView?.({block:'start',behavior:'smooth'});};
  return <ol className="nr-td-stepbar flex flex-wrap items-center gap-1" aria-label={$t('common.progress')}>
   {split.map((x,i)=>{const st=x.state==='current'&&closed?'todo':x.state,red=st==='current'&&x.kind==='agent'&&failed,tag=<Tag tone={st==='done'?'green':red?'red':st==='current'&&!snoozed?(x.kind==='review'?'violet':'blue'):'grey'} icon={st==='done'?<Check/>:red?<AlertCircle/>:st==='current'&&snoozed?<Clock/>:undefined} dot={st==='current'&&!snoozed&&!red} className={st==='current'?'ring-1 ring-current':undefined}>{name(x)}</Tag>;
    return <li key={x.key} className="flex items-center gap-1" data-state={st} aria-current={st==='current'?'step':undefined}>
    {i>0&&<ChevronRight className="size-3 text-muted-foreground" aria-hidden="true"/>}
    {st==='done'&&x.part?<button type="button" className="rounded-full focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none" title={$t('articleCard.openStep')} onClick={()=>jump(x)}>{tag}</button>:tag}
   </li>;})}
  </ol>;
 }
 return <ol className="nr-td-stepbar flex flex-wrap items-center gap-1" aria-label={$t('common.progress')}>
  {stages.map((s,i)=>{const st=!started?'todo':done||i<index?'done':i===index&&!closed?'current':'todo';return <li key={s.key} className="flex items-center gap-1" data-state={st} aria-current={st==='current'?'step':undefined}>
   {i>0&&<ChevronRight className="size-3 text-muted-foreground" aria-hidden="true"/>}
   {/* While snoozed the current step is neutral, with the clock the status shows (2026-10-28). */}
   <Tag tone={st==='done'?'green':st==='current'&&!snoozed?(s.kind==='review'?'violet':'blue'):'grey'} icon={st==='done'?<Check/>:st==='current'&&snoozed?<Clock/>:undefined} dot={st==='current'&&!snoozed} className={st==='current'?'ring-1 ring-current':undefined}>{label(s)}</Tag>
  </li>;})}
 </ol>;
}
// ✦ Why: the reason in a sentence or two, with the evidence behind it (2026-10-22 user decision, as the website's demo
// card). While a change waits for review it answers why the change was made.
function WhyCard({data,onEvidence}:{data:Data;onEvidence:()=>void}){
 const w=data.work,started=Boolean(w.flow),why=whyText(data),evidence=taskEvidence(data),hasEvidence=Boolean(evidence.signals.length||evidence.brief||evidence.note||evidence.attachments||evidence.resultSource);
 // Before the task starts the brief is shown in full in the card on the left, with View evidence below it; a reason
 // that would only repeat the brief leaves the card out.
 const reason=(why.from==='brief'||why.from==='objective')&&!started?'':why.text;
 if(!reason&&(!started||!hasEvidence))return null;
 const stage=w.flow?.stages[w.stageIndex||0],out=w.results[(w.stageIndex||0)-1];
 const title=w.stage!=='done'&&!isClosed(w)&&stage?.kind==='review'&&Boolean(out?.pr||out?.article)?$t('taskDetail.whyChangeTitle'):$t('taskDetail.whyTitle');
 return <Card className="order-1" aria-label={title} title={<><Sparkles aria-hidden="true" className="size-4 shrink-0 text-agent"/>{title}</>}>
  {reason&&<div className="flex flex-col gap-1">
   <p className={cn(text.body,'leading-6')}>{why.from==='workshop'&&w.repurpose?.source.kind==='article'?$tj('workshop.whyArticle',{0:<a className="nr-link" href={w.repurpose.source.url} target="_blank" rel="noreferrer">{w.repurpose.source.title}</a>}):reason}</p>
   {(why.fact||why.more>0)&&<p className={cn(text.body,'leading-6')}>{why.fact}{why.more>0&&<span className="text-muted-foreground">{why.fact?' ':''}{$t('taskDetail.moreSignals',{0:why.more})}</span>}</p>}
  </div>}
  {hasEvidence&&<Button variant="link" size="sm" className="h-auto font-normal self-start p-0" onClick={onEvidence}>{$t('taskDetail.viewEvidence')}</Button>}
 </Card>;
}
// Everything a task's owner rarely needs: Technical details for engineers, the linked page, collaborators, closing.
function MoreMenu({data,busy,members,update,onPage}:{data:Data;busy:boolean;members:Member[];update:Update;onPage:()=>void}){
 const w=data.work,{allowed}=useContext(TaskAccess),{askManual,snooze}=useContext(TaskActions),tech=useTechnicalDetails(),cmd=allowed?closeCommand(w):null;
 // Snooze… (2026-10-28): while the task has not started or waits for a person, never once finished or closed, nor while
 // an Agent run is queued or running; a snoozed task changes its day from its own row instead.
 const snoozable=allowed&&!isClosed(w)&&w.stage!=='done'&&!isSnoozed(w)&&!data.runs.some(active);
 // Completing an Agent's step by hand is an escape hatch, not a card action (2026-10-23 user request): offered while
 // the step waits, has failed or is queued, never while the Agent is working on it.
 const stage=w.flow&&w.stage!=='done'&&!isClosed(w)?w.flow.stages[w.stageIndex||0]:undefined;
 const run=stage?.kind==='agent'?data.runs.filter(r=>r.stepId===stage.key&&r.planVersion===0&&sameAttempt(r,w)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0]:undefined;
 const manual=allowed&&stage?.kind==='agent'&&run?.status!=='running';
 // A finished Content workshop result goes back to review to be changed (reopenReview in service.ts).
 const reopen=allowed&&Boolean(w.repurpose)&&w.stage==='done'&&!isClosed(w);
 const hasCode=w.results.some(r=>r?.pr)||Boolean(w.release?.pr||w.revert?.url),technical=hasCode||data.runs.length>0;
 const collab=w.collaborators||[],collabIds=collab.map(c=>c.id),others=members.filter(m=>m.id!==w.humanOwnerId);
 if(!technical&&!allowed)return null;
 return <DropdownMenu><DropdownMenuTrigger render={<Button size="icon" variant="ghost" aria-label={$t('common.more')}><MoreHorizontal/></Button>}/>
  <DropdownMenuContent align="end" className="w-auto min-w-40">
   {technical&&<DropdownMenuItem onClick={()=>tech.open(hasCode?'result':'runs')}><Code2/>{$t('taskDetail.technicalDetails')}</DropdownMenuItem>}
   {manual&&<DropdownMenuItem disabled={busy} onClick={askManual}><Hand/>{$t('taskDetail.completeManually')}</DropdownMenuItem>}
   {allowed&&<DropdownMenuItem disabled={busy} onClick={onPage}><Link2/>{$t('taskDetail.relatedPages')}</DropdownMenuItem>}
   {allowed&&<DropdownMenuSub><DropdownMenuSubTrigger disabled={busy||!members.length}><Users/>{$t('taskDetail.collaborators')}</DropdownMenuSubTrigger>
    <DropdownMenuSubContent>{others.map(m=><DropdownMenuCheckboxItem key={m.id} checked={collabIds.includes(m.id)} onCheckedChange={on=>void update('setCollaborators',{userIds:on?[...collabIds,m.id]:collabIds.filter(x=>x!==m.id)})}>{m.name}</DropdownMenuCheckboxItem>)}{others.length===0&&<p className="nr-td-muted nr-td-menu-empty">{$t('taskDetail.noOtherMembers')}</p>}</DropdownMenuSubContent></DropdownMenuSub>}
   {reopen&&<DropdownMenuItem disabled={busy} onClick={()=>void update('reopenReview')}><RotateCcw/>{$t('workshop.reopen')}</DropdownMenuItem>}
   {(snoozable||cmd)&&<DropdownMenuSeparator/>}
   {snoozable&&<DropdownMenuItem disabled={busy} onClick={snooze}><Clock/>{$t('taskSnooze.menu')}</DropdownMenuItem>}
   {cmd&&<><DropdownMenuItem variant="destructive" disabled={busy} onClick={async()=>{if(cmd==='archiveTask'||(await confirmAction({title:() => ($t('common.closeTaskValueConfirmation',{0:data.task.title})),description:() => (getCloseConfirm()),action:'common.closeTask'})))void update(cmd);}}><Archive/>{$t('common.closeTask')}</DropdownMenuItem></>}
  </DropdownMenuContent></DropdownMenu>;
}
// The one card that holds what the task needs from you now: its title, a grey line and the actions in one row that
// stays in view while a long document or comparison scrolls under it; then its content. The section keeps the name of
// what it is (Needs you, Current progress, Done, Status) for assistive technology; the header already shows the status.
// `error` marks something that did not work (2026-10-23 user request: a failure read like any other text): a red mark
// before the title and a red edge on the card.
// `open` actions are for every reader of the task (a finished set's download and copy), not only whoever may act on it.
function StageCard({id,title,sub,at,children,actions,label=$t('common.needsAction'),spinning=false,error=false,open=false}:{id?:string;title:ReactNode;sub?:ReactNode;at?:string;children?:ReactNode;actions?:ReactNode;label?:string;spinning?:boolean;error?:boolean;open?:boolean}){
 const access=useContext(TaskAccess),time=at?when(at):'';
 return <Card id={id} sticky className={cn('nr-td-now scroll-mt-4',error&&'border-destructive/40')} aria-label={label} data-error={error||undefined}
  title={<>{spinning&&<Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"/>}{error&&<CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive"/>}{title}</>}
  sub={sub||time?<>{sub}{sub&&time?' · ':''}{time&&<time dateTime={at}>{time}</time>}</>:undefined}
  actions={actions&&(access.allowed||open?actions:<p className={cn(text.muted,'flex items-center gap-1.5')} data-locked=""><Lock aria-hidden="true" className="size-3.5 shrink-0"/>{$t('taskDetail.reviewsLeaveCommentBelow',{0:access.owner})}</p>)}>
  {children}
 </Card>;
}
// Shown in a card whose action needs an Agent when none can be used: the choice itself is in Properties.
const NeedsAgent=({data}:{data:Data})=>hasTaskAgent(data)||(data.agent?.options||[]).length===1?null:<p className="text-sm text-nr-ink-red">{(data.agent?.options||[]).length?$t('taskDetail.chooseAgentFirst'):$t('taskDetail.noTeamAccessibleRunnerAgents')}</p>;
// With no usable Agent saved on the task and exactly one available, that one is saved first, then `command` runs on
// the revision the save returned (the same rule as Start).
async function withUsableAgent(data:Data,update:Update,command:string,body:object={}){
 const options=data.agent?.options||[];let revision=data.work.revision;
 if(!hasTaskAgent(data)&&options.length===1){const d=await update('setAgent',{agentId:options[0].id});if(!d)return;revision=d.work.revision;}
 return update(command,{...body,revision});
}
// Before a task starts (2026-10-08 user decision: Hand off to agent only creates the task): what the Agent will get,
// the playbook (the one suggested at hand-off preselected) and a note; nothing runs until Start. A task an accepted
// document was handed over to is started with these defaults instead (2026-10-24) and shows this card only when one
// of them needs a person.
// Change playbook (2026-11-11, `restart`): the same card in place of the current one once the task has started. It reads
// the task as before its start, so where the new playbook's change goes is chosen again; the brief, pages, attachments,
// owner and Agent are the task's own. Confirming sends one request (restartWithPlaybook) that saves the Agent and the
// article with the change, so Cancel leaves the task as it was.
type Restart={from:string;original:string;onCancel:()=>void;onDone:()=>void};
const unstarted=(w:Work):Work=>({...w,flow:undefined,playbook:undefined,stage:'plan',stageIndex:undefined,step:0,results:[],delivery:undefined,release:undefined,pages:undefined,startedPages:undefined,repo:undefined});
function StartCard({data:task,list,pick,setPick,update,reload,busy,projectId,taskId,onEvidence,restart}:{data:Data;list?:PlaybookList;pick:string;setPick:(id:string)=>void;update:Update;reload:()=>Promise<unknown>;busy:boolean;projectId:number;taskId:string;onEvidence:()=>void;restart?:Restart}){
 const {allowed}=useContext(TaskAccess);
 const {clear}=useTaskDraftStatus();
 const data=restart?{...task,work:unstarted(task.work)}:task;
 // The steps the earlier playbook had approved, which the new one does not take over.
 const approved=restart?task.work.results.flatMap((r,i)=>r?.approvedAt&&!r.rejectedAt&&task.work.flow?.stages[i]?[task.work.flow.stages[i].name]:[]):[];
 const p=list?.playbooks.find(x=>x.id===pick),handoff=(data.task.evidence?.handoff as {playbook?:string;playbookOrigin?:PlaybookOrigin;content?:string}|undefined),brief=startBrief(data,false);
 const options=data.agent?.options||[],agent=startAgent(data),ready=agent.ready;
 // With exactly one Agent available nothing needs choosing: it is saved on the task as the start is confirmed.
 // Where the change goes (article-start.tsx, start-pages.tsx): shown for playbooks that change something; the choice
 // of target or repository only when the project has a publishing target.
 const changes=p?.kind==='build',articleChoice=Boolean(changes&&data.articleTargets?.length);
 // Translate into other languages (2026-10-25): an existing article, from its source language into the ones chosen.
 const translate=articleChoice&&translatesArticle(p);
 // A choice belongs to the playbook it was made for: another playbook starts again from its own default.
 const [choiceState,setChoiceState]=useState<DeliveryChoice&{playbook:string}>();
 const targetIds=(data.articleTargets||[]).map(t=>t.id);
 const choice=choiceState&&choiceState.playbook===pick&&(choiceState.target==='repo'||targetIds.includes(choiceState.target))?{...choiceState,also:choiceState.also.filter(x=>targetIds.includes(x))}:undefined;
 // Where it goes is decided by where the task's pages are (2026-10-21; every page, 2026-10-29), read by pagePlaces with
 // their titles rather than picked from hundreds of articles; Change is for exceptions.
 const pages=pageUrlsOf(data),pagesKey=pages.join('\n'),savedArticle=data.work.article?.articleId||'';
 const lookupKey=changes&&!savedArticle&&pagesKey?`${projectId}\n${taskId}\n${pagesKey}`:'';
 const [lookup,setLookup]=useState<{key:string;found:ArticleFound}>(),[choosing,setChoosing]=useState(false),[viewing,setViewing]=useState(false),[splitting,setSplitting]=useState(false),[splitError,setSplitError]=useMessageState('');
 useEffect(()=>{if(!lookupKey)return;const c=new AbortController(),urls=pagesKey.split('\n');
  void api.action<ArticleFound>('nrTaskWork','pagePlaces',{method:'POST',body:{projectId:String(projectId),taskId},unwrap:'data',signal:c.signal}).then(r=>{if(!c.signal.aborted)setLookup({key:lookupKey,found:r});},()=>{if(!c.signal.aborted)setLookup({key:lookupKey,found:{article:null,unchecked:true,pages:urls.map(url=>({url,unchecked:true}))}});});return()=>c.abort();},[lookupKey,projectId,taskId,pagesKey]);
 const found:ArticleFound|'finding'|undefined=!lookupKey?undefined:lookup?.key===lookupKey?lookup.found:'finding';
 const finding=found==='finding',known=finding?undefined:found,delivery=defaultDelivery(data,pick,known,translate),current=choice||delivery,plan:{ready:boolean;unlink:boolean;link?:{targetId:string;articleId:string};delivery?:unknown}=articleChoice?deliveryPlan(data,current,translate):{ready:true,unlink:false,delivery:undefined};
 // The pages this start changes and the ones it leaves to other tasks; a page that looks like an exported article not
 // found (T-55) starts the article search from its slug.
 const split=finding?{pages:pages.map(url=>({url})),rest:[]}:startPages(data,current,known),startWith=finding?undefined:pagesToStart(data,current,known),guess=known?.pages?.find(x=>x.guess)?.guess;
 const notice=known&&!known.article?guess?$t('taskPages.guessNotFound',{0:data.articleTargets?.find(t=>t.id===guess.targetId)?.name||guess.targetId}):$t(known.unchecked?'articleTask.matchUnavailable':'articleTask.noArticleForPage'):undefined;
 // No page known (2026-10-29): the card asks which page, until one is picked or the exception chosen in the dialog.
 const picking=articleChoice&&!translate&&!choice&&!pages.length&&!savedArticle&&current.mode==='existing';
 // Related pages (2026-12-02): more pages are added, and linked ones removed, in the same dialog as the task's menu
 // opens; a page picked here is linked to the task, so the lookup reads where every page is changed.
 const {choosePage}=useContext(TaskActions),linked=linkedPagesOf(data.work),editPages=allowed&&!translate&&<Button variant="link" size="sm" className="h-auto self-start p-0 font-normal" disabled={busy} data-edit-pages="" onClick={choosePage}>{$t(linked.length?'taskPages.editPages':'taskPages.addPages')}</Button>;
 // Changes go to (2026-10-29): with a second website repository or a publishing target beside one, the card offers them
 // all in one select; the repository serving the task's pages comes preselected. With several and none clear, the
 // person picks one before the start.
 const repos=data.agent?.repos||[],showWhere=Boolean(p?.kind==='build'&&!translate&&repos.length&&repos.length+(data.articleTargets?.length||0)>1);
 const repoRoute=current.target==='repo'?choiceRepo(data,current):null,repoMissing=Boolean(p?.kind==='build'&&current.target==='repo'&&repos.length>1&&!repoRoute?.repo),repoId=repos.length>1&&repoRoute?.repo?repoRoute.repo.id:undefined;
 // A task handed over from an accepted document starts by itself (startHandedOver in service.ts, with these same
 // rules from shared/task-start.ts); one still waiting here has something only a person can settle: the sub line says
 // so, and each item is marked where it is chosen (the Agent below, the article in its field, a target or repository).
 const navigate=useNavigate(),st=p?stagesFor(p):[],first=st[0],demo=options.some(a=>a.id===data.agent?.agentId&&a.type==='demo');
 // A change of the site's code needs the repository: said on the card, rather than asking for an article (2026-10-29).
 const noRepo=changes&&current.target==='repo'&&first?.kind==='agent'&&!withoutRepo(first,st)&&!demo&&!data.agent?.repo;
 const blockers:StartBlocker[]=handoff?.content&&p&&!finding?startBlockers(data,{playbookId:p.id,changes:p.kind==='build',translate,needsRepository:first?.kind==='agent'&&!withoutRepo(first,st),simulated:demo,found}):[];
 const blocked=(b:StartBlocker,body:ReactNode)=>blockers.includes(b)?<p className="text-sm text-nr-ink-red" data-start-blocker={b}>{body}</p>:null;
 const link=async(targetId:string,articleId:string)=>Boolean(await update('linkArticle',{targetId,articleId}));
 // Create separate tasks for the pages left out: one per article, one for the site's pages, with this task's playbook.
 const splitOff=async(groups:PageGroup[])=>{setSplitting(true);setSplitError('');try{const state=await request<StrategyState>(projectId,'state');await request(projectId,'splitTask',{taskId,groups,playbookId:pick,revision:state.revision,requestId:createUuid()});refreshNavBadges();await reload();}catch(e){setSplitError(()=>e instanceof Error?$legacyText(e.message):$t('common.operationFailed'));}finally{setSplitting(false);}};
 const start=async()=>{
  if(restart){const d=await update(RESTART_ACTION,{playbookId:pick,...(agent.save?{agentId:agent.save}:{}),...(plan.link?{link:plan.link}:plan.unlink?{link:null}:{}),...(plan.delivery?{delivery:plan.delivery}:{}),...(startWith?{pages:startWith}:{}),...(repoId?{repoId}:{})});if(d){clear();restart.onDone();}return;}
  let revision=data.work.revision;if(agent.save){const d=await update('setAgent',{agentId:agent.save});if(!d)return;revision=d.work.revision;}if(plan.unlink){const d=await update('linkArticle',{targetId:null,revision});if(!d)return;revision=d.work.revision;}if(plan.link){const d=await update('linkArticle',{...plan.link,revision});if(!d)return;revision=d.work.revision;}const d=await update('startTask',{playbookId:pick,revision,...(plan.delivery?{delivery:plan.delivery}:{}),...(startWith?{pages:startWith}:{}),...(repoId?{repoId}:{})});if(d)clear();};
 const attachments=Array.isArray(data.task.evidence?.attachmentIds)&&data.task.evidence.attachmentIds.length>0;
 // Top to bottom, every field the card's full width (2026-10-22 user decision): the brief as plain text, the playbook
 // with its description, the article where the change goes, and the note.
 // The playbook started with cannot be chosen again: the change starts another.
 const confirm=<Button disabled={busy||!p||!ready||!plan.ready||finding||repoMissing||pick===restart?.original} onClick={()=>void start()}>{$t('taskDetail.confirmStart')}</Button>;
 return <StageCard title={restart?$t('taskDetail.restartTitle'):$t('taskDetail.startAfterReview')} sub={restart?undefined:handoff?$t(blockers.length?'taskDetail.handoffNotStarted':'taskDetail.taskHandedOverDocumentDelivered',{0:namedPlaybook(handoff.playbook,handoff.playbookOrigin)}):$t('taskDetail.agentNotStartedReadBrief')}
  actions={restart?<>{confirm}<Button variant='ghost' disabled={busy} onClick={restart.onCancel}>{$t('common.cancel')}</Button></>:confirm}>
  {restart&&<div className='flex flex-col gap-1'><p className={text.body}>{$t('taskDetail.restartIntro')}</p>{approved.length>0&&<p className={text.body}>{$t('taskDetail.restartApproved',{0:joinNames(approved.map(n=>$t('taskDetail.quotedName',{0:n})))})}</p>}</div>}
  {brief.text&&<Field label={brief.title}><Clamped long={brief.long} extra={whyText(data).from==='brief'&&<Button variant="link" size="sm" className="h-auto font-normal p-0" onClick={onEvidence}>{$t('taskDetail.viewEvidence')}</Button>}>{brief.text}</Clamped></Field>}
  <Field label={$t('common.playbook')} id={`${taskId}-playbook`}>
   <Select value={pick} disabled={busy||!list||!allowed} onValueChange={v=>{if(v!=null)setPick(String(v));}}>
    <SelectTrigger className="w-full" aria-labelledby={`${taskId}-playbook`}><SelectValue>{(v:string)=>{const n=playbookNameOf(v,list);return n?`${n}${v===data.playbookDefault?$t('taskDetail.recommended'):''}`:'';}}</SelectValue></SelectTrigger>
    <SelectContent className="max-w-[min(var(--container-md),var(--available-width))] min-w-(--anchor-width) [&_[data-slot=select-item]>:first-child]:whitespace-normal">
     {(data.work.repurpose?getCategories().filter(([k])=>k==='repurpose'):startableCategories()).map(([k,label])=>{const items=(list?.playbooks||[]).filter(x=>x.category===k&&(!data.work.repurpose||x.form===data.work.repurpose.form));return items.length?<SelectGroup key={k}><SelectLabel>{label}</SelectLabel>{items.map(x=><SelectItem key={x.id} value={x.id}>{x.name}{x.id===data.playbookDefault?$t('taskDetail.recommended'):''}</SelectItem>)}</SelectGroup>:null;})}
    </SelectContent>
   </Select>
   {/* View steps opens the playbook over the page (2026-10-21), so the choices made here stay. */}
   {p&&<p className={text.muted}>{p.description}{p.description?' ':''}<Button variant="link" size="sm" className="h-auto font-normal p-0 align-baseline" onClick={()=>setViewing(true)}>{$t('taskDetail.viewSteps')}</Button></p>}
   {restart&&<p className={text.muted}>{$t('taskDetail.originalPlaybook',{0:restart.from})}</p>}
   <PlaybookDrawer playbook={p} place={changes?choicePlace(data,current,translate):undefined} open={viewing} onClose={()=>setViewing(false)}/>
  </Field>
  {changes&&(picking?<PagePicker data={data} projectId={projectId} taskId={taskId} allowed={allowed} busy={busy} onPage={url=>void update('linkPage',{url})} onArticle={(targetId,articleId,found)=>restart?setChoiceState({target:targetId,mode:'existing',also:[],article:{targetId,articleId,slug:'',title:found.title,url:found.url},playbook:pick}):void link(targetId,articleId)} onChange={()=>setChoosing(true)}/>
   :(articleChoice||split.pages.length>0)&&<DeliverySummary data={data} choice={current} finding={finding} notice={notice} allowed={allowed} busy={busy} translate={translate} pages={split.pages} changeable={articleChoice} hidePlace={showWhere} onChange={()=>setChoosing(true)}>
    {plan.ready&&split.rest.length>0&&<RestNotice rest={split.rest} related={data.related} identity={data.pageIdentity} allowed={allowed&&!restart} busy={busy||splitting} error={splitError} onSplit={groups=>void splitOff(groups)}/>}
    {editPages}
   </DeliverySummary>)}
  {/* Where neither shows, the task's pages are still what the Agent reads (2026-12-02): listed, and can be changed. */}
  {!(changes&&(picking||articleChoice||split.pages.length>0))&&(pages.length>0||editPages)&&<Field label={$t('taskDetail.relatedPages')}><PageList pages={pages.map(url=>({url,title:linked.find(l=>l.url===url)?.title}))}/>{editPages}</Field>}
  {/* Changes go to (2026-10-30 user decision, merging #322 and #324): with more than one place a change can go, the
      select follows the page list and replaces its line; while the card asks which page, the page decides first. */}
  {changes&&showWhere&&p&&!picking&&<WhereField data={data} choice={current} playbookId={p.id} found={known?.article??null} allowed={allowed} busy={busy||finding} onChange={c=>setChoiceState({...c,playbook:pick})}/>}
  {blocked('chooseTarget',$t('taskDetail.startChooseTarget'))}
  {blocked('targetGone',$t('articles.targetMissing'))}
  {articleChoice&&<DeliveryDialog open={choosing} onClose={()=>setChoosing(false)} data={data} projectId={projectId} choice={current} found={known?.article||null} notice={notice} translate={translate} query={guess?.slug} busy={busy} link={link} deferLink={Boolean(restart)} onSave={c=>setChoiceState({...c,playbook:pick})}/>}
  <NeedsAgent data={data}/>
  {(noRepo||blockers.includes('noRepository'))&&<p className='text-sm text-nr-ink-red' data-start-blocker='noRepository'>{$t('taskDetail.noWebsiteSourceRepositoryConnectedMessage')} <Button variant="link" size="sm" className="h-auto font-normal p-0 align-baseline" onClick={()=>void navigate('/connections?source=repo')}>{$t('common.goDataSources')}</Button></p>}
  {attachments&&<Field label={$t('taskDetail.attachmentsDelivered')}><TaskMedia projectId={projectId} taskId={taskId}/></Field>}
 </StageCard>;
}
// From the second version on: what was asked last time, above the version that answers it.
function LastFeedback({w,stage,out}:{w:Work;stage:Stage;out:Artifact}){
 if(out.version<2)return null;
 // A version written after the primary language changed (2026-10-30) says so rather than an older request.
 const last=sinceRestart(w.history||[]).reverse().find(e=>(e.action==='requestStageChanges'&&e.comment||e.action==='changePrimary')&&(!e.stageKey||e.stageKey===stage.key));
 const said=last?.action==='changePrimary'?$t('playbook.primaryChanged',{0:localeName(last.note||'',getCurrentLocale())}):last?.comment;
 return said?<p className={cn(text.body,'whitespace-pre-wrap')}><span className="text-muted-foreground">{$t('taskDetail.lastFeedback')}</span>{said}</p>:null;
}
// What a failed run got before it stopped (2026-10-24 user decision): kept for the owner to read or to finish the step
// with by hand, and handed to the step's next run to continue from.
function GotSoFar({partial,onUse}:{partial:PartialResult;onUse?:()=>void}){
 const report=Array.isArray(partial.report?.sources)?partial.report:undefined,sources=report?.sources.length||0;
 return <Reveal label={<>{$t('taskDetail.partialTitle')}{sources?<span className="font-normal text-muted-foreground">· {$t('taskDetail.partialSources',{0:sources})}</span>:null}</>}>
  <div className="flex flex-col gap-3">
   <Reading><Markdown content={partial.content}/></Reading>
   {report&&<ReportNotes report={report}/>}
   <p className={text.muted}>{$t('taskDetail.partialContinue')}</p>
   {onUse&&<Button variant="outline" className="self-start" onClick={onUse}>{$t('taskDetail.partialUse')}</Button>}
  </div>
 </Reveal>;
}
// Sources and open questions the Agent reported, with machine timestamps made readable.
function ReportNotes({report}:{report:NonNullable<Artifact['report']>}){
 return <Field label={$t('taskDetail.sourcesUncertainties')}><div className={cn(text.body,'flex flex-col gap-1')}><p className="text-muted-foreground">{humanTimes(reportDate(report.asOf))}</p>{report.sources.map(source=>source.material?<p key={`${source.material}:${source.title}`}>{source.title} · {$t('agentResult.material')}</p>:<a key={`${source.url}:${source.title}`} className="nr-link break-all" href={source.url} target="_blank" rel="noreferrer">{source.title||source.url}</a>)}{report.uncertainties.map((note,i)=><p key={i}>{humanTimes(note)}</p>)}</div></Field>;
}
// A page change as its owner reviews it: the Agent's summary, what visitors will see before and after, where to
// look, and one line on the automatic checks. Code, branches and check output are in Technical details.
function PageChange({pr,content}:{pr?:PullRequestInfo;content:string}){
 const tech=useTechnicalDetails(),pages=pr?.pages||[];
 return <div className="flex flex-col gap-4">
  {pr?.release&&<Field label={$t('taskDetail.whatChanged')}><Clamped long={pr.release.length>200||pr.release.split('\n').length>3}>{humanTimes(pr.release)}</Clamped></Field>}
  {pr?.visibleChanges?.length?<VisibleChanges items={pr.visibleChanges}/>:pr?<p className={text.muted}>{$t('taskDetail.noVisibleChanges')}</p>:<Reading><Markdown content={content}/></Reading>}
  {pr&&<div className={cn(text.body,'flex flex-wrap items-center gap-x-4 gap-y-2')}>
   {pr.previewUrl&&<a className="nr-link inline-flex items-center gap-1" href={pr.previewUrl} target="_blank" rel="noreferrer"><Globe className="size-4" aria-hidden="true"/>{$t('taskDetail.openPreviewPage')}</a>}
   {pages.map(u=><a key={u} className="nr-link inline-flex items-center gap-1" href={u} target="_blank" rel="noreferrer">{$t('common.openPage')} {pathOf(u)}<ExternalLink className="size-3" aria-hidden="true"/></a>)}
   {pr.checks&&<span className="inline-flex items-center gap-1 text-muted-foreground">{pr.checks.ok?<CircleCheck className="size-4 text-nr-ink-green" aria-hidden="true"/>:<TriangleAlert className="size-4 text-nr-ink-amber" aria-hidden="true"/>}{pr.checks.ok?$t('taskDetail.checksPassed'):$t('taskDetail.checksNeedAttention')}</span>}
   <Button variant="link" size="sm" className="h-auto font-normal p-0 text-muted-foreground" onClick={()=>tech.open('result')}><Code2/>{$t('taskDetail.technicalDetails')}</Button>
  </div>}
 </div>;
}
const ScopeConfirm=({pr,ok,setOk,busy}:{pr?:PullRequestInfo;ok:boolean;setOk:(v:boolean)=>void;busy:boolean})=>pr?.outOfScope?.length?<label className="flex items-start gap-2 text-sm text-destructive"><input type="checkbox" className="mt-0.5 size-4 accent-destructive" checked={ok} disabled={busy} onChange={e=>setOk(e.target.checked)}/> {$t('taskDetail.otherFilesChanged')}</label>:null;
// The version under review, under the card's title: the Agent's own needs no name, since Properties shows the Agent
// (2026-10-24 user request: "Agent · Version 2"); a version a person made says so, without assuming it was you, and a
// restored one names the version it brought back (2026-11-04).
const versionLine=(out:{version:number;manual?:boolean;createdBy?:string;restoredFrom?:RestoredFrom})=>[$t('taskDetail.versionNumber',{0:out.version}),out.manual?$t('taskDetail.doneByHand'):out.restoredFrom?$t('taskDetail.restoredFromVersion',{0:out.restoredFrom.version}):out.createdBy&&out.createdBy!=='agent'?$t('taskDetail.editedByHand'):''].filter(Boolean).join(' · ');
// The note that goes with a publish, folded until asked for.
function ReleaseNote({value,onChange,busy,open}:{value:string;onChange:(v:string)=>void;busy:boolean;open:boolean}){
 return <Reveal label={$t('taskDetail.editReleaseNotes')} defaultOpen={open}><Field label={$t('taskDetail.releaseNotesGoPublishRecord')}><Textarea aria-label={$t('taskDetail.releaseNotes')} rows={3} value={value} disabled={busy} placeholder={$t('taskDetail.oneTwoSentencesWhatChanged')} onChange={e=>onChange(e.target.value)}/></Field></Reveal>;
}
// An article under review is edited in its card (2026-11-04 user request, task-detail/article-edit.tsx): the form
// is the review, saved as the person goes; Approve and Request changes make a version of the edits first. Request
// changes opens a box at the foot of the card for changes across the whole article, which the Agent makes from that
// version. In several languages the card says which round it is (reviewRound): the primary to approve, the other
// languages translated or updated in place, or a version that changed none of them, which offers Update again first
// (T-53).
// The head of the article card on the article step (2026-11-30, T-98): what the step is doing, in place of the review's
// title, with that state's actions (Stop; Try again, Switch Agent, Message Agent), the article staying below.
type StepHead={title:ReactNode;sub?:ReactNode;label?:string;spinning?:boolean;error?:boolean;actions?:ReactNode;notes?:ReactNode;send?:{primary:boolean}};
// The article card: the version under review, or on the article step its latest version (task-detail/article-card.tsx).
function ArticleReviewCard({data,stage,out,article:a,session,act,busy,members,step}:{data:Data;stage:Stage;out:Artifact;article:NonNullable<Artifact['article']>;session:ArticleEditSession;act:(command:string,body:object)=>Promise<Data|undefined>;busy:boolean;members:Member[];step?:StepHead}){
 const w=data.work,{allowed}=useContext(TaskAccess),{showVersions,openVersion,articleTab:tab,setArticleTab:setTab}=useContext(TaskActions),{me}=useMe();
 const [asking,setAsking]=useState(false);
 const submit=useArticleSubmit({data,article:a,session,onTab:setTab});
 // A target removed after the draft was written cannot receive it: say so instead of offering a publish that fails.
 const targetGone=!(data.articleTargets||[]).some(t=>t.id===a.targetId);
 const simulated=mockSettingsAvailable()||Boolean(data.task.evidence?.simulated),round=reviewRound(data,a,simulated);
 const versions=[...(data.artifacts||[]),...w.results.filter(Boolean) as Artifact[]];
 const progress=articleProgress(data,a,session.form),primary=progress.primary||(w.delivery?.locales||[])[0]||'';
 // Another primary before it is approved (2026-10-30): the Agent writes a new version in it; asked first.
 const changePrimary=async(l:string)=>{const ui=getCurrentLocale(),lang=localeName(l,ui),others=joinList((w.delivery?.locales||[]).filter(x=>x!==l).map(x=>localeName(x,ui)));
  if(await confirmAction({title:()=>$t('articleTask.changePrimaryTitle',{0:lang}),description:()=>$t('articleTask.changePrimaryDescription',{0:lang,1:others}),action:()=>$t('articleTask.changePrimaryAction',{0:lang}),destructive:false}))
   await act('changePrimary',{artifactId:out.id,locale:l,comment:$t('articleTask.primaryChangedComment',{0:lang})});};
 // The edits made a version first; the command then acts on that version.
 const versioned=async(command:string,body:object)=>{const v=await submit.prepare();return v?act(command,{...body,artifactId:v.artifactId,revision:v.revision}):undefined;};
 // One language of an earlier version as the current one, the edits made a version first (2026-11-30).
 const restore=async(chosen:Artifact,locale:string)=>{const v=await session.version();if(v)await act('restoreArticleVersion',{artifactId:chosen.id,currentId:v.artifactId,locale,revision:v.revision});};
 const fullScreen=(lang:string)=>`article?lang=${encodeURIComponent(lang)}`;
 const shownTab=allowed?shownLocale(data,a,tab):tab;
 const who=(v:Artifact)=>v.createdBy==='agent'?getStageExecutor().agent:members.find(m=>m.id===v.createdBy)?.name||(v.createdBy===me?.id?me?.name:'')||$t('common.member');
 const idle=!progress.writing.length,changeable=allowed&&!session.readOnly&&idle;
 const banner=<PrimaryChangedBanner progress={progress} busy={busy} onUpdate={changeable?()=>void versioned('updateTranslations',{}):undefined}/>;
 const foot=(l:string)=><LanguageFoot data={data} out={out} locale={l} progress={progress} who={who} onView={(v,locale)=>openVersion({artifact:v,locale})} onRestore={allowed&&!session.holder?restore:undefined}/>;
 // Approving without Update translations for the changes is allowed (2026-11-30): what it publishes is said beside it.
 const old=progress.behind.length>0&&!step;
 const oldNote=old?$t('articleCard.approveOldTranslations',{0:languageNames(progress.behind),1:localeName(primary,getCurrentLocale())}):'';
 // One ⓘ beside Approve, holding both notes when there are two.
 const info=round.toCms?<InfoTip label={$t('taskDetail.aboutPublishing')}>{oldNote?<><span className="block">{oldNote}</span><span className="mt-1.5 block">{$t('articleTask.pushDraftHint')}</span></>:$t('articleTask.pushDraftHint')}</InfoTip>:oldNote?<InfoTip label={$t('articleCard.aboutOldTranslations')}>{oldNote}</InfoTip>:null;
 const body=<>
  {targetGone&&<p role='alert' className='text-sm text-destructive'>{$t('articles.targetMissing')}</p>}
  {!step&&round.nothing&&<p className={text.muted}>{round.hint}</p>}
  {step?.notes}
  {!step&&<PrimaryLanguage data={data} busy={busy} allowed={allowed} onChange={l=>void changePrimary(l)}/>}
  {!step&&<LastFeedback w={w} stage={stage} out={out}/>}
  {/* Whoever may not review reads it as before, its preview and its changes. */}
  <ArticleReview key={out.id} data={data} article={a} {...agentNotes(out)} tab={shownTab} onTab={setTab} readerTo={(lang,view)=>`article?lang=${encodeURIComponent(lang)}&view=${view}`}
   body={allowed?<ArticleEditFields data={data} article={a} session={session} tab={shownTab} onTab={setTab} id={submit.id} errors={submit.errors} fullScreenTo={fullScreen} progress={progress} notice={banner} foot={foot}/>:undefined}/>
  {asking&&<RequestChangesBox session={session} nextVersion={nextVersion(versions,out)} busy={busy} onCancel={()=>setAsking(false)}
   onSend={async(comment,files)=>{const d=await versioned('requestStageChanges',{comment,locale:shownTab,...files});if(d)setAsking(false);return Boolean(d);}}/>}
 </>;
 if(step){
  // Languages filled in by hand, or a version edited after the step failed, go to review as the Agent's would; once the
  // other languages are being written, only when each has its text (the form's, so a language just pasted counts).
  const filled=progress.others.every(l=>progress.translated.includes(l));
  const send=step.send&&allowed&&idle&&(!out.rejectedAt||session.changed)&&(!progress.started||filled)?{label:$t('articleCard.sendForReview'),primary:step.send.primary||(progress.started&&!progress.writing.length),disabled:session.readOnly,run:()=>void submit.prepare({submit:true})}:undefined;
  return <StageCard id={ARTICLE_REVIEW_ID} title={step.title} sub={step.sub} label={step.label} spinning={step.spinning} error={step.error}
   actions={allowed?<ArticleEditActions session={session} version={out.version} busy={busy} fullScreenTo={fullScreen(shownTab)} onVersions={showVersions} lead={step.actions} approve={send}/>:step.actions}>{body}</StageCard>;
 }
 return <StageCard id={ARTICLE_REVIEW_ID} title={round.title} sub={session.changed?editedLine(session,out.version,me?.id):versionLine(out)} at={session.changed?undefined:out.createdAt}
  actions={allowed?<ArticleEditActions session={session} version={out.version} busy={busy} request={()=>setAsking(true)} fullScreenTo={fullScreen(shownTab)} onVersions={showVersions}
   lead={round.nothing?<Button disabled={busy||session.readOnly} onClick={()=>void versioned('requestStageChanges',{comment:round.againComment})}><RotateCcw/>{round.again}</Button>:undefined}
   approve={targetGone?undefined:{label:round.approve||$t(simulated?'taskDetail.approveAndSimulatePublish':'taskDetail.approveAndPublish'),primary:!round.nothing,disabled:session.readOnly,run:()=>void versioned('approveStage',{})}}
   info={round.toCms||old?info:undefined}/>:undefined}>
  {body}
 </StageCard>;
}
type StepAction = {
  busy: boolean;
  act: (command: string, body: object) => Promise<Data | undefined>;
};
type StepProps = StepAction & { data: Data; stage: Stage };
type ReleaseProps = StepAction & {
  data: Data;
  r: NonNullable<Work['release']>;
};
function CurrentCard({
  data,
  update,
  busy,
  list,
  members,
}: {
  data: Data;
  update: Update;
  busy: boolean;
  list?: PlaybookList;
  members: Member[];
}) {
  const w = data.work,
    stages = w.flow!.stages,
    index = w.stageIndex || 0,
    stage = stages[index];
  const { clear } = useTaskDraftStatus();
  const act = async (command: string, body: object) => {
    const result = await update(command, { stageKey: stage.key, ...body });
    if (
      result &&
      [
        'editStageOutput',
        'recordManual',
        'confirmPublish',
        'approveStage',
        'requestStageChanges',
      ].includes(command)
    )
      clear();
    return result;
  };

  const props = { data, stage, act, busy };
  if (stage.kind === 'review') {
    const out = w.results[index - 1];
    if (stages[index + 1]?.kind === 'release')
      return <ReleaseReview {...props} out={out} members={members} />;
    if (!out)
      return (
        <StageCard
          error
          title={displayStageName(stage)}
          sub={$t('taskDetail.nothingReviewRefreshTryAgain')}
        />
      );
    return <OutputReview {...props} out={out} list={list} />;
  }
  if (stage.kind === 'release') return <ReleaseCard {...props} />;
  if (stage.kind === 'agent')
    return <ExecutionCard {...props} update={update} members={members} />;
  return <ConfirmPublish stage={stage} act={act} busy={busy} />;
}

function ConfirmPublish({ stage, act, busy }: StepAction & { stage: Stage }) {
  const [note, setNote] = useTaskDraft('note', ''),
    [url, setUrl] = useTaskDraft('url', '');
  return (
    <StageCard
      title={$t('common.confirmPublish')}
      sub={$t('taskDetail.prReviewApprovedConfirmAfter')}
      actions={
        <Button
          disabled={busy || !note.trim()}
          onClick={() => void act('confirmPublish', { note, url })}
        >
          {$t('common.confirmedPublished')}
        </Button>
      }
    >
      <Field
        label={$t('taskDetail.publishedPageOptional')}
        htmlFor={`${stage.key}-url`}
      >
        <Input
          id={`${stage.key}-url`}
          aria-label={$t('taskDetail.publishedPage')}
          value={url}
          disabled={busy}
          onChange={(e) => setUrl(e.target.value)}
        />
      </Field>
      <Field
        label={$t('taskDetail.releaseNotes')}
        htmlFor={`${stage.key}-note`}
      >
        <Textarea
          id={`${stage.key}-note`}
          aria-label={$t('taskDetail.releaseNotes')}
          rows={3}
          value={note}
          disabled={busy}
          placeholder={$t('taskDetail.whichPrMergedWhenWent')}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </StageCard>
  );
}

function RequestChanges({ busy }: { busy: boolean }) {
  const { messageAgent } = useContext(TaskActions);
  // Changes are asked for in Activity's message box, the one place feedback is written (2026-10-28 user report: a
  // message sent there while the task waited for review only reached the next run): the button takes the person there.
  return (
    <Button variant='outline' disabled={busy} onClick={messageAgent}>
      {$t('taskDetail.requestChanges')}
    </Button>
  );
}

function TechnicalLink({ tab = 'runs' }: { tab?: TechnicalTab }) {
  const tech = useTechnicalDetails();
  return (
    <Button
      variant='link'
      size='sm'
      className='h-auto font-normal self-start p-0 text-muted-foreground'
      onClick={() => tech.open(tab)}
    >
      <Code2 />
      {$t('taskDetail.technicalDetails')}
    </Button>
  );
}

function ReleaseReview({
  data,
  stage,
  out,
  busy,
  act,
  members,
}: StepProps & { out: Artifact | null | undefined; members: Member[] }) {
  const w = data.work,
    articleEdit = useArticleEdit();
  const [scopeOk, setScopeOk] = useState(false),
    [relNote, setRelNote] = useTaskDraft('release', out?.pr?.release || '');
  const pr = out?.pr;
  if (!out)
    return (
      <StageCard
        error
        title={displayStageName(stage)}
        sub={$t('taskDetail.noChangesViewRefreshTry')}
      />
    );
  const by = versionLine(out);
  // An article to publish to a target, reviewed by editing it (task-detail/article-edit.tsx). It has no release note to
  // write: no target receives one, and the task's record keeps the Agent's summary (2026-10-24).
  if (out.article && articleEdit)
    return (
      <ArticleReviewCard
        data={data}
        stage={stage}
        out={out}
        article={out.article}
        session={articleEdit}
        act={act}
        busy={busy}
        members={members}
      />
    );
  if (out.article)
    return (
      <StageCard title={displayStageName(stage)} sub={by} at={out.createdAt}>
        <ArticleReview
          key={out.id}
          data={data}
          article={out.article}
          {...agentNotes(out)}
          readerTo={(lang, view) =>
            `article?lang=${encodeURIComponent(lang)}&view=${view}`
          }
        />
      </StageCard>
    );
  const missing = Boolean(pr?.outOfScope?.length && !scopeOk);
  const simulated = mockSettingsAvailable() || data.task.evidence?.simulated;
  return (
    <StageCard
      title={
        pr || data.task.evidence?.simulated
          ? $t('taskDetail.pageChangeReady')
          : $t('taskDetail.madeChangeYourselfAfterConfirm')
      }
      sub={by}
      at={out.createdAt}
      actions={
        <>
          <Button
            disabled={busy || missing}
            onClick={() =>
              void act('approveStage', {
                artifactId: out.id,
                release: { note: relNote },
                ...(pr?.outOfScope?.length
                  ? { confirmOutOfScope: scopeOk }
                  : {}),
              })
            }
          >
            <Rocket />
            {$t(
              simulated
                ? 'taskDetail.approveAndSimulatePublish'
                : 'taskDetail.approveAndPublish',
            )}
          </Button>
          <RequestChanges busy={busy} />
          <InfoTip label={$t('taskDetail.aboutPublishing')}>
            {simulated
              ? $t('taskDetail.simulatedReleaseDescription')
              : $t('taskDetail.publishHint')}
          </InfoTip>
        </>
      }
    >
      <LastFeedback w={w} stage={stage} out={out} />
      <PageChange pr={pr} content={out.content} />
      <ScopeConfirm pr={pr} ok={scopeOk} setOk={setScopeOk} busy={busy} />
      <ReleaseNote
        value={relNote}
        onChange={setRelNote}
        busy={busy}
        open={relNote !== (pr?.release || '')}
      />
    </StageCard>
  );
}

function useHandoff(data: Data, list?: PlaybookList) {
  const w = data.work,
    stages = w.flow!.stages,
    index = w.stageIndex || 0;
  // What can follow the accepted document: the playbook's next steps as they are now, as the server checks them
  // (2026-10-28), or the start's copy when the playbook is gone; the first is preselected until another is chosen.
  const name = (id: string) => playbookNameOf(id, list);
  const current = list?.playbooks.find((p) => p.id === w.playbook?.id),
    last = stages.slice(index + 1).every((s) => s.kind === 'observe'),
    nextOptions = (
      w.playbook?.kind === 'plan' && last
        ? (current?.next ?? w.playbook.next)
        : []
    ).filter((id) => name(id));
  const [chosen, setChosen] = useState<string>(),
    next =
      chosen === '' || (chosen && nextOptions.includes(chosen))
        ? chosen
        : nextOptions[0] || '',
    // The primary language of the article a handed-over playbook writes (2026-10-30): the project's AI content language
    // when its target has it, else the target's first; the others are translated after it is approved.
    nextPlaybook = list?.playbooks.find((p) => p.id === next),
    handTarget = next
      ? handoffTarget(data, nextPlaybook, translatesArticle(nextPlaybook))
      : null,
    handAll = handTarget?.locales || [],
    [handPrimary, setHandPrimary] = useState<string>(),
    handLang =
      handPrimary && handAll.includes(handPrimary)
        ? handPrimary
        : defaultLocales(handAll, data.language)[0] || '',
    nextLocales =
      handAll.length > 1
        ? [handLang, ...handAll.filter((l) => l !== handLang)]
        : undefined;
  return {
    next,
    nextOptions,
    nextLocales,
    name,
    setChosen,
    handTarget,
    handAll,
    handLang,
    setHandPrimary,
  };
}
type Handoff = ReturnType<typeof useHandoff>;
function ContinueWith({
  handoff,
  stage,
  busy,
}: {
  handoff: Handoff;
  stage: Stage;
  busy: boolean;
}) {
  const {
    nextOptions,
    next,
    setChosen,
    name,
    handTarget,
    handAll,
    handLang,
    setHandPrimary,
  } = handoff;
  if (!nextOptions.length) return null;
  return (
    <>
      {' '}
      {
        <Field label={$t('taskDetail.continue')} id={`${stage.key}-next`}>
          <Select
            value={next || NONE}
            disabled={busy}
            onValueChange={(v) => {
              if (v != null) setChosen(v === NONE ? '' : String(v));
            }}
          >
            <SelectTrigger
              className='w-full'
              aria-labelledby={`${stage.key}-next`}
            >
              <SelectValue>
                {(v: string) =>
                  v === NONE ? $t('taskDetail.notContinue') : name(v)
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent className='min-w-(--anchor-width)'>
              {nextOptions.map((id) => (
                <SelectItem key={id} value={id}>
                  {name(id)}
                </SelectItem>
              ))}
              <SelectItem value={NONE}>
                {$t('taskDetail.notContinue')}
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>
      }
      {handTarget && (
        <HandoffLanguage
          id={`${stage.key}-hand`}
          all={handAll}
          primary={handLang}
          draft={Boolean(handTarget.status)}
          busy={busy}
          onChange={setHandPrimary}
        />
      )}
    </>
  );
}

function approveLabel(w: Work, { nextOptions, next, name }: Handoff) {
  const stages = w.flow!.stages,
    index = w.stageIndex || 0;
  return w.repurpose
    ? $t('workshop.approve')
    : nextOptions.length && next
      ? $t('taskDetail.acceptHandAgent', { 0: name(next) })
      : stages[index + 1]?.kind === 'agent'
        ? $t('taskDetail.approveHand', { 0: getStageExecutor().agent })
        : stages[index + 1]?.kind === 'publish'
          ? $t('taskDetail.approvePublish')
          : $t('taskDetail.accept');
}

function ReviewResult({
  data,
  out,
  onEditCard,
}: {
  data: Data;
  out: Artifact;
  onEditCard?: (card: CardSelection) => void;
}) {
  if (out.pr) return <PageChange pr={out.pr} content={out.content} />;
  const fallback = (
    <Reading>
      <Markdown content={out.content} />
    </Reading>
  );
  if (data.work.repurpose)
    return (
      <RepurposeResult
        data={data}
        out={out}
        review
        onEditCard={onEditCard}
        fallback={fallback}
      />
    );
  const replies = repliesOf(data.work, out.content);
  return replies.length ? <ReplyDrafts items={replies} /> : fallback;
}

function OutputReview({
  data,
  stage,
  busy,
  act,
  out,
  list,
}: StepProps & { out: Artifact; list?: PlaybookList }) {
  const w = data.work,
    index = w.stageIndex || 0,
    producer = w.flow!.stages[index - 1];
  const [scopeOk, setScopeOk] = useState(false),
    [cardEdit, setCardEdit] = useState<CardSelection | null>(null);
  const [editingOpen, setEditing] = useTaskDraft('editing', false, false),
    [draft, setDraft] = useTaskDraft('draft', out.content || '');
  const editing = editingOpen || draft !== (out.content || '');
  const handoff = useHandoff(data, list),
    { next, nextLocales } = handoff;
  const { handedOver } = useContext(TaskActions);
  const approve = async () => {
    const d = await act('approveStage', {
      artifactId: out.id,
      ...(next ? { next, ...(nextLocales ? { nextLocales } : {}) } : {}),
      ...(out.pr?.outOfScope?.length ? { confirmOutOfScope: scopeOk } : {}),
    });
    if (next && d?.work.nextTaskId) handedOver(String(d.work.nextTaskId));
  };
  const missing = Boolean(out?.pr?.outOfScope?.length && !scopeOk);
  // Carousel cards are edited card by card and drawn again in this browser at the place's size (XhsCardEditor), with the
  // brand kit's style for the logo and for a set that does not record its own; a version without images, or whose cards a
  // Skill drew, is edited by asking the Agent.
  const carousel =
    w.repurpose && isCarouselForm(w.repurpose.form) ? w.repurpose.form : null;
  const cardStyle =
    carousel && out.cards?.images.length && !drawnBySkill(out.cards.style)
      ? data.repurpose?.cardStyle
      : undefined;

  const edit = () => {
    if (cardStyle) setCardEdit(cardToEdit(out.content, out.cards?.overflow));
    else {
      setDraft(out.content);
      setEditing(true);
    }
  };
  return (
    <StageCard
      title={
        w.repurpose
          ? repurposeReviewTitle(w.repurpose)
          : $t('taskDetail.resultReady', { 0: producer.name })
      }
      sub={versionLine(out)}
      at={out.createdAt}
      actions={
        editing ? (
          <>
            <Button
              disabled={busy || !draft.trim()}
              onClick={() =>
                void act('editStageOutput', {
                  artifactId: out.id,
                  content: draft,
                })
              }
            >
              {$t('taskDetail.saveChanges')}
            </Button>
            <Button
              variant='ghost'
              onClick={() => {
                setEditing(false);
                setDraft(out.content || '');
              }}
            >
              {$t('common.cancel')}
            </Button>
          </>
        ) : (
          <>
            <Button disabled={busy || missing} onClick={() => void approve()}>
              {approveLabel(w, handoff)}
            </Button>
            <RequestChanges busy={busy} />
            {(!carousel || cardStyle) && (
              <Button variant='ghost' disabled={busy} onClick={edit}>
                <Pencil />
                {$t('taskDetail.editDirectly')}
              </Button>
            )}
          </>
        )
      }
    >
      <LastFeedback w={w} stage={stage} out={out} />
      {cardEdit !== null && cardStyle && carousel && (
        <XhsCardEditor
          form={carousel}
          out={out}
          current={cardStyle}
          initial={cardEdit}
          onClose={() => setCardEdit(null)}
          onSave={(edit) =>
            act('editStageOutput', { artifactId: out.id, ...edit }).then(
              Boolean,
            )
          }
        />
      )}
      {editing ? (
        <MarkdownEditor
          aria-label={$t('taskDetail.editContent')}
          value={draft}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
          preview={(value) => <Markdown content={value} />}
        />
      ) : (
        <>
          <ReviewResult
            data={data}
            out={out}
            onEditCard={cardStyle && !busy ? setCardEdit : undefined}
          />
          <ScopeConfirm
            pr={out.pr}
            ok={scopeOk}
            setOk={setScopeOk}
            busy={busy}
          />
          {out.report && <ReportNotes report={out.report} />}
          <ContinueWith handoff={handoff} stage={stage} busy={busy} />
        </>
      )}
    </StageCard>
  );
}

function runsForStage(data: Data, stage: Stage) {
  const w = data.work;
  // The step's runs under the current playbook: an earlier playbook's step under the same key is another step.
  return data.runs
    .filter(
      (r) => r.stepId === stage.key && r.planVersion === 0 && sameAttempt(r, w),
    )
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function ReleaseCard({ data, stage, act, busy }: StepProps) {
  const r = data.work.release;
  if (!r)
    return (
      <StageCard
        error
        title={displayStageName(stage)}
        sub={$t('taskDetail.nothingPublishRefreshTryAgain')}
      />
    );

  const props = { data, r, act, busy };
  if (r.article) {
    switch (r.state) {
      case 'awaiting_cms':
        return <CmsRelease {...props} />;
      case 'publishing':
      case 'publish_failed':
      case 'publish_conflict':
      case 'exporting':
      case 'export_late':
        return <ArticleRelease {...props} />;
    }
  }
  if (r.state === 'merging' || r.state === 'merge_failed')
    return <MergeCard {...props} cur={runsForStage(data, stage)[0]} />;
  return <LiveCheck {...props} />;
}

function CmsRelease({ data, r, busy, act }: ReleaseProps) {
  const { allowed } = useContext(TaskAccess),
    published = <PublishedArticle data={data} />;
  // A new article waits in the CMS as a draft (2026-11-12) until a person publishes it there: seen by the half-hourly
  // check (article-flow.ts checkCms) or said with I've published it. A draft the CMS no longer has is pushed again.
  const gone = missingDrafts(r),
    primaryGone = gone.some((l) => l.a === r.article),
    open = cmsLink(data, r.article),
    c = r.article?.cms;
  const last = c?.at
    ? $t(
        c.status === 'unseen'
          ? 'taskDetail.lastCheckedNotSeenYet'
          : 'articleTask.lastCheckedStillDraft',
        { 0: when(c.at) },
      )
    : '';
  const openButton = open ? (
    <Button
      nativeButton={false}
      variant={primaryGone ? 'outline' : 'default'}
      render={<a href={open} target='_blank' rel='noreferrer' />}
    >
      {$t('articleTask.openCms')}
      <ExternalLink />
    </Button>
  ) : null;
  const repush =
    allowed && gone.length ? (
      <PendingButton
        variant={primaryGone ? 'default' : 'outline'}
        disabled={busy}
        onClick={() => act('repushDraft', {})}
      >
        {$t('articleTask.repushDraft')}
      </PendingButton>
    ) : null;
  return (
    <StageCard
      title={$t(
        primaryGone ? 'articleTask.draftMissing' : 'articleTask.awaitingCms',
      )}
      sub={
        primaryGone
          ? $t('articleTask.draftMissingHint')
          : $t('articleTask.awaitingCmsHint', { 0: last }).trim()
      }
      actions={
        <>
          {primaryGone ? (
            <>
              {repush}
              {openButton}
            </>
          ) : (
            <>
              {openButton}
              {repush}
              {allowed && (
                <Button
                  variant='ghost'
                  disabled={busy}
                  onClick={() => void act('confirmLive', {})}
                >
                  {$t('articleTask.iPublishedIt')}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <CmsRows data={data} r={r} />
      <DriftNotice data={data} r={r} />
      {published}
    </StageCard>
  );
}

function ArticleRelease({ data, r, act, busy }: ReleaseProps) {
  const { allowed } = useContext(TaskAccess);
  const progress = $t('taskDetail.currentProgress');
  // Several targets: each has a row with its state; the title and the one action follow the aggregate.
  const rows = <TargetRows data={data} r={r} />,
    sole = soleConflict(r),
    published = <PublishedArticle data={data} />;
  if (r.state === 'publishing')
    return (
      <StageCard
        label={progress}
        spinning
        title={publishingTitle(data, r)}
        sub={$t('articleTask.publishingHint')}
      >
        {rows}
        {published}
      </StageCard>
    );
  if (r.state === 'publish_failed')
    return (
      <StageCard
        error
        title={$t('articleTask.publishFailed')}
        sub={failedSub(r)}
        actions={
          allowed ? (
            <PendingButton
              disabled={busy}
              onClick={() => act('retryPublish', {})}
            >
              {$t('articleTask.retry')}
            </PendingButton>
          ) : undefined
        }
      >
        {rows}
        <TechnicalLink tab='result' />
        {published}
      </StageCard>
    );
  if (r.state === 'publish_conflict')
    return (
      <StageCard
        title={conflictHeading(data, r)}
        actions={
          allowed && canRebase(r) ? (
            <PendingButton
              disabled={busy}
              onClick={() => act('rebaseArticle', {})}
            >
              {$t('articleTask.reviewAgain')}
            </PendingButton>
          ) : undefined
        }
      >
        {rows}
        {sole && !r.also && <ConflictBody data={data} r={sole} />}
        {published}
      </StageCard>
    );
  if (r.state === 'exporting')
    return (
      <StageCard
        label={progress}
        title={$t('articleTask.exporting', { 0: exportingNames(data, r) })}
        sub={$t('articleTask.exportingHint')}
        actions={
          allowed ? (
            <Button
              variant='ghost'
              disabled={busy}
              onClick={() => void act('confirmLive', {})}
            >
              {$t('taskDetail.iConfirmLive')}
            </Button>
          ) : undefined
        }
      >
        {rows}
        <PageLinks pages={r.pages} />
        <DriftNotice data={data} r={r} />
        {published}
      </StageCard>
    );
  return (
    <StageCard
      title={$t('articleTask.exportLate')}
      sub={$t('articleTask.exportLateHint', { 0: exportingNames(data, r) })}
      actions={
        allowed ? (
          <>
            <Button disabled={busy} onClick={() => void act('confirmLive', {})}>
              {$t('taskDetail.iConfirmLive')}
            </Button>
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void act('waitLonger', {})}
            >
              {$t('common.waitAnother24Hours')}
            </Button>
          </>
        ) : undefined
      }
    >
      {rows}
      <PageLinks pages={r.pages} />
      {published}
    </StageCard>
  );
}

function MergeCard({ data, r, busy, act, cur }: ReleaseProps & { cur?: Run }) {
  const queued = cur?.status === 'queued',
    navigate = useNavigate();
  const progress = $t('taskDetail.currentProgress');
  const manualMark = (
    <Button
      variant='ghost'
      disabled={busy}
      onClick={() => void act('markMerged', {})}
    >
      {$t('taskDetail.publishedManually')}
    </Button>
  );
  if (r.state === 'merging')
    return (
      <StageCard
        label={progress}
        spinning
        title={$t('taskDetail.publishing')}
        sub={
          queued && !data.agent?.online ? (
            <>
              {$t('taskDetail.agentComputerOfflinePublish')}{' '}
              <Button
                variant='link'
                size='sm'
                className='h-auto font-normal p-0 align-baseline'
                onClick={() => void navigate('/agents')}
              >
                {$t('common.manageAgents')}
              </Button>
            </>
          ) : (
            $t('taskDetail.publishingHint')
          )
        }
        actions={queued ? manualMark : undefined}
      />
    );
  return (
    <StageCard
      error
      title={$t('taskDetail.publishFailed')}
      sub={
        cur?.restartedAt
          ? $t('taskDetail.publishRestartHint')
          : $t('taskDetail.publishFailedHint')
      }
      actions={
        <>
          <Button disabled={busy} onClick={() => void act('retryMerge', {})}>
            {$t('taskDetail.tryAgain')}
          </Button>
          {manualMark}
        </>
      }
    >
      <TechnicalLink />
    </StageCard>
  );
}

function LiveCheck({ data, r, busy, act }: ReleaseProps) {
  const progress = $t('taskDetail.currentProgress');
  const live = (
    <Button
      variant={r.state === 'verifying' ? 'ghost' : 'default'}
      disabled={busy}
      onClick={() => void act('confirmLive', {})}
    >
      {$t('taskDetail.iConfirmLive')}
    </Button>
  );
  if (r.state === 'verifying')
    return (
      <StageCard
        label={progress}
        title={$t('taskDetail.waitingSiteUpdate')}
        sub={$t('taskDetail.waitingSiteUpdateHint', {
          0: r.lastCheckAt
            ? $t('taskDetail.lastCheckedNotSeenYet', { 0: when(r.lastCheckAt) })
            : '',
        })}
        actions={live}
      >
        <TargetRows data={data} r={r} />
        <PageLinks pages={r.pages} />
        <DriftNotice data={data} r={r} />
      </StageCard>
    );
  const [title, sub] =
    r.reason === 'manual'
      ? [
          $t('taskDetail.waitingConfirmLive'),
          $t('taskDetail.madeChangeYourselfConfirmOnce'),
        ]
      : r.reason === 'cannot_verify'
        ? [
            $t('taskDetail.publishedWaitingConfirmLive'),
            $t('taskDetail.changeNoTextCheckedWeb'),
          ]
        : [
            $t('taskDetail.changeNotSeenLiveAfter'),
            $t('taskDetail.siteMayNotHaveUpdated'),
          ];
  return (
    <StageCard
      title={title}
      sub={sub}
      actions={
        <>
          {live}
          {!r.reason && (
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void act('waitLonger', {})}
            >
              {$t('common.waitAnother24Hours')}
            </Button>
          )}
        </>
      }
    >
      <TargetRows data={data} r={r} />
      <PageLinks pages={r.pages} />
      <DriftNotice data={data} r={r} />
    </StageCard>
  );
}

function useManualRecord() {
  const { manualAsk } = useContext(TaskActions);
  const [manualOpen, setManual] = useTaskDraft('manual', false, false),
    [record, setRecord] = useTaskDraft('record', '');
  // Complete this step manually, asked from the task menu: opens the form here once per request, not again on remount.
  const handledAskRef = useRef(manualAsk);
  useEffect(() => {
    if (manualAsk !== handledAskRef.current) {
      handledAskRef.current = manualAsk;
      setManual(true);
    }
  }, [manualAsk, setManual]);

  return {
    manual: manualOpen || Boolean(record),
    record,
    setRecord,
    setManual,
  };
}
type ManualRecord = ReturnType<typeof useManualRecord>;
function executionState(data: Data, stage: Stage) {
  const w = data.work,
    stages = w.flow!.stages,
    stageRuns = runsForStage(data, stage),
    cur: Run | undefined = stageRuns[0];
  const agent = data.agent,
    isActive = cur && active(cur),
    canRun =
      Boolean(
        agent?.options?.some(
          (a) => a.id === agent.agentId && a.type === 'demo',
        ),
      ) ||
      Boolean(agent?.repo) ||
      withoutRepo(stage, stages) ||
      w.delivery?.kind === 'article';
  // Reopened after the closing stopped this step or withdrew its change (shared/task-reopen.ts): until it is started
  // again it waits for a person, rather than reading as a failure.
  const restart = restartOf(w);
  // Stopped by a person (2026-11-11): not a failure. The card says who stopped it and when, and offers to start it
  // again or with another playbook; it is left out of how often the step failed in a row (failure-model.ts).
  const stopped =
    cur?.status === 'failed' && cur.error === 'cancelled' && !restart;
  const failure =
    cur?.status === 'failed' && !restart && !stopped
      ? failureOf(cur, data)
      : undefined;
  // How often the step failed in a row, and for the same cause (failure-model.ts): after the same cause twice the card
  // says what to fix first and no longer suggests Try again (2026-10-24 user decision).
  const { failures, same } = failure
      ? failureStreak(stageRuns, failure.group, data)
      : { failures: 0, same: 0 },
    repeated = same >= 2 && Boolean(failure?.fix);

  return {
    cur,
    isActive,
    canRun,
    restart,
    stopped,
    failure,
    failures,
    same,
    repeated,
  };
}
type ExecutionState = ReturnType<typeof executionState>;
function useRunningArticle(data: Data, manual: boolean) {
  const w = data.work,
    articleEdit = useArticleEdit();
  // The article step's latest version, edited on the card while the step runs, failed or stopped (2026-11-30). Languages
  // filled in by hand go to review with Send for review, which leads once every language has text.
  const reviewedHere =
      w.delivery?.kind === 'article' && !manual ? reviewedArticle(data) : null,
    artP =
      reviewedHere && !reviewedHere.review
        ? articleProgress(data, reviewedHere.article, articleEdit?.form)
        : null;
  const art =
    reviewedHere && artP && !reviewedHere.review
      ? {
          out: reviewedHere.out,
          article: reviewedHere.article,
          p: artP,
          sendFirst:
            artP.started &&
            artP.others.length > 0 &&
            artP.others.every((l) => artP.translated.includes(l)) &&
            !artP.writing.length,
        }
      : null;

  return art;
}
type RunningArticle = ReturnType<typeof useRunningArticle>;
type RunProps = { state: ExecutionState; data: Data; stage: Stage };
function RetryStep({
  state,
  data,
  stage,
  art,
  busy,
  update,
}: RunProps & { art: RunningArticle; busy: boolean; update: Update }) {
  const { cur, canRun, failure, repeated, restart, stopped } = state,
    agent = data.agent,
    articleEdit = useArticleEdit();
  return (
    cur?.status !== 'running' &&
    cur?.status !== 'queued' &&
    canRun && (
      <Button
        variant={
          (failure && (NO_RETRY.has(failure.group) || repeated)) ||
          art?.sendFirst
            ? 'outline'
            : 'default'
        }
        disabled={
          busy || (!hasTaskAgent(data) && (agent?.options || []).length !== 1)
        }
        onClick={() =>
          void (async () => {
            // Try again works from the article as the card shows it: its edits are made a version first (2026-11-30).
            if (art && articleEdit?.changed && !(await articleEdit.version()))
              return;
            await withUsableAgent(data, update, 'retryStage', {
              stageKey: stage.key,
            });
          })()
        }
      >
        {restart || stopped
          ? $t('taskDetail.startStepAgain')
          : cur
            ? $t('taskDetail.tryAgain')
            : $t('taskDetail.handOffAgent')}
      </Button>
    )
  );
}

function ExecutionActions({
  state,
  data,
  stage,
  art,
  form,
  busy,
  act,
  update,
}: RunProps &
  StepAction & { art: RunningArticle; form: ManualRecord; update: Update }) {
  const { pickAgent, messageAgent, changePlaybook } = useContext(TaskActions);
  const { record, setRecord, setManual } = form;
  const { cur, failure, stopped, isActive, repeated } = state,
    agent = data.agent;
  if (form.manual)
    return (
      <>
        <Button
          disabled={busy || !record.trim()}
          onClick={() => void act('recordManual', { content: record })}
        >
          {$t('taskDetail.recordContinue')}
        </Button>
        <Button
          variant='ghost'
          onClick={() => {
            setManual(false);
            setRecord('');
          }}
        >
          {$t('common.cancel')}
        </Button>
      </>
    );
  // Every Agent on the computer meets a shared failure alike, so switching is not offered (2026-10-24 user decision).
  const switchAgent = (stopped ||
    (failure && failure.group !== 'restart' && !failure.shared)) &&
    (agent?.options || []).length > 1 && (
      <Button variant='outline' disabled={busy} onClick={pickAgent}>
        {$t('taskDetail.switchAgent')}
      </Button>
    );
  return (
    <>
      {repeated && switchAgent}
      <RetryStep
        state={state}
        data={data}
        stage={stage}
        art={art}
        busy={busy}
        update={update}
      />
      {stopped && changePlaybook && (
        <Button variant='outline' disabled={busy} onClick={changePlaybook}>
          {$t('taskDetail.changePlaybook')}
        </Button>
      )}
      {cur?.status === 'failed' &&
        cur.error === 'invalid_agent_result' &&
        cur.mode === 'plan' &&
        !cur.artifactId && (
          <Button
            variant='outline'
            disabled={busy}
            title={$t('agentResult.recoverHint')}
            onClick={() => void act('recoverResult', { runId: cur.id })}
          >
            {$t('agentResult.recover')}
          </Button>
        )}
      {isActive && (
        <Button
          variant='outline'
          disabled={busy || Boolean(cur.cancelRequested)}
          onClick={() =>
            void (async () => {
              if (
                await confirmAction({
                  title: () =>
                    $t('taskDetail.stopCurrentRun', { 0: data.task.title }),
                  description: () =>
                    $t('taskDetail.stoppingNotUndoPushedChanges'),
                  action: 'common.stop',
                })
              )
                void update('cancelRun', { runId: cur.id });
            })()
          }
        >
          <Square />
          {$t('common.stop')}
        </Button>
      )}
      {!repeated && switchAgent}
      {(failure || stopped) && (
        <Button variant='ghost' disabled={busy} onClick={messageAgent}>
          {$t('taskDetail.messageAgent')}
        </Button>
      )}
    </>
  );
}

function manualField(
  stage: Stage,
  busy: boolean,
  { record, setRecord }: ManualRecord,
) {
  const recordLabel = readsOnly(stage)
    ? stage.mode === 'analyze'
      ? $t('taskDetail.analysisResult')
      : $t('taskDetail.plan')
    : $t('taskDetail.changeHistory');
  return (
    <Field label={recordLabel} htmlFor={`${stage.key}-record`}>
      {readsOnly(stage) ? (
        // A document written by hand is written beside its rendering, as the Agent's documents are edited.
        <MarkdownEditor
          id={`${stage.key}-record`}
          aria-label={recordLabel}
          value={record}
          disabled={busy}
          placeholder={
            stage.mode === 'analyze'
              ? $t('taskDetail.writeAnalysisResult')
              : $t('taskDetail.whichFilesSectionsChangeWhat')
          }
          onChange={(e) => {
            setRecord(e.target.value);
          }}
          preview={(value) => <Markdown content={value} />}
        />
      ) : (
        <Textarea
          id={`${stage.key}-record`}
          aria-label={recordLabel}
          rows={4}
          value={record}
          disabled={busy}
          placeholder={$t('taskDetail.prLinkWhichFilesContent')}
          onChange={(e) => {
            setRecord(e.target.value);
          }}
        />
      )}
    </Field>
  );
}

function executionBody(
  { data, stage, state }: RunProps,
  busy: boolean,
  form: ManualRecord,
) {
  const w = data.work,
    index = w.stageIndex || 0,
    stages = w.flow!.stages,
    agent = data.agent,
    { isActive, canRun } = state,
    { manual } = form;
  const approved = [...w.results.slice(0, index)]
      .reverse()
      .find((r) => r?.approvedAt && !r.rejectedAt),
    source = approved ? stages[w.results.indexOf(approved)] : undefined;
  return manual ||
    (!isActive &&
      !manual &&
      canRun &&
      !hasTaskAgent(data) &&
      (agent?.options || []).length !== 1) ||
    (approved && source) ? (
    <>
      {manual && manualField(stage, busy, form)}
      {!isActive && !manual && canRun && <NeedsAgent data={data} />}
      {approved && source && (
        <Reveal label={$t('taskDetail.viewApprovedInput', { 0: source.name })}>
          <Reading>
            <Markdown content={approved.content} />
          </Reading>
        </Reveal>
      )}
    </>
  ) : undefined;
}

function workingTitle({ data, stage, state: { cur } }: RunProps) {
  const w = data.work;
  // While the Agent writes the other languages after an approved primary (2026-10-24), the card says so: translating,
  // or updating in place the ones the article has (2026-10-28).
  // The run names the languages it writes (2026-11-30: Try again leaves the ones filled in by hand).
  const plan = otherLanguages(data),
    own = cur?.writes?.filter((l) => l !== plan.primary),
    translating =
      w.delivery?.translateFrom && !w.release
        ? own?.length
          ? own
          : plan.write
        : [],
    names = (l: string[]) =>
      joinNames(l.map((x) => localeName(x, getCurrentLocale()))),
    from = localeName(plan.primary, getCurrentLocale());
  const updating = plan.updating.filter((l) => translating.includes(l)),
    fresh = translating.filter((l) => !updating.includes(l));
  return !translating.length
    ? $t('taskDetail.agentWorking', { 0: stage.name })
    : !updating.length
      ? $t('articleTask.translating', { 0: names(translating) })
      : fresh.length
        ? $t('articleTask.updatingAndTranslating', {
            0: from,
            1: names(updating),
            2: names(fresh),
          })
        : $t('articleTask.updating', { 0: from, 1: names(updating) });
}

function stoppedDetails(
  w: Work,
  cur: Run,
  stage: Stage,
  members: Member[],
  me: ReturnType<typeof useMe>['me'],
) {
  // Who stopped it and when, from the stop Activity records; a page change stopped halfway may have touched the site.
  const e = [...(w.history || [])]
      .reverse()
      .find((x) => x.action === 'cancelRun' && x.runId === cur.id),
    self = Boolean(me?.id && e?.actor === me.id);
  const who = self
    ? me?.name || $t('common.you')
    : (e?.actor && members.find((m) => m.id === e.actor)?.name) ||
      $t('common.member');

  return {
    title: (
      <>
        <Square
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground'
        />
        {self
          ? $t('taskDetail.stoppedTitle')
          : $t('taskDetail.stoppedByTitle', { 0: who })}
      </>
    ),
    message: $t('taskDetail.stoppedBody', {
      0: who,
      1: when(e?.at || cur.endedAt || cur.createdAt),
      2: displayStageName(stage),
    }),
  };
}

function failureDetails(
  { failure, failures, repeated, same }: ExecutionState,
  agent: Data['agent'],
) {
  const { why, next, fix, group, shared } = failure!,
    streak = repeated
      ? $t('taskDetail.failureRepeated', { 0: same })
      : failures >= 2
        ? $t('taskDetail.failureStreak', { 0: failures })
        : '';

  return {
    reason: (
      <>
        {sentences(
          why,
          group === 'toolLogin' &&
            agent?.online &&
            $t('taskDetail.failureOnlineMeans'),
        )}
        {streak ? (
          <span className='text-muted-foreground'> · {streak}</span>
        ) : null}
      </>
    ),
    suggestion: repeated
      ? $t('taskDetail.failureRepeatedNext', { 0: fix })
      : next,
    shared: shared && $t('taskDetail.failureSharedComputer'),
  };
}

function FailedRun({
  data,
  stage,
  state,
  actions,
  body,
  form,
}: RunProps & { actions: ReactNode; body: ReactNode; form: ManualRecord }) {
  const { allowed } = useContext(TaskAccess),
    { manual, setManual, setRecord } = form,
    cur = state.cur;
  const { reason, suggestion, shared } = failureDetails(state, data.agent);
  // What the run got before it stopped (TaskService.partialOf), read with the run the page holds in full; a step that
  // only reads can be finished with it by hand.
  const partial = data.execution?.runId === cur.id ? data.partial : null,
    use =
      partial && allowed && readsOnly(stage)
        ? () => {
            setRecord(partial.content);
            setManual(true);
          }
        : undefined;
  // One notice (2026-10-23 user request): the reason in a sentence, how often it has happened, what helps; the
  // actions above do what the sentence suggests.
  return (
    <StageCard
      error
      title={$t('taskDetail.agentDidNotFinish')}
      actions={actions}
    >
      <div className='flex flex-col gap-1'>
        <p className={text.body}>{reason}</p>
        <p className={text.muted}>{sentences(suggestion, shared)}</p>
      </div>
      {partial && !manual && <GotSoFar partial={partial} onUse={use} />}
      {body}
      <TechnicalLink />
    </StageCard>
  );
}

function articleHeading(
  { data, state }: RunProps,
  art: NonNullable<RunningArticle>,
  working: string,
  actions: ReactNode,
) {
  const { cur } = state,
    w = data.work;
  const writes = cur?.writes || [],
    translation =
      art.p.started &&
      !writes.includes(art.p.primary) &&
      w.delivery?.rewrite !== 'primary';
  const doing =
    !translation && (w.delivery?.locales || []).length > 1
      ? $t('articleCard.revising', {
          0: localeName(art.p.primary, getCurrentLocale()),
        })
      : working;
  return { translation, doing, send: { primary: art.sendFirst }, actions };
}

function stoppedHeading(
  details: ReturnType<typeof stoppedDetails>,
  w: Work,
  actions: ReactNode,
  send: StepHead['send'],
) {
  const { title, message } = details;
  if (send) return { title, sub: message, actions, send };
  return {
    title,
    actions,
    notes: (
      <p className={text.body}>
        {sentences(
          message,
          w.playbook?.kind === 'build' && $t('taskDetail.stoppedSiteNote'),
        )}
      </p>
    ),
  };
}

function QueuedHint({ online }: { online?: boolean }) {
  const navigate = useNavigate();
  return online ? (
    $t('taskDetail.handedOffAgentStartingNow')
  ) : (
    <>
      {$t('taskDetail.agentComputerOffline')}{' '}
      <Button
        variant='link'
        size='sm'
        className='h-auto font-normal p-0 align-baseline'
        onClick={() => void navigate('/agents')}
      >
        {$t('common.manageAgents')}
      </Button>
    </>
  );
}

function useExecutionHead(
  props: RunProps,
  art: RunningArticle,
  actions: ReactNode,
  manual: boolean,
  members: Member[],
) {
  const { data, stage, state } = props,
    w = data.work,
    agent = data.agent,
    { me } = useMe();
  const { restart, isActive, cur, stopped, failure } = state;
  const working = workingTitle(props);
  const article = art ? articleHeading(props, art, working, actions) : null,
    doing = article?.doing ?? working,
    send = article?.send;
  const progress = $t('taskDetail.currentProgress');
  // Started again by the system after NocoReach restarted (retryAfterRestart on the server): say why it runs again.
  const restarted = cur?.autoRetry ? (
    <p className={text.muted}>{$t('taskDetail.restartRetried')}</p>
  ) : null;

  if (restart && !isActive && !manual)
    return {
      title: displayStageName(stage),
      sub: $t(
        restart === 'withdrawn'
          ? 'taskDetail.restartWithdrawn'
          : 'taskDetail.restartStopped',
      ),
      actions,
      send,
    };
  if (cur?.status === 'queued')
    return {
      label: progress,
      title: doing,
      sub: <QueuedHint online={agent?.online} />,
      actions,
      notes: restarted,
    };
  if (cur?.status === 'running')
    return {
      label: progress,
      spinning: true,
      title: (
        <>
          {doing}
          {cur.cancelRequested ? $t('taskDetail.stoppingAside') : ''}
        </>
      ),
      sub: $t('taskDetail.agentWorkingFor', { 0: since(cur.createdAt) }),
      actions,
      notes: restarted,
    };

  if (stopped && !manual)
    return stoppedHeading(
      stoppedDetails(w, cur, stage, members, me),
      w,
      actions,
      send,
    );
  if (failure && art && article) return articleFailure(props, art, article);
  return {
    title: displayStageName(stage),
    sub: $t('taskDetail.stepDoneAgent', { 0: stage.instruction }),
    actions,
    send,
  };
}

function articleFailure(
  { state, data }: RunProps,
  art: NonNullable<RunningArticle>,
  { translation, actions, send }: ReturnType<typeof articleHeading>,
) {
  const { reason, suggestion, shared } = failureDetails(state, data.agent);
  return {
    error: true,
    title: translation
      ? $t('articleCard.translateFailed')
      : $t('taskDetail.agentDidNotFinish'),
    sub: reason,
    notes: (
      <div className='flex flex-col items-start gap-1'>
        <p className={text.muted}>
          {sentences(
            suggestion,
            shared,
            translation &&
              $t('articleCard.translationFailedNote', {
                0: localeName(art.p.primary, getCurrentLocale()),
                1: languageNames(art.p.others),
              }),
          )}
        </p>
        <TechnicalLink />
      </div>
    ),
    actions,
    send,
  };
}

function ExecutionCard({
  data,
  stage,
  act,
  busy,
  update,
  members,
}: StepProps & { update: Update; members: Member[] }) {
  const navigate = useNavigate(),
    form = useManualRecord(),
    articleEdit = useArticleEdit();
  const state = executionState(data, stage),
    props = { data, stage, state };
  const art = useRunningArticle(data, form.manual);
  const actions = (
    <ExecutionActions
      {...props}
      act={act}
      busy={busy}
      update={update}
      art={art}
      form={form}
    />
  );
  const body = executionBody(props, busy, form);
  const head: StepHead = useExecutionHead(
    props,
    art,
    actions,
    form.manual,
    members,
  );
  const { canRun, failure } = state;
  if (!canRun)
    return (
      <StageCard
        error
        title={displayStageName(stage)}
        sub={
          <>
            {$t('taskDetail.noWebsiteSourceRepositoryConnectedMessage')}{' '}
            <Button
              variant='link'
              size='sm'
              className='h-auto font-normal p-0 align-baseline'
              onClick={() => void navigate('/connections?source=repo')}
            >
              {$t('common.goDataSources')}
            </Button>
          </>
        }
        actions={actions}
      >
        {body}
      </StageCard>
    );
  if (art && articleEdit) {
    return (
      <ArticleReviewCard
        data={data}
        stage={stage}
        out={art.out}
        article={art.article}
        session={articleEdit}
        act={act}
        busy={busy}
        members={members}
        step={head}
      />
    );
  }

  if (failure)
    return <FailedRun {...props} actions={actions} body={body} form={form} />;
  return (
    <StageCard {...head}>
      {head.label || head.notes ? (
        <>
          {head.notes}
          {body}
        </>
      ) : (
        body
      )}
    </StageCard>
  );
}
// The empty choice of a Select (Do not continue), which cannot hold "".
const NONE='__none__';
// A cancelled or archived task: what happened, what became of the unpublished change, and where Reopen takes it
// (2026-10-29 user decision: every closed task can be reopened and resumes where it was closed).
function ClosedCard({data,update,busy}:{data:Data;update:Update;busy:boolean}){
 const w=data.work,{allowed}=useContext(TaskAccess),pr=w.prClose,prLine=pr?{closing:$t('taskDetail.unpublishedClosing'),closed:$t('taskDetail.unpublishedClosed'),failed:$t('taskDetail.unpublishedCloseFailed')}[pr.state]:'';
 const at=w.cancelledAt||w.archivedAt;
 return <StageCard label={$t('common.status')} title={$t('taskDetail.closedValue',{0:closedWhen(w)})} sub={sentences(at&&$t('taskDetail.closedValueMessage',{0:when(at)}),reopenHint(w,data.runs))}
  actions={allowed&&canReopen(w)?<Button variant="outline" disabled={busy} onClick={()=>void update('unarchiveTask')}><ArchiveRestore/>{$t('common.reopen')}</Button>:undefined}>{prLine&&<p className={text.body}>{prLine}</p>}</StageCard>;
}
// After the push to the CMS the article stays on the card, read-only (2026-11-30): the CMS has it now, and it is
// changed there (2026-11-12). The version published, in every language, as the review read it.
function PublishedArticle({data}:{data:Data}){
 const w=data.work,id=w.release?.article?.artifactId,v=id?[...(data.artifacts||[]),...w.results.filter(Boolean) as Artifact[]].find(a=>a.id===id):undefined;
 if(!v?.article)return null;
 return <div className="flex flex-col gap-3 border-t pt-3"><CardHint>{$t('articleCard.publishedReadOnly')}</CardHint><ArticleReview data={data} article={v.article} notes='' summary='' settled tags={false}/></div>;
}
// After the task: the effect once a change is live, otherwise the accepted result itself.
// How going live was known: the page check saw the change, the check saw the draft published in the CMS (2026-11-12),
// or a person said so.
function liveBy(w:Work){
 const seen=(w.history||[]).find(e=>(e.action==='live'||e.action==='articleCmsLive')&&e.actor==='system');
 return seen?.action==='articleCmsLive'?$t('taskDetail.sawPublishedInCms',{0:seen.note||''}):seen?$t('taskDetail.sawChangeLive'):$t('common.confirmedLive');
}
function DoneCard({data,update,busy}:{data:Data;update:Update;busy:boolean}){
 const w=data.work,r=w.release,canRevert=Boolean(data.agent?.repo),navigate=useNavigate();
 // The task the accepted document was handed over to, linked with where it stands (2026-10-24 user report: after the
 // hand-over the person could not find the new task or tell whether it had started).
 const next=(data.related||[]).find(x=>x.relation==='next');
 const handed=next?<p className={cn(text.body,'flex flex-wrap items-center gap-x-2 gap-y-1')} data-handed-over="">{$tj('taskDetail.handedOverTo',{0:<button type="button" className="nr-link text-left" onClick={()=>void navigate(`/actions/${next.id}`)}>{next.no?`T-${next.no} `:''}{next.title}</button>})}{next.state&&<TaskStandingTag state={next.state}/>}</p>:null;
 const accepted=[...w.results].reverse().find(x=>x?.approvedAt&&!x.rejectedAt);
 // The version that went live: an article release names its artifact; a merged change is the accepted one.
 const shipped=(r?.article?.artifactId&&w.results.find(x=>x?.id===r.article!.artifactId))||accepted||undefined;
 const done=$t('common.completed');
 if(r?.state==='simulated')return <StageCard label={done} title={$t('taskDetail.simulatedRelease')} sub={$t('taskDetail.simulatedReleaseDescription')}><Field label={$t('taskDetail.releaseNotes')}><p className={cn(text.body,'whitespace-pre-wrap')}>{r.note}</p></Field></StageCard>;
 // A live blog article can be adapted for other platforms (Content workshop): its address and title open step 2. The
 // server decides which pages are blog articles (service.ts adaptPage).
 const a=data.adaptPage,adapt=CONTENT_WORKSHOP&&r?.state==='live'&&a?<Button variant="outline" onClick={()=>void navigate(`repurpose?${new URLSearchParams({url:a.url,title:a.title})}`)}><Shapes/>{$t('workshop.adaptThis')}</Button>:null;
 if(r?.state==='live')return <StageCard label={done} title={$t('taskDetail.live')} sub={$t('taskDetail.liveSince',{0:when(r.liveAt),1:liveBy(w)})}
  actions={r.pr&&r.mergedAt&&canRevert&&(!w.revert||w.revert.state==='failed')?<><Button variant="outline" disabled={busy} onClick={async()=>{if(await confirmAction({title:() => ($t('taskDetail.undoChangeConfirm')),description:() => ($t('taskDetail.undoChangeDescription')),action:'taskDetail.revertChange'}))void update('revertRelease');}}><Undo2/>{$t('taskDetail.revertCurrentChange')}</Button>{adapt}</>:adapt||undefined}>
  {w.revert&&<p className={w.revert.state==='failed'?'text-sm text-destructive':text.body} role={w.revert.state==='failed'?'alert':undefined} data-revert={w.revert.state}>{w.revert.state==='opening'?$t('taskDetail.undoPreparing'):w.revert.state==='opened'?$t('taskDetail.undoPrepared'):$t('taskDetail.undoFailed',{0:w.revert.error||$t('errors.unknownReason')})}</p>}
  {/* Once live the article stays one line with View article or View changes (2026-10-24), read-only like the CMS
      push's card (2026-11-30). */}
  <LiveChange data={data} artifact={shipped}/>
  <TargetRows data={data} r={r}/>
  <DriftNotice data={data} r={r}/>
  <EffectList w={w}/>
  <PageLinks pages={r.pages}/>
  {r.note&&!r.article&&<Reveal label={$t('taskDetail.releaseNotes')}><p className={cn(text.body,'whitespace-pre-wrap')}>{r.note}</p></Reveal>}
 </StageCard>;
 // A Content workshop result (2026-11-13 user decision): approving completes it; the pieces stay to copy, and Reopen
 // in the ··· menu takes it back to review.
 if(w.repurpose&&accepted)return <StageCard label={done} title={done} sub={$t('workshop.doneSub',{0:when(accepted.approvedAt)})} actions={isCarouselForm(w.repurpose.form)?<XhsDoneTools form={w.repurpose.form} out={accepted} name={`T-${(data.task.evidence as {no?:number}|undefined)?.no??data.task.id}`}/>:undefined} open>{isCarouselForm(w.repurpose.form)&&accepted.cards?.images.length&&carouselDoneNote(w.repurpose.form,accepted.cards.images.length)?<p className='text-sm text-muted-foreground' data-done-note=''>{carouselDoneNote(w.repurpose.form,accepted.cards.images.length)}</p>:null}<RepurposeResult data={data} out={accepted} fallback={<Reading><Markdown content={accepted.content}/></Reading>}/></StageCard>;
 const replies=repliesOf(w,accepted?.content);
 if(replies.length)return <StageCard label={done} title={$t('taskDetail.replyDraftsAccepted')} sub={$t('taskDetail.copyReplyPostYourselfNocoreach')}>{handed}<ReplyDrafts items={replies}/></StageCard>;
 return <StageCard label={done} title={done} sub={w.observeFrom?$t('taskDetail.trackingImpactSince',{0:formatDate(w.observeFrom)}):undefined}>
  {handed}
  {w.receipt?.note&&<p className={text.body}>{$tj('taskDetail.published',{0:w.receipt.note})}{w.receipt.url&&<> · <a className="nr-link" href={w.receipt.url} target="_blank" rel="noreferrer">{$t('common.openPage')}</a></>}</p>}
  {w.observeFrom&&<EffectList w={w}/>}
  {accepted&&!accepted.pr&&<><Reading><Markdown content={accepted.content}/></Reading>{accepted.report&&<ReportNotes report={accepted.report}/>}</>}
 </StageCard>;
}
// What one delivered version changes, as its owner reviewed it: a page change's visible changes, or an article's fields
// against the version it was written from. The activity's View and the live card's View changes both show it; the
// activity's compares an article with the version before it, when there is one (`previous`, 2026-11-04), and the live
// card leads with the publish record instead of the Agent's summary for the reviewer (2026-11-04, T-33: it ended with
// "awaiting human review").
function VersionChange({data,artifact,previous,record,tab,onTab}:{data:Data;artifact:Artifact;previous?:Artifact;record?:string;tab?:string;onTab?:(locale:string)=>void}){
 if(artifact.pr)return <PageChange pr={artifact.pr} content={artifact.content}/>;
 if(artifact.article){const vs=previous?.article?againstPrevious(data,artifact.article,previous.article):undefined;return <ArticleReview data={data} article={vs?.article||artifact.article} against={vs?.against} {...(record===undefined?agentNotes(artifact):{notes:'',summary:record})} settled tab={tab} onTab={onTab}/>;}
 return null;
}
// What the Agent said about an article version, its summary and notes, for the review card and the version reader alike.
// A version whose text a person wrote (writtenByHand) has none: Edit directly keeps the notes of the version it
// replaced (2026-11-04, T-62: version 10, edited by hand, read under version 7's notes saying the text was restored
// unchanged). A version restored from one of the Agent's has that version's own notes, which the restore copied.
const agentNotes=(v:Artifact)=>writtenByHand(v)?{notes:'',summary:''}:{notes:v.content};
// A version opened from Activity (2026-11-04, T-62), a language's versions or a done step (2026-11-30): the Agent's
// versions, the ones edited by hand and the restored ones alike, compared with the version before. The language shown
// can be restored as the current one (shared/article-versions.ts `languageRestoreProblem`) by whoever may edit the
// article, while no Agent writes that language and the article is not yet in the CMS; nothing runs and nothing is
// deleted. A version that cannot be restored says why. The reader closes either way, so the new version, or why it
// could not be made, shows on the page. Notes show as on the review card (agentNotes).
function VersionReader({data,artifact,locale,versions,who,title,update,busy,onClose}:{data:Data;artifact:Artifact;locale?:string;versions:Artifact[];who:string;title:string;update:Update;busy:boolean;onClose:()=>void}){
 const {allowed}=useContext(TaskAccess),session=useArticleEdit(),at=when(artifact.createdAt);
 const meta=artifact.createdBy==='agent'?at:`${artifact.restoredFrom?$t('taskDetail.restoredFromBy',{0:who,1:artifact.restoredFrom.version}):$t('taskDetail.editedByHandBy',{0:who})} · ${at}`;
 const previous=artifact.article?previousVersion(versions,artifact):undefined,vs=artifact.article&&previous?.article?againstPrevious(data,artifact.article,previous.article):undefined;
 const languages=artifact.article?articleLanguages(data,vs?.article||artifact.article,vs?.against):null;
 const [tab,setTab]=useState(locale||''),shown=languages?(tab&&languages.locales.includes(tab)?tab:languages.first):'';
 const reviewed=artifact.article&&allowed?reviewedArticle(data):null,current=reviewed?.out;
 const problem=current&&shown?languageRestoreProblem(current,artifact,shown,writingLocales(data)):'missing';
 const chosen=current&&shown&&!problem?versionText(data,artifact,shown):null,now=current&&shown?versionText(data,current,shown):null;
 const differs=Boolean(chosen&&now&&Object.values(chosen).some(Boolean)&&(['title','description','body'] as const).some(f=>chosen[f]!==now[f]));
 const name=shown?languageName(shown):'';
 const why=current&&artifact.id!==current.id?restoreReason(problem,shown)||(chosen&&!differs?$t(Object.values(chosen).some(Boolean)?'articleCard.sameAsCurrent':'articleCard.noLanguage',{0:name}):''):'';
 const footer=current&&reviewed&&session&&artifact.id!==current.id?(differs?<><p className={cn(text.muted,'flex-1')}>{$t('articleCard.restoreDescription',{0:name,1:artifact.version,2:nextVersion(versions,current),3:current.version})}</p>
  <PendingButton disabled={busy||Boolean(session.holder)} onClick={async()=>{const v=await session.version();if(v)await update('restoreArticleVersion',{stageKey:reviewed.stage.key,artifactId:artifact.id,currentId:v.artifactId,locale:shown,revision:v.revision});onClose();}}>{$t('articleCard.restoreLanguage',{0:name})}</PendingButton></>
  :why?<p className={cn(text.muted,'flex-1')}>{why}</p>:null):null;
 return <DocReader open onClose={onClose} title={title} meta={meta} content={artifact.pr||artifact.article?'':artifact.content} footer={footer||undefined}><VersionChange data={data} artifact={artifact} previous={previous} tab={shown} onTab={setTab}/></DocReader>;
}
// Once live, the card names what changed in one line; the change itself opens on demand.
function LiveChange({data,artifact}:{data:Data;artifact?:Artifact}){
 const [open,setOpen]=useState(false);
 if(!artifact||(!artifact.pr&&!artifact.article))return null;
 const a=artifact.article,visible=artifact.pr?.visibleChanges||[],note=data.work.release?.note||'';
 // The record falls back to the task title, which says nothing about the change.
 const record=a?(note===data.task.title?'':note):undefined;
 const paths=a?(a.changes.length?a.changes:a.carried||[]):[];
 const labels=a?paths.map(fieldLabel):[...new Set(visible.map(v=>v.label))],count=a?paths.length:visible.length;
 // A new article went live as a whole: it is named as one, not as fields it "changed" (2026-10-24 user report).
 const created=Boolean(a&&!a.articleId);
 return <div className={cn(text.body,'flex flex-wrap items-center gap-x-2 gap-y-1')}>
  {created?<span>{$t('articleTask.newArticle')}</span>:count>0&&<span>{$t('taskDetail.changedSummary',{0:count,1:joinNames(labels)})}</span>}
  <Button variant='link' size='sm' className='h-auto font-normal p-0' onClick={()=>setOpen(true)}>{created?$t('taskDetail.viewArticle'):$t('taskDetail.viewChanges')}<ChevronRight/></Button>
  <DocReader open={open} onClose={()=>setOpen(false)} title={created?$t('articleTask.article'):$t('taskDetail.whatChanged')} meta={`${$t('taskDetail.versionNumber',{0:artifact.version})}${artifact.approvedAt?` · ${$t('taskDetail.approvedOn',{0:when(artifact.approvedAt)})}`:''}`} content=''><VersionChange data={data} artifact={artifact} record={record}/></DocReader>
 </div>;
}
// Impact tracking (SPEC §8): day 7 and day 28 against the same number of days before going live.
function EffectList({w}:{w:Work}){
 const items=effectItems(w),pages=effectPages(w),{choosePage}=useContext(TaskActions),{allowed}=useContext(TaskAccess);
 if(!pages.length)return <p className={cn(text.muted,'flex flex-wrap items-center gap-x-2')}>{$t('taskDetail.noRelatedPageNothingCompare')}{allowed&&<Button variant="link" size="sm" className="h-auto p-0 font-normal" onClick={choosePage}>{$t('taskDetail.chooseRelatedPage')}</Button>}</p>;
 return <ul className="flex flex-col gap-2">{items.map(i=>i.result?<EffectRow key={i.day} r={i.result} observeFrom={w.observeFrom}/>:<li key={i.day} className={text.muted}>{$tj('taskDetail.dayResultsAbout',{0:i.day,1:i.expected})}</li>)}</ul>;
}
function EffectRow({r,observeFrom}:{r:EffectResult;observeFrom?:string}){
 const [open,setOpen]=useState(false),range=(x:{start:string;end:string})=>$t('common.range',{0:x.start.slice(5),1:x.end.slice(5)});
 const rows:[string,[number,number],string?][]=[...(r.gsc?[[$t('common.searchClicks'),r.gsc.clicks],[$t('common.searchImpressions'),r.gsc.impressions],[$t('common.ctr'),r.gsc.ctr,'%'],[$t('common.averagePosition'),r.gsc.position]] as [string,[number,number],string?][]:[]),...(r.ga4?[[$t('common.viewCount'),r.ga4.views],[$t('common.keyEvents'),r.ga4.conversions]] as [string,[number,number],string?][]:[])];
 return <li className={cn(text.body,'flex flex-col items-start gap-1')} data-c={r.conclusion}><span>{effectLine(r,observeFrom)}</span><Button variant="link" size="sm" className="h-auto font-normal p-0" onClick={()=>setOpen(v=>!v)}>{open?$t('common.collapse'):$t('taskDetail.seeNumbers')}</Button>
  {open&&<div className="nr-td-effect-detail"><Comparison result={r} observeFrom={observeFrom}/>{(!r.coverage||!matchesObservation(r,observeFrom))&&<Reveal label={$t('results.legacy')}><p>{r.conclusion} · {r.change===null?'—':`${r.change*100}%`}</p><p className="text-muted-foreground">{$tj('taskDetail.beforeGoingLiveAfter',{0:range(r.baseline),1:range(r.after)})}</p><table><tbody>{rows.map(([k,[b,a],u])=><tr key={k}><th>{k}</th><td>{b}{u}</td><td>→</td><td>{a}{u}</td></tr>)}</tbody></table></Reveal>}</div>}</li>;
}
// Activity's line for an article's changes not made a version yet (unversionedEdits), placed among the events by when
// they were last saved; its View brings the review card, where they are, into view.
const UNVERSIONED='unversionedEdits',ARTICLE_REVIEW_ID='nr-article-review';
const eventIcons:Record<string,ReactNode>={articleDrafted:<Upload/>,articleCmsLive:<Check/>,articleCmsPublished:<Check/>,articleDraftMissing:<AlertCircle/>,repushDraft:<RotateCcw/>,merged:<GitMerge/>,live:<Globe/>,notSeen:<AlertCircle/>,retryMerge:<RotateCcw/>,markMerged:<GitMerge/>,confirmLive:<Globe/>,waitLonger:<RotateCcw/>,startTask:<CirclePlay/>,runSucceeded:<FileText/>,approveStage:<Check/>,editStageOutput:<Pencil/>,editArticleDraft:<Pencil/>,restoreArticleVersion:<History/>,updateTranslations:<Languages/>,[UNVERSIONED]:<Pencil/>,recordManual:<Pencil/>,retryStage:<RotateCcw/>,confirmPublish:<Rocket/>,linkContent:<Link2/>,linkPage:<Link2/>,setAgent:<Bot/>,setOwner:<UserRound/>,setCollaborators:<Users/>,handoff:<ArrowRightLeft/>,moveWork:<Move/>,selectPlaybook:<BookOpen/>,revertRelease:<Undo2/>,snoozeTask:<Clock/>,snoozeChanged:<Clock/>,unsnoozeTask:<Clock/>,snoozeEnded:<Clock/>,snoozeDue:<Clock/>,restartWithPlaybook:<ArrowRightLeft/>,cancelRun:<Square/>,cancelTask:<Archive/>,archiveTask:<Archive/>,unarchiveTask:<ArchiveRestore/>,effect:<ChartLine/>};
const RECENT=8;
// The events that made a version, each opened from its line.
const VERSION_EVENTS=['runSucceeded','editArticleDraft','restoreArticleVersion'];
// Release events in the owner's words rather than in pull-request terms.
const getPlainEvents=():Record<string,string>=>({merged:$t('taskDetail.eventPublished'),markMerged:$t('taskDetail.publishedManually'),retryMerge:$t('taskDetail.eventPublishAgain'),prClosed:$t('taskDetail.unpublishedClosed'),revertOpened:$t('taskDetail.undoPrepared')});
// What has happened: people's actions, each version delivered, edited by hand or restored (open it here; 2026-11-04:
// Activity is the article's version history, with no list of its own), changes to the article under review not made a
// version yet (2026-11-12: everyone who reads the task sees who made them and when) and comments, then one line to
// write to the Agent (2026-10-22 user decision: the activity and the message form one card), where changes to a version
// under review are asked for too.
function ActivityCard({data,update,busy,members,membersLoaded,error,onFailed}:{data:Data;update:Update;busy:boolean;members:Member[];membersLoaded:boolean;error:string;onFailed:()=>void}){
 const [message,setMessage,clearMessage]=useTaskDraft('comment',''),w=data.work,stages=w.flow?.stages||[],done=w.stage==='done',closed=Boolean(w.cancelledAt||w.archivedAt);
 const [all,setAll]=useState(false),{versionsAsk,viewing,openVersion}=useContext(TaskActions),view=viewing?.artifact,articleEdit=useArticleEdit(),{me}=useMe(),cardRef=useRef<HTMLElement>(null);
 // View all versions, from the article card's menu: every line shown, and the card brought into view.
 useEffect(()=>{if(!versionsAsk)return;setAll(true);cardRef.current?.scrollIntoView?.({block:'start',behavior:'smooth'});},[versionsAsk]);
 const executor=getStageExecutor().agent;
 // Steps are named as the playbook the task ran then named them (shared/playbook-change.ts): built-in playbooks share
 // step keys, so a line or a version from before a change of playbook is named by the steps of the playbook replaced.
 const changes=(w.history||[]).flatMap((e,i)=>e.action===RESTART_ACTION&&e.from?[{i,attempt:e.from.attempt,stages:recordedStages(e.from)}]:[]);
 const nameIn=(list:{key:string;name:string}[],key?:string)=>list.find(s=>s.key===key)?.name||$t('taskDetail.step');
 const nameAt=(i:number)=>(key?:string)=>nameIn(changes.find(c=>c.i>i)?.stages||stages,key);
 const stepOf=(a:Artifact)=>nameIn(changes.find(c=>c.attempt===attemptOf(a))?.stages||stages,a.stepId);
 const people=useMemo(()=>new Map(members.map(m=>[m.id,m.name])),[members]);
 const artifacts=new Map([...(data.artifacts||[]),...w.results.filter(Boolean) as Artifact[]].map(a=>[a.id,a]));
 const plain=getPlainEvents(),{allowed}=useContext(TaskAccess),index=w.stageIndex||0,stage=stages[index],out=w.results[index-1];
 // While a version waits for review, the message is the change request (2026-10-28 user decision): the step goes back
 // to the Agent with it at once and it is recorded as that request, not as a note. Whoever cannot review leaves a note
 // (the server checks as well). The step's own drafts, such as an edit not saved yet, stay with the version they were
 // written for and appear under Earlier task drafts once the step moves on.
 const review:{stageKey:string;artifactId:string;revision?:number}|undefined=!done&&!closed&&allowed&&stage?.kind==='review'&&out&&!out.rejectedAt?{stageKey:stage.key,artifactId:out.id}:undefined;
 // Who reads a note: the run that starts the task, the step's next run, or, with only publishing left, no run (it is recorded).
 const hint=review?$t('taskDetail.writeFeedbackAfterSendRedoes',{0:executor}):!w.flow?$t('taskDetail.leaveNoteBeforeStart',{0:executor,1:$t('taskDetail.changeEnglishVersionKeepTechnical')}):stage?.kind==='release'||stage?.kind==='publish'?$t('taskDetail.leaveNoteRecorded'):$t('taskDetail.leaveNoteNextRunReads',{0:executor});
 const edits=unversionedEdits(data,articleEdit),pendingEdits:Work['history'][number][]=edits?[{at:edits.savedAt,actor:edits.savedBy,action:UNVERSIONED}]:[];
 const rows=[...(w.history||[]).map((e,i)=>({e,i,t:shownInActivity(e)?eventText(e,nameAt(i),executor,w.snooze,w.observation?.results):null})).filter(x=>x.t),...pendingEdits.map(e=>({e,i:Infinity,t:{who:'',text:''}}))].sort((a,b)=>String(a.e.at).localeCompare(String(b.e.at))||a.i-b.i);
 const showArticle=()=>document.getElementById(ARTICLE_REVIEW_ID)?.scrollIntoView?.({block:'start',behavior:'smooth'});
 const shown=all?rows:rows.slice(-RECENT),hidden=rows.length-shown.length;
 // Images go with the message (2026-11-03 user request, task-detail/task-images.tsx): pasted, dropped or added, numbered
 // in the order they were added so the text can say "Image 1"; documents too (2026-11-15), shown by name. They stay
 // with the draft until it is sent.
 const [storedImages,setStoredImages,clearImages]=useTaskDraft('commentImages','');
 const images=useComposerFiles({stored:readMessageFiles(storedImages),store:list=>{if(list.length)setStoredImages(JSON.stringify(list));else clearImages();},max:TASK_FILES_PER_MESSAGE});
 // An article's edits not made a version yet become one first, which the Agent then works from (2026-11-04).
 async function send(){const extra=images.payload();let target=review;if(review&&articleEdit?.artifactId===review.artifactId){const v=await articleEdit.version();if(!v){onFailed();return;}target={...review,artifactId:v.artifactId,revision:v.revision};}
  const d=target?await update('requestStageChanges',{...target,comment:message,...extra}):await update('comment',{comment:message,...extra});if(d){clearMessage();images.sent();}else onFailed();}
 const composer=(!done&&!closed)||Boolean(message),writing=!done&&!closed;
 return <Card ref={cardRef} className="order-5 scroll-mt-4" aria-label={$t('common.activity')} title={$t('common.activity')}>
  {hidden>0&&<Button variant="link" size="sm" className="h-auto font-normal self-start p-0" onClick={()=>setAll(true)}>{$t('taskDetail.showEarlier',{0:hidden})}</Button>}
  <ol className="flex flex-col gap-3">{shown.map(({e,t,i})=>{const who=t!.who===$t('common.you')?(e.actor&&people.get(e.actor))||$t('common.member'):t!.who;
   // Until the members load, a person's name is a placeholder bar, not "Member" that turns into the name (UI review 2026-10-22).
   const pending=t!.who===$t('common.you')&&Boolean(e.actor)&&!membersLoaded,name=pending?<Skeleton className="inline-block h-3.5 w-16 align-middle"/>:who;
   if(e.action==='comment'||e.action==='requestStageChanges')return <li key={`${e.at}:${e.action}:${e.comment}`} className="flex items-start gap-2">{pending?null:<ActorAvatar type="user" name={who} size="xs"/>}<div className="flex min-w-0 flex-1 flex-col gap-0.5"><p className={cn(text.body,'flex flex-wrap items-center gap-x-2 gap-y-1')}><span data-actor="">{name}</span>{e.action==='requestStageChanges'&&<Tag tone="violet">{$t('taskDetail.requestChanges')}</Tag>}<time className="ml-auto text-muted-foreground">{when(e.at)}</time></p><p className={cn(text.body,'break-words whitespace-pre-wrap')}>{e.comment}</p>{e.images&&<MessageImages images={e.images}/>}{e.documents&&<MessageDocuments documents={e.documents}/>}</div></li>;
   const artifact=VERSION_EVENTS.includes(e.action)&&e.artifactId?artifacts.get(e.artifactId):undefined;
   const unversioned=e.action===UNVERSIONED?edits:null,mine=Boolean(unversioned&&me?.id&&unversioned.savedBy===me.id);
   // Since 2026-11-30 a version a person made names the languages it changed, and one sent for review says so.
   const langs=e.locales?.length?languageNames(e.locales):'';
   const line=unversioned?unversionedLine(unversioned,mine):!artifact?plain[e.action]||t!.text:e.action==='editArticleDraft'?(e.submitted?(langs?$t('articleCard.eventFilledIn',{0:langs,1:artifact.version}):$t('articleCard.eventSubmitted',{0:artifact.version})):editsLine(langs?$t('articleCard.eventEditedLanguages',{0:langs,1:artifact.version}):$t('taskDetail.editedArticleVersion',{0:artifact.version}),artifact.edits)):e.action==='restoreArticleVersion'?(artifact.restoredFrom?.locale?$t('articleCard.eventRestoredLanguage',{0:languageName(artifact.restoredFrom.locale),1:artifact.restoredFrom.version,2:artifact.version}):artifact.restoredFrom?$t('taskDetail.restoredArticleVersion',{0:artifact.restoredFrom.version,1:artifact.version}):t!.text):$t('taskDetail.deliveredVersion',{0:artifact.version,1:stepOf(artifact)});
   const actor=unversioned?(mine?$t('common.you'):people.get(unversioned.savedBy)||unversioned.savedByName):e.action==='runSucceeded'?executor:name,open=unversioned?showArticle:artifact?()=>openVersion({artifact,locale:artifact.restoredFrom?.locale||e.locales?.[0]}):undefined;
   return <li key={`${e.at}:${e.action}:${e.runId||''}:${i}`} className={cn(text.muted,'flex items-start gap-2')}><span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center [&_svg]:size-3.5">{eventIcons[e.action]||<Play/>}</span><p className="min-w-0 flex-1 break-words"><span data-actor="" className="text-foreground">{actor}</span>{getCurrentLocale()==='ru-RU'?' — ':' '}{line}{open&&<> <Button variant="link" size="sm" className="h-auto font-normal p-0 align-baseline" onClick={open}>{$t('common.view')}</Button></>}</p><time className="shrink-0">{when(e.at)}</time></li>;})}
   {!rows.length&&<li className={text.muted}>{$t('taskDetail.noActivityYet')}</li>}</ol>
  {view&&<VersionReader key={`${view.id}:${viewing?.locale||''}`} data={data} artifact={view} locale={viewing?.locale} versions={[...artifacts.values()]} who={people.get(view.createdBy)||$t('common.member')} title={`${stepOf(view)} · ${$t('taskDetail.versionNumber',{0:view.version})}`} update={update} busy={busy} onClose={()=>openVersion(undefined)}/>}
  {/* The send button is disabled while the box is empty; the box itself stays as it is. */}
  {composer&&(writing?<InputGroup className='has-disabled:bg-transparent has-disabled:opacity-100 dark:has-disabled:bg-input/30' onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={images.onDrop}>
   <InputGroupTextarea id='nr-composer' aria-label={$t('taskDetail.noteExecutor')} rows={1} className='max-h-60 min-h-8 px-2.5 pt-2' value={message} disabled={busy} placeholder={hint} onChange={e=>{setMessage(e.target.value);}} onPaste={images.onPaste}/>
   {images.count>0&&<InputGroupAddon align='block-end' className='flex-col items-stretch gap-2 font-normal'><ComposerImages images={images.images} disabled={busy} onRemove={images.remove}/><ComposerDocuments documents={images.documents} onRemove={images.remove}/></InputGroupAddon>}
   <InputGroupAddon align='block-end' className='flex-wrap gap-x-3 gap-y-1 font-normal'><AttachButton disabled={busy||images.count>=TASK_FILES_PER_MESSAGE} onFiles={images.add}/><Button className='ml-auto' size='sm' disabled={busy||!message.trim()||images.uploading} onClick={()=>void send()}>{review?$t('taskDetail.sendRequestChanges'):$t('taskDetail.send')}</Button></InputGroupAddon>
  </InputGroup>:<Textarea aria-label={$t('taskDetail.noteExecutor')} rows={1} className='max-h-40 min-h-8 resize-none py-1.5' value={message} readOnly/>)}
  <ImageProblem>{writing&&images.problem}</ImageProblem>
  {error&&<p role="alert" className="nr-error">{error}</p>}
 </Card>;
}
// Related pages (2026-12-02: several, at most MAX_TASK_PAGES, shared/linked-pages.ts): the linked pages, each with
// Remove, and a search of Website content that adds one at a time and stays open for the next; a link on the site it has
// not read is offered as Use this link (start-pages.tsx). A page already linked is not offered again.
function PageLinkEditor({data,projectId,taskId,busy,update}:{data:Data;projectId:number;taskId:string;busy:boolean;update:Update}){
 const linked=linkedPagesOf(data.work),full=linked.length>=MAX_TASK_PAGES,[q,setQ]=useState(''),[hits,setHits]=useState<SiteHit[]>(),[focused,setFocused]=useState(!linked.length);
 useEffect(()=>{if(full)return;const t=setTimeout(()=>{void call<SiteHit[]>(projectId,taskId,'pages',{q}).then(r=>setHits(Array.isArray(r)?r:[])).catch(()=>setHits([]));},250);return()=>clearTimeout(t);},[q,full,projectId,taskId]);
 const path=(u:string)=>{try{return new URL(u).pathname;}catch{return u;}};
 const keys=new Set(linked.map(p=>pageKey(p.url,data.pageIdentity))),fresh=(hits||[]).filter(h=>!keys.has(pageKey(h.url,data.pageIdentity)));
 const link=fresh.find(h=>h.link),shown=[...fresh.filter(h=>!h.link).slice(0,link?5:6),...(link?[link]:[])];
 return <div className="flex flex-col gap-3 text-sm">
  {linked.length>0&&<ul className="-mr-1 flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1" data-linked-pages="">{linked.map(p=><li key={p.url} className="flex items-start justify-between gap-2 rounded-md border px-2.5 py-1.5">
   <div className="nr-td-page min-w-0"><a className="nr-link" href={p.url} target="_blank" rel="noreferrer">{p.title||path(p.url)}<ExternalLink aria-hidden="true" className="shrink-0"/></a><small>{path(p.url)}</small></div>
   <Button size="sm" variant="ghost" disabled={busy} aria-label={$t('taskDetail.removeRelatedPage',{0:p.title||path(p.url)})} onClick={()=>void update('linkPage',{url:p.url,unlink:true})}>{$t('common.remove')}</Button></li>)}</ul>}
  {full?<p className="nr-td-muted" data-pages-full="">{$t('taskDetail.relatedPagesFull',{0:MAX_TASK_PAGES})}</p>:<>
   <label className="nr-td-search"><Search aria-hidden="true"/><input aria-label={$t('common.searchPages')} value={q} placeholder={$t(linked.length?'taskDetail.addRelatedPage':'taskDetail.searchPagesWebsiteContent')} onFocus={()=>setFocused(true)} onChange={e=>setQ(e.target.value)}/></label>
   {hits&&(focused||q)&&(shown.length?<>{shown.length===1&&link&&<p className='nr-td-muted'>{$t('taskDetail.noMatchingPages')}</p>}<ul className="nr-td-hits">{shown.map(h=><li key={`${h.link?'link':'page'}:${h.url}`}><button type="button" data-use-link={h.link?'':undefined} disabled={busy} onClick={()=>void update('linkPage',{url:h.url}).then(d=>{if(d)setQ('');})}><b>{h.link?$t('taskPages.useLink'):h.title||path(h.url)}</b><small>{h.link?linkText(h.url):path(h.url)}</small></button></li>)}</ul></>:<p className="nr-td-muted">{q||linked.length?$t('taskDetail.noMatchingPages'):$t('taskDetail.websiteContentNoPagesYet')}</p>)}
   {linked.length>0&&<p className="nr-td-muted" data-pages-count="">{$t('taskDetail.relatedPagesCount',{0:linked.length,1:MAX_TASK_PAGES})}</p>}</>}
  {!linked.length&&data.work.contentId&&<p className="nr-td-muted">{$t('taskDetail.linkedOldContentMappingPicking')}</p>}
 </div>;
}
