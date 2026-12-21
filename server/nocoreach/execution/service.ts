// @ts-nocheck
import { systemMessageText } from '../../../shared/i18n/messages.js';
// Ported from the classic NocoReach plugin (plugins/connections/server) with its logic unchanged; see docs/PORT-PLAN.md.
import * as __policy from '../policy.js';
import { randomUUID } from 'node:crypto';
import { fail, text, digest, boardState, waitsForReview, contentInput, projectWork, planInput, assertReview, makeArtifact, canApplyRun, type Work, type Run, type RunEvent, type Artifact, type FileChange, type VisibleChange } from './model';
import type { MockEngine } from '../../../app-plugins/nocoreach-mock/server/engine.js';
import { OnlineProvider } from './provider';
import { flowRunInput, type StageKind, type Stage, readsOnly, changesRepo } from './flow';
import { PlaybookStore, defaultPlaybookId, stagesFor, draftPlaybook } from './playbook';
import { translatesArticle } from '../../../shared/playbook-catalog';
import { AgentStore, allowedPath } from './agent';
import { TaskAgentsRuntime } from './agents-runtime';
import { TaskAgentUnavailableError } from './agent-error.js';
import { resultOf, type AgentResult } from './agent-result.js';
import { TaskBusiness } from './task-business.js';
import { serializeTaskInput, type TaskInput } from './task-materials';
import type { LegacyDatabase, LegacyTransaction } from '../legacy/database';
import { CHECKPOINTS, EFFECT_RULE, compare, dateOf, pageKey, pageNumbers, rejudge, shift, windows, type Partition } from './effect';
import { pageIdentity, type PageIdentity } from '../../../shared/page-identity.js';
import { findPages, ownLink } from '../../../shared/page-search.js';
import { listResults, readResult, resultBoard } from './result-view.js';
import { ArticleFlow, articleStepIndex, runWrites } from './article-flow.js';
import { ArticleEditing } from './article-edit.js';
import { playbookTitle, retitle, type AutoTitle } from './task-title.js';
import { KEEPS_SNOOZE, snoozeInstant } from './snooze.js';
import { STARTS_KEY, restartOf, withStart } from './restarts.js';
import { ActiveRuns, type SnapshotRows } from './active-runs.js';
import { pagesById, tasksInOrder } from './task-scan.js';
import { reopening } from '../../../shared/task-reopen.js';
import { RESTART_ACTION, attemptField, attemptOf, playbookChangeBlock, sameAttempt, type PlaybookChangeBlock, type ReplacedPlaybook } from '../../../shared/playbook-change.js';
import { CARD_SPECS, FORM_RESULT_KIND, articleTitle, isBlogListing, isCarouselForm, parseRepurpose, ratioOf, repurposeChecks, sourceSections, type CardSet } from '../../../shared/repurpose.js';
import { cardStyle, cardTemplate, styleBrief } from '../../../shared/xhs-card.js';
import { setColors } from '../png-colors.js';
import { datesBetween } from '../search-history.js';
import { taskStanding } from '../../../shared/task-pending.js';
import { defaultDelivery, deliveryPlan, distinctPages, lookupMatters, MAX_TASK_PAGES, pagesToStart, pageUrlsOf, startAgent, startBlockers, startedPageUrls } from '../../../shared/task-start.js';
import { linkedPagesOf, type LinkedPage } from '../../../shared/linked-pages.js';
import { prRepo, routeRepo, startedRepo, taskRepo, type TaskRepo } from '../../../shared/repo-routing.js';
import { TASK_FILES_PER_MESSAGE, TASK_IMAGES_PER_MESSAGE, type MessageDocument, type MessageImage } from '../../../shared/task-images.js';
import { taskListRow, wantsPageView } from '../page-views.js';
import { taskContext } from '../analysis-evidence.js';
// What a page search and Related page read of Website content's snapshot.
type SiteState = { sites?: { origin?: unknown }[]; pages?: { url?: unknown; title?: unknown; type?: unknown }[] } | null | undefined;
// Host repository types vary across NocoBase releases; dynamic access is confined to this adapter.
// Roles and what only 管理员 may change live with the server code (server/policy.js); the same relative path works from
// the source and from dist/execution.
const policy = __policy as {
  requireAccess(ctx: any): Promise<'admin' | 'member'>;
  roleOf(db: any, userId: unknown, currentRoles?: string[]): Promise<'admin' | 'member' | null>;
};
// On a task with an owner, anyone else (not 管理员) can read it and leave a message; the steps are the owner's (2026-10-08).
const OPEN_TO_ALL = ['comment'];
const now = () => new Date().toISOString();
const active = (r: Run) => r.status === 'queued' || r.status === 'running';
// An analysis step needs no repository when nothing in the playbook changes one (research and outline documents).
const withoutRepo = (w: Work, stage: Stage) => stage.kind === 'agent' && stage.mode === 'analyze' && !w.flow!.stages.some(changesRepo);
// A task that delivers an article to a publishing target needs no repository for any step (article-flow.ts).
const articleTask = (w: Work) => w.delivery?.kind === 'article';
/** The repository a run was given: its pull request has to be there, whatever the settings say now. */
const inputRepo = (r: Run): TaskRepo | null => { try { return JSON.parse(r.input)?.repo || null; } catch { return null; } };
// A related task as the task page lists it: its title, number and where it stands.
const relatedTask = (r: any) => { const t = r.toJSON ? r.toJSON() : r; return { id: t.id, title: t.title, ...(Number.isInteger(t.evidence?.no) ? { no: t.evidence.no } : {}), state: taskStanding({ work: t.evidence?.work, status: t.status }) }; };
const ID = /^[1-9]\d{0,15}$/;
// Why Change playbook is refused (shared/playbook-change.ts); a closed task is refused before, as for any command.
const PLAYBOOK_CHANGE_BLOCKED: Record<PlaybookChangeBlock, string> = { notStarted: 'taskExecution.playbookChangeNotStarted', closed: 'taskExecution.taskArchivedRestoreFirst', running: 'taskExecution.playbookChangeRunning', published: 'taskExecution.playbookChangePublished', done: 'taskExecution.playbookChangeDone' };
const HOUR = 3600000;
// What says where a task came from (who found it, from which page or change), carried into a task it hands off to.
const foundBy = (e: any) => Object.fromEntries(['createdBy', 'origin', 'signalKey', 'resultSource', 'entry'].filter(k => e?.[k] != null).map(k => [k, e[k]]));
// Which playbook an event or a hand-over names by its stored name (2026-11-12): a built-in playbook's name is stored as
// Chinese system text, which the task page shows in the reader's language, and a person's own is shown as typed, even
// under the same name (namedPlaybook on the client). A snapshot from before playbooks kept their origin leaves it out.
const playbookOrigin = (p: { id: string; system?: boolean; edited?: boolean }) => ({ id: p.id, ...(p.system !== undefined ? { system: p.system === true } : {}), ...(p.edited !== undefined ? { edited: p.edited === true } : {}) });
const httpsUrl = (v: unknown) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
const optional = (v: unknown, max: number) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '';
// Before/after text of changed text files, for the change comparison; long files are cut and marked.
function cleanChanges(v: unknown): FileChange[] {
  if (!Array.isArray(v)) return [];
  const out: FileChange[] = []; let total = 0;
  for (const c of v.slice(0, 10)) {
    const path = optional(c?.path, 300); if (!path) continue;
    const b = typeof c?.before === 'string' ? c.before : '', a = typeof c?.after === 'string' ? c.after : '';
    if ((total += Math.min(b.length, 60000) + Math.min(a.length, 60000)) > 400000) break;
    out.push({ path, before: b.slice(0, 60000), after: a.slice(0, 60000), ...(c?.truncated || b.length > 60000 || a.length > 60000 ? { truncated: true } : {}) });
  }
  return out;
}
// Reader-facing before/after for the owner's review. Optional and advisory: malformed entries are dropped instead of
// rejecting a build whose code result is otherwise valid.
function cleanVisibleChanges(v: unknown): VisibleChange[] {
  if (!Array.isArray(v)) return [];
  const clip = (x: unknown) => typeof x === 'string' ? x.trim().slice(0, 1000) : '';
  return v.slice(0, 20).map((c: any) => ({ page: optional(c?.page, 500), label: optional(c?.label, 60), before: clip(c?.before), after: clip(c?.after) })).filter(c => c.label && (c.before || c.after));
}
// Page text for the live check: tags and entities removed, spaces collapsed.
export const pageText = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const seenOn = (html: string, phrase: string) => pageText(html).includes(phrase.replace(/\s+/g, ' ').trim().toLowerCase());
// How long the start card's article lookup of a task's pages is reused (`TaskService.placesLookup`).
const PLACES_MS = 2 * 60000;
// A Content workshop task runs its form's playbook, and only those tasks run a Content workshop playbook.
function fitsWork(p: any, w: Work) {
  if (Boolean(p.form || p.category === 'repurpose') !== Boolean(w.repurpose) || (w.repurpose && p.form !== w.repurpose.form)) fail(systemMessageText('workshop.playbookMismatch'), 409);
}

// Content workshop's Adapt this (task-detail.tsx DoneCard): a live task whose page is a blog article, one the site's
// content lists as a blog post or one a Write blog post task published, with the title the workshop gives it. A blog
// section's own index (/blog, /changelog) is not an article, as Library leaves it out too.
export function adaptPage(task: any, work: Work, site: any, identity: PageIdentity): { url: string; title: string } | null {
  const r = work.release, url = r?.state === 'live' ? String(r.pages?.[0] || '') : '';
  if (!url) return null;
  const key = (u: unknown) => { try { return pageKey(u, identity); } catch { return ''; } }, k = key(url);
  const page = k ? (Array.isArray(site?.pages) ? site.pages : []).find((p: any) => p?.type === 'blog' && !p.noindex && key(p.url) === k) : null;
  if (page) return isBlogListing(page.url) ? null : { url, title: articleTitle(page) };
  if (![work.playbookId, work.flow?.id].includes('blog-post')) return null;
  return { url, title: work.article?.title || String(task.title || '') };
}

type CommandTask = {
  id: string | number;
  projectId: string | number;
  title: string;
  evidence: {
    autoTitle?: AutoTitle;
    work?: Work;
    handoff?: { taskId?: string };
    simulated?: boolean;
    context?: unknown;
    insight?: unknown;
  };
};

type TaskCommand = Record<string, unknown> & {
  command: string;
  requestId: string;
  taskId: string | number;
  revision: number;
  delivery?: { also?: unknown };
  link?: { articleId?: unknown };
  release?: { note?: unknown; pages?: unknown };
};

function isOneOf<T extends string>(
  choices: readonly T[],
  value: unknown,
): value is T {
  const allowed: readonly unknown[] = choices;
  return allowed.includes(value);
}

type CommandContext = {
  project: string;
  taskId: string;
  task: CommandTask;
  w: Work;
  v: TaskCommand;
  actor: string;
  actorName: string;
  tx: LegacyTransaction;
  at: string;
  event: Record<string, unknown>;
  snoozeZone?: string;
  recoverySummary: string | null;
  articleRead: Awaited<ReturnType<ArticleFlow['preRead']>>;
  followPlaybook: (
    p: { name: string; system?: boolean; edited?: boolean },
    from?: { name: string; system?: boolean; edited?: boolean },
  ) => Promise<void>;
};

