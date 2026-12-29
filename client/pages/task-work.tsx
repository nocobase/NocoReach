import { useMessageState, $t } from '#i18n';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { PageContainer } from '#components/reach/page';
import { ListSkeleton } from '#components/reach/states';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { useBusinessAccess } from '#hooks/use-business-access';
import { useProject } from './reach-data';
import { TaskDetail } from './task-detail';
import type { TaskData as Data } from './task-execution-types';
const call = <T,>(projectId: number, taskId: string, action: string) => api.action<T>('nrTaskWork', action, {method: 'POST', body: {projectId: String(projectId), taskId}, unwrap: 'data'});
export default function TaskPage(){const {project,error}=useProject(),{taskId=''}=useParams();return project?<LoadedTask key={`${project.id}:${taskId}`} projectId={project.id} taskId={taskId}/>:<PageContainer className="nr-page">{error?<p role="status">{error}</p>:<ListSkeleton rows={6} label={$t('common.loadingTasks')}/>}</PageContainer>;}
// A comment is the advance action's comment command (server/nocoreach/policy.ts checks both): a member without them,
// such as a view-only role, reads the task and its activity without a message box.
function LoadedTask({projectId,taskId}:{projectId:number;taskId:string}){const [first,setFirst]=useState<Data|null>(),[loadError,setLoadError]=useMessageState('');
 const advance=useBusinessAccess('nrTaskWork.advance',projectId),comment=useBusinessAccess('nrTaskWork.command.comment',projectId),checking=advance.isPending||comment.isPending;
 useEffect(()=>{let alive=true;void call<Data>(projectId,taskId,'get').then(data=>{if(alive)setFirst(data);}).catch(()=>{if(alive)setLoadError(() => ($t('taskWork.notLoadTaskRefreshRetry')));});return()=>{alive=false;};},[projectId,taskId]);
 if((!first||checking)&&!loadError)return <PageContainer className="nr-page"><ListSkeleton rows={6} label={$t('common.loadingTasks')}/></PageContainer>;
 if(loadError||!first)return <PageContainer className="nr-page"><p role="alert" className="nr-error">{loadError}</p></PageContainer>;
 return <TaskDetail key={taskId} projectId={projectId} taskId={taskId} initial={first} comment={advance.can&&comment.can}/>;}
