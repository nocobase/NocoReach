import english from './i18n/en.json' with { type: 'json' };
import { systemMessageKey } from './i18n/messages.js';
import { lastActivityAt } from './task-activity.js';
import {
  awaitingRestart,
  taskClosed,
  taskOwner,
  taskSnoozed,
  taskState,
  taskWaiting,
  type TaskState,
  type TaskWork,
} from './task-pending.js';
import { timestamp } from './timestamps.js';

// Tasks › List, one page at a time (server/nocoreach/execution/task-list.ts): the scopes, filters, sort and counts the
// page shows, read on the server over every task of the project so that only the page's rows are sent. The Board and
// By Agent views still read the whole list (client/pages/optimization-work.tsx).
//
// Sorting (2026-10-29 user request: every column sorts, as the Keywords tables do) lives in the address (`sort`,
// `order`) like the other tables'. A column's values follow what it shows on each tab, except Current step: When closed
// sorts by the time the task was closed and Snoozed's columns by what each waits for and the day it comes back, and
// elsewhere the step sorts by who has to act on it (`stepRank`), not by its translated words, which only the page has.
// Missing values stay at the end whichever way a column sorts.

export type TaskSortKey =
  'no' | 'title' | 'status' | 'step' | 'owner' | 'executor' | 'updated';
export type TaskOrder = 'asc' | 'desc';
export type TaskScope = 'current' | 'waiting' | 'done' | 'closed' | 'snoozed';
export const TASK_SCOPES: TaskScope[] = [
  'current',
  'waiting',
  'done',
  'closed',
  'snoozed',
];
export const TASK_SORT_KEYS: TaskSortKey[] = [
  'no',
  'title',
  'status',
  'step',
  'owner',
  'executor',
  'updated',
];
/** Rows a page of the list holds, and the most a caller may ask for. */
export const TASK_PAGE_SIZE = 50;
export const TASK_PAGE_MAX = 100;

type Snapshot = { id?: string; name?: string; [key: string]: unknown };
/** What the list reads of a task's work. */
export type ListWork = Omit<TaskWork, 'history'> & {
  playbook?: Snapshot;
  observeFrom?: string;
  humanOwnerName?: string;
  agentId?: string;
  agentName?: string;
  history?: { at?: string; action: string; stageKey?: string; note?: string }[];
};
/** A task as the list reads it. */
export type ListTask = {
  id: number | string;
  title?: string;
  brief?: string;
  status?: string;
  updatedAt?: string;
  createdAt?: string;
  evidence?: {
    work?: ListWork | null;
    no?: number;
    keyword?: string;
    insight?: { no?: number } | null;
    createdBy?: { id?: string; name?: string };
  };
};

/** The project's Agents as `nrAgent:status` lists them. */
export type AgentStatus = {
  revision?: number;
  agentId?: string | null;
  defaultAgentId?: string | null;
  options?: { id: string; name: string; online?: boolean; busy?: number }[];
};
export type TaskAgent = { id: string; name: string; online?: boolean };
/** The Unassigned column's key and the Agent filter's value for it. */
export const UNASSIGNED = 'none';

/**
 * The Agent a task runs with, as the task page header shows it: its own, else the project default, else the only
 * one available. Null when there is none (Unassigned), also when its own Agent was removed and several remain.
 */
export function taskAgentOf(
  w: { agentId?: string } | null | undefined,
  status: AgentStatus | undefined,
): TaskAgent | null {
  const options = status?.options || [],
    own = w?.agentId,
    find = (id?: string | null) =>
      id ? options.find((a) => a.id === id) : undefined;
  const chosen = own
    ? find(own)
    : find(status?.defaultAgentId ?? status?.agentId);
  const agent = chosen || (options.length === 1 ? options[0] : undefined);
  return agent
    ? { id: agent.id, name: agent.name, online: agent.online }
    : null;
}

/** The owner's name: the one set on the task, or whoever created it before anything happened on it (2026-10-08). */
export const taskOwnerName = (t: ListTask): string =>
  t.evidence?.work?.humanOwnerName || t.evidence?.createdBy?.name || '';

