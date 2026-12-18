import { formatCompactIn, formatDate, joinList, joinSentences, withDetail } from '#lib/format';
import { CONTENT_WORKSHOP, WORKSHOP_SKILLS } from '#lib/features';
import { type Message, useMessageState, getCurrentLocale, $t, $tj, $legacyText } from "#i18n";
import {useEffect,useMemo,useRef,useState,type ReactElement,type ReactNode} from 'react';
import {Link,useLocation,useNavigate,useSearchParams} from 'react-router';
import {useNavigationGuard} from '@nocobase/app-client';
import {nocobaseClient as api} from '#lib/nocoreach-api';
import {segmentedItemClass,segmentedListClass} from '#components/reach/segmented';
import {ExternalLinkIcon,FileIcon,PencilIcon,PlusIcon,SearchIcon,Trash2Icon,XIcon} from 'lucide-react';
import {useBusinessAccess} from '#hooks/use-business-access';
import {PageContainer,PageHeader} from '#components/reach/page';
import {Tag} from '#components/reach/tag';
import {InfoTip,WithInfo} from '#components/reach/info-tip';
import {useMediaQuery} from '#hooks/use-media-query';
import {ListSkeleton} from '#components/reach/states';
import {Button} from '#components/ui/button';
import {FieldError} from '#components/ui/field';
import {toast} from '#lib/toast';
import {ConnectionError} from '#components/connection-error';
import {Switch} from '#components/ui/switch';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from '#components/ui/dialog';
import {Sheet,SheetContent,SheetHeader,SheetTitle} from '#components/ui/sheet';
import {cn} from '#lib/utils';
import {useProject,useUnsavedWarning} from './reach-data';
import {playbookRequest,localizePlaybookList,type PlaybookList} from './playbook-model';
import {skillRequest,readSkillFiles,skillFor,skillSummary,SKILL_NAME,type LinkRead,type Skill,type SkillAnalysis,type SkillList} from './skill-model';
import {confirmAction,confirmUnsavedLeave} from '#components/reach/confirm';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#components/ui/select';
import { schemeName } from './analysis-rules/scheme-name';
// Skills (SPEC §6.0): how a kind of work is done, as SKILL.md (name, when to use it, how) and files that come with it. One
// library for every project; turned on here, a Skill goes with every task for the Agent to use when it fits. A 做法 step
// can name Skills, and that step always uses them.
// Each Skill's uses, one per playbook step that names it (n counts from 1, as the playbook drawer numbers its steps).
// Shown as the playbooks' tags in the list and the drawer (a drawer tag opens the playbook and names the step on
// hover); sentences (the delete confirmations) name them as text.
type Use={playbookId:string;playbook:string;n:number;step:string};
type Usage=Record<string,Use[]>;
const usesText=(uses:Use[])=>joinList(uses.map(u=>`${u.playbook} · ${u.step}`));
const playbooksOf=(uses:Use[])=>[...new Map(uses.map(u=>[u.playbookId,u.playbook])).entries()];
const day=(iso:string)=>formatDate(iso);
// New skill has its own address (?new=1 beside the page's other parameters), so a refresh reopens it over the same list.
// Opening pushes a history entry and notes its index; closing goes back to the list when it is still that entry, and
// otherwise (opened from a link, or the entry was replaced when Back was refused after a refresh) replaces the address,
// so closing never steps out of the application.
const NEW_SKILL='new';
const historyIndex=()=>(window.history.state as {idx?:number}|null)?.idx;
// Below this width the table (40rem beside the sidebar) would scroll sideways, so each Skill is a card.
const TABLE_QUERY='(min-width: 64rem)';
// A required field's label: the name, then an asterisk screen readers skip (the field says aria-required).
const Required=({children}:{children:ReactNode})=><span>{children} <span aria-hidden="true">*</span></span>;
export default function SkillsPage(){
 const {project,error:projectError}=useProject();
 const {can:canCreate,isPending:createPending}=useBusinessAccess('nrSkills.create'),{can:canImport,isPending:importPending}=useBusinessAccess('nrSkills.import'),{can:canImportLink,isPending:linkPending}=useBusinessAccess('nrSkills.importLink'),{can:canRemove}=useBusinessAccess('nrSkills.remove');
 const {can:canReadLink,isPending:readPending}=useBusinessAccess('nrSkills.readLink',project?.id??null),{can:canEnable}=useBusinessAccess('nrSkills.setEnabled',project?.id??null);
 const canAdd=canCreate||canImport||(canReadLink&&canImportLink);
 const [params,setParams]=useSearchParams();
 const location=useLocation(),navigate=useNavigate(),wide=useMediaQuery(TABLE_QUERY,true);
 const creating=params.has(NEW_SKILL);
 const openNew=()=>setParams(p=>{const next=new URLSearchParams(p);next.set(NEW_SKILL,'1');return next;},{state:{[NEW_SKILL]:(historyIndex()??-1)+1}});
 const closeNew=()=>{const pushed=(location.state as Record<string,unknown>|null)?.[NEW_SKILL];if(typeof pushed==='number'&&pushed>0&&pushed===historyIndex())void navigate(-1);else setParams(p=>{const next=new URLSearchParams(p);next.delete(NEW_SKILL);return next;},{replace:true});};
 // A link to New skill for someone who cannot add one falls back to the list.
 const unwanted=creating&&Boolean(project)&&!createPending&&!importPending&&!linkPending&&!readPending&&!canAdd;
 useEffect(()=>{if(unwanted)setParams(p=>{const next=new URLSearchParams(p);next.delete(NEW_SKILL);return next;},{replace:true});},[unwanted,setParams]);
 const [list,setList]=useState<SkillList>(),[rawPlaybooks,setRawPlaybooks]=useState<PlaybookList>(),[q,setQ]=useState(''),[filter,setFilter]=useState(''),[open,setOpen]=useState<string|null>(null),[picked,setPicked]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useMessageState('');
 const usage:Usage={};for(const p of localizePlaybookList(rawPlaybooks)?.playbooks||[])p.steps.forEach((step,i)=>{for(const ref of step.skills||[]){const key=skillFor(list?.skills||[],ref)?.id??ref;(usage[key]||=[]).push({playbookId:p.id,playbook:p.name,n:i+1,step:step.name});}});
 const load=()=>{if(project)void skillRequest<SkillList>('list',project.id).then(setList).catch(()=>setError(() => ($t('skills.notLoadSkillsRefreshTry'))));};
 useEffect(load,[project?.id]);
 // `?skill=` opens a Skill's detail, as Analysis rules and an opportunity found by a Skill link to it.
 const asked=params.get('skill');
 useEffect(()=>{if(asked&&list?.skills.some(s=>s.id===asked))setOpen(asked);},[asked,list]);
 const close=()=>{setOpen(null);if(params.has('skill')){const p=new URLSearchParams(params);p.delete('skill');setParams(p,{replace:true});}};
 // Which 做法 steps name each Skill, from this project's playbooks.
 useEffect(()=>{if(!project)return;void playbookRequest<PlaybookList>('list',project.id).then(setRawPlaybooks).catch(()=>undefined);},[project?.id]);
 const visible=useMemo(()=>(list?.skills||[]).filter(s=>(CONTENT_WORKSHOP||!(s.builtIn&&WORKSHOP_SKILLS.includes(s.name)))&&(!filter||(filter==='analysis'?Boolean(s.analysis):(filter==='on')===s.enabled))&&(!q.trim()||`${s.name} ${skillSummary(s)} ${s.description}`.toLowerCase().includes(q.trim().toLowerCase()))),[list,q,filter]);
 // Success is a toast, which shows above an open drawer; a failure is said where the switch was used (`fail`).
 async function toggle(s:Skill,enabled:boolean,fail:(m:Message)=>void=setError){if(!project||!canEnable)return;fail('');setList(l=>l&&{...l,skills:l.skills.map(x=>x.id===s.id?{...x,enabled}:x)});
  try{await skillRequest('setEnabled',project.id,{skillId:s.id,enabled});toast.success(() => (enabled?$t('skills.enabledProject',{0:s.name}):$t('skills.turnedOffProject',{0:s.name})));}catch(e){fail(() => (e instanceof Error?$legacyText(e.message):$t('common.notChangedTryAgain')));load();}}
 // Built-in Skills remain editable; only untouched seed metadata is safe to translate.
 const selected=list?.skills.find(s=>s.id===open)||null;
 const analysisCount=(list?.skills||[]).filter(s=>s.analysis).length;
 // Rows ticked to delete together (only those still listed and shown count).
 const ticked=visible.filter(s=>picked.includes(s.id)),allTicked=visible.length>0&&ticked.length===visible.length;
 async function removeTicked(){if(!project||!canRemove||!ticked.length)return;const used=ticked.filter(s=>usage[s.id]?.length).map(s=>s.name);
  if(!(await confirmAction({title:() => ($t('skills.deleteSkills',{0:ticked.length})),description:() => (used.length?$t('skills.themSetPlaybooksStepsCannot',{0:joinList(used)}):undefined),action:'common.delete'})))return;setBusy(true);setError('');
  try{const r=await skillRequest<{removed:string[]}>('remove',project.id,{skillIds:ticked.map(s=>s.id)});toast.success(() => ($t('skills.skillsDeleted',{0:r.removed.length})));setPicked([]);load();}catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('common.notDeletedTryAgain')));}finally{setBusy(false);}}
 const about=joinSentences([$t('skills.instructionsHowKindWorkSkills'),$t('skills.dailyAnalysisDescription')]);
 // On a phone New skill stays on the title row and the description moves into an ⓘ, so the first Skill shows early.
 return <PageContainer className="nr-page"><PageHeader compact title="Skills" info={<InfoTip className="sm:hidden" label={$t('common.what',{0:$t('skills.skills')})}><p>{about}</p></InfoTip>} description={about} actions={canAdd&&<Button disabled={!project} onClick={openNew}><PlusIcon/>{$t('skills.newSkill')}</Button>}/>
  {(error||projectError)&&<p role="alert" className="nr-error">{error||projectError}</p>}
  <section className="flex flex-col gap-3" aria-label={$t('skills.skills')}>
   <div className="flex flex-wrap items-center gap-2"><label className="relative flex min-w-0 flex-1 items-center sm:max-w-72"><SearchIcon className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden="true"/><input aria-label={$t('skills.searchSkills')} value={q} onChange={e=>setQ(e.target.value)} placeholder={$t('skills.searchSkills')} className="w-full pl-8!"/></label>
    <Select value={filter||'all'} onValueChange={v=>setFilter(v==='all'?'':String(v))}><SelectTrigger className="w-36 shrink-0 sm:w-40" aria-label={$t('skills.filterEnabled')}><SelectValue>{(v:string)=>v==='on'?$t('skills.enabledInProject'):v==='off'?$t('common.off'):v==='analysis'?$t('skills.filterDailyAnalysis',{0:analysisCount}):$t('skills.all')}</SelectValue></SelectTrigger><SelectContent className="w-auto max-w-[min(var(--container-sm),var(--available-width))] min-w-(--anchor-width) [&_[data-slot=select-item]>:first-child]:whitespace-normal"><SelectItem value="all">{$t('skills.all')}</SelectItem><SelectItem value="on">{$t('skills.enabledInProject')}</SelectItem><SelectItem value="off">{$t('common.off')}</SelectItem><SelectItem value="analysis">{$t('skills.filterDailyAnalysis',{0:analysisCount})}</SelectItem></SelectContent></Select>
    {canRemove&&ticked.length>0&&<span className="ml-auto flex items-center gap-2 text-sm" role="group" aria-label={$t('skills.selectedSkills')}><span className="text-muted-foreground">{$tj('skills.selected',{0:ticked.length})}</span><Button size="sm" variant="ghost" disabled={busy} onClick={()=>setPicked([])}>{$t('common.clearSelection')}</Button><Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={()=>void removeTicked()}><Trash2Icon/>{$t('skills.deleteSelected')}</Button></span>}</div>
   {!list?(error||projectError?null:<ListSkeleton rows={6}/>):visible.length&&!wide?<ul className="flex flex-col gap-2" aria-label="Skills">{visible.map(s=><li key={s.id} data-skill-id={s.id} className="flex cursor-pointer gap-3 rounded-lg border bg-card p-3" onClick={()=>setOpen(s.id)}>
     {canRemove&&<input type="checkbox" className="mt-0.5 shrink-0" aria-label={$t('common.selectValue',{0:s.name})} checked={picked.includes(s.id)} onClick={e=>e.stopPropagation()} onChange={e=>setPicked(e.target.checked?[...picked,s.id]:picked.filter(x=>x!==s.id))}/>}
     <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex items-start gap-2"><button type="button" className="min-w-0 flex-1 truncate text-left font-mono text-sm font-medium hover:underline" onClick={e=>{e.stopPropagation();setOpen(s.id);}}>{s.name}</button>
       <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" onClick={e=>e.stopPropagation()}><span aria-hidden="true">{$t('skills.currentProject')}</span><Switch aria-label={$t('skills.enableProjectValue',{0:s.name})} checked={s.enabled} disabled={!canEnable} onCheckedChange={v=>void toggle(s,v)}/></span></div>
      <p className="line-clamp-2 text-xs text-muted-foreground">{skillSummary(s)}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><UsedIn wrap uses={usage[s.id]||[]} analysis={Boolean(s.analysis)}/><span className="flex items-center gap-1 tabular-nums" title={$t('skills.attachedFiles')}><FileIcon className="size-3.5" aria-hidden="true"/><span className="sr-only">{$t('skills.attachedFiles')}</span>{s.files.length}</span></div>
     </div></li>)}</ul>
   :visible.length?<div className="relative overflow-x-auto rounded-lg border bg-card"><table className="w-full min-w-[40rem] table-fixed border-collapse text-sm" aria-label="Skills">
    <colgroup>{canRemove&&<col className='w-10'/>}<col/><col className='w-64'/><col className='w-20'/><col className='w-20'/></colgroup>
    <thead data-slot="table-header" className="text-xs text-muted-foreground"><tr>{canRemove&&<th className="py-2 pr-0 pl-3"><input type="checkbox" aria-label={$t('common.select')} checked={allTicked} onChange={e=>setPicked(e.target.checked?visible.map(s=>s.id):[])}/></th>}{[$t('skills.nameWhenUse'),$t('skills.usedIn'),$t('skills.attachedFiles')].map(h=><th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}<th className="px-3 py-2 text-left font-medium"><WithInfo help={$t('skills.projectEnablementHelp')}>{$t('skills.currentProject')}</WithInfo></th></tr></thead>
    <tbody>{visible.map(s=><tr key={s.id} data-skill-id={s.id} className="cursor-pointer border-t transition-colors hover:bg-muted/40" onClick={()=>setOpen(s.id)}>
     {canRemove&&<td className="py-2.5 pr-0 pl-3" onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={$t('common.selectValue',{0:s.name})} checked={picked.includes(s.id)} onChange={e=>setPicked(e.target.checked?[...picked,s.id]:picked.filter(x=>x!==s.id))}/></td>}
     <td className="px-3 py-2.5"><button type="button" className="block w-full truncate text-left font-mono font-medium hover:underline" onClick={e=>{e.stopPropagation();setOpen(s.id);}}>{s.name}</button><p className="truncate text-xs text-muted-foreground">{skillSummary(s)}</p></td>
     <td className='px-3 py-2.5' title={usesText(usage[s.id]||[])||undefined}><UsedIn uses={usage[s.id]||[]} analysis={Boolean(s.analysis)}/></td>
     <td className="px-3 py-2.5 text-xs text-muted-foreground tabular-nums">{s.files.length}</td>
     <td className="px-3 py-2.5" onClick={e=>e.stopPropagation()}><Switch aria-label={$t('skills.enableProjectValue',{0:s.name})} checked={s.enabled} disabled={!canEnable} onCheckedChange={v=>void toggle(s,v)}/></td></tr>)}</tbody></table></div>
   :<p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{list.skills.length?$t('skills.noMatchingSkillsMessage'):$t('skills.noSkillsYetClickNew')}</p>}
  </section>
  {project&&creating&&canAdd&&<NewSkill projectId={project.id} canCreate={canCreate} canImport={canImport} canImportLink={canImportLink} canReadLink={canReadLink} onClose={closeNew} onCreated={s=>{closeNew();toast.success(() => ($t('skills.createdTasksUseOnceEnabled',{0:s.name})));load();setOpen(s.id);}}
   onImported={r=>{closeNew();toast.success(() => joinSentences([r.imported.length?$t('skills.skillsImportedTasksUseThem',{0:r.imported.length,1:joinList(r.imported)}):$t('skills.noSkillsImported'),r.skipped.length?$t('skills.skippedValueMessage',{0:r.skipped.length,1:joinList(r.skipped.map(x=>withDetail(x.name,$legacyText(x.reason))))}):'']));load();}}/>}
  {project&&<SkillDrawer projectId={project.id} canEnable={canEnable} canRemove={canRemove} skill={selected} usage={selected?usage[selected.id]||[]:[]} onClose={close} onToggle={(v,fail)=>selected&&void toggle(selected,v,fail)} onChanged={closed=>{load();if(closed)close();}}/>}
 </PageContainer>;
}
// 新建: fill in name, when to use it and how; pick a Skill folder (with SKILL.md) or a single SKILL.md file; or paste a link
// (GitHub, or an https SKILL.md) — read first to see what is there, a repository with several Skills lists them to pick one.
type Imported={imported:string[];skipped:{name:string;reason:string}[]};
function NewSkill({projectId,canCreate,canImport,canImportLink,canReadLink,onClose,onCreated,onImported}:{projectId:number;canCreate:boolean;canImport:boolean;canImportLink:boolean;canReadLink:boolean;onClose:()=>void;onCreated:(s:Skill)=>void;onImported:(r:Imported)=>void}):ReactElement{
 const canLink=canReadLink&&(canImport||canImportLink);
 const [mode,setMode]=useState<'form'|'folder'|'link'>(canCreate?'form':canImport?'folder':'link'),[url,setUrl]=useState(''),[link,setLink]=useState<LinkRead|null>(null),[ticked,setTicked]=useState<string[]>([]),[find,setFind]=useState(''),[reading,setReading]=useState(false),[name,setName]=useState(''),[description,setDescription]=useState(''),[body,setBody]=useState(''),[picked,setPicked]=useState<{files:{path:string;text:string}[];skipped:string[]}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useMessageState('');
 async function readLink(){if(!canLink)return;setError('');if(!url.trim()){setError(() => ($t('skills.pasteLink')));return;}setReading(true);setLink(null);setTicked([]);setFind('');
  try{setLink(await skillRequest<LinkRead>('readLink',projectId,{url:url.trim()}));}catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('skills.notReadTryAgain')));}finally{setReading(false);}}
 // A repository with several Skills: tick any number (those already here cannot be), filter by name or use, tick all shown.
 const choices=link?.choices||[],shown=choices.filter(c=>!find.trim()||`${c.name} ${c.description}`.toLowerCase().includes(find.trim().toLowerCase())),selectable=shown.filter(c=>!c.exists).map(c=>c.path),allTicked=selectable.length>0&&selectable.every(p=>ticked.includes(p));
 async function pick(list:FileList|null,folder:boolean){setError('');setPicked(null);if(!list?.length)return;const r=await readSkillFiles(list,folder);
  // A single Markdown file is the SKILL.md, whatever it is called.
  if(!folder&&r.files.length===1&&/\.(md|markdown)$/i.test(r.files[0].path))r.files[0].path='SKILL.md';
  if(!r.files.some(f=>f.path.toLowerCase()==='skill.md'||/^[^/]+\/skill\.md$/i.test(f.path))){setError(() => ($t('skills.noSkillMdFoundPick')));return;}
  setPicked(r);}
 const canSave=mode==='form'?canCreate:mode==='folder'?canImport:link?.choices?canImportLink:canImport;
 async function save(){if(!canSave)return;setError('');
  if(mode==='form'){const n=name.trim().toLowerCase();if(!SKILL_NAME.test(n)||n.length>64){setError(() => ($t('skills.invalidName')));return;}if(!description.trim()){setError(() => ($t('skills.describeWhenUseSkill')));return;}if(!body.trim()){setError(() => ($t('skills.describeHow')));return;}}
  else if(mode==='folder'&&!picked){setError(() => ($t('skills.pickSkillFolderSkillMd')));return;}
  else if(mode==='link'&&link?.choices){if(!ticked.length){setError(() => ($t('skills.selectLeastOneSkill')));return;}
   setBusy(true);try{const r=await skillRequest<Imported>('importLink',projectId,{url:url.trim(),paths:ticked});leavingRef.current=true;onImported(r);}catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('skills.notImportedTryAgain')));}finally{setBusy(false);}return;}
  else if(mode==='link'&&!link?.files){setError(() => ($t('skills.pasteLinkClickReadFirst')));return;}
  setBusy(true);try{const r=mode==='form'?await skillRequest<{skill:Skill}>('create',projectId,{name:name.trim().toLowerCase(),description,body}):await skillRequest<{skill:Skill}>('import',projectId,mode==='link'?{files:link!.files,source:link!.source}:{files:picked!.files});leavingRef.current=true;onCreated(r.skill);}
  catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('skills.notSavedTryAgain')));}finally{setBusy(false);}}
 const others=picked?picked.files.filter(f=>!/(^|\/)skill\.md$/i.test(f.path)).length:0;
 // Anything typed, pasted or picked counts as unsaved; Cancel, the close button, Escape and browser Back ask before
 // throwing it away. Once a choice is made (Cancel confirmed, saved, imported) leaving the address does not ask again.
 const dirty=Boolean(name||description||body||url.trim()||picked),leavingRef=useRef(false);
 useNavigationGuard(async attempt=>leavingRef.current||!dirty||new URLSearchParams(attempt.destination?.search).has(NEW_SKILL)||confirmUnsavedLeave());
 // Back or a link to another document, a refresh or closing the tab: the browser's own question, as the guard above
 // only sees navigations within the application.
 useEffect(()=>{if(!dirty)return;const unload=(e:BeforeUnloadEvent)=>{if(leavingRef.current)return;e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',unload);return()=>window.removeEventListener('beforeunload',unload);},[dirty]);
 const leave=()=>{leavingRef.current=true;onClose();};
 async function cancel(){if(busy)return;if(dirty&&!(await confirmUnsavedLeave()))return;leave();}
 return <Dialog open disablePointerDismissal onOpenChange={o=>{if(!o)void cancel();}}><DialogContent className="sm:max-w-2xl">
  <DialogHeader><DialogTitle>{$t('skills.newSkill')}</DialogTitle><DialogDescription>{$t('skills.skillSpellsOutHowKind')}</DialogDescription></DialogHeader>
  <div className="flex flex-col gap-3">
   <div className={cn(segmentedListClass,'self-start')} role="group" aria-label={$t('skills.howCreate')}>{([['form',$t('skills.write')],['folder',$t('skills.uploadFolder')],['link',$t('skills.enterLink')]] as const).filter(([k])=>k==='form'?canCreate:k==='folder'?canImport:canLink).map(([k,v])=><button key={k} type="button" className={segmentedItemClass} aria-pressed={mode===k} onClick={()=>{setMode(k);setError('');}}>{v}</button>)}</div>
   {mode==='form'?<>
    <label className="nr-field"><Required>{$t('common.name')}</Required><input value={name} maxLength={64} disabled={busy} aria-required onChange={e=>setName(e.target.value)} placeholder="seo-title" className="font-mono"/><span className="text-xs text-muted-foreground">{$t('skills.lowercaseEnglishLettersNumbersHyphens')}</span></label>
    <label className="nr-field"><Required>{$t('skills.whenUse')}</Required><textarea rows={2} maxLength={1024} disabled={busy} aria-required value={description} onChange={e=>setDescription(e.target.value)} placeholder={$t('skills.useWhenWritingChangingPage')}/><span className="text-xs text-muted-foreground">{$t('skills.agentUsesLineDecideWhen')}</span></label>
    <label className="nr-field"><Required>{$t('skills.how')}</Required><textarea rows={10} disabled={busy} aria-required value={body} onChange={e=>setBody(e.target.value)} className="font-mono text-xs" placeholder={$t('skills.title3060CharactersMain')}/></label>
   </>:mode==='link'?<>
    <div className="flex flex-col gap-1"><label className="nr-field"><span className="inline-flex items-center gap-1"><Required>{$t('skills.skillLink')}</Required><InfoTip label={$t('common.what',{0:$t('skills.skillLink')})}>{$t('skills.sourceRecordedSkillAttachedScripts')}</InfoTip></span><span className="flex gap-2"><input value={url} aria-required disabled={busy||reading} onChange={e=>{setUrl(e.target.value);setLink(null);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void readLink();}}} placeholder="https://github.com/owner/repo/tree/main/skills/brand-voice" className="min-w-0 flex-1"/>
     <Button type="button" variant="outline" disabled={busy||reading} onClick={()=>void readLink()}>{reading?$t('common.loadingLoading'):$t('common.read')}</Button></span></label>
     <span className="text-xs text-muted-foreground">{$t('skills.linkSkillFolderSkillMd')}</span></div>
    {link?.choices&&<fieldset className="flex flex-col gap-1.5" disabled={busy}><legend className="mb-1 flex w-full flex-wrap items-center gap-2 text-sm"><span className="flex-1">{$tj('skills.linkSkillsSelectOnesImport',{0:choices.length,1:choices.some(c=>c.exists)?$t('skills.existingOnesCannotImportedAgain'):''})}</span>
     {selectable.length>0&&<button type="button" className="text-xs text-primary hover:underline" onClick={()=>{setError('');setTicked(allTicked?ticked.filter(p=>!selectable.includes(p)):[...new Set([...ticked,...selectable])]);}}>{allTicked?$t('skills.selectNone'):find.trim()?$t('skills.selectFiltered'):$t('common.select')}</button>}</legend>
     {choices.length>8&&<div className="nr-field"><input aria-label={$t('skills.filterSkillsLink')} value={find} onChange={e=>setFind(e.target.value)} placeholder={$t('skills.filterNameUse')}/></div>}
     <ul className="flex max-h-72 flex-col divide-y overflow-y-auto rounded-lg border" aria-label={$t('skills.skillsLink')}>{shown.map(c=><li key={c.path}><label className={cn('flex gap-2.5 px-3 py-2',c.exists?'opacity-60':'cursor-pointer hover:bg-muted/40')}>
      <input type="checkbox" className="mt-1" disabled={c.exists} checked={!c.exists&&ticked.includes(c.path)} onChange={e=>{setError('');setTicked(e.target.checked?[...ticked,c.path]:ticked.filter(p=>p!==c.path));}}/>
      <span className="flex min-w-0 flex-col gap-0.5"><span className="flex items-center gap-2 font-mono text-sm font-medium">{c.name}{c.exists&&<Tag tone="grey">{$t('skills.exists')}</Tag>}</span><span className="line-clamp-2 text-xs text-muted-foreground">{c.description}</span></span></label></li>)}
      {!shown.length&&<li className="px-3 py-4 text-center text-xs text-muted-foreground">{$t('skills.noMatchingSkills')}</li>}</ul></fieldset>}
    {busy&&link?.choices&&<p role="status" className="text-sm text-muted-foreground">{$tj('skills.readingImportingSkillsTakeMoment',{0:ticked.length})}</p>}
    {link?.files&&<div role="status" className="flex flex-col gap-0.5 rounded-lg border p-3 text-sm"><p><span className="font-mono font-medium">{link.name}</span><span className="text-muted-foreground"> · {link.files.length-1?$t('skills.attachedFileCount',{0:link.files.length-1}):$t('skills.noAttachedFiles')}{link.skipped?.length?$t('skills.skippedFilesSuffix',{0:link.skipped.length,1:joinList(link.skipped.slice(0,3)),2:link.skipped.length>3?'…':''}):''}</span></p><p className="line-clamp-3 text-xs text-muted-foreground">{link.description}</p></div>}
   </>:<>
    <label className="nr-field"><WithInfo help={$t('skills.nameWhenUseReadTop')}>{$t('skills.skillFolderContainingSkillMd')}</WithInfo><input type="file" multiple disabled={busy} {...{webkitdirectory:''}} onChange={e=>void pick(e.target.files,true)}/></label>
    <label className="nr-field">{$t('skills.pickSingleSkillMdFile')}<input type="file" accept=".md,.markdown" disabled={busy} onChange={e=>void pick(e.target.files,false)}/></label>
    {picked&&<p role="status" className="text-sm">{$tj('skills.readSkillMd',{0:others?$t('skills.additionalFiles',{0:others}):'',1:picked.skipped.length?$t('skills.skippedFilesSummary',{0:picked.skipped.length,1:joinList(picked.skipped.slice(0,3)),2:picked.skipped.length>3?'…':''}):''})}</p>}
   </>}
   {/* A link GitHub cannot be read from: the folder can be downloaded elsewhere and uploaded here instead. */}
   <ConnectionError message={error} hint={mode==='link'&&canImport?$t('skills.uploadFolderInstead'):undefined} alternative={mode==='link'&&canImport?<Button type="button" size="sm" variant="outline" onClick={()=>{setMode('folder');setError('');}}>{$t('skills.useUploadFolder')}</Button>:undefined}/>
  </div>
  <DialogFooter><Button variant="ghost" disabled={busy} onClick={()=>void cancel()}>{$t('common.cancel')}</Button><Button disabled={busy||reading||!canSave} onClick={()=>void save()}>{busy?(mode==='link'&&link?.choices?$t('skills.importing'):$t('common.saving')):mode==='form'?$t('common.save'):mode==='link'&&link?.choices?$t('skills.importValue',{0:ticked.length}):$t('skills.import')}</Button></DialogFooter>
 </DialogContent></Dialog>;
}
// One Skill: turn it on here, read and edit SKILL.md in place, look at, add and remove its files, delete it. What an action
// did is a toast, shown above the drawer; why one failed is said in the drawer (the page behind it is covered), a failed
// edit by its Save button with each missing field marked, and the drawer stays open with what was typed.
// `wrap` (a phone card): a long playbook name wraps inside the card instead of pushing it wider than the screen.
function UsedIn({uses,analysis,wrap=false}:{uses:Use[];analysis:boolean;wrap?:boolean}):ReactElement{
 // Whole names, wrapping: Daily analysis first (2026-11-17), then three playbooks shown and the rest counted.
 const playbooks=playbooksOf(uses);
 if(!playbooks.length&&!analysis)return <span className='text-xs text-muted-foreground'>—</span>;
 const fit=wrap?'max-w-full whitespace-normal [overflow-wrap:anywhere]':undefined;
 return <span className={cn('flex flex-wrap gap-1',wrap&&'min-w-0 max-w-full')}>{analysis&&<DailyAnalysisTag/>}{playbooks.slice(0,3).map(([id,name])=><Tag key={id} tone='grey' className={fit}>{name}</Tag>)}{playbooks.length>3&&<Tag tone='grey'>+{playbooks.length-3}</Tag>}</span>;
}
const DailyAnalysisTag=()=><Tag tone='violet' data-daily-analysis=''>{'✦ '}{$t('dailyAnalysis.dailyAnalysis')}</Tag>;
// A Skill's detail, under Used in playbooks: whether the active analysis scheme uses it every day. On, what it found in
// the last 30 days with a link to those opportunities; off, the input tokens it would add a month, or why it cannot be
// turned on while the scheme has five.
function DailyAnalysisUse({skill,analysis:a,canSet,busy,onChange}:{skill:Skill;analysis:SkillAnalysis;canSet:boolean;busy:boolean;onChange:(on:boolean)=>void}):ReactElement{
 const full=!a.on&&a.used>=a.max;
 return <div data-daily-analysis-use=''><h3 className='text-xs font-medium text-muted-foreground'><WithInfo help={$t('skills.dailyAnalysisInfo')}>{$t('skills.usedInDailyAnalysis')}</WithInfo></h3>
  <div className='mt-1.5 flex flex-wrap items-center gap-2 text-sm'><label className='flex items-center gap-2'><Switch checked={a.on} disabled={!canSet||busy||full} onCheckedChange={v=>onChange(Boolean(v))}/>{$t('skills.findOpportunitiesDaily')}</label><span className='text-xs text-muted-foreground'>{$t('skills.currentScheme',{0:schemeName(a.schemeName),1:a.used,2:a.max})}</span></div>
  <p className='mt-1 text-xs text-muted-foreground'>{a.on?<>{$t('skills.foundLately',{0:a.found,1:a.handedOff})}{' · '}<Link to={`/opportunities?skill=${encodeURIComponent(skill.id)}`} className='text-foreground hover:underline'>{$t('skills.viewOpportunities')}</Link></>:full?$t('skills.schemeFull',{0:a.max}):formatCompactIn('analysisSkills.monthlyTokens',a.monthlyTokens)}</p>
 </div>;
}
function SkillDrawer({projectId,canEnable,canRemove,skill,usage,onClose,onToggle,onChanged}:{projectId:number;canEnable:boolean;canRemove:boolean;skill:Skill|null;usage:Use[];onClose:()=>void;onToggle:(v:boolean,fail:(m:Message)=>void)=>void;onChanged:(closed:boolean)=>void}):ReactElement{
 const {can:canEdit}=useBusinessAccess('nrSkills.edit'),{can:canAddFiles}=useBusinessAccess('nrSkills.addFiles'),{can:canRemoveFile}=useBusinessAccess('nrSkills.removeFile');
 const {can:canSetSkill}=useBusinessAccess('nrAnalysisRules.setSkill',projectId);
 const [analysis,setAnalysis]=useState<SkillAnalysis|null>(null);
 const [content,setContent]=useState<{body:string;files:{path:string;text:string}[]}>(),[draft,setDraft]=useState<{name:string;description:string;body:string}|null>(null),[shown,setShown]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useMessageState(''),[tried,setTried]=useState(false);
 const read=()=>{if(skill)void skillRequest<{body:string;files:{path:string;text:string}[];analysis?:SkillAnalysis|null}>('get',projectId,{skillId:skill.id}).then(r=>{setContent({body:r.body,files:r.files});setAnalysis(r.analysis??null);}).catch(()=>setError(() => ($t('skills.notLoadSkill'))));};
 useEffect(()=>{setContent(undefined);setAnalysis(null);setDraft(null);setShown('');setError('');read();},[skill?.id,skill?.updatedAt]);
 // Used in daily analysis: the switch changes the project's active analysis scheme, the same list Analysis rules shows.
 async function setDaily(on:boolean){if(!skill||!canSetSkill)return;setBusy(true);setError('');
  try{await api.action('nrAnalysisRules','setSkill',{method:'POST',body:{projectId,skillId:skill.id,on},unwrap:'data'});toast.success(() => (on?$t('skills.dailyAnalysisOn',{0:skill.name}):$t('skills.dailyAnalysisOff',{0:skill.name})));read();onChanged(false);}
  catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('common.notChangedTryAgain')));}finally{setBusy(false);}}
 // What the server requires of an edit, checked before sending so each missing field is marked where it is.
 const bad=draft?{name:!SKILL_NAME.test(draft.name.trim().toLowerCase())||draft.name.trim().length>64,description:!draft.description.trim(),body:!draft.body.trim()}:null,invalid=Boolean(bad&&(bad.name||bad.description||bad.body)),shownBad=tried&&invalid?bad:null;
 const edited=Boolean(draft&&content&&skill&&(draft.name!==skill.name||draft.description!==skill.description||draft.body!==content.body));
 useUnsavedWarning(edited);
 async function act(action:'edit'|'remove'|'removeFile'|'addFiles',body:object,message:Message,closed=false){if(!skill||!({edit:canEdit,remove:canRemove,removeFile:canRemoveFile,addFiles:canAddFiles}[action]))return;setBusy(true);setError('');
  try{await skillRequest(action,projectId,{skillId:skill.id,...body});setDraft(null);toast.success(message);onChanged(closed);}catch(e){setError(() => (e instanceof Error?$legacyText(e.message):$t('common.retryFailure')));}finally{setBusy(false);}}
 async function addFiles(list:FileList|null){if(!list?.length)return;const r=await readSkillFiles(list,false);if(!r.files.length){setError(() => ($t('skills.filesNotTextFilesToo')));return;}
  await act('addFiles',{files:r.files},() => ($t('skills.filesAdded',{0:r.files.length,1:r.skipped.length?$t('skills.skippedValueSuffix',{0:r.skipped.length}):''})));}
 function saveEdit(){if(!draft)return;if(invalid){setError('');setTried(true);requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-skill-editor] [aria-invalid="true"]')?.focus());return;}
  void act('edit',{name:draft.name.trim().toLowerCase(),description:draft.description,body:draft.body},() => ($t('skills.savedLaterTasksUseNew')));}
 async function remove(){if(!skill)return;if(!(await confirmAction({title:() => ($t('skills.delete',{0:skill.name})),description:() => (usage.length?$t('skills.playbookStepsCannotUseAnymore',{0:usesText(usage)}):undefined),action:'common.delete'})))return;void act('remove',{},() => ($t('skills.deleted',{0:skill.name})),true);}
 return <Sheet open={Boolean(skill)} onOpenChange={o=>{if(!o)void (async()=>{if(draft&&!(await confirmAction({title:() => ($t('common.discardUnsavedChanges')),action:'playbooks.discard'})))return;onClose();})();}}><SheetContent className="w-full overflow-y-auto data-[side=right]:sm:max-w-2xl" aria-describedby={undefined}>
  <SheetHeader className="sr-only"><SheetTitle>{skill?.name||'Skill'}</SheetTitle></SheetHeader>
  {skill&&<div className="flex flex-col gap-4 pb-5 [&>*:not(:first-child)]:mx-5" aria-label={$t('skills.skillDetails')} role="region">
   <div className="flex flex-wrap items-center gap-2 border-b py-5 pr-14 pl-5"><h2 className="font-mono text-base font-semibold">{skill.name}</h2>{skill.enabled?<Tag tone="green">{$t('skills.enabledInProject')}</Tag>:<Tag tone="grey">{$t('skills.offProject')}</Tag>}
    <span className="ml-auto flex items-center gap-2">{!draft&&canEdit&&<Button size="sm" variant="outline" disabled={busy||!content} onClick={()=>{if(!content)return;setTried(false);setError('');setDraft({name:skill.name,description:skill.description,body:content.body});}}><PencilIcon/>{$t('common.edit')}</Button>}
</span></div>
   <label className="flex items-center gap-2 text-sm"><Switch aria-label={$t('skills.enableProject')} checked={skill.enabled} disabled={!canEnable} onCheckedChange={v=>onToggle(v,setError)}/>{$t('skills.enableProject')}<span className="text-xs text-muted-foreground">{$t('skills.givenAgentEveryTaskUsed')}</span></label>
   {!(draft&&canEdit)&&error&&<p role="alert" className="nr-error">{error}</p>}
   {draft&&canEdit?<div className="flex flex-col gap-3" data-skill-editor=''>
    <label className="nr-field"><Required>{$t('common.name')}</Required><input value={draft.name} aria-required maxLength={64} aria-invalid={Boolean(shownBad?.name)} className='font-mono aria-invalid:border-destructive!' onChange={e=>setDraft({...draft,name:e.target.value})}/>{shownBad?.name&&<FieldError>{$t('skills.invalidName')}</FieldError>}</label>
    <label className="nr-field"><Required>{$t('skills.whenUse')}</Required><textarea rows={2} maxLength={1024} value={draft.description} aria-required aria-invalid={Boolean(shownBad?.description)} className='aria-invalid:border-destructive!' onChange={e=>setDraft({...draft,description:e.target.value})}/>{shownBad?.description&&<FieldError>{$t('skills.describeWhenUseSkill')}</FieldError>}</label>
    <label className="nr-field"><Required>{$t('skills.how')}</Required><textarea rows={16} value={draft.body} aria-required aria-invalid={Boolean(shownBad?.body)} className='font-mono text-xs aria-invalid:border-destructive!' onChange={e=>setDraft({...draft,body:e.target.value})}/>{shownBad?.body&&<FieldError>{$t('skills.describeHow')}</FieldError>}</label>
    {(shownBad||error)&&<p role="alert" className="nr-error">{shownBad?$t('common.fillHighlightedFields'):error}</p>}
    <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={saveEdit}>{busy?$t('common.saving'):$t('common.save')}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>void (async()=>{if(edited&&!(await confirmUnsavedLeave()))return;setDraft(null);setError('');})()}>{$t('common.cancel')}</Button></div>
   </div>:<>
    <div><h3 className="text-xs font-medium text-muted-foreground"><WithInfo help={skill.summaryKey?$t('skills.originalForAgent',{0:skill.description}):undefined}>{$t('skills.whenUse')}</WithInfo></h3><p className="mt-1 whitespace-pre-wrap text-sm">{skillSummary(skill)}</p></div>
    <div><h3 className='text-xs font-medium text-muted-foreground'>{$t('skills.usedPlaybooks')}</h3>{usage.length?<p className='mt-1.5 flex flex-wrap gap-1.5'>{playbooksOf(usage).map(([id,name])=><Link key={id} to={`/playbooks?id=${encodeURIComponent(id)}`} title={usage.filter(u=>u.playbookId===id).map(u=>$t('skills.usedAtStep',{0:u.n,1:u.step})).join('\n')} className='rounded-full hover:opacity-80'><Tag tone='grey'>{name}</Tag></Link>)}</p>:<p className='mt-1 text-sm text-muted-foreground'>{$t('skills.noPlaybookUsesYet')}</p>}</div>
    {analysis&&<DailyAnalysisUse skill={skill} analysis={analysis} canSet={canSetSkill} busy={busy} onChange={v=>void setDaily(v)}/>}
    <div><h3 className="text-xs font-medium text-muted-foreground">{$t('skills.howSkillMdBody')}</h3>{content?<div className="mt-1 max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed">{content.body}</div>:<ListSkeleton rows={4} className="mt-1"/>}</div>
   </>}
   <div className="flex flex-col gap-1.5"><h3 className="text-xs font-medium text-muted-foreground">{$t('skills.attachedFiles')}</h3>
    {content?.files.length?<ul className="flex flex-col divide-y rounded-lg border" aria-label={$t('skills.attachedFiles')}>{content.files.map(f=><li key={f.path} className="px-3 py-2">
     <div className="flex items-center gap-2 text-sm"><FileIcon className="size-3.5 text-muted-foreground" aria-hidden="true"/><button type="button" className="min-w-0 flex-1 truncate text-left font-mono text-xs hover:underline" aria-expanded={shown===f.path} onClick={()=>setShown(shown===f.path?'':f.path)}>{f.path}</button><span className="text-xs text-muted-foreground tabular-nums">{$tj('common.characters',{0:f.text.length.toLocaleString(getCurrentLocale())})}</span>
      {canRemoveFile&&<Button size="icon-sm" variant="ghost" aria-label={$t('common.deleteValue',{0:f.path})} disabled={busy} onClick={async()=>{if(await confirmAction({title:() => ($t('skills.deleteAttachedFile',{0:f.path})),action:'common.delete'}))void act('removeFile',{path:f.path},() => ($t('skills.deleted',{0:f.path})));}}><XIcon/></Button>}</div>
     {shown===f.path&&<pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted/30 p-2 text-xs">{f.text}</pre>}</li>)}</ul>
    :<p className="text-xs text-muted-foreground">{content?$t('skills.noAttachedFilesTemplatesExamples'):''}</p>}
    {canAddFiles&&<label className={cn('flex w-fit cursor-pointer items-center gap-1 text-xs text-primary hover:underline',busy&&'pointer-events-none opacity-50')}><PlusIcon className="size-3.5"/>{$t('skills.addFiles')}<input type="file" multiple className="sr-only" aria-label={$t('skills.addAttachedFiles')} disabled={busy} onChange={e=>{void addFiles(e.target.files);e.target.value='';}}/></label>}
   </div>
   <div className='flex items-start gap-2 border-t pt-3'><div className='flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground'><p>{$tj('skills.updatedOn',{0:day(skill.updatedAt),1:skill.builtIn?$t('skills.builtExample'):''})}</p>
    {skill.source&&<a href={skill.source} target="_blank" rel="noopener noreferrer" className="flex w-fit max-w-full items-center gap-1 hover:underline"><ExternalLinkIcon className="size-3 shrink-0"/><span className="truncate">{$tj('common.source',{0:skill.source})}</span></a>}</div>
    {canRemove&&<Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={remove}><Trash2Icon/>{$t('common.delete')}</Button>}</div>
  </div>}
 </SheetContent></Sheet>;
}