export class TaskService {
  private get simulated() { return (this.p as { mock?: MockEngine }).mock?.enabled === true; }
  private busy = false;
  private lastVerify = 0;
  private lastEffects = 0;
  private legacyDone = false;
  private notesDone = false;
  private stopped = false;
  private unregisterRuntime?: () => void;
  readonly provider: OnlineProvider;
  readonly playbooks: PlaybookStore;
  readonly agents: AgentStore;
  readonly runtime: TaskAgentsRuntime;
  readonly business: TaskBusiness;
  readonly articleFlow: ArticleFlow;
  readonly articleEditing: ArticleEditing;
  private lastArticles = 0;
  /** The runs the tick has work for (active-runs.ts). */
  readonly activeRuns = new ActiveRuns(() => this.repo('nrSnapshots') as SnapshotRows);
  /** When this application instance started (the provider's registration, else now); see restarts.ts. */
  startedAt: string;
  private startRecorded = false;
  constructor(readonly p: any, provider?: OnlineProvider) { this.startedAt = p.startedAt || now(); this.articleFlow = new ArticleFlow(this); this.articleEditing = new ArticleEditing(this); this.provider = provider || new OnlineProvider(p); this.playbooks = new PlaybookStore(this); this.agents = new AgentStore(this); this.business = new TaskBusiness(this, p.agents); this.runtime = new TaskAgentsRuntime(p.agents, this, p.basePath || '/main'); }
  repo(name: string) { return this.p.db.getRepository(name); }
  key(kind: string, project: string, task: string, id = '') { return `nr-task-${kind}:${project}:${task}:${id}`; }
  async snapshot(key: string, tx?: any) { const r = await this.repo('nrSnapshots').findOne({ filter: { key }, transaction: tx }); return r?.get('payload'); }
  // Which of the project's addresses are one page, from what Website content read (shared/page-identity.ts).
  async pageIdentity(project: string, tx?: any): Promise<PageIdentity> { return pageIdentity(await this.snapshot(`site-content:${project}`, tx)); }
  // A task's pages (pageUrlsOf) with the project's page identity, as the task page reads them.
  private async taskPages(project: string, task: any, w: Work, tx?: any) { return pageUrlsOf({ task, work: w, pageIdentity: await this.pageIdentity(project, tx) }); }
  async put(key: string, payload: any, tx: any) {
    const r = await this.repo('nrSnapshots').findOne({ filter: { key }, transaction: tx });
    if (r) await this.repo('nrSnapshots').update({ filterByTk: r.id, values: { payload }, transaction: tx });
    else await this.repo('nrSnapshots').create({ values: { key, payload }, transaction: tx });
    this.activeRuns.wrote(key, payload, tx);
  }
  async list(kind: string, project: string, task: string, tx?: any) {
    const prefix = this.key(kind, project, task), out: any[] = [];
    for (let offset = 0; ; offset += 100) {
      const rows = await this.repo('nrSnapshots').find({ filter: { key: { $startsWith: prefix } }, limit: 100, offset, sort: 'id', transaction: tx });
      out.push(...rows.map((r: any) => r.get('payload')));
      if (rows.length < 100) return out;
    }
  }
  async task(project: string, id: string, tx?: any): Promise<CommandTask> {
    if (!ID.test(String(id))) return fail(systemMessageText('taskWork.invalidTaskNumber'));
    const row = await this.repo('nrTasks').findOne({ filter: { id, projectId: project }, transaction: tx });
    if (!row) return fail(systemMessageText('taskWork.taskNotExistNotBelong'), 404);
    return row.toJSON();
  }
  async lock<T>(project: string, task: string, fn: (tx: LegacyTransaction) => Promise<T>): Promise<T> {
    return this.p.db.sequelize.transaction(async (tx: LegacyTransaction) => {
      await this.p.db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))', { replacements: { key: `nr-task:${project}:${task}` }, transaction: tx });
      return fn(tx);
    });
  }
  async save(task: any, w: Work, tx: any) {
    const was = projectWork(task);
    w.revision++;
    await this.repo('nrTasks').update({ filterByTk: task.id, values: { evidence: { ...task.evidence, work: w }, status: w.cancelledAt ? systemMessageText('contentDetail.cancelled') : ({todo:systemMessageText('common.pending'),doing:systemMessageText('common.inProgress'),review:systemMessageText('common.needsConfirmation'),done:systemMessageText('common.completed')})[boardState(w)] }, transaction: tx });
    // 通知 (2026-10-08): the owner hears when the task comes to a step for them, when they become its owner and when
    // someone else leaves a message — never about what they did themselves. Sent once the change is saved for good.
    const fresh = (w.history || []).slice((was.history || []).length), by = String(fresh[fresh.length - 1]?.actor || ''), owner = String(w.humanOwnerId || '');
    const events: any[] = [];
    if (owner && owner !== by) {
      const stage = w.flow?.stages[w.stageIndex || 0];
      // An Agent step that failed or waits to be started again needs you too, but sends no message yet: the message
      // names a step to do, and a run a restart interrupted is tried again right after it fails.
      const agentWaits = stage?.kind === 'agent' && !w.boardState;
      if (boardState(w) === 'review' && boardState(was) !== 'review' && !w.cancelledAt && !w.archivedAt && stage && !agentWaits) events.push({ kind: 'waiting', step: stage.kind === 'publish' ? systemMessageText('common.confirmPublish') : stage.kind === 'release' && w.release?.state === 'awaiting_cms' ? systemMessageText('articleTask.publishInCms') : stage.name });
      if (owner !== String(was.humanOwnerId || '')) events.push({ kind: 'owner', by });
      for (const e of fresh) if (e.action === 'comment' && String(e.actor) !== owner) events.push({ kind: 'comment', by: String(e.actor), comment: (e as any).comment });
    }
    if (events.length && this.p.notifications?.taskEvents) {
      const send = () => { void this.p.notifications.taskEvents({ ...task, evidence: { ...task.evidence, work: w } }, w, events).catch(() => undefined); };
      if (typeof tx?.afterCommit === 'function') tx.afterCommit(send); else send();
    }
    // Reviewed, cancelled or archived: the task's "Waiting for you" messages no longer hold, so they read as handled.
    if (waitsForReview(was) && !waitsForReview(w) && this.p.notifications?.close) {
      const close = () => { void this.p.notifications.close(task.id, 'read').catch(() => undefined); };
      if (typeof tx?.afterCommit === 'function') tx.afterCommit(close); else close();
    }
  }
  async migrate(task: any, w: Work, tx: any) {
    if (task.evidence?.work?.schemaVersion === 2) return;
    const project = String(task.projectId), id = String(task.id);
    await this.put(this.key('legacy', project, id), { status: task.status, work: task.evidence?.work || null }, tx);
    for (const a of w.results.filter(Boolean) as Artifact[]) await this.put(this.key('artifact', project, id, a.id), a, tx);
    if (w.plan) await this.put(this.key('plan', project, id, '1'), { version: 1, plan: w.plan, legacy: true }, tx);
  }
  async view(project: string, taskId: string, tx?: any) {
    const task = await this.task(project, taskId, tx), work = projectWork(task);
    const [runs, artifacts, reviews] = await Promise.all(['run', 'artifact', 'review'].map(k => this.list(k, project, taskId, tx)));
    const content=work.contentId?await this.snapshot(this.key('content',project,'index',work.contentId),tx):null;
    const linked = [work.prevTaskId || task.evidence?.handoff?.taskId, work.nextTaskId].filter(Boolean).map(String);
    // The previous and next steps carry their number and where they stand too, as the opportunity's other tasks do.
    const site = await this.snapshot(`site-content:${project}`, tx), identity = pageIdentity(site);
    const related = [...(await Promise.all(linked.map(id => this.repo('nrTasks').findOne({ filter: { id, projectId: project }, transaction: tx })))).filter(Boolean).map((r: any) => ({ ...relatedTask(r), relation: String(r.get('id')) === String(work.nextTaskId) ? 'next' : 'prev' })), ...await this.siblings(project, task, identity, tx)];
    return { task, content, work, runs: runs.map(({ input, transcript: _transcript, ...r }) => (r.mode === 'article' ? { ...r, writes: runWrites({ input, mode: r.mode }) } : r)), artifacts: artifacts.length ? artifacts : work.results.filter(Boolean), reviews, playbookDefault: work.playbookId || defaultPlaybookId(task), related, pageIdentity: identity, articleTargets: this.articleFlow.targets(project), articlePlaybookTargets: this.articleFlow.playbookTargets(project), articleBases: await this.articleFlow.bases(project, taskId, work, tx, artifacts), unversionedEdits: await this.articleEditing.unversioned(project, taskId, work, tx), adaptPage: adaptPage(task, work, site, identity) };
  }
  // The other tasks handed off from the same opportunity (2026-10-22: one opportunity, a task per place to change), or
  // split off the same task for pages it leaves (2026-10-29: proposals sharing `group`, the first task's proposal or
  // `task:<id>`), in the order they were created, with where each stands and the pages each was handed off with.
  private async siblings(project: string, task: any, identity: PageIdentity, tx?: any) {
    const insight = task.evidence?.insight?.id, strategy = await this.snapshot(`strategy:${project}`, tx), proposals: any[] = strategy?.proposals || [];
    const own = proposals.find((p: any) => p.id === task.evidence?.proposalId), group = own ? own.group || own.id : `task:${task.id}`;
    const ids = [...new Set<string>([...(typeof group === 'string' && group.startsWith('task:') ? [group.slice(5)] : []), ...[...proposals].reverse().filter((p: any) => p.taskId && ((typeof insight === 'string' && p.insight?.id === insight) || (p.group || p.id) === group)).map((p: any) => String(p.taskId))])].filter(id => id !== String(task.id));
    const rows = (await Promise.all(ids.map(id => this.repo('nrTasks').findOne({ filter: { id, projectId: project }, transaction: tx })))).filter(Boolean);
    return rows.map((r: any) => { const e = (r.toJSON ? r.toJSON() : r).evidence || {}, pages = distinctPages([e.page, ...(Array.isArray(e.pages) ? e.pages : [])], undefined, identity); return { ...relatedTask(r), relation: 'sibling', ...(pages.length ? { pages } : {}) }; });
  }
  private async withAgent(project: string, data: any, actor?: string) {
    // Actor-specific Runner eligibility opens plugin reads of its own.
    // Read them after committing the business transaction, since SQLite has a single connection.
    const agent = await this.agents.status(project, data.work.agentId, actor);
    // The project's AI content language: the primary language a start defaults to (shared/task-start.ts, 2026-10-30).
    const context = await this.p.project(project).catch(() => null), language = context?.language || null;
    // `repo`: the repository the task changes, or would by its pages (null when a person has to choose); `repos`: every one, for the start card.
    const repos = agent.repos.map(r => ({ id: r.id, repo: r.repo, baseBranch: r.baseBranch, allowedPaths: r.allowedPaths, urls: r.urls }));
    return { ...data, language, ...(data.work.repurpose ? { repurpose: await this.repurposeView(project, data, context) } : {}), agent: { repo: startedRepo(agent.repos, data.work, pageUrlsOf(data)), repos, online: agent.online, agentId: agent.agentId, defaultAgentId: agent.defaultAgentId, options: agent.options } };
  }
  // A Content workshop task's automatic checks, worked out from each version's text by NocoReach (shared/repurpose.ts),
  // never taken from what the Agent says of it; the identity check looks for the project's name. A set of cards adds the
  // brand kit's card style as it is now, logo included, which Edit directly draws a set in again (shared/xhs-card.ts styleOf).
  private async repurposeView(projectId: string, data: any, project: any) {
    const r = data.work.repurpose, checks: Record<string, unknown[]> = {};
    for (const a of data.artifacts || []) {
      const parsed = a?.content ? parseRepurpose(r.form, a.content) : null;
      if (parsed) checks[a.id] = repurposeChecks(r.form, parsed, { destination: r.destination, brand: project?.name, cards: a.cards });
    }
    return { checks, ...(isCarouselForm(r.form) ? { cardStyle: await this.cardStyleNow(projectId) } : {}) };
  }
  /** The brand kit's card style as it is now: its settings, the project's name and site, and its logo or the site's icon. */
  private async cardStyleNow(project: string, tx?: any) {
    const [kit, info, icon, saved] = await Promise.all([this.p.workshop?.brand(project, tx), this.p.project(project).catch(() => null), this.snapshot(`project-icon:${project}`, tx), this.p.workshop?.styles?.list(project, tx)]);
    const domain = String(info?.domains?.[0] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    return cardStyle(kit?.cards, { name: info?.name, site: domain || undefined, icon: icon?.dataUrl || null }, saved || []);
  }
  // What a Content workshop run adapts: the source as chosen, with the article's body read when the task was created
  // (WorkshopService), where a community post goes, the angle asked for, and the drafts of earlier adaptations of the
  // same article or opportunity (approved, or waiting for review), kept when the task was created, for the Agent to take
  // another angle.
  // A set of cards (Xiaohongshu 2026-11-16, Instagram and LinkedIn 2026-11-24) is also given the source's numbered
  // sections the cards say they come from (a topic's key points), its place's card size and number of cards, and the
  // brand kit's card style; the template drawn in that style at that size, logo included, goes as a material file
  // (cardTemplate, task-materials.ts).
  private async repurposeInput(project: string, taskId: string, w: Work, tx: any) {
    const stored = await this.snapshot(this.key('source', project, taskId), tx);
    const r = w.repurpose!, base = { ...r, ...(stored?.body ? { body: stored.body, bodyLocale: stored.locale } : {}), ...(stored?.earlier?.length ? { earlier: stored.earlier } : {}) };
    if (!isCarouselForm(r.form)) return { repurpose: base };
    const sections = sourceSections({ body: stored?.body, points: r.source.kind === 'topic' ? r.source.points : undefined });
    const { ratio: _ratio, ...card } = CARD_SPECS[r.form];
    const style = await this.cardStyleNow(project, tx), repurpose = { ...base, ...(sections.length ? { sections: sections.map((heading, i) => ({ no: i + 1, heading })) } : {}), card, style: styleBrief(style) };
    // Cards a Skill draws (Draw with a Skill, 2026-11-17) get no template: the Skill makes the images, with the brand
    // kit's logo beside it.
    if (style.skill) return { repurpose, ...(style.logo ? { cardLogo: style.logo } : {}) };
    return { repurpose, cardTemplate: cardTemplate(style, 'cards.js', CARD_SPECS[r.form]) };
  }
  // Every task of a project, read in pages by id (task-scan.ts) outside any business transaction, for what Data sources shows of them.
  private async eachTask(project: string, fn: (task: any) => void) {
    for await (const rows of pagesById(this.repo('nrTasks'), { filter: { projectId: project }, fields: ['id', 'title', 'evidence'], size: 200 }))
      for (const row of rows) fn(row.toJSON ? row.toJSON() : row);
  }
  /**
   * Website source repositories as Data sources › Website source shows them: each with the pull request the Agent last
   * opened there (the one push known to have worked), and the website's addresses they can serve.
   */
  async repoView(project: string) {
    const d = await this.agents.doc(project), latest = new Map<string, { number: number; url: string; title: string; at: string; taskId: string }>();
    await this.eachTask(project, t => {
      for (const a of t.evidence?.work?.results || []) {
        const name = prRepo(a?.pr?.url)?.toLowerCase(), at = String(a?.createdAt || '');
        if (name && !(latest.get(name)?.at >= at)) latest.set(name, { number: a.pr.number, url: a.pr.url, title: String(t.title || '').slice(0, 200), at, taskId: String(t.id) });
      }
    });
    return { revision: d.revision, repos: d.repos.map(r => ({ ...r, lastPr: latest.get(r.repo.toLowerCase()) || null })), sites: await this.agents.siteUrls(project) };
  }
  /** The article each publishing target last received from a task (Data sources › Blog CMS, 2026-10-29). */
  async latestPublished(project: string) {
    const latest: Record<string, { slug: string; title: string; at: string; taskId: string }> = {};
    await this.eachTask(project, t => {
      const r = t.evidence?.work?.release;
      for (const a of [r?.article, ...(Array.isArray(r?.also) ? r.also : [])]) {
        // A new article pushed as a draft (2026-11-12) counts once it was seen published in the CMS, not when it was pushed.
        const at = String((a?.draft ? a.cmsLive?.at : a?.published?.at) || '');
        if (a?.targetId && at && !(latest[a.targetId]?.at >= at)) latest[a.targetId] = { slug: String(a.published.slug || a.slug || ''), title: String(t.title || '').slice(0, 200), at, taskId: String(t.id) };
      }
    });
    return latest;
  }
  async get(project: string, taskId: string, selectedRunId?: string, viewer?: {userId:string;seesMachines:boolean}) {
    const data = await this.withAgent(project, await this.lock(project, taskId, tx => this.view(project, taskId, tx)), viewer?.userId);
    const runs = (data as {runs: Run[]}).runs.filter(r => r.pluginRunId || r.simulated).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const run = selectedRunId ? runs.find(r => r.id === selectedRunId) : runs[0];
    if (selectedRunId && !run) return fail('运行不存在或不属于当前任务', 404);
    // Plugin reads happen outside the business transaction: SQLite has one connection.
    if (run?.simulated) {
      // The task view leaves transcripts out; the one selected is read in full.
      const full: Run = await this.snapshot(this.key('run', project, taskId, run.id)) || run;
      data.execution = { ...this.runtime.simulatedProgress(full, viewer), runId: run.id };
      data.sources = null;
      data.savedDraft = null;
      data.partial = run.status === 'failed' ? await this.partialOf(run) : null;
    } else if (run?.pluginRunId) {
      const detail = await this.runtime.progress(run.pluginRunId, viewer);
      data.execution = { ...detail, runId: run.id };
      if (run.status === 'failed' && !run.errorDetail && detail.businessFailure) run.errorDetail = detail.businessFailure;
      data.sources = await this.business.sources(run);
      data.savedDraft = await this.snapshot(this.key('draft', project, taskId, run.id)) || null;
      data.partial = run.status === 'failed' ? await this.partialOf(run) : null;
    }
    return data;
  }
  // What a failed run got before it stopped: the content kept when it failed, else a draft it saved with `task draft`.
  async partialOf(run: Run, tx?: any): Promise<{ content: string; report?: unknown; savedAt?: string; draft?: true } | null> {
    const kept = run.partialAt ? await this.snapshot(this.key('partial', run.projectId, run.taskId, run.id), tx) : null;
    if (kept?.content) return kept;
    const draft = await this.snapshot(this.key('draft', run.projectId, run.taskId, run.id), tx);
    return typeof draft?.content === 'string' && draft.content.trim() ? { content: draft.content, savedAt: draft.savedAt, draft: true } : null;
  }
  // What the step's latest failed runs got, for its next run to continue from (`unfinished` in the input). A run someone
  // stopped, or one that succeeded, ends the search: the step starts over from there. Runs of an earlier playbook
  // (another attempt) never count, whatever their step's key.
  private async unfinished(runs: Run[], w: Work, stepId: string, index: number, tx: any) {
    const latest = runs.filter(r => sameAttempt(r, w) && r.stepId === stepId && r.flowStage === index && r.planVersion === 0).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    for (const r of latest) {
      if (r.status !== 'failed' || r.error === 'cancelled' || r.error === 'replaced_by_manual') return null;
      const got = await this.partialOf(r, tx);
      if (got) return { content: got.content.slice(0, 30000), ...(got.savedAt ? { savedAt: got.savedAt } : {}) };
    }
    return null;
  }
  async authorized(actor: string, project: string) {
    if (!project) return fail(systemMessageText('taskExecution.executionAuthorizationExpired'), 403);
    if (this.p.db.access) {
      await this.p.db.access.freshFor(actor, 'nrTaskWork', 'execute', project);
      return true;
    }
    await this.requireMember(actor);
    return true;
  }
  async requireMember(actor: string): Promise<void> {
    // Membership-only rechecks use the caller's transaction connection.
    if (!await policy.roleOf(this.p.db, actor)) return fail(systemMessageText('taskExecution.executionAuthorizationExpired'), 403);
  }
  async update(project: string, v: TaskCommand, actor: string, actorName: string) {
    return this.updateTask(project, v, actor, actorName);
  }
  private flowStage(w: Work, key: unknown, kinds: StageKind[]) {
    const index = w.stageIndex ?? 0, stage = w.flow?.stages[index];
    if (w.stage !== 'flow' || !stage || stage.key !== key) return fail(systemMessageText('taskExecution.workflowMovedAnotherStageRefresh'), 409);
    if (!kinds.includes(stage.kind)) return fail(systemMessageText('taskExecution.actionNotSupportedCurrentStage'), 409);
    return { stage, index };
  }
  // Used by article-flow.ts, which handles the article commands under the same lock.
  flowStageOf(w: Work, key: unknown, kinds: StageKind[]) { return this.flowStage(w, key, kinds); }
  flowArtifactOf(project: string, taskId: string, w: Work, stageKey: string, content: string, actor: string, at: string, tx: any) { return this.flowArtifact(project, taskId, w, stageKey, content, actor, at, tx); }
  enterStage(project: string, taskId: string, task: any, w: Work, index: number, tx: any, actor: string, at: string) { return this.enterFlowStage(project, taskId, task, w, index, tx, actor, at); }
  /**
   * The images sent with a message or a change request (2026-11-03): the person's own uploads (`imageIds`, in the order
   * they were added, which is how the text numbers them), linked to the task in this command's transaction. Kept on
   * `w.images` as well, which lets the task's readers open them.
   */
  async linkImages(project: string, taskId: string, w: Work, v: any, actor: string, tx: any, max = TASK_IMAGES_PER_MESSAGE): Promise<MessageImage[]> {
    const ids = v.imageIds;
    if (ids === undefined) return [];
    if (!Array.isArray(ids) || ids.length > max || new Set(ids).size !== ids.length || ids.some((id: unknown) => typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id))) return fail(systemMessageText('taskExecution.imagesInvalid'), 400);
    if (!ids.length) return [];
    if (!this.p.taskAttachments) return fail(systemMessageText('taskExecution.imageUnavailable'), 409);
    let images: MessageImage[];
    try {
      images = await this.p.taskAttachments.linkImages(tx.connection, actor, project, taskId, ids);
    } catch (error) {
      if ((error as { reason?: string })?.reason === 'TASK_IMAGE_UNAVAILABLE') return fail(systemMessageText('taskExecution.imageUnavailable'), 409);
      throw error;
    }
    w.images = [...new Set([...(w.images || []), ...images.map((i) => i.id)])];
    return images;
  }
  /**
   * The files sent with a message or a change request: its images as above, and its documents (2026-11-15,
   * `documentIds`), the person's own uploads of the types a new task takes, linked the same way and kept on
   * `w.documents`. Together they are as many as a new task's attachments; the upload checked each file's type and size.
   */
  async linkMessageFiles(project: string, taskId: string, w: Work, v: any, actor: string, tx: any): Promise<{ images: MessageImage[]; documents: MessageDocument[] }> {
    const ids = v.documentIds;
    if (ids === undefined) return { images: await this.linkImages(project, taskId, w, v, actor, tx), documents: [] };
    const images: unknown[] = Array.isArray(v.imageIds) ? v.imageIds : [];
    if (!Array.isArray(ids) || ids.length + images.length > TASK_FILES_PER_MESSAGE || new Set([...ids, ...images]).size !== ids.length + images.length || ids.some((id: unknown) => typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id))) return fail(systemMessageText('taskExecution.filesInvalid'), 400);
    const linked = await this.linkImages(project, taskId, w, v, actor, tx);
    if (!ids.length) return { images: linked, documents: [] };
    if (!this.p.taskAttachments) return fail(systemMessageText('taskExecution.fileUnavailable'), 409);
    let documents: MessageDocument[];
    try {
      documents = await this.p.taskAttachments.linkDocuments(tx.connection, actor, project, taskId, ids);
    } catch (error) {
      if ((error as { reason?: string })?.reason === 'TASK_FILE_UNAVAILABLE') return fail(systemMessageText('taskExecution.fileUnavailable'), 409);
      throw error;
    }
    w.documents = [...new Set([...(w.documents || []), ...documents.map((d) => d.id)])];
    return { images: linked, documents };
  }
  /** The repository the task changes (shared/repo-routing.ts): the one kept at its start. */
  private async repoOf(project: string, task: any, w: Work, tx: any) {
    return startedRepo((await this.agents.doc(project, tx)).repos, w, await this.taskPages(project, task, w, tx));
  }
  // A version of the step's output, numbered after the step's versions in this attempt (shared/playbook-change.ts).
  private async flowArtifact(project: string, taskId: string, w: Work, stageKey: string, content: string, actor: string, at: string, tx: any, runId?: string, extra: Partial<Artifact> = {}): Promise<Artifact> {
    const versions: Artifact[] = await this.list('artifact', project, taskId, tx);
    const artifact: Artifact = { id: randomUUID(), stepId: stageKey, planVersion: 0, version: 1 + Math.max(0, ...versions.filter(a => sameAttempt(a, w) && a.stepId === stageKey && a.planVersion === 0).map(a => a.version)), content, createdAt: at, createdBy: actor, ...(runId ? { runId } : {}), ...extra, ...attemptField(w) };
    await this.put(this.key('artifact', project, taskId, artifact.id), artifact, tx);
    return artifact;
  }
  // Agent stages use the task or project Runner selection.
  private async enterFlowStage(project: string, taskId: string, task: any, w: Work, index: number, tx: any, actor: string, at: string) {
    const stages = w.flow!.stages;
    w.stageIndex = index; w.boardState = undefined;
    if (index >= stages.length) { w.stage = 'done'; return; }
    if (stages[index].kind === 'observe') { w.observeFrom = at; w.stage = 'done'; return; }
    if (stages[index].kind === 'agent' && (this.p.demoConfiguration?.enabled || ((await this.repoOf(project, task, w, tx)) || withoutRepo(w, stages[index]) || articleTask(w)))) await this.queueAgentRun(project, taskId, task, w, tx, actor, at);
    // A change you made yourself has no PR to merge: it waits for you to say it is live.
    if (stages[index].kind === 'release' && (this.simulated || task.evidence?.simulated)) {
      this.simulateRelease(w, actor, at);
      return;
    }
    if (stages[index].kind === 'release' && w.release?.state === 'merging') await this.queueMergeRun(project, taskId, task, w, tx, actor, at);
    if (stages[index].kind === 'release' && w.release?.state === 'publishing') this.articleFlow.kick(project, taskId, tx);
  }
  // A run for the local Agent program: it reads the repository, writes a plan (plan step) or changes files (build step);
  // the program itself commits, pushes and opens the PR on the task's branch. An analysis in a playbook that never changes
  // the repository runs without one (repo null): the Agent works from the material and public pages only.
  private async queueAgentRun(project: string, taskId: string, task: any, w: Work, tx: any, actor: string, at: string, extra: Partial<Run> = {}) {
    const index = w.stageIndex ?? 0, stage = w.flow!.stages[index], repo = await this.repoOf(project, task, w, tx);
    if (!repo && !withoutRepo(w, stage) && !articleTask(w) && !(this.p.demoConfiguration?.enabled)) return fail(systemMessageText('taskExecution.connectRepositoryUnderDataSources'), 409);
    if (!w.humanOwnerId) return fail(systemMessageText('taskExecution.assignOwnerFirst'), 409);
    const runs = await this.list('run', project, taskId, tx) as Run[];
    if (runs.some(active)) return fail(systemMessageText('taskExecution.runInProgress'), 409);
    const context = await this.p.project(project);
    const content = await this.contentOf(project, w, tx);
    const reviews = await this.list('review', project, taskId, tx);
    // A step that only reads runs in the Agent's read-only mode ('plan', which every Agent program version knows); `step`
    // tells newer programs whether it is an analysis or a plan before changing.
    // An article task's change step writes the article itself ('article'): no repository, branch or pull request.
    const mode: 'plan' | 'build' | 'article' = readsOnly(stage) ? 'plan' : articleTask(w) ? 'article' : 'build', step = stage.mode === 'analyze' ? 'analyze' : mode === 'plan' ? 'plan' : 'change', branch = `nocoreach/task-${taskId}`;
    // The page's data (search, visits, audit, tracked keywords, earlier tasks on it) as a short summary (2026-10-08).
    const data = await this.p.taskData?.forRun(project, { url: (content as any)?.url, taskId }).catch(() => '') || '';
    const knowledge = await this.p.knowledge?.forAgent(project) || [];
    const repurpose = w.repurpose ? await this.repurposeInput(project, taskId, w, tx) : {};
    // Cards a Skill draws need that Skill: it goes with the run, and a run without it is not started.
    const cardSkill = (repurpose as { repurpose?: { style?: { skill?: string } } }).repurpose?.style?.skill;
    // The Skill that found the opportunity goes with the step's own, once (2026-11-17, skill-analysis.ts).
    const finder = task.evidence?.insight?.skill?.id;
    const skills = await this.p.skills?.forAgent(project, [...(stage.skills || []), ...(typeof finder === 'string' ? [finder] : []), ...(cardSkill ? [cardSkill] : [])]) || [];
    if (cardSkill && !skills.some((s: { name: string }) => s.name === cardSkill)) return fail(systemMessageText('workshop.skillMissing', { 0: cardSkill }), 409);
    // A Content workshop playbook's result is read by the form it makes, a copy's too (shared/repurpose.ts).
    const form = w.playbook?.form, resultKind = mode === 'plan' ? (form ? FORM_RESULT_KIND[form] : w.playbookId === 'community-reply' ? 'communityReply' : w.playbookId === 'content-outline' ? 'content' : 'research') : undefined;
    const article = mode === 'article' ? { article: await this.articleFlow.runInput(project, w, tx), delivery: w.delivery } : {}, protectedPaths = mode === 'build' ? this.articleFlow.ownedTemplates(project) : [];
    const unfinished = await this.unfinished(runs, w, stage.key, index, tx);
    const input = serializeTaskInput({ resultKind, requiresRepository: !withoutRepo(w, stage) && !articleTask(w), ...flowRunInput(context, task, w, index, content, reviews), knowledge, skills, mode, step, repo: articleTask(w) ? null : repo, branch, taskId, title: task.title, ...(data ? { data } : {}), ...repurpose, ...article, ...(protectedPaths.length ? { protectedPaths } : {}), ...(unfinished ? { unfinished } : {}) });
    const run: Run = { id: randomUUID(), projectId: project, taskId, planVersion: 0, stepId: stage.key, baseArtifactId: w.results[index]?.id || null, baseRejectedAt: w.results[index]?.rejectedAt, ownerId: w.humanOwnerId, actor, inputVersion: 1, capabilitySnapshot: mode === 'plan' ? ['repo.read'] : mode === 'article' ? ['article.draft'] : ['repo.read', 'repo.write', 'pr.open'], status: 'queued', createdAt: at, input, model: { llmService: 'local', model: 'configured-agent' }, flowStage: index, mode, branch, ...attemptField(w), ...extra };
    run.pluginRunId = await this.runtime.enqueue(run, tx, w.agentId);
    await this.put(this.key('run', project, taskId, run.id), run, tx);
    w.latestRun = { id: run.id, status: run.status };
    w.history.push({ at, actor, action: 'runQueued', runId: run.id, note: stage.name });
  }
  // Finish the demo after review without creating a merge run or claiming a live deployment.
  private simulateRelease(w: Work, actor: string, at: string) {
    w.release = { note: w.release?.note || '', pages: w.release?.pages || [], pr: w.release?.pr, state: 'simulated' };
    w.stage = 'done';
    w.observeFrom = undefined;
    w.history.push({ at, actor, action: 'simulatedRelease', note: systemMessageText('taskDetail.simulatedReleaseDescription') });
  }
  // The local Agent merges the reviewed PR at the exact commit you looked at (it fails if the PR changed since).
  private async queueMergeRun(project: string, taskId: string, task: any, w: Work, tx: any, actor: string, at: string) {
    if (this.simulated) return this.simulateRelease(w, actor, at);
    const index = w.stageIndex ?? 0, stage = w.flow!.stages[index], repo = await this.repoOf(project, task, w, tx);
    if (!repo) return fail(systemMessageText('taskExecution.connectRepositoryUnderDataSources'), 409);
    if (!w.release?.pr) return fail(systemMessageText('taskExecution.noPrMerge'), 409);
    if (!w.humanOwnerId) return fail(systemMessageText('taskExecution.assignOwnerFirst'), 409);
    if ((await this.list('run', project, taskId, tx) as Run[]).some(active)) return fail(systemMessageText('taskExecution.runInProgress'), 409);
    const branch = `nocoreach/task-${taskId}`, input = JSON.stringify({ mode: 'merge', repo, branch, taskId, title: task.title, pr: w.release.pr });
    const run: Run = { id: randomUUID(), projectId: project, taskId, planVersion: 0, stepId: stage.key, baseArtifactId: w.results[index]?.id || null, ownerId: w.humanOwnerId, actor, inputVersion: 1, capabilitySnapshot: ['pr.merge'], status: 'queued', createdAt: at, input, model: { llmService: 'local', model: 'merge' }, flowStage: index, mode: 'merge', branch, ...attemptField(w) };
    run.pluginRunId = await this.runtime.enqueue(run, tx, w.agentId);
    await this.put(this.key('run', project, taskId, run.id), run, tx);
    w.latestRun = { id: run.id, status: run.status }; w.release = { ...w.release, state: 'merging', error: undefined };
    w.history.push({ at, actor, action: 'runQueued', runId: run.id, note: stage.name });
  }
  // Pages to check after release: what the Agent changed (site paths or links) plus the related pages, on the site's origin.
  private async releasePages(project: string, paths: unknown, w: Work, tx: any) {
    const linked = linkedPagesOf(w).map(p => p.url);
    const site = await this.snapshot(`site-content:${project}`, tx), origin = (() => { try { return linked.length ? new URL(linked[0]).origin : String(site?.sites?.[0]?.origin || site?.origin || ''); } catch { return ''; } })();
    const out = new Set<string>();
    for (const p of [...(Array.isArray(paths) ? paths : []).slice(0, 20), ...linked]) {
      const s = typeof p === 'string' ? p.trim() : '';
      const url = s.startsWith('/') && origin ? httpsUrl(origin + s) : httpsUrl(s);
      if (url) out.add(url);
    }
    return [...out].slice(0, 10);
  }
  // `seen` is the Activity line when something other than the page check saw it live (a draft published in the CMS).
  async goLive(project: string, taskId: string, task: any, w: Work, tx: any, actor: string, at: string, seen?: { action: string; note: string }) {
    if (this.simulated) return this.simulateRelease(w, actor, at);
    const index = w.stageIndex ?? 0;
    w.release = { ...w.release!, state: 'live', liveAt: at };
    w.receipt = { note: w.release.note, url: w.release.pages[0] || '', recordedAt: at, recordedBy: actor };
    w.history.push({ at, actor, ...(seen || { action: 'live', note: w.release.pages[0] || '' }) });
    await this.enterFlowStage(project, taskId, task, w, index + 1, tx, actor, at);
  }
  // Whether one of the pages shows the phrase. Background workers scan several projects outside an HTTP request.
  async seenOnPages(project: string, pages: string[], phrase: string, read: (url: string) => Promise<{ text: string }> = (url: string) => this.p.siteContent.read(url)) {
    for (const url of pages) {
      try {
        const load = () => read(url);
        const page = await (this.p.network ? this.p.network.run(project, load) : load());
        if (seenOn(page.text || '', phrase)) return true;
      } catch { /* try again later */ }
    }
    return false;
  }
  // Every few minutes: open the live pages of merged tasks and look for the sentence the Agent said would appear.
  async verifyReleases(read: (url: string) => Promise<{ text: string }> = (url: string) => this.p.siteContent.read(url)) {
    if (this.simulated) return;
    for await (const rows of pagesById(this.repo('nrTasks'))) {
      for (const row of rows) {
        const t = row.toJSON ? row.toJSON() : row, rel = projectWork(t).release;
        if (!rel || rel.state !== 'verifying' || Date.parse(rel.nextCheckAt || '') > Date.now()) continue;
        const seen = await this.seenOnPages(String(t.projectId), rel.pages, rel.verifyText || '', read);
        await this.lock(String(t.projectId), String(t.id), async tx => {
          const task = await this.task(String(t.projectId), String(t.id), tx), w = projectWork(task), r = w.release;
          if (!r || r.state !== 'verifying') return;
          const at = now(); r.checks = (r.checks || 0) + 1; r.lastCheckAt = at;
          if (seen) await this.goLive(String(t.projectId), String(t.id), task, w, tx, 'system', at);
          else if (Date.now() > Date.parse(r.deadline || '')) { r.state = 'not_seen'; w.history.push({ at, actor: 'system', action: 'notSeen' }); }
          else r.nextCheckAt = new Date(Date.now() + HOUR / 2).toISOString();
          await this.save(task, w, tx);
        });
      }
    }
  }
  // The pages a finished task changed, each compared on its own (effect.ts byPage), at most MAX_TASK_PAGES: the related
  // pages first, so none is left out, then what was released and the published page in the places left.
  effectPages(w: Work) { return [...new Set([...linkedPagesOf(w).map(p => p.url), ...(w.release?.pages || []), w.receipt?.url || ''].map(httpsUrl).filter(Boolean))].slice(0, MAX_TASK_PAGES); }
  // The pages the task page shows numbers for (2026-10-22): those the observation compares, then the task's pages as
  // the start card reads them (pageUrlsOf: the pages it was handed off with, or the opportunity's page and the cited
  // changes' pages), or the ones it was started to change when it left others to other tasks (`w.pages`). One of an
  // opportunity's several tasks (handed off one place at a time) shows its own place only, never the others'.
  numberPages(task: any, w: Work, identity?: PageIdentity) {
    return distinctPages([...this.effectPages(w), ...(w.pages?.length ? w.pages : pageUrlsOf({ task, work: w, pageIdentity: identity }))], MAX_TASK_PAGES, identity);
  }
  // Each page's numbers over 28 days, for the task page: the 28 days before the change went live once it has,
  // otherwise the latest 28 days every source has data for.
  async numbers(project: string, taskId: string) {
    const task = await this.task(project, taskId), w = projectWork(task), identity = await this.pageIdentity(project), pages = this.numberPages(task, w, identity), live = Boolean(w.observeFrom);
    if (!pages.length) return { pages: [], range: null, live };
    let range: { start: string; end: string };
    if (w.observeFrom) { const from = dateOf(w.observeFrom); range = { start: shift(from, -28), end: shift(from, -1) }; }
    else {
      const end = await this.dataEnd(project);
      if (!end) return { pages: pages.map(page => ({ page })), range: null, live };
      range = { start: shift(end, -27), end };
    }
    return { ...pageNumbers(await this.partitions(project, range.start, range.end), pages, range, identity), live };
  }
  // Daily Google partitions of the project's current property and site, between two dates. Only the days in range of
  // the connected resource are read, one at a time, giving way to other requests between them: SQLite answers
  // synchronously, so one long read held up every request behind it (2026-10-29: on Studio a task page's Activity
  // names waited seconds for its Performance numbers).
  private async partitions(project: string, start: string, end: string): Promise<Partition[]> {
    const link = await this.p.link(project), out: Partition[] = [], dates = datesBetween(start, end);
    const day = (d: any) => d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10);
    for (const [source, grain, resource] of [['gsc', 'query_page', link?.get?.('gscSiteUrl')], ['ga4', 'page', link?.get?.('ga4PropertyId')]]) {
      if (!resource) continue;
      const days = (await this.repo('nrSyncPartitions').find({ filter: { projectId: project, source, grain, resource, date: { $in: dates } }, fields: ['id', 'date'], sort: ['date', 'id'] })).map((r: any) => r.toJSON ? r.toJSON() : r);
      for (const { id, date } of days) {
        await new Promise(resolve => setImmediate(resolve));
        const r = await this.repo('nrSyncPartitions').findOne({ filterByTk: id, fields: ['id', 'payload'] }), payload = r?.get ? r.get('payload') : r?.payload;
        if (Array.isArray(payload)) out.push({ source, grain, date: day(date), payload });
      }
    }
    return out;
  }
  // Latest day each source has data for (GSC lags a few days); a checkpoint waits until every source has reached it.
  private async dataEnd(project: string) {
    const link = await this.p.link(project), ends: string[] = [];
    for (const [source, grain, resource] of [['gsc', 'query_page', link?.get?.('gscSiteUrl')], ['ga4', 'page', link?.get?.('ga4PropertyId')]]) {
      if (!resource) continue;
      const [latest] = await this.repo('nrSyncPartitions').find({ filter: { projectId: project, source, grain, resource }, fields: ['id', 'date'], sort: ['-date'], limit: 1 });
      const x = latest?.toJSON ? latest.toJSON() : latest, d = x?.date instanceof Date ? x.date.toISOString().slice(0, 10) : String(x?.date || '').slice(0, 10);
      if (d) ends.push(d);
    }
    return ends.length ? ends.sort()[0] : '';
  }
  // Hourly: day 7 and day 28 comparisons for tasks that went live, once the data covers those days.
  async observeEffects() {
    const tasks: any[] = [];
    for await (const rows of pagesById(this.repo('nrTasks'))) tasks.push(...rows.map((r: any) => r.toJSON ? r.toJSON() : r));
    const ends = new Map<string, string>(), identities = new Map<string, PageIdentity>();
    for (const t of tasks) {
      const w = projectWork(t);
      // Results judged by an earlier rule are judged again once, from their stored numbers (the first run after an upgrade
      // does it): no new data is read, the checkpoint keeps its time, and Activity gets no new line.
      if ((w.observation?.results || []).some(r => r.rule !== EFFECT_RULE)) {
        await this.lock(String(t.projectId), String(t.id), async tx => {
          const task = await this.task(String(t.projectId), String(t.id), tx), fresh = projectWork(task), results = fresh.observation?.results || [];
          if (!results.some(r => r.rule !== EFFECT_RULE)) return;
          fresh.observation = { ...fresh.observation, results: results.map(rejudge) };
          await this.save(task, fresh, tx);
        });
      }
      if (!w.observeFrom || t.evidence?.simulated) continue;
      const project = String(t.projectId), from = dateOf(w.observeFrom), pages = this.effectPages(w), done = new Set((w.observation?.results || []).map(r => r.day));
      if (!pages.length) continue;
      if (!ends.has(project)) ends.set(project, await this.dataEnd(project));
      if (!identities.has(project)) identities.set(project, await this.pageIdentity(project));
      const identity = identities.get(project);
      for (const day of CHECKPOINTS.filter(d => !done.has(d) && shift(from, d) <= ends.get(project)!)) {
        const { baseline, after } = windows(from, day), result = compare(day, from, pages, await this.partitions(project, baseline.start, after.end), now(), identity);
        // Other tasks that went live on the same page within the compared days are named, not discounted.
        const keys = new Set(pages.map(u => pageKey(u, identity)));
        for (const o of tasks) { const ow = projectWork(o), od = ow.observeFrom ? dateOf(ow.observeFrom) : ''; if (String(o.id) !== String(t.id) && String(o.projectId) === project && od >= baseline.start && od <= after.end && this.effectPages(ow).some(u => keys.has(pageKey(u, identity)))) result.notes.push(systemMessageText('messages.concurrentTaskChangedPageLive', { 0: o.title, 1: od })); }
        await this.lock(project, String(t.id), async tx => {
          const task = await this.task(project, String(t.id), tx), fresh = projectWork(task), results = fresh.observation?.results || [];
          if (results.some(r => r.day === day)) return;
          fresh.observation = { results: [...results, result].sort((a, b) => a.day - b.day) };
          fresh.history.push({ at: result.computedAt, actor: 'system', action: 'effect', note: String(day) });
          await this.save(task, fresh, tx);
        });
      }
    }
  }
  // Closing the PR of a cancelled task is a repository change, so the local Agent does it.
  private async queueCloseRun(project: string, taskId: string, w: Work, pr: { number: number; url: string }, repo: TaskRepo, tx: any, actor: string, at: string) {
    const branch = `nocoreach/task-${taskId}`;
    const run: Run = { id: randomUUID(), projectId: project, taskId, planVersion: 0, stepId: 'close', baseArtifactId: null, ownerId: w.humanOwnerId || actor, actor, inputVersion: 1, capabilitySnapshot: ['pr.close'], status: 'queued', createdAt: at, input: JSON.stringify({ mode: 'close', repo, branch, taskId, pr: { number: pr.number, url: pr.url } }), model: { llmService: 'local', model: 'close' }, mode: 'close', branch };
    try {
      run.pluginRunId = await this.runtime.enqueue(run, tx, w.agentId);
      w.prClose = { number: pr.number, state: 'closing' };
    } catch (error) {
      // Cleanup is best-effort only for known configuration failures. Database and unexpected
      // enqueue failures must still abort the transaction rather than commit partial writes.
      if (!(error instanceof TaskAgentUnavailableError)) throw error;
      Object.assign(run, { status: 'failed', error: 'agent_unavailable', endedAt: at, pluginSettled: true });
      w.prClose = { number: pr.number, state: 'failed', error: `${error.message}；任务已取消，请在 GitHub 手动关闭 PR` };
    }
    await this.put(this.key('run', project, taskId, run.id), run, tx);
  }
  // Undoing a merged change is a repository change too: the local Agent opens GitHub's own revert of the PR, which you
  // merge on GitHub like any other PR.
  private async queueRevertRun(project: string, taskId: string, task: any, w: Work, pr: { number: number; url: string }, tx: any, actor: string, at: string) {
    const repo = await this.repoOf(project, task, w, tx);
    const run: Run = { id: randomUUID(), projectId: project, taskId, planVersion: 0, stepId: 'revert', baseArtifactId: null, ownerId: w.humanOwnerId || actor, actor, inputVersion: 1, capabilitySnapshot: ['pr.revert'], status: 'queued', createdAt: at, input: JSON.stringify({ mode: 'revert', repo, taskId, title: task.title, pr: { number: pr.number, url: pr.url } }), model: { llmService: 'local', model: 'revert' }, mode: 'revert' };
    run.pluginRunId = await this.runtime.enqueue(run, tx, w.agentId);
    await this.put(this.key('run', project, taskId, run.id), run, tx);
    w.revert = { of: pr.number, state: 'opening' }; w.latestRun = { id: run.id, status: run.status };
  }
  private async finishRevert(r: Run, v: any) {
    return this.lock(r.projectId, r.taskId, async tx => {
      const key = this.key('run', r.projectId, r.taskId, r.id), fresh: Run = await this.snapshot(key, tx);
      if (!fresh || fresh.status !== 'running') return { accepted: false, status: fresh?.status };
      const repo = inputRepo(fresh), p = v.pr || {};
      const ok = Boolean(v.ok && repo && typeof p.url === 'string' && p.url === `https://github.com/${repo.repo}/pull/${p.number}` && Number.isSafeInteger(p.number) && p.number > 0);
      if (v.ok && !ok) return fail(systemMessageText('taskExecution.revertPrsOpenedRegisteredRepository'), 400);
      const task = await this.task(r.projectId, r.taskId, tx), w = projectWork(task), at = now();
      fresh.endedAt = at; fresh.status = ok ? 'succeeded' : 'failed'; if (!ok) fresh.error = 'revert_failed';
      if (w.revert) w.revert = ok ? { of: w.revert.of, state: 'opened', number: p.number, url: p.url, at } : { of: w.revert.of, state: 'failed', error: optional(v.message, 300) || systemMessageText('taskDetail.revertPrNotOpened') };
      w.latestRun = { id: fresh.id, status: fresh.status };
      w.history.push({ at, actor: 'system', action: ok ? 'revertOpened' : 'runFailed', runId: fresh.id, note: ok ? `PR #${p.number}` : 'revert_failed' });
      await this.put(key, fresh, tx); await this.save(task, w, tx);
      return { accepted: true };
    });
  }
  private async finishClose(r: Run, v: any) {
    return this.lock(r.projectId, r.taskId, async tx => {
      const key = this.key('run', r.projectId, r.taskId, r.id), fresh: Run = await this.snapshot(key, tx);
      if (!fresh || fresh.status !== 'running') return { accepted: false, status: fresh?.status };
      const task = await this.task(r.projectId, r.taskId, tx), w = projectWork(task), at = now();
      fresh.endedAt = at; fresh.status = v.ok ? 'succeeded' : 'failed'; if (!v.ok) fresh.error = 'close_failed';
      if (w.prClose) w.prClose = { ...w.prClose, state: v.ok ? 'closed' : 'failed', ...(v.ok ? {} : { error: optional(v.message, 300) || systemMessageText('taskExecution.closingPrNotComplete') }) };
      w.history.push({ at, actor: 'system', action: v.ok ? 'prClosed' : 'runFailed', runId: fresh.id, note: v.ok ? `PR #${w.prClose?.number}` : 'close_failed' });
      await this.put(key, fresh, tx); await this.save(task, w, tx);
      return { accepted: true };
    });
  }
  // Once: tasks of the earlier flows (step plans, simple tasks, publish typed in by hand) are archived (user decision).
  async archiveLegacy() {
    const flag = 'nr-migrations:archive-legacy-1';
    if (await this.snapshot(flag)) return 0;
    let n = 0;
    for await (const rows of pagesById(this.repo('nrTasks'))) {
      for (const row of rows) {
        const t = row.toJSON ? row.toJSON() : row, w = projectWork(t);
        const legacy = (w.plan && !w.flow) || w.simple || Boolean(w.flow?.stages.some(s => s.kind === 'publish'));
        if (!legacy || w.archivedAt) continue;
        await this.lock(String(t.projectId), String(t.id), async tx => {
          const task = await this.task(String(t.projectId), String(t.id), tx), fresh = projectWork(task), at = now();
          if (fresh.archivedAt) return;
          fresh.archivedAt = at; fresh.archivedBy = 'system'; fresh.history.push({ at, actor: 'system', action: 'archiveTask', note: systemMessageText('taskExecution.oldWorkflow') });
          await this.save(task, fresh, tx); n++;
        });
      }
    }
    await this.p.db.sequelize.transaction(async (tx: any) => this.put(flag, { at: now(), archived: n }, tx));
    return n;
  }
  async updateTask(project: string, v: TaskCommand, actor: string, actorName: string) {
    if (!v || !/^[a-zA-Z0-9-]{20,80}$/.test(v.requestId || '') || !Number.isSafeInteger(v.revision) || v.revision < 0) return fail(systemMessageText('taskExecution.invalidRequestIdVersion'));
    const taskId = String(v.taskId);
    if (['startTask', RESTART_ACTION, 'approveStage', 'retryStage', 'retryMerge', 'retryPublish', 'revertRelease', 'confirmPublish'].includes(v.command) && this.p.db.access)
      await this.p.db.access.requireFor(actor, 'nrTaskWork', 'execute', project);
    // Read plugin state outside the business lock (SQLite may have a single connection).
    // Recheck ownership, revision, current stage and run eligibility under the lock below.
    const snoozeZone = v.command === 'snoozeTask' ? await this.snoozeZone() : undefined;
    let recoverySummary: string | null = null;
    if (v.command === 'recoverResult') {
      await this.authorized(actor, project);
      const work = projectWork(await this.task(project, taskId));
      if (work.humanOwnerId !== actor && await policy.roleOf((this.p as { db: LegacyDatabase }).db, actor) !== 'admin')
        return fail(systemMessageText('agentResult.recoveryUnavailable'), 403);
      const run = await this.snapshot(this.key('run', project, taskId, String(v.runId))) as Run | null;
      if (!run) return fail(systemMessageText('agentResult.recoveryUnavailable'), 409);
      if (run.actor !== actor) await this.authorized(run.actor, project);
      if (run.ownerId !== actor && run.ownerId !== run.actor) await this.authorized(run.ownerId, project);
      recoverySummary = await this.runtime.completedSummary(run);
    }
    // Article commands read the publishing target here, outside the lock; the result is rechecked under it.
    const articleRead = ['linkArticle', 'rebaseArticle'].includes(v.command) || ((v.command === 'startTask' || v.command === RESTART_ACTION) && Array.isArray(v.delivery?.also) && v.delivery.also.length) || (v.command === RESTART_ACTION && v.link?.articleId) ? (await this.authorized(actor, project), await this.articleFlow.preRead(project, taskId, v)) : {};
    const hash = digest({ ...v, actor });
    const data = await this.lock(project, taskId, async tx => {
      const task = await this.task(project, taskId, tx), w = projectWork(task);
      const opKey = this.key('op', project, taskId, v.requestId), previous = await this.snapshot(opKey, tx);
      if (previous) { if (previous.hash !== hash) return fail(systemMessageText('taskExecution.sameRequestIdCannotUsed'), 409); return this.view(project, taskId, tx); }
      if (v.revision !== w.revision) return fail(systemMessageText('taskExecution.taskUpdatedRefreshBeforeSaving'), 409);
      if (w.operations.includes(v.requestId)) return fail(systemMessageText('taskExecution.oldRequestHandledRefreshUse'), 409);
      await this.migrate(task, w, tx);
      if (w.cancelledAt && !['archiveTask', 'unarchiveTask', 'comment', 'linkPage', 'setOwner', 'setCollaborators'].includes(v.command)) return fail(systemMessageText('taskExecution.taskCancelledCannotMoveForward'), 409);
      if (w.archivedAt && !['unarchiveTask', 'comment'].includes(v.command)) return fail(systemMessageText('taskExecution.taskArchivedRestoreFirst'), 409);
      if (w.humanOwnerId && String(w.humanOwnerId) !== String(actor) && !OPEN_TO_ALL.includes(v.command) && await policy.roleOf(this.p.db, actor) !== 'admin') return fail(systemMessageText('messages.reviewsTaskLeaveComment', { 0: w.humanOwnerName || '负责人' }), 403);
      const at = now(), event: CommandContext['event'] = { at, actor, action: v.command, stage: w.stage, step: w.step }, after: { at: string; actor: string; action: string; note: string }[] = [];
      // An automatic title follows the playbook chosen before the start (task-title.ts), recorded after the choice; on a
      // change of playbook, only while it is still the one the replaced playbook gave.
      const followPlaybook = async (p: { name: string; system?: boolean; edited?: boolean }, from?: { name: string; system?: boolean; edited?: boolean }) => {
        const title = retitle(task, p, from);
        if (!title) return;
        await this.repo('nrTasks').update({ filterByTk: task.id, values: { title }, transaction: tx });
        task.title = title;
        after.push({ at, actor: 'system', action: 'retitle', note: title });
      };
      // Acting on a snoozed task's card ends the snooze (2026-10-28), recorded before what was done.
      if (w.snooze && !KEEPS_SNOOZE.includes(v.command)) { w.snooze = null; w.history.push({ at, actor, action: 'snoozeEnded' }); }
      if (typeof v.stageKey === 'string') event.stageKey = v.stageKey.slice(0, 40);
      const outcome = await this.applyCommand({
        project,
        taskId,
        task,
        w,
        v,
        actor,
        actorName,
        tx,
        at,
        event,
        snoozeZone,
        recoverySummary,
        articleRead,
        followPlaybook,
      });
      if (outcome === 'unchanged') return this.view(project, taskId, tx);
      w.history.push(event, ...after);
      await this.save(task, w, tx); await this.put(opKey, { hash, at, actor }, tx);
      return this.view(project, taskId, tx);
    });
    if (v.command === 'approveStage' && v.next && data.work?.nextTaskId) {
      await this.startHandedOver(project, String(data.work.nextTaskId), actor, actorName);
      return this.withAgent(project, await this.lock(project, taskId, tx => this.view(project, taskId, tx)), actor);
    }
    return this.withAgent(project, data, actor);
  }

  private async applyCommand(
    ctx: CommandContext,
  ): Promise<'unchanged' | 'save'> {
    switch (ctx.v.command) {
      case 'moveWork':
        return this.moveWork(ctx);
      case 'startSimple':
        await this.startSimple(ctx);
        break;
      case 'linkContent':
        await this.linkContent(ctx);
        break;
      case 'takeOwnership':
      case 'setOwner':
      case 'setAgent':
        await this.changeMembers(ctx);
        break;
      case 'setCollaborators':
        await this.setCollaborators(ctx);
        break;
      case 'linkPage':
        await this.linkPage(ctx);
        break;
      case 'savePlan':
      case 'approvePlan':
        await this.updatePlan(ctx);
        break;
      case 'saveResult':
      case 'approveResult':
      case 'requestChanges':
        await this.updateResult(ctx);
        break;
      case 'replan':
        this.replan(ctx);
        break;
      case 'recordExecution':
        this.recordExecution(ctx);
        break;
      case 'verify':
        this.verify(ctx);
        break;
      case 'snoozeTask':
        await this.snoozeTask(ctx);
        break;
      case 'unsnoozeTask':
        this.unsnoozeTask(ctx);
        break;
      case 'selectPlaybook':
      case 'startTask':
        await this.selectOrStartPlaybook(ctx);
        break;
      case RESTART_ACTION:
        await this.restartPlaybook(ctx);
        break;
      case 'comment':
        await this.addComment(ctx);
        break;
      case 'approveStage':
      case 'requestStageChanges':
      case 'changePrimary':
        await this.reviewStage(ctx);
        break;
      case 'editStageOutput':
        await this.editStageOutput(ctx);
        break;
      case 'recordManual':
        await this.recordManual(ctx);
        break;
      case 'recoverResult':
        await this.recoverResult(ctx);
        break;
      case 'retryStage':
        await this.retryStage(ctx);
        break;
      case 'cancelRun':
        await this.cancelRun(ctx);
        break;
      case 'revertRelease':
        await this.revertRelease(ctx);
        break;
      case 'cancelTask':
        await this.cancelTask(ctx);
        break;
      case 'archiveTask':
        await this.archiveTask(ctx);
        break;
      case 'reopenReview':
        this.reopenReview(ctx);
        break;
      case 'unarchiveTask':
        await this.unarchiveTask(ctx);
        break;
      case 'confirmPublish':
        await this.confirmPublish(ctx);
        break;
      case 'retryMerge':
      case 'markMerged':
      case 'confirmLive':
      case 'waitLonger':
        await this.updateRelease(ctx);
        break;
      default:
        await this.applyArticleCommand(ctx);
    }
    return 'save';
  }

  private async applyArticleCommand({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
    event,
    articleRead,
  }: CommandContext) {
    if (
      !(await this.articleFlow.command(
        project,
        taskId,
        task,
        w,
        v,
        actor,
        at,
        tx,
        articleRead,
        event,
      ))
    )
      return fail(systemMessageText('taskWork.actionNotSupported'));
  }

  private async moveWork(ctx: CommandContext): Promise<'unchanged' | 'save'> {
    const { project, taskId, w, tx, event } = ctx;
    if (!isOneOf(['todo', 'doing', 'review', 'done'], ctx.v.state))
      return fail(systemMessageText('taskExecution.invalidWorkState'));
    // A column has no order of its own (2026-11-02: the board shows each column newest activity first), so a move
    // within the task's column changes nothing and records nothing; an old client's beforeId is ignored.
    const from = boardState(w);
    if (from === ctx.v.state) return 'unchanged';
    const runs: Run[] = await this.list('run', project, taskId, tx);
    if (runs.some(active))
      return fail(
        systemMessageText('taskExecution.waitCurrentRunFinishBefore'),
        409,
      );
    if (ctx.v.state === 'review' && !w.results.some((a) => a && !a.rejectedAt))
      return fail(
        systemMessageText('taskExecution.saveDeliverableConfirmFirst'),
        409,
      );
    if (ctx.v.state === 'done') this.checkCompletion(ctx);
    // Reopening a completed card changes planning status only; receipt and prior approval remain historical facts.
    w.boardState = ctx.v.state;
    event.previous = from;
    event.note = ctx.v.state;
    return 'save';
  }

  private checkCompletion({ w, v }: CommandContext) {
    if (v.confirm !== true)
      return fail(
        systemMessageText('taskExecution.confirmWorkDoneMovingNot'),
        409,
      );
    if (w.flow) {
      if (w.stage !== 'done')
        return fail(
          systemMessageText('messages.followWorkflowStage', {
            0: w.flow.stages[w.stageIndex || 0]?.name,
          }),
          409,
        );
    } else if (w.kind === 'research') {
      if (
        !w.results.some((a) => a?.approvedAt && !a.rejectedAt) ||
        w.stage !== 'execution'
      )
        return fail(
          systemMessageText(
            'taskExecution.reviewCompleteResearchDeliverableFirst',
          ),
          409,
        );
    } else if (!w.receipt?.note || !['verification', 'done'].includes(w.stage))
      return fail(
        systemMessageText('taskExecution.recordActualPublishRunResult'),
        409,
      );
  }

  private async startSimple({
    project,
    taskId,
    w,
    v,
    actor,
    actorName,
    tx,
    at,
  }: CommandContext) {
    await this.member(actor, tx);
    if (w.stage !== 'plan' || w.plan)
      return fail(systemMessageText('taskExecution.planExistsKeepAdjust'), 409);
    if (!isOneOf(['content', 'research'], v.kind))
      return fail(systemMessageText('taskExecution.pickContentChangeResearch'));
    const scope = text(v.scope, 5000);
    w.simple = true;
    w.kind = v.kind;
    w.humanOwnerId = actor;
    w.humanOwnerName = actorName;
    w.plan = planInput({
      deliverable: scope.slice(0, 2000),
      verification: systemMessageText(
        'taskExecution.afterPublishingDeliveryWatchAvailable',
      ),
      steps: [
        {
          title: systemMessageText('taskExecution.completeConfirmedWork'),
          owner: 'human',
          instruction: scope,
          acceptance: systemMessageText(
            'taskExecution.stayWithinConfirmedScopeCheck',
          ),
        },
      ],
    });
    w.planVersion++;
    w.approvedPlanVersion = w.planVersion;
    w.stage = 'work';
    w.boardState = 'doing';
    await this.put(
      this.key('plan', project, taskId, String(w.planVersion)),
      { version: w.planVersion, plan: w.plan, createdAt: at, createdBy: actor },
      tx,
    );
    await this.put(
      this.key('review', project, taskId, randomUUID()),
      {
        kind: 'plan',
        planVersion: w.planVersion,
        decision: 'approve',
        reviewerId: actor,
        at,
      },
      tx,
    );
  }

  private async linkContent({ project, w, v, tx }: CommandContext) {
    if (w.stage !== 'plan')
      return fail(
        systemMessageText('taskExecution.linkPageBeforeConfirmingScope'),
        409,
      );
    if (typeof v.contentId !== 'string' || !/^[a-f0-9]{64}$/.test(v.contentId))
      return fail(systemMessageText('taskExecution.invalidContentNumber'));
    if (
      !(await this.snapshot(
        this.key('content', project, 'index', v.contentId),
        tx,
      ))
    )
      return fail(
        systemMessageText('taskExecution.contentNotBelongProject'),
        404,
      );
    w.contentId = v.contentId;
  }

  private async changeMembers({
    project,
    taskId,
    w,
    v,
    actor,
    actorName,
    tx,
    event,
  }: CommandContext) {
    if (v.command === 'takeOwnership') {
      await this.member(actor, tx);
      w.humanOwnerId = actor;
      w.humanOwnerName = actorName;
    } else if (v.command === 'setOwner') {
      // A run's result is applied only for the owner who started it, so the owner changes between runs.
      if (((await this.list('run', project, taskId, tx)) as Run[]).some(active))
        return fail(
          systemMessageText('taskExecution.executorRunningChangeOwnerAfter'),
          409,
        );
      const m = await this.member(v.userId, tx);
      w.humanOwnerId = m.id;
      w.humanOwnerName = m.name;
      event.note = m.name;
    } else {
      if (w.stage === 'done')
        return fail(
          systemMessageText('taskExecution.taskCompleteExecutionAgentCannot'),
          409,
        );
      if (((await this.list('run', project, taskId, tx)) as Run[]).some(active))
        return fail(
          systemMessageText('taskDetail.taskQueuedRunningWaitFinish'),
          409,
        );
      if (v.agentId === null) {
        w.agentId = undefined;
        w.agentName = undefined;
      } else {
        const agent = await this.agents.taskAgent(
          v.agentId,
          actor,
          tx,
          project,
        );
        w.agentId = agent.id;
        w.agentName = agent.name;
      }
      event.note = w.agentName || '';
    }
  }

  private async setCollaborators({ w, v, tx, event }: CommandContext) {
    if (!Array.isArray(v.userIds) || v.userIds.length > 20)
      return fail(systemMessageText('taskExecution.up20Collaborators'));
    const ids = [...new Set(v.userIds.map(String))],
      people = [];
    for (const id of ids) people.push(await this.member(id, tx));
    w.collaborators = people;
    event.note = people.map((p) => p.name).join('、');
  }

  private async linkPage({ project, w, v, tx, event }: CommandContext) {
    // Related pages (2026-12-02): `url` adds a page to the list, or with `unlink` takes that page off it; an empty
    // `url` clears the list. At most MAX_TASK_PAGES, each page once whatever address of it.
    const linked = linkedPagesOf(w);
    if (v.url === '' || v.url === null) {
      w.linkedPages = [];
      event.note = '';
      return;
    }
    const url = text(v.url, 2000),
      s: SiteState = await this.snapshot(`site-content:${project}`, tx);
    const identity = pageIdentity(s),
      key = pageKey(url, identity),
      same = (u: string) =>
        u === url || Boolean(key && pageKey(u, identity) === key);
    if (v.unlink === true) {
      const gone = linked.find((p) => same(p.url));
      if (!gone)
        return fail(systemMessageText('taskExecution.pageNotLinked'), 409);
      w.linkedPages = linked.filter((p) => p !== gone);
      event.note = gone.title || gone.url;
      event.unlinked = true;
    } else {
      if (linked.some((p) => same(p.url)))
        return fail(systemMessageText('taskExecution.pageAlreadyLinked'), 409);
      if (linked.length >= MAX_TASK_PAGES)
        return fail(systemMessageText('taskExecution.relatedPagesFull'), 409);
      const added = await this.linkablePage(project, url, s);
      if (!added)
        return fail(
          systemMessageText('taskExecution.pageNotWebsiteContentPage'),
          404,
        );
      w.linkedPages = [...linked, added];
      event.note = added.title || added.url;
    }
  }

  private async updatePlan({
    project,
    taskId,
    w,
    v,
    actor,
    tx,
    at,
  }: CommandContext) {
    if (v.command === 'savePlan') {
      if (w.stage !== 'plan')
        return fail(systemMessageText('taskWork.goBackPlanStageFirst'), 409);
      w.plan = planInput(v.plan);
      w.planVersion++;
      w.approvedPlanVersion = undefined;
      await this.put(
        this.key('plan', project, taskId, String(w.planVersion)),
        {
          version: w.planVersion,
          plan: w.plan,
          createdAt: at,
          createdBy: actor,
        },
        tx,
      );
    } else {
      if (w.stage !== 'plan' || !w.plan || !w.humanOwnerId)
        return fail(
          systemMessageText('taskExecution.savePlanAssignPersonOwner'),
          409,
        );
      w.approvedPlanVersion = w.planVersion;
      w.stage = 'work';
      w.boardState = undefined;
      await this.put(
        this.key('review', project, taskId, randomUUID()),
        {
          kind: 'plan',
          planVersion: w.planVersion,
          decision: 'approve',
          reviewerId: actor,
          at,
        },
        tx,
      );
    }
  }

  private async updateResult({
    project,
    taskId,
    w,
    v,
    actor,
    tx,
    at,
    event,
  }: CommandContext) {
    if (v.command === 'saveResult') {
      const versions = await this.list('artifact', project, taskId, tx);
      const artifact = makeArtifact(w, v.content, actor, at, versions);
      await this.put(
        this.key('artifact', project, taskId, artifact.id),
        artifact,
        tx,
      );
      w.results[w.step] = artifact;
      w.boardState = undefined;
      event.artifactId = artifact.id;
    } else {
      const a = assertReview(w, v.artifactId);
      w.boardState = undefined;
      const review = {
        kind: 'artifact',
        artifactVersionId: a.id,
        decision: v.command === 'approveResult' ? 'approve' : 'requestChanges',
        reviewerId: actor,
        at,
        comment: v.command === 'requestChanges' ? text(v.comment, 3000) : '',
      };
      await this.put(
        this.key('review', project, taskId, randomUUID()),
        review,
        tx,
      );
      event.artifactId = a.id;
      event.comment = review.comment;
      if (v.command === 'approveResult') {
        w.results[w.step] = { ...a, approvedAt: at, approvedBy: actor };
        w.step++;
        if (w.step >= w.plan!.steps.length) w.stage = 'execution';
      } else w.results[w.step] = { ...a, rejectedAt: at };
    }
  }

  private replan({ w, event }: CommandContext) {
    if (!w.plan) return fail(systemMessageText('taskWork.noPlanAdjustYet'));
    event.previous = {
      plan: w.plan,
      planVersion: w.planVersion,
      results: w.results,
      receipt: w.receipt,
      verification: w.verification,
    };
    w.boardState = undefined;
    w.simple = false;
    w.stage = 'plan';
    w.approvedPlanVersion = undefined;
    w.step = 0;
    w.results = [];
    w.receipt = null;
    w.verification = null;
  }

  private recordExecution({ w, v, actor, at }: CommandContext) {
    if (w.stage !== 'execution')
      return fail(systemMessageText('taskWork.deliverablesReviewedFirst'), 409);
    let url = '';
    if (v.url) {
      try {
        const u = new URL(text(v.url, 2000));
        if (
          !['http:', 'https:'].includes(u.protocol) ||
          u.username ||
          u.password
        )
          throw Error();
        url = u.href;
      } catch {
        return fail(systemMessageText('taskWork.enterValidUrlResult'));
      }
    }
    w.boardState = undefined;
    w.receipt = {
      note: text(v.note, 5000),
      url,
      recordedAt: at,
      recordedBy: actor,
    };
    w.stage = 'verification';
  }

  private verify({ w, v, actor, at, event }: CommandContext) {
    if (
      !['verification', 'done'].includes(w.stage) ||
      !w.receipt?.note ||
      !isOneOf(['met', 'unmet', 'inconclusive'], v.outcome)
    )
      return fail(
        systemMessageText('taskExecution.recordRunPickVerificationVerdict'),
        409,
      );
    w.boardState = undefined;
    event.previous = w.verification;
    w.verification = {
      outcome: v.outcome,
      note: text(v.note, 10000),
      at,
      actor,
    };
    if (v.outcome !== 'inconclusive') w.stage = 'done';
  }

  private async snoozeTask({
    project,
    taskId,
    w,
    v,
    actor,
    actorName,
    tx,
    at,
    event,
    snoozeZone,
  }: CommandContext) {
    // Put aside until a day (snooze.ts): not once finished or closed, nor while an Agent run is queued or running.
    const runs: Run[] = await this.list('run', project, taskId, tx);
    if (
      w.stage === 'done' ||
      w.cancelledAt ||
      w.archivedAt ||
      runs.some(active)
    )
      return fail(systemMessageText('taskExecution.cannotSnooze'), 409);
    const day = typeof v.day === 'string' ? v.day : '',
      until = snoozeInstant(day, snoozeZone);
    if (!until || until.getTime() <= Date.now())
      return fail(systemMessageText('taskExecution.snoozeDayFuture'));
    const reason =
      typeof v.reason === 'string' ? v.reason.trim().slice(0, 500) : '';
    event.action = w.snooze ? 'snoozeChanged' : 'snoozeTask';
    event.note = day;
    if (reason && reason !== (w.snooze?.reason || '')) event.comment = reason;
    w.snooze = {
      until: until.toISOString(),
      day,
      ...(reason ? { reason } : {}),
      at,
      by: actor,
      byName: actorName,
    };
  }

  private unsnoozeTask({ w, event }: CommandContext) {
    if (!w.snooze)
      return fail(systemMessageText('taskExecution.notSnoozed'), 409);
    event.note = w.snooze.day;
    w.snooze = null;
  }

  private async selectOrStartPlaybook({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    actorName,
    tx,
    at,
    event,
    articleRead,
    followPlaybook,
  }: CommandContext) {
    if (v.command === 'selectPlaybook') {
      if (w.stage !== 'plan' || w.plan || w.flow)
        return fail(
          systemMessageText('taskExecution.taskStartedPlaybookCannotChange'),
          409,
        );
      const p = await this.playbooks.get(project, v.playbookId, tx);
      fitsWork(p, w);
      w.playbookId = p.id;
      event.note = p.name;
      event.playbook = playbookOrigin(p);
      await followPlaybook(p);
    } else {
      if (w.stage !== 'plan' || w.plan || w.flow)
        return fail(systemMessageText('taskExecution.taskStarted'), 409);
      await this.beginFlow(
        project,
        taskId,
        task,
        w,
        v,
        tx,
        actor,
        actorName,
        at,
        event,
        articleRead,
        followPlaybook,
      );
    }
  }

  private async restartPlaybook({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    actorName,
    tx,
    at,
    event,
    articleRead,
    followPlaybook,
  }: CommandContext) {
    // Change playbook (2026-11-11, shared/playbook-change.ts): the task starts again from the first step of the
    // playbook chosen, in one transaction, as Start does. Its brief, pages, attachments, owner, Agent and messages
    // stay; the earlier playbook's progress is cleared, and its runs, reviews and versions stay in Activity under
    // the attempt they belong to, which nothing read by step key or position reads again.
    const blocked = playbookChangeBlock(
      w,
      (await this.list('run', project, taskId, tx)) as Run[],
    );
    if (blocked)
      return fail(systemMessageText(PLAYBOOK_CHANGE_BLOCKED[blocked]), 409);
    // The playbook is named: without one the start would take the task's own again.
    await this.playbooks.get(project, v.playbookId, tx);
    const from = w.flow!,
      was = w.playbook || from;
    // The start card saves the only Agent and links the article found from the task's pages as the start is
    // confirmed (setAgent, linkArticle before Start); here they go with the change, recorded before it.
    if (v.agentId !== undefined) {
      const agent = await this.agents.taskAgent(v.agentId, actor, tx, project);
      w.agentId = agent.id;
      w.agentName = agent.name;
      w.history.push({
        at,
        actor,
        action: 'setAgent',
        stage: w.stage,
        step: w.step,
        note: agent.name,
      });
    }
    if (v.link !== undefined) {
      const linked = {
        at,
        actor,
        action: 'linkArticle',
        stage: w.stage,
        step: w.step,
      };
      await this.articleFlow.link(
        project,
        taskId,
        w,
        v.link,
        at,
        tx,
        articleRead,
        linked,
      );
      w.history.push(linked);
    }
    const replaced: ReplacedPlaybook = {
      id: from.id,
      name: was.name,
      ...(was.system !== undefined ? { system: was.system } : {}),
      ...(was.edited !== undefined ? { edited: was.edited } : {}),
      version: from.version,
      attempt: attemptOf(w),
      stages: from.stages.map((s) => ({
        key: s.key,
        name: s.name,
        kind: s.kind,
      })),
    };
    event.from = replaced;
    w.attempt = attemptOf(w) + 1;
    w.flow = undefined;
    w.playbook = undefined;
    w.stage = 'plan';
    w.stageIndex = undefined;
    w.step = 0;
    w.results = [];
    w.release = undefined;
    w.delivery = undefined;
    w.repo = undefined;
    w.pages = undefined;
    w.startedPages = undefined;
    w.latestRun = undefined;
    w.boardState = undefined;
    w.observeFrom = undefined;
    w.receipt = null;
    w.verification = null;
    await this.beginFlow(
      project,
      taskId,
      task,
      w,
      v,
      tx,
      actor,
      actorName,
      at,
      event,
      articleRead,
      (p) => followPlaybook(p, was),
    );
    event.to = {
      id: w.playbook!.id,
      name: w.playbook!.name,
      system: w.playbook!.system === true,
      edited: w.playbook!.edited === true,
    };
  }

  private async addComment({
    project,
    taskId,
    w,
    v,
    actor,
    tx,
    event,
  }: CommandContext) {
    // A message for the executor; the next run reads the latest ones.
    if (w.stage === 'done')
      return fail(systemMessageText('taskDetail.taskDone'), 409);
    event.comment = text(v.comment, 3000);
    const { images, documents } = await this.linkMessageFiles(
      project,
      taskId,
      w,
      v,
      actor,
      tx,
    );
    if (images.length) event.images = images;
    if (documents.length) event.documents = documents;
  }

  private async reviewStage(ctx: CommandContext) {
    const { project, taskId, w, actor, tx, at, event } = ctx;
    if (
      ctx.v.command === 'requestStageChanges' &&
      w.stage === 'flow' &&
      w.stageIndex === articleStepIndex(w) &&
      w.flow?.stages[w.stageIndex]?.key === ctx.v.stageKey
    ) {
      return this.requestArticleChanges(ctx);
    }
    const { stage, index } = this.flowStage(w, ctx.v.stageKey, ['review']),
      producer = w.flow!.stages[index - 1],
      output = w.results[index - 1];
    if (!output || output.id !== ctx.v.artifactId || output.rejectedAt)
      return fail(
        systemMessageText('taskExecution.contentUpdatedRefreshBeforeReviewing'),
        409,
      );
    event.artifactId = output.id;
    if (ctx.v.command === 'approveStage')
      return this.approveStage(ctx, stage, index, output);
    const feedback =
      ctx.v.command === 'changePrimary' ? this.changePrimary(ctx, output) : '';
    const comment = feedback || text(ctx.v.comment, 3000);
    if (!feedback) event.comment = comment;
    // Images sent with the request (2026-11-03) go to the Agent with it, numbered as the person numbered them, and
    // its documents (2026-11-15) with them.
    const { images, documents } = feedback
      ? { images: [], documents: [] }
      : await this.linkMessageFiles(project, taskId, w, ctx.v, actor, tx);
    if (images.length) event.images = images;
    if (documents.length) event.documents = documents;
    w.results[index - 1] = { ...output, rejectedAt: at };
    // Asked about one language of an article with its others written (2026-11-30): the primary is rewritten alone.
    if (!feedback) this.articleFlow.aim(w, ctx.v.locale);
    // Feedback is filed under the stage that redoes the work, so its next run reads it.
    await this.put(
      this.key('review', project, taskId, randomUUID()),
      {
        kind: 'stage',
        stageKey: producer.key,
        stageIndex: index - 1,
        artifactVersionId: output.id,
        decision: 'requestChanges',
        comment,
        ...(images.length ? { images } : {}),
        ...(documents.length ? { documents } : {}),
        reviewerId: actor,
        at,
        ...attemptField(w),
      },
      tx,
    );
    await this.enterFlowStage(
      project,
      taskId,
      ctx.task,
      w,
      index - 1,
      tx,
      actor,
      at,
    );
  }

  private async requestArticleChanges({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
    event,
  }: CommandContext) {
    // A change requested on the article step itself (2026-11-30): once its Agent stopped or failed, the version the
    // task has is sent back to it with the request, the primary alone when the request is about the primary.
    const index = w.stageIndex!,
      stage = w.flow!.stages[index],
      output = w.results[index];
    if (!output?.article || output.id !== v.artifactId)
      return fail(
        systemMessageText('taskExecution.contentUpdatedRefreshBeforeReviewing'),
        409,
      );
    if (((await this.list('run', project, taskId, tx)) as Run[]).some(active))
      return fail(systemMessageText('taskExecution.runInProgress'), 409);
    const comment = text(v.comment, 3000);
    event.comment = comment;
    event.artifactId = output.id;
    const { images, documents } = await this.linkMessageFiles(
      project,
      taskId,
      w,
      v,
      actor,
      tx,
    );
    if (images.length) event.images = images;
    if (documents.length) event.documents = documents;
    this.articleFlow.aim(w, v.locale);
    w.results[index] = { ...output, rejectedAt: at };
    await this.put(
      this.key('review', project, taskId, randomUUID()),
      {
        kind: 'stage',
        stageKey: stage.key,
        stageIndex: index,
        artifactVersionId: output.id,
        decision: 'requestChanges',
        comment,
        ...(images.length ? { images } : {}),
        ...(documents.length ? { documents } : {}),
        reviewerId: actor,
        at,
        ...attemptField(w),
      },
      tx,
    );
    await this.enterFlowStage(project, taskId, task, w, index, tx, actor, at);
  }

  private changePrimary(
    { project, w, v, event }: CommandContext,
    output: Artifact,
  ) {
    // Another primary language before it is approved (2026-10-30, T-58: a hand-off started in English when the
    // project writes in Chinese): the step writes a new version in it, and the other languages, the one that was
    // primary included, are translated once it is approved. Not once the primary is approved or a translation runs.
    const d = w.delivery,
      locale = typeof v.locale === 'string' ? v.locale : '';
    if (
      !output.article ||
      d?.kind !== 'article' ||
      !d.locales ||
      d.locales.length < 2 ||
      d.translateFrom
    )
      return fail(systemMessageText('taskExecution.primaryLocked'), 409);
    if (
      !this.articleFlow
        .targets(project)
        .find((t) => t.id === d.targetId)
        ?.locales.includes(locale)
    )
      return fail(
        systemMessageText('taskExecution.primaryNotTargetLanguage'),
        400,
      );
    if (locale === d.locales[0])
      return fail(systemMessageText('taskExecution.primaryUnchanged'), 409);
    w.delivery = {
      ...d,
      locales: [locale, ...d.locales.filter((l) => l !== locale)],
    };
    event.note = locale;
    return (
      optional(v.comment, 3000) ||
      systemMessageText('taskExecution.primaryChangedComment', { 0: locale })
    );
  }

  private async approveStage(
    ctx: CommandContext,
    stage: Stage,
    index: number,
    output: Artifact,
  ) {
    const { project, taskId, w, actor, tx, at, event } = ctx;
    this.articleFlow.settled(w);
    // Review steps no longer have items to tick (2026-11-15): a stage snapshot that still lists them, and the
    // `checked` an older client sends, are ignored.
    // Changes outside the registered directories need an explicit yes before they can move on (SPEC §10).
    if (output.pr?.outOfScope?.length && ctx.v.confirmOutOfScope !== true)
      return fail(
        systemMessageText('messages.confirmChangesOutsideAllowedScope', {
          0: output.pr.outOfScope.join('、'),
        }),
        409,
      );
    // Files a publishing target exports would be rewritten by its exporter: they are published as articles instead.
    if (output.pr?.protected?.length)
      return fail(
        systemMessageText('articles.protectedPaths', {
          0: output.pr.protected.join('、'),
        }),
        409,
      );
    // The primary language approved while others are to follow: the Agent translates it before anything is published
    // (2026-10-24). The step goes back to the Agent; the translated version comes back here for one Publish of all.
    if (
      w.flow!.stages[index + 1]?.kind === 'release' &&
      this.articleFlow.needsTranslation(w, output)
    ) {
      // The note says whether the other languages are translated or updated in place (2026-10-28).
      event.note = await this.articleFlow.approvePrimary(
        w,
        output,
        actor,
        at,
        tx,
      );
      await this.put(
        this.key('review', project, taskId, randomUUID()),
        {
          kind: 'stage',
          stageKey: stage.key,
          stageIndex: index,
          artifactVersionId: output.id,
          decision: 'approvePrimary',
          reviewerId: actor,
          at,
          ...attemptField(w),
        },
        tx,
      );
      await this.enterFlowStage(
        project,
        taskId,
        ctx.task,
        w,
        index - 1,
        tx,
        actor,
        at,
      );
      return;
    }
    if (w.flow!.stages[index + 1]?.kind === 'release')
      await this.prepareRelease(ctx, output);
    w.results[index - 1] = { ...output, approvedAt: at, approvedBy: actor };
    await this.put(
      this.key('review', project, taskId, randomUUID()),
      {
        kind: 'stage',
        stageKey: stage.key,
        stageIndex: index,
        artifactVersionId: output.id,
        decision: 'approve',
        reviewerId: actor,
        at,
        ...attemptField(w),
      },
      tx,
    );
    await this.enterFlowStage(
      project,
      taskId,
      ctx.task,
      w,
      index + 1,
      tx,
      actor,
      at,
    );
    this.saveAcceptedDocument(ctx, index);
    if (ctx.v.next) await this.handOff(ctx, index);
  }

  private async prepareRelease(
    { project, task, w, v, tx }: CommandContext,
    output: Artifact,
  ) {
    if (output.article) {
      w.release = await this.articleFlow.release(
        project,
        task,
        w,
        output,
        optional(v.release?.note, 2000),
        tx,
      );
      return;
    }
    const pr = output.pr,
      rel = v.release || {};
    const base = {
      note: optional(rel.note, 2000) || pr?.release || task.title,
      pages: await this.releasePages(
        project,
        Array.isArray(rel.pages) ? rel.pages : pr?.pages || [],
        w,
        tx,
      ),
      ...(pr?.verifyText ? { verifyText: pr.verifyText } : {}),
    };
    w.release = pr?.headSha
      ? {
          state: 'merging',
          pr: { number: pr.number, url: pr.url, headSha: pr.headSha },
          ...base,
        }
      : { state: 'not_seen', reason: 'manual', ...base };
  }

  private saveAcceptedDocument(
    { project, taskId, task, w, tx }: CommandContext,
    index: number,
  ) {
    // An accepted document (a plan or research playbook) goes into the knowledge base as an Agent delivery (2026-10-08), so the
    // daily analysis and later tasks know it; saved once the approval is committed.
    // Content workshop posts are not: they are written for another platform (2026-11-13).
    if (
      w.stage === 'done' &&
      w.playbook?.kind === 'plan' &&
      !w.repurpose &&
      this.p.knowledge?.saveDelivery
    ) {
      const doc = w.results[index - 1]!,
        save = () => {
          void this.p.knowledge
            .saveDelivery(project, {
              taskId,
              title: task.title,
              text: doc.content,
            })
            .catch(() => undefined);
        };
      if (typeof tx?.afterCommit === 'function') tx.afterCommit(save);
      else save();
    }
  }

  private async handOff(
    { project, taskId, task, w, v, actor, tx, at, event }: CommandContext,
    index: number,
  ) {
    // Hand-over: the accepted document becomes the brief of a new task with the next playbook, started once this
    // approval is committed (startHandedOver).
    // The playbook's next steps as they are now, so a task started before they changed offers the current ones
    // (2026-10-28: Keyword research gained Write blog post); the start's copy once the playbook is gone.
    const nextSteps =
      (await this.playbooks.list(project, tx)).playbooks.find(
        (p) => p.id === w.playbook?.id,
      )?.next ??
      w.playbook?.next ??
      [];
    if (
      w.stage !== 'done' ||
      w.playbook?.kind !== 'plan' ||
      w.repurpose ||
      !isOneOf(nextSteps, v.next) ||
      w.nextTaskId
    )
      return fail(
        systemMessageText('taskExecution.stepCannotHandedAnotherPlaybook'),
        409,
      );
    const p = await this.playbooks.get(project, v.next, tx),
      accepted = w.results[index - 1]!;
    // Titled as every handed-off task, by its playbook and the subject this task was about (task-title.ts).
    const chain = {
      subject: task.evidence?.autoTitle?.subject || task.title,
      ...(task.evidence?.autoTitle?.locale
        ? { locale: task.evidence.autoTitle.locale }
        : {}),
    };
    // The languages chosen with the hand-over, primary first (2026-10-30); the new task's start takes the ones its target has.
    const handLocales = Array.isArray(v.nextLocales)
      ? [
          ...new Set<string>(
            v.nextLocales.filter(
              (l: unknown) =>
                typeof l === 'string' &&
                /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l),
            ),
          ),
        ].slice(0, 20)
      : [];
    const child = await this.repo('nrTasks').create({
      values: {
        projectId: project,
        taskKey: `handoff:${taskId}:${randomUUID()}`,
        title: playbookTitle(p, chain.subject, chain.locale),
        brief: systemMessageText('messages.taskBriefDocumentDeliveredTask', {
          0: task.title,
          1: accepted.content,
        }).slice(0, 30000),
        status: systemMessageText('common.pending'),
        evidence: {
          source: systemMessageText('taskExecution.chainedTask'),
          insight: task.evidence?.insight || null,
          context: taskContext(task.evidence?.context, task.evidence) || null,
          ...foundBy(task.evidence),
          handoff: {
            taskId,
            playbook: w.playbook.name,
            playbookOrigin: playbookOrigin(w.playbook),
            artifactId: accepted.id,
            content: accepted.content,
            ...(handLocales.length ? { locales: handLocales } : {}),
          },
          autoTitle: chain,
          work: {
            schemaVersion: 2,
            revision: 0,
            stage: 'plan',
            plan: null,
            planVersion: 0,
            step: 0,
            results: [],
            ...(w.humanOwnerId
              ? {
                  humanOwnerId: w.humanOwnerId,
                  humanOwnerName: w.humanOwnerName,
                }
              : {}),
            history: [
              {
                at,
                actor,
                action: 'handoff',
                note: w.playbook.name,
                playbook: playbookOrigin(w.playbook),
              },
            ],
            operations: [],
            receipt: null,
            verification: null,
            playbookId: p.id,
            prevTaskId: taskId,
            ...(task.evidence?.work?.contentId
              ? { contentId: task.evidence.work.contentId }
              : {}),
          },
        },
      },
      transaction: tx,
    });
    w.nextTaskId = String(child.get ? child.get('id') : child.id);
    event.note = p.name;
    event.playbook = playbookOrigin(p);
    event.nextTaskId = w.nextTaskId;
  }

  private async editStageOutput({
    project,
    taskId,
    w,
    v,
    actor,
    tx,
    at,
    event,
  }: CommandContext) {
    const { index } = this.flowStage(w, v.stageKey, ['review']),
      producer = w.flow!.stages[index - 1],
      output = w.results[index - 1];
    if (!output || output.id !== v.artifactId || output.rejectedAt)
      return fail(
        systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'),
        409,
      );
    const content = text(v.content),
      edit = isCarouselForm(w.repurpose?.form)
        ? await this.editedCards(
            project,
            taskId,
            w,
            output,
            content,
            v.cards,
            actor,
            tx,
          )
        : null;
    const artifact = await this.flowArtifact(
      project,
      taskId,
      w,
      producer.key,
      content,
      actor,
      at,
      tx,
      undefined,
      edit ? { cards: edit.cards } : {},
    );
    w.results[index - 1] = artifact;
    event.artifactId = artifact.id;
    // A LinkedIn document's cards are its pages, which Activity names them by.
    if (edit?.changed.length) {
      event.cards = edit.changed;
      if (w.repurpose?.form === 'linkedin-carousel') event.pages = true;
    }
  }

  private async recordManual({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
    event,
  }: CommandContext) {
    // Until the local Agent is connected, a person can make the repository change and record what was done.
    const { stage, index } = this.flowStage(w, v.stageKey, ['agent']);
    for (const r of (await this.list('run', project, taskId, tx)) as Run[]) {
      if (r.status === 'running')
        return fail(
          systemMessageText('taskExecution.agentRunningStepWaitResult'),
          409,
        );
      if (r.status === 'queued') {
        await this.runtime.withdrawForManual(r, actor, tx);
        await this.put(
          this.key('run', project, taskId, r.id),
          { ...r, status: 'failed', error: 'replaced_by_manual', endedAt: at },
          tx,
        );
      }
    }
    const artifact = {
      ...(await this.flowArtifact(
        project,
        taskId,
        w,
        stage.key,
        text(v.content, 10000),
        actor,
        at,
        tx,
      )),
      manual: true,
    };
    await this.put(
      this.key('artifact', project, taskId, artifact.id),
      artifact,
      tx,
    );
    w.results[index] = artifact;
    event.artifactId = artifact.id;
    await this.enterFlowStage(
      project,
      taskId,
      task,
      w,
      index + 1,
      tx,
      actor,
      at,
    );
  }

  private async recoverResult({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
    event,
    recoverySummary,
  }: CommandContext) {
    const { index } = this.flowStage(w, v.stageKey, ['agent']);
    const runs = (await this.list('run', project, taskId, tx)) as Run[];
    const run = runs.find((r) => r.id === v.runId);
    if (
      !run ||
      run.status !== 'failed' ||
      run.error !== 'invalid_agent_result' ||
      run.mode !== 'plan' ||
      run.artifactId ||
      w.latestRun?.id !== run.id ||
      runs.some(active) ||
      !canApplyRun(w, run) ||
      w.flow?.stages[index + 1]?.kind !== 'review'
    )
      return fail(systemMessageText('agentResult.recoveryUnavailable'), 409);
    await this.requireMember(run.actor);
    await this.requireMember(run.ownerId);
    const result = resultOf(
      recoverySummary,
      run.mode,
      (JSON.parse(run.input) as TaskInput).resultKind,
      run.taskId,
    );
    if (!result.ok)
      return fail(systemMessageText('agentResult.recoveryUnavailable'), 409);
    const artifact = {
      ...(await this.flowArtifact(
        project,
        taskId,
        w,
        run.stepId,
        text(result.content),
        'agent',
        at,
        tx,
      )),
      runId: run.id,
      ...(result.report ? { report: result.report } : {}),
    };
    await this.put(
      this.key('artifact', project, taskId, artifact.id),
      artifact,
      tx,
    );
    // Preserve the failed execution and its diagnostics; recovery is a separate audited action.
    await this.put(
      this.key('run', project, taskId, run.id),
      { ...run, artifactId: artifact.id },
      tx,
    );
    w.results[index] = artifact;
    w.boardState = undefined;
    const recoveryEvent = event as { runId?: string; artifactId?: string };
    recoveryEvent.runId = run.id;
    recoveryEvent.artifactId = artifact.id;
    await this.enterFlowStage(
      project,
      taskId,
      task,
      w,
      index + 1,
      tx,
      actor,
      at,
    );
  }

  private async retryStage({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
  }: CommandContext) {
    this.flowStage(w, v.stageKey, ['agent']);
    await this.articleFlow.beforeRetry(w, tx);
    await this.queueAgentRun(project, taskId, task, w, tx, actor, at);
  }

  private async cancelRun({
    project,
    taskId,
    w,
    v,
    tx,
    at,
    event,
  }: CommandContext) {
    // A queued run is dropped at once; a running one is stopped by the Agent program, which pushes nothing. A stop is
    // the person's choice, not a failure (2026-11-11): the step waits to be started again, and Activity names it.
    const r = ((await this.list('run', project, taskId, tx)) as Run[]).find(
      (x) => x.id === v.runId && active(x) && Boolean(x.pluginRunId),
    );
    if (!r) return fail(systemMessageText('taskExecution.noRunStop'), 409);
    await this.put(
      this.key('run', project, taskId, r.id),
      r.status === 'queued'
        ? { ...r, status: 'failed', error: 'cancelled', endedAt: at }
        : { ...r, cancelRequested: true },
      tx,
    );
    if (r.status === 'queued' && w.latestRun?.id === r.id)
      w.latestRun = { id: r.id, status: 'failed', stopped: true };
    event.runId = r.id;
    if (
      r.flowStage !== undefined &&
      w.flow?.stages[r.flowStage]?.key === r.stepId
    )
      event.stageKey = r.stepId;
  }

  private async revertRelease({
    project,
    taskId,
    task,
    w,
    actor,
    tx,
    at,
    event,
  }: CommandContext) {
    // Revert: only a change merged through its PR can be undone this way; the revert PR is reviewed and merged on GitHub.
    const r = w.release,
      repo = await this.repoOf(project, task, w, tx);
    if (!r?.pr || !r.mergedAt)
      return fail(
        systemMessageText('taskExecution.mergedChangesReverted'),
        409,
      );
    if (!repo)
      return fail(
        systemMessageText('taskExecution.connectRepositoryUnderDataSources'),
        409,
      );
    if (w.revert && w.revert.state !== 'failed')
      return fail(
        systemMessageText('taskExecution.revertPrAlreadyOpened'),
        409,
      );
    if (((await this.list('run', project, taskId, tx)) as Run[]).some(active))
      return fail(systemMessageText('taskExecution.runInProgress'), 409);
    await this.queueRevertRun(project, taskId, task, w, r.pr, tx, actor, at);
    event.note = `PR #${r.pr.number}`;
  }

  private async cancelTask({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
    event,
  }: CommandContext) {
    // Stops the work: queued runs are dropped, a running local Agent is told to stop, an open PR is closed by the
    // local Agent (its branch stays). Finished tasks are archived, not cancelled.
    if (w.stage === 'done')
      return fail(systemMessageText('taskExecution.taskDoneArchived'), 409);
    for (const r of (await this.list('run', project, taskId, tx)) as Run[]) {
      if (r.status === 'queued')
        await this.put(
          this.key('run', project, taskId, r.id),
          { ...r, status: 'failed', error: 'cancelled', endedAt: at },
          tx,
        );
      else if (
        r.status === 'running' &&
        (Boolean(r.pluginRunId) || r.simulated)
      )
        await this.put(
          this.key('run', project, taskId, r.id),
          { ...r, cancelRequested: true },
          tx,
        );
    }
    w.cancelledAt = at;
    w.cancelledBy = actor;
    w.boardState = undefined;
    event.note = optional(v.reason, 500) || undefined;
    // A PR an earlier closing already closed (the task was reopened before a new one) is not closed again.
    const pr = [...w.results].reverse().find((a) => a?.pr)?.pr,
      repo = await this.repoOf(project, task, w, tx);
    if (
      pr &&
      repo &&
      w.release?.state !== 'live' &&
      !w.release?.mergedAt &&
      !(w.prClose?.number === pr.number && w.prClose.state === 'closed')
    )
      await this.queueCloseRun(project, taskId, w, pr, repo, tx, actor, at);
  }

  private async archiveTask({
    project,
    taskId,
    w,
    actor,
    tx,
    at,
  }: CommandContext) {
    if (
      ((await this.list('run', project, taskId, tx)) as Run[]).some(
        (r) => active(r) && r.mode !== 'close',
      )
    )
      return fail(
        systemMessageText('taskExecution.executorStillRunningWaitFinish'),
        409,
      );
    const started =
      w.stage === 'flow' ||
      (w.stage === 'work' && w.plan) ||
      w.stage === 'execution' ||
      w.stage === 'verification';
    // Live and being observed counts as done: it can be put away (the observation keeps its results).
    const live =
      w.stage === 'flow' &&
      w.flow?.stages[w.stageIndex || 0]?.kind === 'observe';
    if (started && !w.cancelledAt && !live)
      return fail(
        systemMessageText('taskExecution.taskProgressStopBeforeClosing'),
        409,
      );
    w.archivedAt = at;
    w.archivedBy = actor;
  }

  private reopenReview({ w, event }: CommandContext) {
    // Content workshop (2026-11-13): an approved adaptation goes back to its review, to be edited and approved again.
    const last = (w.flow?.stages.length ?? 0) - 1,
      output = w.results[last - 1];
    if (
      !w.repurpose ||
      w.stage !== 'done' ||
      w.flow?.stages[last]?.kind !== 'review' ||
      !output ||
      output.rejectedAt
    )
      return fail(systemMessageText('workshop.reopenUnavailable'), 409);
    const {
      approvedAt: _approvedAt,
      approvedBy: _approvedBy,
      ...kept
    } = output;
    w.results[last - 1] = kept;
    w.stage = 'flow';
    w.stageIndex = last;
    w.boardState = undefined;
    event.stageKey = w.flow.stages[last].key;
  }

  private async dropQueuedClose(
    { project, taskId, w, tx, at }: CommandContext,
    runs: Run[],
  ) {
    for (const r of runs)
      if (r.mode === 'close' && r.status === 'queued')
        await this.put(
          this.key('run', project, taskId, r.id),
          { ...r, status: 'failed', error: 'cancelled', endedAt: at },
          tx,
        );
    w.prClose = undefined;
  }

  private async unarchiveTask(ctx: CommandContext) {
    const { project, taskId, w, tx, event } = ctx;
    // Reopen (2026-10-29 user decision): every closed task, back where it was closed with what was done and approved
    // (shared/task-reopen.ts). A task stopped halfway goes back to its step; an Agent step waits to be started again.
    if (!w.archivedAt && !w.cancelledAt)
      return fail(systemMessageText('taskExecution.taskNotArchived'), 409);
    const runs = (await this.list('run', project, taskId, tx)) as Run[],
      back = reopening(w, runs);
    if (back.wait)
      return fail(systemMessageText('taskExecution.reopenWhileStopping'), 409);
    // Closing the PR had not started: it is dropped and the change stays open for its review.
    if (back.keepsChange) {
      await this.dropQueuedClose(ctx, runs);
    }
    // Going back before a release leaves what it was to publish (the closed PR, or a publish that never merged).
    if (
      back.stageIndex !== undefined &&
      back.stageIndex !== (w.stageIndex ?? 0)
    ) {
      w.stageIndex = back.stageIndex;
      w.release = undefined;
    }
    if (w.stage === 'flow' && w.flow?.stages[w.stageIndex ?? 0])
      event.stageKey = w.flow.stages[w.stageIndex ?? 0].key;
    if (back.restart) event.note = back.restart;
    w.cancelledAt = undefined;
    w.cancelledBy = undefined;
    w.archivedAt = undefined;
    w.archivedBy = undefined;
    if (w.release?.state === 'publishing')
      this.articleFlow.kick(project, taskId, tx);
  }

  private async confirmPublish({
    project,
    taskId,
    task,
    w,
    v,
    actor,
    tx,
    at,
  }: CommandContext) {
    const { index } = this.flowStage(w, v.stageKey, ['publish']);
    let url = '';
    if (v.url) {
      try {
        const u = new URL(text(v.url, 2000));
        if (
          !['http:', 'https:'].includes(u.protocol) ||
          u.username ||
          u.password
        )
          throw Error();
        url = u.href;
      } catch {
        return fail(systemMessageText('taskExecution.enterValidPageUrl'));
      }
    }
    w.receipt = {
      note: text(v.note, 5000),
      url,
      recordedAt: at,
      recordedBy: actor,
    };
    await this.enterFlowStage(
      project,
      taskId,
      task,
      w,
      index + 1,
      tx,
      actor,
      at,
    );
  }

  private async updateRelease(ctx: CommandContext) {
    const { project, taskId, w, actor, tx, at } = ctx;
    this.flowStage(w, ctx.v.stageKey, ['release']);
    const r = w.release;
    if (!r) return fail(systemMessageText('taskExecution.nothingPublish'), 409);
    if (ctx.v.command === 'retryMerge') {
      if (r.state !== 'merge_failed')
        return fail(
          systemMessageText('taskExecution.noNeedMergeAgainNow'),
          409,
        );
      await this.queueMergeRun(project, taskId, ctx.task, w, tx, actor, at);
    } else if (ctx.v.command === 'markMerged') {
      await this.markMerged(ctx, r);
    } else if (ctx.v.command === 'confirmLive') {
      if (
        ![
          'verifying',
          'not_seen',
          'exporting',
          'export_late',
          'awaiting_cms',
        ].includes(r.state)
      )
        return fail(systemMessageText('taskExecution.prNotMergedYet'), 409);
      // I've published it: a draft waiting in the CMS was published there.
      if (r.state === 'awaiting_cms') this.articleFlow.confirmCms(w, actor, at);
      await this.goLive(project, taskId, ctx.task, w, tx, actor, at);
    } else if (r.state === 'export_late')
      w.release = {
        ...r,
        state: 'exporting',
        nextCheckAt: at,
        deadline: new Date(Date.now() + 24 * HOUR).toISOString(),
      };
    else {
      if (r.state !== 'not_seen' || r.reason)
        return fail(systemMessageText('taskExecution.noNeedWaitAnymore'), 409);
      w.release = {
        ...r,
        state: 'verifying',
        nextCheckAt: at,
        deadline: new Date(Date.now() + 24 * HOUR).toISOString(),
      };
    }
  }

  private async markMerged(
    { project, taskId, w, actor, tx, at }: CommandContext,
    r: NonNullable<Work['release']>,
  ) {
    // You merged on GitHub yourself; the live check continues as usual.
    if (r.state !== 'merge_failed' && r.state !== 'merging')
      return fail(systemMessageText('taskExecution.prAlreadyMerged'), 409);
    if (
      ((await this.list('run', project, taskId, tx)) as Run[]).some(
        (x) => x.status === 'running',
      )
    )
      return fail(
        systemMessageText('taskExecution.agentMergingWaitResult'),
        409,
      );
    for (const x of (await this.list('run', project, taskId, tx)) as Run[])
      if (x.status === 'queued') {
        await this.runtime.withdrawForManual(x, actor, tx);
        await this.put(
          this.key('run', project, taskId, x.id),
          { ...x, status: 'failed', error: 'replaced_by_manual', endedAt: at },
          tx,
        );
      }
    w.release = {
      ...r,
      state: r.verifyText && r.pages.length ? 'verifying' : 'not_seen',
      ...(r.verifyText && r.pages.length ? {} : { reason: 'cannot_verify' }),
      error: undefined,
      mergedAt: at,
      checks: 0,
      nextCheckAt: at,
      deadline: new Date(Date.now() + 24 * HOUR).toISOString(),
    };
  }

  // Start: the playbook's snapshot, the pages and where the change goes, the repository, then its first step. The
  // start of a task and a change of playbook (restartWithPlaybook) both run it, on a task not started or cleared.
  private async beginFlow(project: string, taskId: string, task: any, w: Work, v: any, tx: any, actor: string, actorName: string, at: string, event: any, articleRead: any, followPlaybook: (p: { name: string; system?: boolean; edited?: boolean }) => Promise<void>) {
    const p = await this.playbooks.get(project, v.playbookId || w.playbookId || defaultPlaybookId(task), tx);
    fitsWork(p, w);
    w.playbookId = p.id; w.playbook = { id: p.id, name: p.name, kind: p.kind, version: p.version, next: [...p.next], system: p.system === true, edited: p.edited === true, ...(p.form ? { form: p.form } : {}) };
    w.flow = { id: p.id, name: p.name, version: p.version, stages: stagesFor(p), system: p.system === true, edited: p.edited === true };
    // The start card's optional note (until 2026-10-24); a change of playbook without one keeps the note the task had.
    if (typeof v.note === 'string' || v.command === 'startTask') w.note = typeof v.note === 'string' ? v.note.trim().slice(0, 3000) : '';
    // The pages it changes when it leaves some of its pages to other tasks (2026-10-29), from its own pages only.
    const identity = await this.pageIdentity(project, tx);
    if (v.pages !== undefined) {
      const own = new Set(pageUrlsOf({ task, work: w, pageIdentity: identity }).map(u => pageKey(u, identity))), pages = distinctPages(Array.isArray(v.pages) ? v.pages : [], undefined, identity);
      if (!pages.length || pages.some(u => !own.has(pageKey(u, identity)))) return fail(systemMessageText('taskPages.notOwnPages'), 409);
      w.pages = pages;
    }
    w.startedPages = startedPageUrls({ task, work: w, pageIdentity: identity });
    if (!w.humanOwnerId) { await this.member(actor, tx); w.humanOwnerId = actor; w.humanOwnerName = actorName; }
    w.stage = 'flow'; w.step = 0; w.results = []; event.note = p.name; event.playbook = playbookOrigin(w.playbook);
    await followPlaybook(p);
    await this.articleFlow.startDelivery(project, taskId, w, p.id, w.flow.stages.some(changesRepo), v.delivery, tx, articleRead, translatesArticle(p) ? { by: actor, at } : undefined);
    // The repository is chosen at the start and kept (2026-10-29): the one the start card names, else the one
    // serving the task's pages. Its later steps, pull request, release and revert use it, whatever changes in
    // the settings afterwards. Pages that several repositories serve, or none of several, need a person's choice.
    if (!articleTask(w)) {
      const repos = (await this.agents.doc(project, tx)).repos, first = w.flow.stages[0];
      const chosen = v.repoId ? repos.find(r => r.id === v.repoId) : routeRepo(repos, await this.taskPages(project, task, w, tx)).repo;
      if (v.repoId && !chosen) return fail(systemMessageText('agent.repositoryRemovedRefresh'), 409);
      if (!chosen && repos.length > 1 && first?.kind === 'agent' && !withoutRepo(w, first) && !this.p.demoConfiguration?.enabled) return fail(systemMessageText('taskExecution.chooseTaskRepository'), 409);
      w.repo = chosen ? taskRepo(chosen) : null;
    }
    await this.enterFlowStage(project, taskId, task, w, 0, tx, actor, at);
  }
  // Accept and start (2026-10-24 user decision): the task an accepted document is handed over to starts at once with
  // what its start card preselects (shared/task-start.ts): the playbook just chosen, the project's default Agent or the
  // only one, and the default publishing target. It runs the start card's commands, each checked as usual, after the
  // approval is committed; whatever cannot be decided leaves the task at Start after review, whose card says what is
  // missing. Reads of Agents and targets stay outside the task lock. A failure here never undoes the approval.
  private async startHandedOver(project: string, taskId: string, actor: string, actorName: string) {
    try {
      const task = await this.task(project, taskId), w = projectWork(task);
      if (w.flow || w.plan || w.stage !== 'plan' || w.cancelledAt || w.archivedAt || !w.playbookId) return;
      const p = await this.playbooks.get(project, w.playbookId), stages = stagesFor(p), first = stages[0];
      const data = { task, work: w, language: (await this.p.project(project))?.language || null, pageIdentity: await this.pageIdentity(project), articleTargets: this.articleFlow.targets(project), articlePlaybookTargets: this.articleFlow.playbookTargets(project), agent: await this.agents.status(project, w.agentId, actor) };
      const found = lookupMatters(data, p.id) ? await this.lookupPages(project, pageUrlsOf(data)) : undefined;
      const changes = p.kind === 'build', translate = changes && data.articleTargets.length > 0 && translatesArticle(p), needsRepository = first?.kind === 'agent' && !(first.mode === 'analyze' && !stages.some(changesRepo));
      if (startBlockers(data, { playbookId: p.id, changes, translate, needsRepository, simulated: Boolean(this.p.demoConfiguration?.enabled), found }).length) return;
      const choice = changes && data.articleTargets.length ? defaultDelivery(data, p.id, found, translate) : undefined;
      const plan = choice ? deliveryPlan(data, choice, translate) : { unlink: false, link: undefined, delivery: undefined }, pages = choice && pagesToStart(data, choice, found);
      let revision = w.revision;
      const run = async (command: string, body: object = {}) => { revision = (await this.updateTask(project, { taskId, revision, requestId: randomUUID(), command, ...body }, actor, actorName)).work.revision; };
      const agent = startAgent(data);
      if (agent.save) await run('setAgent', { agentId: agent.save });
      if (plan.unlink) await run('linkArticle', { targetId: null });
      if (plan.link) await run('linkArticle', plan.link);
      await run('startTask', { playbookId: p.id, ...(plan.delivery ? { delivery: plan.delivery } : {}), ...(pages ? { pages } : {}) });
    } catch (e: any) {
      this.p.app?.logger?.warn?.('NocoReach could not start a handed-over task', { projectId: project, taskId, message: e?.message });
    }
  }
  async claim(run: Run, opts: { runtimeRunId: string }): Promise<Run | null> {
    return this.lock(run.projectId, run.taskId, async tx => {
      const key = this.key('run', run.projectId, run.taskId, run.id), fresh: Run = await this.snapshot(key, tx);
      if (!fresh || fresh.status !== 'queued') return null;
      const task = await this.task(run.projectId, run.taskId, tx), w = projectWork(task);
      // Closing a cancelled task's PR belongs to a cancelled task, and a revert to a finished one.
      if (fresh.mode === 'close' ? !w.cancelledAt : fresh.mode === 'revert' ? w.revert?.state !== 'opening' : !canApplyRun(w, fresh)) {
        fresh.status = 'failed'; fresh.error = 'context_changed'; fresh.endedAt = now();
      } else { fresh.status = 'running'; fresh.startedAt = now(); fresh.runtimeRunId = opts.runtimeRunId; }
      await this.put(key, fresh, tx); w.latestRun = { id: fresh.id, status: fresh.status };
      w.history.push({ at: now(), actor: 'system', action: fresh.status === 'running' ? 'runStarted' : 'runFailed', runId: fresh.id });
      await this.save(task, w, tx);
      return fresh.status === 'running' ? fresh : null;
    });
  }
  /** Appends one event to a running demo run's transcript; null once the run stopped or was asked to stop. */
  async recordDemoEvent(run: Run, event: Omit<RunEvent, 'seq' | 'at'>): Promise<Run | null> {
    return this.lock(run.projectId, run.taskId, async tx => {
      const key = this.key('run', run.projectId, run.taskId, run.id), fresh: Run = await this.snapshot(key, tx);
      if (!fresh || fresh.status !== 'running' || fresh.cancelRequested) return null;
      const transcript = fresh.transcript || [];
      fresh.transcript = [...transcript, { ...event, seq: transcript.length + 1, at: now() }].slice(-500);
      await this.put(key, fresh, tx);
      return fresh;
    });
  }
  async finish(run: Run, result?: { content: string; usage?: any; pr?: any; report?: any; article?: any; raw?: any; cards?: { images: string[]; overflow?: number[] } }, error?: string, errorDetail?: string, restartedAt?: string, failure: { failureReason?: string; partial?: { content: string; report?: unknown } } = {}) {
    return this.lock(run.projectId, run.taskId, async tx => {
      const key = this.key('run', run.projectId, run.taskId, run.id), fresh: Run = await this.snapshot(key, tx);
      if (!fresh || fresh.status !== 'running') return;
      const task = await this.task(run.projectId, run.taskId, tx), w = projectWork(task);
      if (fresh.simulated) task.evidence = { ...task.evidence, simulated: true };
      const stale = !canApplyRun(w, fresh);
      // An article run writes its languages over the version the task has now (article-flow.ts onto, 2026-11-30). A
      // result that no longer fits it fails the run with the reason, so Try again writes it anew.
      if (result?.article && fresh.mode === 'article' && !stale) {
        try { result = { ...result, article: await this.articleFlow.onto(run.projectId, fresh, w, result.article, result.raw, tx) }; }
        catch (e: any) { if (![400, 409, 422].includes(e?.status)) throw e; error = 'invalid_agent_result'; errorDetail = String(e.message).slice(0, 2000); result = undefined; }
      }
      fresh.endedAt = now(); fresh.status = result ? 'succeeded' : 'failed';
      if (result) {
        const cards = result.cards ? await this.cardSet(run, w, result.cards, tx) : undefined;
        // Preserve a late result as a candidate even if a human edited or replanned meanwhile.
        const artifact: Artifact = { id: randomUUID(), stepId: run.stepId, planVersion: run.planVersion, version: 1 + Math.max(0, ...(await this.list('artifact', run.projectId, run.taskId, tx)).filter(a => sameAttempt(a, run) && a.stepId === run.stepId && a.planVersion === run.planVersion).map(a => a.version)), content: text(result.content), createdAt: now(), createdBy: 'agent', runId: run.id , ...(result.pr ? { pr: result.pr } : {}), ...(result.report ? { report: result.report } : {}), ...(result.article ? { article: result.article } : {}), ...(cards ? { cards } : {}), ...attemptField(run) };
        await this.put(this.key('artifact', run.projectId, run.taskId, artifact.id), artifact, tx);
        fresh.artifactId = artifact.id; fresh.usage = result.usage;
        if (!stale) {
          const replaced = w.results[run.flowStage ?? w.step];
          w.results[run.flowStage ?? w.step] = artifact; w.boardState=undefined;
          // Changes a person kept unsaved on the version it replaces stay, without the languages the run wrote.
          if (fresh.mode === 'article') { await this.articleEditing.carry(run.projectId, run.taskId, replaced?.id, artifact.id, runWrites(fresh), tx); this.articleFlow.settled(w); this.articleFlow.landed(w, fresh); }
        }
        else fresh.error = 'candidate_only_context_changed';
      } else {
        // A failed run waits for a person (Needs you) even if the card was moved by hand before.
        fresh.error = error || 'agent_failed'; fresh.errorDetail = errorDetail; if (restartedAt) fresh.restartedAt = restartedAt; if (!stale) w.boardState = undefined;
        if (failure.failureReason) fresh.failureReason = failure.failureReason;
        if (failure.partial) { fresh.partialAt = now(); await this.put(this.key('partial', run.projectId, run.taskId, run.id), { ...failure.partial, savedAt: fresh.partialAt }, tx); }
      }
      // A run someone stopped reads as stopped, not failed, wherever the task's latest run is shown (2026-11-11).
      await this.put(key, fresh, tx); w.latestRun = { id: fresh.id, status: fresh.status, ...(fresh.error === 'cancelled' ? { stopped: true } : {}) };
      w.history.push({ at: now(), actor: 'system', action: result ? 'runSucceeded' : 'runFailed', runId: fresh.id, artifactId: fresh.artifactId, note: fresh.error });
      // A finished run hands over to the next stage; if it cannot start, the task waits for a retry.
      if (result && !stale && run.flowStage !== undefined) {
        try { await this.enterFlowStage(run.projectId, run.taskId, task, w, run.flowStage + 1, tx, run.actor, now()); }
        catch (e: any) { w.history.push({ at: now(), actor: 'system', action: 'flowWaiting', note: String(e?.message || systemMessageText('taskExecution.nextStageNotStart')).slice(0, 200) }); }
      }
      await this.save(task, w, tx);
    });
  }
  /**
   * A set of cards' images, linked to the task in the finishing transaction (and kept on `w.images`, which lets the
   * task's readers open them), with what NocoReach knows besides the text: how many sections the source had, the
   * colors it counted on the images when they were uploaded, their ratio (one for the whole set: a Skill that cannot
   * draw the place's size may send the other, which the review names), and the cards the Agent found overflowing.
   */
  private async cardSet(run: Run, w: Work, cards: { images: string[]; overflow?: number[] }, tx: any): Promise<CardSet> {
    const reader = this.p.taskAttachments;
    if (!reader) return fail(systemMessageText('agentResult.xhsImagesUnknown'), 409);
    let images: MessageImage[];
    try {
      images = await reader.linkImages(tx.connection, `run:${run.id}`, run.projectId, run.taskId, cards.images);
    } catch (error) {
      if ((error as { reason?: string })?.reason === 'TASK_IMAGE_UNAVAILABLE') return fail(systemMessageText('agentResult.xhsImagesUnknown'), 409);
      throw error;
    }
    w.images = [...new Set([...(w.images || []), ...images.map((i) => i.id)])];
    const input = JSON.parse(run.input || '{}'), sections = Array.isArray(input.repurpose?.sections) ? input.repurpose.sections.length : 0;
    const files = (await this.snapshot(this.key('files', run.projectId, run.taskId, run.id), tx)) as Record<string, { colors?: string[]; height?: number }> | null;
    const colors = files && cards.images.every((id) => files[id]?.colors?.length) ? setColors(cards.images.map((id) => files[id].colors!)) : [];
    // Images uploaded before their height was kept are 3:4, the only size taken then.
    const heights = new Set(cards.images.map((id) => files?.[id]?.height || 1440));
    if (heights.size > 1) return fail(systemMessageText('agentResult.cardSizesMixed'), 409);
    // The style the run was given, which Edit directly draws the set in again.
    const style = input.repurpose?.style && typeof input.repurpose.style === 'object' ? input.repurpose.style : null;
    return { images: images.map(({ id, name, ref }) => ({ id, name, ref })), ratio: ratioOf([...heights][0]), ...(sections ? { sections } : {}), ...(colors.length ? { colors } : {}), ...(cards.overflow ? { overflow: [...new Set(cards.overflow)].sort((a, b) => a - b) } : {}), ...(style ? { style } : {}) };
  }
  /**
   * Edit directly on a set of cards (2026-11-17; every place since 2026-11-24): the text of its cards and what goes with
   * them change, never the number of cards or their layouts, and the whole set comes drawn again in the reviewer's
   * browser from the template it was drawn with, at the place's size. The images are linked and their colors read as an
   * Agent's are; the overflow is what the browser measured, and the cards whose text a person changed, in this version
   * or one before it, are kept as `edited`.
   */
  private async editedCards(project: string, taskId: string, w: Work, output: Artifact, content: string, cards: any, actor: string, tx: any): Promise<{ cards: CardSet; changed: number[] }> {
    const form = w.repurpose!.form;
    const was = parseRepurpose(form, output.content)?.pieces.filter(p => p.kind === 'card') || [], after = parseRepurpose(form, content), now = after?.pieces.filter(p => p.kind === 'card') || [];
    const ids: string[] = Array.isArray(cards?.images) ? cards.images.filter((x: unknown) => typeof x === 'string') : [];
    if (!after || !now.length || now.length !== was.length || now.some((p, i) => p.layout !== was[i].layout) || ids.length !== now.length || new Set(ids).size !== ids.length)
      return fail(systemMessageText('workshop.cardsEditInvalid'), 409);
    const reader = this.p.taskAttachments;
    if (!reader) return fail(systemMessageText('taskExecution.imageUnavailable'), 409);
    const images = await reader.cardImages(tx.connection, actor, project, taskId, ids);
    const height = isCarouselForm(form) ? CARD_SPECS[form].height : 1440;
    if (images.some(i => i.height !== height)) return fail(systemMessageText('workshop.cardsEditInvalid'), 409);
    w.images = [...new Set([...(w.images || []), ...images.map(i => i.id)])];
    const colors = images.every(i => i.colors?.length) ? setColors(images.map(i => i.colors!)) : [];
    const overflow = Array.isArray(cards?.overflow) ? [...new Set<number>(cards.overflow.filter((n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= now.length))].sort((a, b) => a - b) : undefined;
    const changed = now.flatMap((p, i) => (p.heading || '') !== (was[i].heading || '') || p.text !== was[i].text ? [i + 1] : []);
    const edited = [...new Set([...(output.cards?.edited || []), ...changed])].sort((a, b) => a - b);
    const set: CardSet = { images: images.map(({ id, name, ref }) => ({ id, name, ref })), ratio: ratioOf(height), ...(output.cards?.sections ? { sections: output.cards.sections } : {}), ...(colors.length ? { colors } : {}), ...(overflow ? { overflow } : {}), ...(output.cards?.style ? { style: output.cards.style } : {}), ...(edited.length ? { edited } : {}) };
    return { cards: set, changed };
  }
  async tick() {
    if (this.busy || this.stopped) return; this.busy = true;
    try {
      // Kept before the runs are synced, so a run this start interrupted is recognized (restarts.ts).
      if (!this.startRecorded) { this.startRecorded = true; await this.recordStart().catch(() => { this.startRecorded = false; }); }
      // Durable queue: only the runs with work left are read (active-runs.ts); restarting never resubmits a running request.
      for await (const r of this.activeRuns.due(() => this.stopped)) {
        if (r.simulated && r.status === 'queued') await this.runtime.simulate(r);
        // Local simulations have no external job to resume after a crash. Settle an interrupted claim.
        if (r.simulated && r.status === 'running' && Date.now() - Date.parse(r.startedAt || r.createdAt) > 5 * 60000)
          await this.finish(r, undefined, 'demo_simulation_interrupted');
        if (r.pluginRunId && !r.pluginSettled) await this.runtime.sync(r);
      }
      if (Date.now() - this.lastVerify > 5 * 60000) { this.lastVerify = Date.now(); await this.verifyReleases().catch(() => undefined); }
      if (Date.now() - this.lastArticles > 60000) { this.lastArticles = Date.now(); await this.articleFlow.tick().catch(() => undefined); }
      if (!this.legacyDone) { this.legacyDone = true; await this.archiveLegacy().catch(() => { this.legacyDone = false; }); }
      if (!this.notesDone) { this.notesDone = true; await this.articleFlow.repairNotes().catch(() => { this.notesDone = false; }); }
      if (Date.now() - this.lastEffects > HOUR) { this.lastEffects = Date.now(); await this.observeEffects().catch(() => undefined); }
    } finally { this.busy = false; }
  }
  stop() { this.stopped = true; this.unregisterRuntime?.(); }
  // This instance's start joins the earlier ones, so failures a restart caused stay recognizable after the next deploy.
  private async recordStart() {
    await this.lock('app', 'starts', async tx => {
      const stored = await this.snapshot(STARTS_KEY, tx) as { starts?: string[] } | null;
      await this.put(STARTS_KEY, { starts: withStart(stored?.starts || [], this.startedAt) }, tx);
    });
  }
  /** The start of NocoReach that interrupted the official run, if a restart lost it (restarts.ts). */
  async restartOf(official: { status: string; failureReason?: string | null; dispatchedAt?: string | null; finishedAt?: string | null; executions?: readonly { dispatchedAt?: string | null }[] }) {
    if (official.status !== 'failed') return undefined;
    const stored = await this.snapshot(STARTS_KEY) as { starts?: string[] } | null;
    return restartOf(official, withStart(stored?.starts || [], this.startedAt));
  }
  // A run the restart interrupted starts again once, as Try again does (retryStage): only on an Agent step that still
  // waits on that run, never for review or publishing, at most once per step for each restart, recorded as the
  // system's retry. Anything that would need a person's decision leaves the failure on the card instead.
  async retryAfterRestart(run: Run, restartedAt: string) {
    if (!['plan', 'build', 'article'].includes(run.mode || '')) return;
    try {
      // Authorization reads stay outside the task lock (SQLite has one connection); rechecked under it below.
      const owner = projectWork(await this.task(run.projectId, run.taskId)).humanOwnerId;
      if (!owner) return;
      await this.authorized(run.actor, run.projectId);
      if (owner !== run.actor) await this.authorized(owner, run.projectId);
      await this.lock(run.projectId, run.taskId, async tx => {
        const task = await this.task(run.projectId, run.taskId, tx), w = projectWork(task);
        const stage = w.flow?.stages[w.stageIndex ?? 0], runs = await this.list('run', run.projectId, run.taskId, tx) as Run[];
        if (w.cancelledAt || w.archivedAt || w.stage !== 'flow' || stage?.kind !== 'agent' || stage.key !== run.stepId || w.humanOwnerId !== owner) return;
        const failed = runs.find(r => r.id === run.id);
        if (w.latestRun?.id !== run.id || failed?.restartedAt !== restartedAt || failed.cancelRequested) return;
        if (runs.some(active) || runs.some(r => sameAttempt(r, w) && r.stepId === run.stepId && r.autoRetry?.restartedAt === restartedAt)) return;
        const at = now();
        await this.queueAgentRun(run.projectId, run.taskId, task, w, tx, run.actor, at, { autoRetry: { of: run.id, restartedAt } });
        w.history.push({ at, actor: 'system', action: 'retryStage', stage: w.stage, step: w.step, stageKey: stage.key, runId: w.latestRun?.id, note: 'serverRestart' });
        await this.save(task, w, tx);
      });
    } catch (e: any) {
      // The interrupted run stays failed and the card offers Try again.
      this.p.app?.logger?.warn?.('NocoReach could not retry a task step after restarting', { projectId: run.projectId, taskId: run.taskId, runId: run.id, message: e?.message });
    }
  }
  private async ownRun(project: string, runtimeRunId: string, v: any, tx?: any): Promise<Run> {
    if (!ID.test(String(v?.taskId)) || typeof v?.runId !== 'string') return fail(systemMessageText('taskExecution.runNotFound'), 404);
    const r: Run = await this.snapshot(this.key('run', project, String(v.taskId), v.runId), tx);
    if (!r || !r.pluginRunId || r.runtimeRunId !== runtimeRunId) return fail(systemMessageText('taskExecution.runNotFound'), 404);
    return r;
  }
  async validateAgentResult(r: Run, v: AgentResult) {
    // `task result` checks an article against its target before saving, so the Agent can correct it.
    if (v.ok && r.mode === 'article') { await this.articleFlow.proposal(r.projectId, JSON.parse(r.input), v.article); return; }
    // A set of cards: every image is one this run uploaded and still has.
    if (v.ok && v.cards) {
      const reader = this.p.taskAttachments;
      if (!reader || !(await reader.runImages(r, v.cards.images))) return fail(systemMessageText('agentResult.xhsImagesUnknown'), 422);
      return;
    }
    if (!v.ok || r.mode !== 'build') return;
    const repo = inputRepo(r), p = v.pr || {};
    if (!repo) return fail(systemMessageText('taskExecution.repositorySettingsRemoved'), 409);
    if (typeof p.url !== 'string' || p.url !== `https://github.com/${repo.repo}/pull/${p.number}` || !Number.isSafeInteger(p.number) || p.number < 1 || p.branch !== r.branch || typeof p.headSha !== 'string' || !/^[0-9a-f]{7,40}$/.test(p.headSha)) return fail(systemMessageText('taskExecution.prsOpenedRegisteredRepositoryTask'), 400);
    return repo;
  }
  // The result: a plan (plan step) or the PR the program opened on the task's branch (build step).
  async acceptAgentResult(project: string, runtimeRunId: string, v: any) {
    const r = await this.ownRun(project, runtimeRunId, v);
    if (r.status !== 'running') return { accepted: false, status: r.status };
    if (v.ok && r.mode === 'merge' && !/^[0-9a-f]{7,40}$/.test(v.merged?.sha || '')) return fail('合并结果缺少有效提交', 422);
    if (r.mode === 'merge') return this.finishMerge(r, v);
    if (r.mode === 'close') return this.finishClose(r, v);
    if (r.mode === 'revert') return this.finishRevert(r, v);
    // A failure keeps the official reason and whatever content the Agent already got (its final answer with ok=false, or
    // a result it submitted before the run failed): the task page offers it, and the step's next run continues from it.
    if (!v.ok) { await this.finish(r, undefined, typeof v.error === 'string' && /^[a-z_]{1,40}$/.test(v.error) ? v.error : 'agent_failed', optional(v.message || v.error, 2000), optional(v.restartedAt, 40), { failureReason: optional(v.failureReason, 40), partial: typeof v.content === 'string' && v.content.trim() ? { content: text(v.content, 30000), ...(v.report ? { report: v.report } : {}) } : undefined }); return { accepted: true }; }
    let pr: any;
    if (r.mode === 'build') {
      const repo = await this.validateAgentResult(r, v), p = v.pr || {};
      const files = (Array.isArray(p.files) ? p.files : []).slice(0, 300).map((f: any) => ({ path: String(f?.path || '').slice(0, 300), additions: Number.isSafeInteger(f?.additions) ? f.additions : 0, deletions: Number.isSafeInteger(f?.deletions) ? f.deletions : 0 })).filter((f: any) => f.path);
      pr = { url: p.url, number: p.number, branch: p.branch, ...(typeof p.headSha === 'string' && /^[0-9a-f]{7,40}$/.test(p.headSha) ? { headSha: p.headSha } : {}), files, ...(p.checks && typeof p.checks.ok === 'boolean' ? { checks: { ok: p.checks.ok, summary: String(p.checks.summary || '').slice(0, 2000) } } : {}), outOfScope: files.map((f: any) => f.path).filter((f: string) => !allowedPath(repo, f)) };
      const release = optional(p.release, 2000), verifyText = optional(p.verifyText, 200), pages = (Array.isArray(p.pages) ? p.pages : []).map((x: unknown) => optional(x, 500)).filter(Boolean).slice(0, 10), changes = cleanChanges(p.changes), visibleChanges = cleanVisibleChanges(p.visibleChanges);
      Object.assign(pr, release ? { release } : {}, verifyText ? { verifyText } : {}, pages.length ? { pages } : {}, changes.length ? { changes } : {}, visibleChanges.length ? { visibleChanges } : {});
      const owned = this.articleFlow.owned(r.projectId, files.map((f: any) => f.path));
      if (owned.length) pr.protected = owned;
    }
    // An article step's draft is checked against its target and base here; a mismatch is an invalid result.
    const article = r.mode === 'article' ? await this.articleFlow.proposal(r.projectId, JSON.parse(r.input), v.article) : undefined;
    if (v.cards) await this.validateAgentResult(r, v);
    await this.finish(r, { content: text(v.content, 30000), ...(pr ? { pr } : {}), ...(v.report ? { report: v.report } : {}), ...(article ? { article, raw: v.article } : {}), ...(v.cards ? { cards: v.cards } : {}) });
    return { accepted: true };
  }
  // The merge result: merged at the reviewed commit (then the live check starts) or why it could not be merged.
  private async finishMerge(r: Run, v: any) {
    return this.lock(r.projectId, r.taskId, async tx => {
      const key = this.key('run', r.projectId, r.taskId, r.id), fresh: Run = await this.snapshot(key, tx);
      if (!fresh || fresh.status !== 'running') return { accepted: false, status: fresh?.status };
      const task = await this.task(r.projectId, r.taskId, tx), w = projectWork(task), at = now(), rel = w.release;
      const current = canApplyRun(w, fresh) && rel?.state === 'merging';
      fresh.endedAt = at; fresh.status = v.ok ? 'succeeded' : 'failed';
      if (!v.ok) {
        fresh.error = typeof v.error === 'string' && /^[a-z_]{1,40}$/.test(v.error) ? v.error : 'merge_failed';
        // Publishing is never retried by itself; the card only says the restart interrupted it.
        if (optional(v.restartedAt, 40)) fresh.restartedAt = optional(v.restartedAt, 40);
        if (current) w.release = { ...rel!, state: 'merge_failed', error: optional(v.message, 300) || systemMessageText('taskDetail.mergeNotComplete') };
      } else if (current) {
        const sha = typeof v.merged?.sha === 'string' && /^[0-9a-f]{7,40}$/.test(v.merged.sha) ? v.merged.sha : undefined, can = Boolean(rel!.verifyText && rel!.pages.length);
        w.release = { ...rel!, state: can ? 'verifying' : 'not_seen', ...(can ? {} : { reason: 'cannot_verify' }), mergedAt: at, ...(sha ? { mergeSha: sha } : {}), checks: 0, nextCheckAt: at, deadline: new Date(Date.now() + 24 * HOUR).toISOString() };
      } else fresh.error = 'candidate_only_context_changed';
      await this.put(key, fresh, tx); w.latestRun = { id: fresh.id, status: fresh.status };
      w.history.push({ at, actor: 'system', action: v.ok ? 'merged' : 'runFailed', runId: fresh.id, note: v.ok ? `PR #${rel?.pr?.number}` : fresh.error });
      await this.save(task, w, tx);
      return { accepted: true };
    });
  }
  async createContentWork(project:string,v:any,actor:string,actorName=actor) {
    if(!/^[a-f0-9]{64}$/.test(v.contentId||'')||!/^[a-zA-Z0-9-]{20,80}$/.test(v.requestId||'')) return fail(systemMessageText('taskExecution.invalidContentRequestNumber'));
    return this.lock(project,'content-create',async tx=>{
      await this.member(actor, tx);
      const key=this.key('content-create',project,'index',v.requestId),previous=await this.snapshot(key,tx);
      if(previous){if(previous.contentId!==v.contentId||previous.actor!==actor)return fail(systemMessageText('taskExecution.requestIdAlreadyUsed'),409);return this.task(project,String(previous.taskId),tx);}
      const content=await this.snapshot(this.key('content',project,'index',v.contentId),tx);if(!content)return fail(systemMessageText('taskExecution.contentNotFound'),404);
      const row=await this.repo('nrTasks').create({values:{projectId:project,taskKey:'content:'+randomUUID(),title:'优化 '+content.title,brief:systemMessageText('taskExecution.checkImprovePage')+content.url+systemMessageText('taskExecution.confirmExactScopeChangesBefore'),status:systemMessageText('common.pending'),evidence:{content:{id:content.id,url:content.url,repository:content.repository,paths:content.paths},createdBy:{id:String(actor),name:String(actorName||actor)},work:{...projectWork({}),contentId:content.id,humanOwnerId:actor,humanOwnerName:actorName}}},transaction:tx});
      await this.put(key,{taskId:row.id,contentId:v.contentId,actor},tx);return row.toJSON();
    });
  }
  async contentList(project: string) { return this.list('content',project,'index'); }
  // The page a run works on: the first related page (all of them are the run's `pages`, flow.ts), or an older
  // content-index entry.
  private async contentOf(project: string, w: Work, tx: any) { const page = linkedPagesOf(w)[0]; return page ? { url: page.url, title: page.title } : w.contentId ? await this.snapshot(this.key('content', project, 'index', w.contentId), tx) : null; }
  // People who can own or join a task: the application's users (single project trial; roles decide access).
  async members() {
    if (this.p.members?.joined) return (await this.p.members.joined()).map((u: any) => ({ id: u.id, name: u.name }));
    const rows = await this.repo('users').find({ fields: ['id', 'nickname', 'username', 'email'], sort: ['id'], limit: 200 });
    return rows.map((r: any) => { const u = r.toJSON ? r.toJSON() : r; return { id: String(u.id), name: u.nickname || u.username || u.email || systemMessageText('messages.user', { 0: u.id }) }; });
  }
  private async member(id: unknown, tx: any) {
    if (typeof id !== 'string' && typeof id !== 'number') return fail(systemMessageText('taskExecution.pickMember'));
    const r = await this.repo('users').findOne({ filterByTk: id, transaction: tx });
    if (!r) return fail(systemMessageText('taskExecution.memberNotFound'), 404);
    const u = r.toJSON ? r.toJSON() : r, name = u.nickname || u.username || u.email || systemMessageText('messages.user', { 0: u.id });
    if (!await policy.roleOf(this.p.db, u.id)) return fail(systemMessageText('messages.notJoinedNocoreachYetAsk', { 0: name }), 409);
    return { id: String(u.id), name };
  }
  // The project's tasks, newest first, for everyone with a role (the tables themselves are for NocoBase admins).
  /** The daily analysis's time zone, which snoozed tasks come back in (snooze.ts); read outside the task lock. */
  async snoozeZone(): Promise<string | undefined> {
    const zone = (await this.p.analysis?.workflow?.().catch(() => null))?.get?.('config')?.timezone;
    return typeof zone === 'string' && zone ? zone : undefined;
  }
  // Every minute, and so after any restart: the snoozed tasks whose day has come go back to where they were, and each
  // owner gets one message in the app and by email (snooze.ts).
  async wakeSnoozed(now = new Date()) {
    let woke = 0;
    for (const project of (await this.p.projectIds()).map(String)) {
      const due = (await this.tasks(project)).filter((t: any) => { const s = t.evidence?.work?.snooze; return s?.until && Date.parse(s.until) <= now.getTime(); });
      for (const row of due) {
        const taskId = String(row.id);
        await this.lock(project, taskId, async tx => {
          const task = await this.task(project, taskId, tx), w = projectWork(task), snooze = w.snooze;
          if (!snooze || Date.parse(snooze.until) > now.getTime()) return;
          w.snooze = null;
          const finished = w.stage === 'done' || w.cancelledAt || w.archivedAt;
          if (!finished) w.history.push({ at: now.toISOString(), actor: 'system', action: 'snoozeDue', note: snooze.day });
          await this.save(task, w, tx);
          if (finished || !w.humanOwnerId || !this.p.notifications?.snoozeDue) return;
          const send = () => { void this.p.notifications.snoozeDue({ ...task, evidence: { ...task.evidence, work: w } }, w, snooze).catch(() => undefined); };
          if (typeof tx?.afterCommit === 'function') tx.afterCommit(send); else send();
          woke++;
        });
      }
    }
    return woke;
  }
  // Newest first: the ids in this order, then the rows by key (task-scan.ts).
  async tasks(project: string): Promise<any[]> {
    return tasksInOrder(this.repo('nrTasks'), project, { sort: ['-createdAt', '-id'] });
  }
  // Pages of Website content matching a search, for linking a task to the page it changes: the page a link names first
  // (shared/page-search.ts), then the ones whose title or address holds the text. A link on the site's own hosts that
  // names no page Website content read comes last, marked `link`, for Use this link (2026-11-04).
  async pages(project: string, q: unknown) {
    const s: SiteState = await this.snapshot(`site-content:${project}`), all = Array.isArray(s?.pages) ? s.pages : [];
    const hosts = await this.siteHosts(project, s), found = findPages(all, q, hosts, pageIdentity(s));
    const list = found.pages.slice(0, 20).map(p => ({ url: String(p.url), title: String(p.title || ''), type: String(p.type || '') }));
    const link = found.named ? '' : ownLink(q, hosts);
    return link ? [...list.slice(0, 19), { url: link, title: '', type: '', link: true }] : list;
  }
  // The site's own hosts: the sites Website content reads, then the project's domains.
  private async siteHosts(project: string, s: SiteState): Promise<string[]> {
    const context = (await Promise.resolve(this.p.project(project)).catch(() => null)) as { domains?: unknown } | null;
    return [...(Array.isArray(s?.sites) ? s.sites.map(x => x?.origin) : []), ...(Array.isArray(context?.domains) ? (context.domains as unknown[]) : [])].filter((h): h is string => typeof h === 'string' && Boolean(h));
  }
  // A page a task can link as a related page: a page of Website content by any of its addresses (stored as Website
  // content lists it), or a link on the site's own hosts it has not read (Use this link); otherwise none.
  private async linkablePage(project: string, url: string, s: SiteState): Promise<LinkedPage | null> {
    const all = Array.isArray(s?.pages) ? s.pages : [], identity = pageIdentity(s), key = pageKey(url, identity);
    const page = all.find(p => p.url === url) || (key ? all.find(p => pageKey(p.url, identity) === key) : undefined);
    if (page) return { url: String(page.url), title: String(page.title || '').slice(0, 300) };
    const link = ownLink(url, await this.siteHosts(project, s));
    return link ? { url: link, title: '' } : null;
  }
  // The pages a hand-off links to the task it creates (2026-12-02, Hand off to agent from a page of Website content),
  // each once and at most MAX_TASK_PAGES, read before the task is created: one that cannot be linked refuses the
  // hand-off, so the task is never created with fewer pages than were picked.
  async linkablePages(project: string, urls: unknown): Promise<LinkedPage[]> {
    if (!Array.isArray(urls) || urls.length > MAX_TASK_PAGES || urls.some(u => typeof u !== 'string')) return fail(systemMessageText('strategy.checkInputLength'));
    const s: SiteState = await this.snapshot(`site-content:${project}`), identity = pageIdentity(s), out: LinkedPage[] = [], keys = new Set<string>();
    for (const u of urls as string[]) {
      const page = await this.linkablePage(project, text(u, 2000), s);
      if (!page) return fail(systemMessageText('taskExecution.handOffPageNotLinkable'), 404);
      const key = pageKey(page.url, identity) || page.url;
      if (!keys.has(key)) { keys.add(key); out.push(page); }
    }
    return out;
  }
  // Where each of a task's pages is changed (2026-10-29), for its start card: the article a publishing target holds it
  // in, or none, a page of the site itself; with its title in Website content. Read-only. Without `match` only the
  // titles are read, for the start's record once the task has started (2026-11-02): of the pages it was started with,
  // and the targets are not asked.
  async pagePlaces(project: string, taskId: string, match = true) {
    const s = await this.snapshot(`site-content:${project}`), identity = pageIdentity(s);
    const task = await this.task(project, taskId), work = projectWork(task), urls = match ? pageUrlsOf({ task, work, pageIdentity: identity }) : startedPageUrls({ task, work, pageIdentity: identity });
    if (!urls.length) return { article: null, unchecked: false, pages: [] };
    const titles = new Map<string, string>((Array.isArray(s?.pages) ? s.pages : []).map((p: any) => [pageKey(p.url, identity), String(p.title || '').slice(0, 300)]));
    const found = match ? await this.placesLookup(project, urls) : { article: null, unchecked: false, pages: urls.map(url => ({ url })) };
    return { ...found, pages: found.pages.map(p => ({ ...p, ...(titles.get(pageKey(p.url, identity)) ? { title: titles.get(pageKey(p.url, identity)) } : {}) })) };
  }
  // The start card's lookup, asked of the publishing targets on every open of a task not started yet: a complete answer
  // for the same pages and targets is reused for PLACES_MS, so opening the task again does not wait for the CMS. A start
  // reads the targets itself (`lookupPages`), never this.
  private placesCache = new Map<string, { at: number; value: { article: any; unchecked: boolean; pages: { url: string; article?: any; unchecked?: boolean }[] } }>();
  private async placesLookup(project: string, urls: string[]) {
    // Targets that cannot be read are the lookup's to report (each page unchecked), so they are only not cached.
    let key: string | undefined;
    try { key = digest([project, urls, this.p.articleTargets?.targets?.(project) ?? null]); } catch { key = undefined; }
    const hit = key ? this.placesCache.get(key) : undefined;
    if (hit && Date.now() - hit.at < PLACES_MS) return hit.value;
    const value = await this.lookupPages(project, urls);
    if (key && !value.unchecked) { if (this.placesCache.size >= 200) this.placesCache.clear(); this.placesCache.set(key, { at: Date.now(), value }); }
    return value;
  }
  // The article lookup of every page; a lookup that fails leaves each page unchecked.
  private async lookupPages(project: string, urls: string[]): Promise<{ article: any; unchecked: boolean; pages: { url: string; article?: any; unchecked?: boolean }[] }> {
    try { return await this.p.articleTargets.match(project, urls); } catch { return { article: null, unchecked: true, pages: urls.map(url => ({ url, unchecked: true })) }; }
  }
  async contentSave(project: string, v: any, actor: string) {
    const context=await this.p.project(project);
    const entry=contentInput(v,context.domains || []);
    return this.lock(project,'content-index',async tx=>{
      const key=this.key('content',project,'index',entry.id),old=await this.snapshot(key,tx);
      if(v.revision!==(old?.revision || 0)) return fail(systemMessageText('taskExecution.contentMappingUpdatedReloadBefore'),409);
      const saved={...entry,revision:(old?.revision||0)+1,updatedAt:now(),updatedBy:actor};
      await this.put(key,saved,tx);return saved;
    });
  }
  register() {
    this.unregisterRuntime = this.runtime.register();
    const wrap = (fn: (project: string, v: any, ctx: any) => Promise<any>) => async (ctx: any, next: any) => {
      await policy.requireAccess(ctx);
      try {
        const v = ctx.action.params.values || {}, project = String(v.projectId || '');
        if (!ID.test(project)) return fail(systemMessageText('policy.invalidProjectId'));
        await this.p.project(project); ctx.body = await fn(project, v, ctx); await next();
      } catch (e: any) { ctx.throw(e.status || 502, e.status ? e.message : systemMessageText('taskExecution.taskRequestNotCompleteEdits')); }
    };
    const update = (project: string, v: TaskCommand, c: any) => this.update(project, v, String(c.auth.user.id), c.auth.user.nickname || c.auth.user.username || String(c.auth.user.id));
    this.p.app.resourceManager.define({ name:'nrContentIndex', actions:{createWork:wrap((p,v,c)=>this.createContentWork(p,v,String(c.auth.user.id),c.auth.user.nickname||c.auth.user.username||String(c.auth.user.id))),list:wrap(p=>this.contentList(p)),save:wrap((p,v,c)=>this.contentSave(p,v,String(c.auth.user.id)))} });
    this.p.app.acl.allow('nrContentIndex',['list','save','createWork'],'loggedIn');
    this.p.app.resourceManager.define({ name: 'nrPlaybooks', actions: { list: wrap(p => this.playbooks.list(p)), save: wrap((p, v) => this.playbooks.save(p, v)), copy: wrap((p, v) => this.playbooks.copy(p, v)), remove: wrap((p, v) => this.playbooks.remove(p, v)), restore: wrap((p, v) => this.playbooks.restore(p, v)), draft: wrap(async (p, v) => draftPlaybook(v, await this.playbooks.list(p), await this.p.project(p), (system: string, user: string) => this.provider.complete(system, user))) } });
    this.p.app.acl.allow('nrPlaybooks', ['list', 'save', 'copy', 'remove', 'restore', 'draft'], 'loggedIn');
    this.p.app.resourceManager.define({ name: 'nrAgent', actions: { status: wrap(async (p, v, c) => this.agents.status(p, undefined, String(c.auth.user.id), { seesMachines: await policy.roleOf(this.p.db, c.auth.user.id) === 'admin' })), saveDefault: wrap((p, v, c) => this.agents.saveDefault(p, v, String(c.auth.user.id))), repos: wrap(p => this.repoView(p)), saveRepo: wrap(async (p, v) => (await this.agents.saveRepo(p, v), this.repoView(p))), removeRepo: wrap(async (p, v) => (await this.agents.removeRepo(p, v), this.repoView(p))), checkRepo: wrap(async (p, v, c) => (await this.agents.checkRepo(p, v, String(c.auth.user.id)), this.repoView(p))) } });
    this.p.app.acl.allow('nrAgent', ['status', 'saveDefault', 'repos', 'saveRepo', 'removeRepo', 'checkRepo'], 'loggedIn');
    this.p.app.resourceManager.define({ name: 'nrTaskWork', actions: { results: wrap((p,v)=>listResults(this,p,v)), result: wrap((p,v)=>readResult(this,p,v)), board: wrap((p,v)=>resultBoard(this,p,v)), get: wrap(async (p, v, c) => this.get(p, String(v.taskId), v.runId, { userId: String(c.auth.user.id), seesMachines: await policy.roleOf(this.p.db, c.auth.user.id) === 'admin' })), advance: wrap(update), numbers: wrap((p, v) => this.numbers(p, String(v.taskId))), members: wrap(() => this.members()), list: wrap(async (p, v) => { const rows = await this.tasks(p); return wantsPageView(v) ? rows.map(taskListRow) : rows; }), pages: wrap((p, v) => this.pages(p, v.q)), pagePlaces: wrap((p, v) => this.pagePlaces(p, String(v.taskId), v.match !== false)), articleEdit: wrap((p, v, c) => this.articleEditing.handle(p, v, String(c.auth.user.id), c.auth.user.nickname || c.auth.user.username || String(c.auth.user.id))) } });
    this.p.app.acl.allow('nrTaskWork', ['results', 'result', 'board', 'get', 'numbers', 'advance', 'members', 'list', 'pages', 'pagePlaces', 'articleEdit'], 'loggedIn');
  }
}