const englishNames: Readonly<Record<string, string>> = english;
/**
 * Whether a task ran the playbook the filter names: by its raw name, so equal names span ids and versions. Old links
 * used display names (`legacy`): exact dictionary aliases keep their grouping across locales. This is URL
 * compatibility only; aliases never authorize translating a display label.
 */
export function playbookNameMatches(
  raw: string,
  name: string,
  legacy: boolean,
): boolean {
  if (!name) return true;
  const key = legacy ? systemMessageKey(raw) : undefined;
  return raw === name || (key !== undefined && englishNames[key] === name);
}

/** Whether the search box's words are in the task's number, its opportunity's, title, brief, keyword or snooze reason. */
export function taskMatchesSearch(t: ListTask, q: string): boolean {
  const e = t.evidence,
    w = e?.work;
  return `${e?.no ? `t-${e.no}` : ''} ${e?.insight?.no ? `o-${e.insight.no}` : ''} ${t.title ?? ''} ${t.brief ?? ''} ${e?.keyword || ''} ${w?.snooze?.reason || ''}`
    .toLowerCase()
    .includes(q.trim().toLowerCase());
}

/** Each tab's order before a column is chosen: what needs you first, then the latest; the latest closed first; the one coming back soonest first. */
const DEFAULT_SORT: Record<TaskScope, { sort: TaskSortKey; order: TaskOrder }> =
  {
    current: { sort: 'status', order: 'asc' },
    waiting: { sort: 'status', order: 'asc' },
    done: { sort: 'updated', order: 'desc' },
    closed: { sort: 'step', order: 'desc' },
    snoozed: { sort: 'step', order: 'asc' },
  };
/** The direction a column starts in when chosen: numbers and times newest first, the rest from the top. */
const FIRST_ORDER: Record<TaskSortKey, TaskOrder> = {
  no: 'desc',
  title: 'asc',
  status: 'asc',
  step: 'asc',
  owner: 'asc',
  executor: 'asc',
  updated: 'desc',
};

export function taskSort(
  scope: TaskScope,
  sort: string | null | undefined,
  order: string | null | undefined,
): { sort: TaskSortKey; order: TaskOrder } {
  const asked = TASK_SORT_KEYS.includes(sort as TaskSortKey)
    ? (sort as TaskSortKey)
    : null;
  const key = asked ?? DEFAULT_SORT[scope].sort;
  const direction: TaskOrder =
    order === 'asc' || order === 'desc'
      ? order
      : asked
        ? firstOrder(scope, key)
        : DEFAULT_SORT[scope].order;
  return { sort: key, order: direction };
}
/** When closed starts with the latest closed. */
export const firstOrder = (scope: TaskScope, key: TaskSortKey): TaskOrder =>
  scope === 'closed' && key === 'step' ? 'desc' : FIRST_ORDER[key];
/** The next sort when a column header is clicked: the other direction for the current column, else its first. */
export function nextSort(
  scope: TaskScope,
  current: { sort: TaskSortKey; order: TaskOrder },
  key: TaskSortKey,
): { sort: TaskSortKey; order: TaskOrder } {
  return {
    sort: key,
    order:
      key === current.sort
        ? current.order === 'asc'
          ? 'desc'
          : 'asc'
        : firstOrder(scope, key),
  };
}

// The status column reads what needs you first: Needs you, In progress, To do, Snoozed, Done, Closed.
const STATUS_RANK: Record<TaskState | 'snoozed' | 'closed', number> = {
  review: 0,
  doing: 1,
  todo: 2,
  snoozed: 3,
  done: 4,
  closed: 5,
};
/**
 * Current step by who has to act on it, as its colour in the list says: a person (review, publish, confirm going live,
 * start a stopped step again), a failure, the Agent or the release at work, then impact being tracked. Null where the
 * list shows no step (client/pages/task-list-model.ts `stepOf`).
 */
