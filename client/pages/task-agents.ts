import { $t } from '#i18n';
import { stageName } from './playbook-model';
import { localizeWorkSnapshots } from './playbook-snapshot';
import {
  isClosed,
  restartOf,
  workState,
  type Work,
} from './task-execution-types';

// Tasks by the Agent that does them (Tasks › By Agent, 2026-10-21, after Studio's Agent view): which Agent a task
// runs with, what it is doing, and what waits for a person.

export {
  taskAgentOf,
  UNASSIGNED,
  type AgentStatus,
  type TaskAgent,
} from '../../shared/task-list.js';

export type Lane = 'running' | 'queued' | 'waiting';
/** What a person has to do for a task waiting in the By Agent view. */
export type Ask = { text: string; tone: 'amber' | 'red' };
export type Placed = { lane: Lane; ask?: Ask; step?: string };

/**
 * Where a current task sits in its Agent's column: working on it, next in line, or waiting for a person (to start
 * it, review, confirm going live, or deal with a failed run). Null for what no one has to act on now: finished,
 * closed, merging or verifying, or tracking impact.
 */
export function placeOf(w: Work | undefined, hasAgent: boolean): Placed | null {
  if (isClosed(w) || workState(w) === 'done') return null;
  if (!w?.flow)
    return {
      lane: 'waiting',
      ask: {
        text: hasAgent
          ? $t('taskAgents.confirmStart')
          : $t('taskAgents.chooseAgentAndStart'),
        tone: 'amber',
      },
    };
  w = localizeWorkSnapshots(w);
  const st = w.flow!.stages[w.stageIndex || 0],
    run = w.latestRun?.status;
  if (!st) return null;
  if (st.kind === 'agent') {
    // Reopened after the closing stopped it or withdrew its change, or stopped by a person (2026-11-11): the list's
    // Start this step again, not a failure.
    if (restartOf(w) || w.latestRun?.stopped)
      return {
        lane: 'waiting',
        ask: { text: $t('taskList.waitingRestart'), tone: 'amber' },
      };
    if (run === 'running') return { lane: 'running', step: stageName(st, w) };
    if (run === 'queued') return { lane: 'queued' };
    if (run === 'failed')
      return {
        lane: 'waiting',
        ask: { text: $t('taskAgents.runFailed'), tone: 'red' },
      };
    return { lane: 'queued' };
  }
  if (st.kind === 'review')
    return { lane: 'waiting', ask: { text: stageName(st), tone: 'amber' } };
  if (st.kind === 'publish')
    return {
      lane: 'waiting',
      ask: { text: $t('common.confirmPublish'), tone: 'amber' },
    };
  if (st.kind === 'release') {
    const s = w.release?.state;
    if (s === 'not_seen')
      return {
        lane: 'waiting',
        ask: { text: $t('taskList.confirmLive'), tone: 'amber' },
      };
    // A new article waiting as a draft for a person to publish it in the CMS (2026-11-12).
    if (s === 'awaiting_cms')
      return {
        lane: 'waiting',
        ask: { text: $t('taskList.publishInCms'), tone: 'amber' },
      };
    if (s === 'merge_failed')
      return {
        lane: 'waiting',
        ask: { text: $t('taskList.mergeFailed'), tone: 'red' },
      };
  }
  return null;
}