export function stepRank(w: ListWork | null | undefined): number | null {
  if (!w) return null;
  const st = w.flow?.stages[w.stageIndex || 0];
  if (w.observeFrom && (w.stage === 'done' || st?.kind === 'observe')) return 3;
  if (!w.flow || w.stage === 'done' || !st) return null;
  if (st.kind === 'agent') {
    if (awaitingRestart(w) || w.latestRun?.stopped) return 0;
    return w.latestRun?.status === 'failed' ? 1 : 2;
  }
  if (st.kind === 'review' || st.kind === 'publish') return 0;
  if (st.kind === 'release') {
    const s = w.release?.state;
    return s === 'merge_failed'
      ? 1
      : s === 'not_seen' || s === 'awaiting_cms'
        ? 0
        : 2;
  }
  return null;
}
// Times compare as instants, whatever form the database returned them in.
const time = (value?: string | null) => {
  try {
    const at = Date.parse(timestamp(value ?? null) || '');
    return Number.isNaN(at) ? null : at;
  } catch {
    return null;
  }
};
// Ids are compared as the whole numbers they are; a Snowflake id is larger than a double holds exactly.
const idOrder = (a: number | string, b: number | string) => {
  const x = String(a),
    y = String(b);
  return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
};

function value(
  t: ListTask,
  key: TaskSortKey,
  scope: TaskScope,
  agents?: AgentStatus,
): string | number | null {
  const w = t.evidence?.work ?? undefined;
  switch (key) {
    case 'no':
      return typeof t.evidence?.no === 'number' ? t.evidence.no : null;
    case 'title':
      return t.title || null;
    case 'status':
      if (scope === 'snoozed') return w?.snooze?.reason || null;
      return STATUS_RANK[
        taskClosed(w)
          ? 'closed'
          : taskSnoozed(w)
            ? 'snoozed'
            : taskState(w, t.status)
      ];
    case 'step':
      if (scope === 'snoozed') return time(w?.snooze?.until);
      if (taskClosed(w)) return time(w?.cancelledAt || w?.archivedAt);
      return stepRank(w);
    case 'owner':
      return taskOwnerName(t) || null;
    case 'executor':
      return (agents ? taskAgentOf(w, agents)?.name : w?.agentName) || null;
    // Updated is the task's latest activity, the time the column shows (shared/task-activity.ts).
    case 'updated':
      return time(lastActivityAt(t));
  }
}

const collator = (locale?: string) => {
  const options = { numeric: true, sensitivity: 'base' } as const;
  try {
    return new Intl.Collator(locale, options);
  } catch {
    // A language tag the runtime does not know.
    return new Intl.Collator(undefined, options);
  }
};

type Keyed<T> = { row: T; v: string | number | null; at: number | null };
export function sortTasks<T extends ListTask>(
  rows: readonly T[],
  { sort, order }: { sort: TaskSortKey; order: TaskOrder },
  scope: TaskScope,
  agents?: AgentStatus,
  locale?: string,
): T[] {
  const words = collator(locale);
  const compare = (x: string | number, y: string | number) =>
    typeof x === 'number' && typeof y === 'number'
      ? x - y
      : words.compare(String(x), String(y));
  // Ties keep the latest activity first, then the newest task.
  const tie = (a: Keyed<T>, b: Keyed<T>) =>
    (b.at ?? 0) - (a.at ?? 0) || idOrder(b.row.id, a.row.id);
  return rows
    .map((row) => ({
      row,
      v: value(row, sort, scope, agents),
      at: time(lastActivityAt(row)),
    }))
    .sort((a, b) => {
      if (a.v === null || b.v === null)
        return a.v === null && b.v === null ? tie(a, b) : a.v === null ? 1 : -1;
      const c = compare(a.v, b.v);
      return (order === 'asc' ? c : -c) || tie(a, b);
    })
    .map((k) => k.row);
}

/** What the list asks for; every field is optional and anything unknown falls back to the default. */
export type TaskListQuery = {
  scope?: unknown;
  q?: unknown;
  /** A playbook's raw name, or with `legacyPlaybook` the display name an old link carries. */
  playbook?: unknown;
  legacyPlaybook?: unknown;
  owner?: unknown;
  agent?: unknown;
  sort?: unknown;
  order?: unknown;
  /** 1-based; a page past the end gives the last one. */
  page?: unknown;
  pageSize?: unknown;
  /** The page's language, for sorting words. */
  locale?: unknown;
};
/** A playbook the filter offers, as the tasks that ran it recorded it (the page words and groups them). */
export type ListPlaybook = {
  playbook?: ListWork['playbook'];
  flow?: ListWork['flow'];
};
export type TaskListPage<T> = {
  rows: T[];
  /** Rows matching the scope and filters, over every page. */
  total: number;
  page: number;
  pageSize: number;
  /** Each scope's count over every task, whatever the filters (the scope control's numbers). */
  counts: Record<TaskScope, number>;
  /** The project's tasks in every scope. */
  all: number;
  /** Every owner's name, for the Owner filter. */
  owners: string[];
  playbooks: ListPlaybook[];
};

const text = (v: unknown) => (typeof v === 'string' ? v : '');
/** Whether a query asks for a filter or sort the project's Agents decide. */
export const needsAgents = (query: TaskListQuery): boolean =>
  Boolean(text(query.agent)) || query.sort === 'executor';

/**
 * One page of Tasks › List over every task of a project. `mine` says whose tasks Waiting for me lists, as the Tasks
 * badge does; without `agents` the Agent filter is not applied and Executor sorts by the name saved on each task.
 */
export function taskListPage<T extends ListTask>(
  tasks: readonly T[],
  query: TaskListQuery,
  {
    mine,
    agents,
  }: { mine: (ownerId: string | null) => boolean; agents?: AgentStatus },
): TaskListPage<T> {
  const scope = TASK_SCOPES.includes(query.scope as TaskScope)
    ? (query.scope as TaskScope)
    : 'current';
  const q = text(query.q),
    playbook = text(query.playbook),
    legacy = query.legacyPlaybook === true,
    owner = text(query.owner),
    agent = text(query.agent);
  const waiting = (t: T) =>
    mine(taskOwner(t)) && taskWaiting(t.evidence?.work, t.status);
  const done = (t: T) =>
    !taskClosed(t.evidence?.work) &&
    taskState(t.evidence?.work, t.status) === 'done';
  const snoozed = (t: T) => taskSnoozed(t.evidence?.work);
  const closed = (t: T) => taskClosed(t.evidence?.work);
  const inScope: Record<TaskScope, (t: T) => boolean> = {
    waiting,
    closed,
    done,
    snoozed,
    current: (t) => !closed(t) && !snoozed(t) && !done(t),
  };
  const matches = (t: T) => {
    const w = t.evidence?.work;
    return (
      playbookNameMatches(text(w?.playbook?.name), playbook, legacy) &&
      (scope === 'waiting' || !owner || taskOwnerName(t) === owner) &&
      (!agent ||
        !agents ||
        (taskAgentOf(w, agents)?.id || UNASSIGNED) === agent) &&
      taskMatchesSearch(t, q)
    );
  };
  const counts = Object.fromEntries(TASK_SCOPES.map((s) => [s, 0])) as Record<
    TaskScope,
    number
  >;
  const owners = new Set<string>(),
    playbooks = new Map<string, ListPlaybook>(),
    found: T[] = [];
  for (const t of tasks) {
    for (const s of TASK_SCOPES) if (inScope[s](t)) counts[s]++;
    const name = taskOwnerName(t);
    if (name) owners.add(name);
    const w = t.evidence?.work;
    if (w?.playbook?.name) {
      const shown = { playbook: w.playbook, flow: w.flow };
      const key = JSON.stringify(shown);
      if (!playbooks.has(key)) playbooks.set(key, shown);
    }
    if (inScope[scope](t) && matches(t)) found.push(t);
  }
  const size = Math.min(
    TASK_PAGE_MAX,
    Math.max(1, Math.floor(Number(query.pageSize)) || TASK_PAGE_SIZE),
  );
  const last = Math.max(1, Math.ceil(found.length / size));
  const page = Math.min(last, Math.max(1, Math.floor(Number(query.page)) || 1));
  const sorted = sortTasks(
    found,
    taskSort(scope, text(query.sort), text(query.order)),
    scope,
    agents,
    text(query.locale) || undefined,
  );
  return {
    rows: sorted.slice((page - 1) * size, page * size),
    total: found.length,
    page,
    pageSize: size,
    counts,
    all: tasks.length,
    owners: [...owners].sort(),
    playbooks: [...playbooks.values()],
  };
}
