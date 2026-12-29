// NocoReach's services, as ported from the classic plugin (server/nocoreach, docs/PORT-PLAN.md): this provider builds
// the legacy layer they run on, lets them register their actions and timers the classic way, and starts those timers on
// the application's jobs service. The NocoReach route (server/routes/nocoreach.ts) serves the registered actions.
//
// Agents owns the model gateway and Runner execution; the online service executes application-owned runs.
// The remaining adapters provide notifications and the workflow that
// ran the daily analysis from the Scheduler plugin — a schedule defined in code whose firings run the service's own
// instruction on a job executor, so administrators can inspect each run through the official Scheduler API/CLI.
import { agentsToken, agentsAccessToken } from '@nocobase/app-plugin-agents/server/tokens';
import { notificationServiceToken, type NotificationConfig } from '@nocobase/app-plugin-notification/server';
import type {
  JsonObject,
  ScheduleExecutionCompletion,
  ScheduleTargetHandle,
} from '@nocobase/app-plugin-scheduler/server';
import { schedulerServiceToken } from '@nocobase/app-plugin-scheduler/server/tokens';
import type { Application } from '@nocobase/app-server/application';
import { driveManagerToken } from '@nocobase/app-server/drive';
import type { AppIdentityConfig } from '@nocobase/app-server/config';
import { idGeneratorToken } from '@nocobase/app-server/id-generator';
import { jobExecutorServiceToken } from '@nocobase/app-server/jobs';
import { loggingToken } from '@nocobase/app-server/logging';
import { secretsServiceToken } from '@nocobase/app-server/secrets';
import { databaseManagerToken } from '@nocobase/db';
import {
  Job,
  JobInterruptedError,
  type JobClass,
  type JobExecutionContext,
  type JobExecutor,
  type ScheduleExecutor,
} from '@nocobase/jobs';
import {
  createServiceToken,
  ServiceProvider,
  type ServiceToken,
} from '@nocobase/service-provider';

import { ScheduleManagement, ANALYSIS_SCHEDULE } from '../nocoreach/schedule-management.js';
import { DEFAULT_CRON, NODE_TYPE, WORKFLOW_TITLE } from '../nocoreach/daily-analysis.js';
import { registerClassicImport } from '../nocoreach/classic-import.js';
import { LegacyApp, legacyLogger, SHUTDOWN_GRACE_MS, type LegacyLogger } from '../nocoreach/legacy/app.js';
import { LegacyCache } from '../nocoreach/legacy/context.js';
import { ConnectionStatusCache } from '../nocoreach/connection-status-cache.js';
import { LegacyDatabase } from '../nocoreach/legacy/database.js';
import { LegacyNotifications } from '../nocoreach/legacy/notifications.js';
import { InboxNotices } from '../nocoreach/inbox-notices.js';
import { inAppNotificationStoreToken } from '@nocobase/app-plugin-notification-in-app/server';
import {
  JOB_STATUS,
  LegacyWorkflows,
  ScheduledRuns,
  STALE_RUN_MS,
  type ScheduledRun,
} from '../nocoreach/legacy/schedule.js';
import { LegacyUsers } from '../nocoreach/legacy/users.js';
import { LegacyVariables } from '../nocoreach/legacy/variables.js';
import { Connections } from '../nocoreach/plugin.js';
import { mockEngineToken } from '../../app-plugins/nocoreach-mock/server/index.js';
import { roleOf, setCallbackPath } from '../nocoreach/policy.js';
import { administratorAction, applicationAction, taskCommandActions } from '../access/catalog.js';
import { ReachAccess } from '../access/service.js';
import { authorizationToken } from '@nocobase/app-plugin-authorization/server';
import { ApiKeyService, decodeKeyScope, apiKeyScopesToken, scopedApiKeysToken } from '@nocobase/app-plugin-api-keys/server';
import { authenticationToken, userAdministrationServiceToken } from '@nocobase/app-plugin-authentication/server';
import { BUSINESS_TYPE } from '../access/service.js';
import { ReachKeys } from '../access/keys.js';
import { pluginBoundary } from '../access/plugin-boundary.js';
import { setPublicDns } from '../nocoreach/public-sources.js';
import type { NocoReachConfig } from '../config/nocoreach.js';
import { userManagementServiceToken } from '@nocobase/app-plugin-users/server';
import { ReachManagement } from '../access/management.js';
import { ReachInvitations } from '../access/invitations.js';
import { registerDemoAdapters } from '../nocoreach/demo-data/adapters.js';
import { demoDataToken, demoConfigurationToken } from '@nocobase/app-plugin-demo-mode/server/tokens';
import { createNocoReachDemo, DemoProjects, demoProjectsOf } from '../nocoreach/demo-data/index.js';
import type { DemoHost } from '../nocoreach/demo-data/host.js';
import { registerNocoReachSampleData } from '../nocoreach/demo-data/sample-data.js';

export interface NocoReachRuntime {
  keys?: ReachKeys;
  management?: ReachManagement;
  invitations?: ReachInvitations;
  readonly legacy: LegacyApp;
  readonly plugin: Connections;
  readonly users: LegacyUsers;
  readonly variables: LegacyVariables;
  /** What NocoReach knows about the in-app messages it sent, for the Inbox. */
  readonly inboxNotices: InboxNotices;
  readonly cache: LegacyCache;
  readonly connectionStatus: ConnectionStatusCache;
  readonly logger: LegacyLogger;
  /** The classic workflow plugin: the daily analysis registers its instruction here and its schedule is read here. */
  readonly workflows: LegacyWorkflows;
  /** Each firing of the daily analysis schedule, as it ran. */
  readonly analysisRuns: ScheduledRuns;
  readonly schedules: ScheduleManagement;
  /** Resolves once the services have registered their actions; requests wait for it. */
  readonly ready: Promise<void>;
}

export const nocoReachToken: ServiceToken<NocoReachRuntime> =
  createServiceToken<NocoReachRuntime>('nocoreach/runtime');

/** The daily analysis on the Scheduler: the schedule's stable key, its target type and the job that does the work. */
const ANALYSIS_TARGET = 'app.nocoreach.daily-analysis';
const ANALYSIS_JOB = 'nocoreach.daily-analysis';

interface AnalysisPayload {
  readonly jobId?: string;
  readonly occurrenceId: string;
}

const analysisReference = (occurrenceId: string) => ({ type: ANALYSIS_TARGET, id: occurrenceId });

// Bound the input before iterating: each Unicode code point uses at most two UTF-16 code units.
function limitCharacters(text: string, max: number): string {
  if (text.length <= max) return text;
  return Array.from(text.slice(0, max * 2)).slice(0, max).join('');
}

/** Scheduler stores reason in varchar(255); the run snapshot keeps its longer diagnostic. */
export function schedulerCompletion(completion: ScheduleExecutionCompletion): ScheduleExecutionCompletion {
  return completion.reason ? { ...completion, reason: limitCharacters(completion.reason, 255) } : completion;
}

/** What the instruction returned — `{ <projectId>: run entry }` — as the occurrence's outcome: short, no model output. */
export function analysisCompletion(status: number, result: unknown): ScheduleExecutionCompletion {
  const entries = Object.entries((result ?? {}) as Record<string, Record<string, unknown>>);
  if (typeof (result as { error?: unknown })?.error === 'string')
    return { status: 'failed', reason: String((result as { error: string }).error) };
  const projects: Record<string, JsonObject> = {};
  for (const [id, r] of entries)
    projects[id] = {
      ok: Boolean(r?.ok),
      ...(typeof r?.items === 'number' ? { items: r.items } : {}),
      ...(typeof r?.skipped === 'string' ? { skipped: r.skipped } : {}),
      ...(typeof r?.error === 'string' ? { error: limitCharacters(r.error, 300) } : {}),
    };
  const failed = entries.filter(([, r]) => !r?.ok);
  return status === JOB_STATUS.RESOLVED && !failed.length
    ? { status: 'succeeded', result: { projects } }
    : {
        status: 'failed',
        reason: limitCharacters(failed.map(([id, r]) => `项目 ${id}：${typeof r?.error === 'string' ? r.error : '分析失败'}`).join('；'), 500),
        result: { projects },
      };
}

type ScheduleTargetObservation =
  | { state: 'completed'; completion: ScheduleExecutionCompletion }
  | { state: 'unknown'; reason: string }
  | { state: 'pending' | 'running' };

export function analysisObservation(run: ScheduledRun | null): ScheduleTargetObservation {
  if (!run) return { state: 'unknown', reason: 'no-run-record' };
  if (run.status === 'succeeded' || run.status === 'failed' || run.status === 'cancelled')
    return {
      state: 'completed',
      completion: schedulerCompletion({ status: run.status, ...(run.reason ? { reason: run.reason } : {}), ...(run.result ? { result: run.result } : {}) }),
    };
  // Accepted or running, and silent since: the process that ran it was stopped, and it will not report.
  if (Date.now() - Date.parse(run.updatedAt) > STALE_RUN_MS)
    return { state: 'completed', completion: { status: 'failed', reason: '运行被中断（服务重启）' } };
  return { state: run.status };
}

export default class NocoReachProvider extends ServiceProvider<Application> {
  public readonly name: string = 'nocoreach/provider';
  private executor: ScheduleExecutor | undefined;
  private analysisJob: JobClass<AnalysisPayload> | undefined;
  private analysisExecutor: Promise<JobExecutor> | undefined;
  private markReady: () => void = () => {};

  public override register(): void {
    // Taken before any provider boots (the Agents sweep among them): task runs a restart interrupted are told apart from
    // a computer that went away by it (server/nocoreach/execution/restarts.ts). Studio restarts the application inside
    // its host process, so the process start would not do.
    const startedAt = new Date().toISOString();
    this.app.container.singleton(agentsAccessToken, () => ({
      scopeOf: async (identity) => {
        const runtime = this.app.container.resolve(nocoReachToken);
        if (identity.principal.type !== 'user') return 'none';
        const role: unknown = await roleOf(runtime.legacy.db, identity.principal.id);
        // Membership grants only edits to one's own records. Global management remains an explicit settings grant.
        return role ? { users: [identity.principal.id] } : 'none';
      },
    }));
    this.app.container.singleton(nocoReachToken, () => {
      const database = this.app.container.resolve(databaseManagerToken);
      const logger = legacyLogger(this.app.container.resolve(loggingToken).getLogger('nocoreach'));
      const db = new LegacyDatabase(database, this.app.container.resolve(idGeneratorToken));
      const users = new LegacyUsers(db);
      db.define('users', users);
      const variables = new LegacyVariables(db, this.app.container.resolve(secretsServiceToken));
      const legacy = new LegacyApp(db, logger, variables);
      db.refuseWritesWhen(() => legacy.abandoned());
      // The daily analysis workflow: its instruction is captured here and run when the Scheduler fires (boot()).
      const workflows = new LegacyWorkflows(database, { [WORKFLOW_TITLE]: ANALYSIS_SCHEDULE });
      if (this.app.container.has(schedulerServiceToken)) {
        legacy.provide('workflow', workflows.plugin);
        db.define('workflows', workflows.repository());
      }
      const identity = this.app.config.get<AppIdentityConfig>('app');
      const basePath = identity?.publicBasePath ?? '/main';
      // Task and analysis notifications: `pm.get('notification-manager')` and its channels, answered by the
      // Notification plugin; in-app messages go to the configured in-app channel, the header's inbox.
      // What NocoReach knows about the in-app messages it sent (inbox-notices.ts): read by the Inbox, closed by tasks.
      const inboxNotices = new InboxNotices(
        () => database,
        () => (this.app.container.has(inAppNotificationStoreToken) ? this.app.container.resolve(inAppNotificationStoreToken) : undefined),
      );
      if (this.app.container.has(notificationServiceToken)) {
        const notifications = new LegacyNotifications(
          () => this.app.container.resolve(notificationServiceToken),
          () => this.app.config.get<NotificationConfig>('notification')?.channels ?? {},
          users,
          { basePath, origin: identity?.publicOrigin },
          inboxNotices,
        );
        legacy.provide('notification-manager', notifications.plugin);
        db.define('notificationChannels', notifications.repository());
      }
      setCallbackPath(`${basePath}/api/nocoreach/nrGoogle/callback`);
      setPublicDns(this.app.config.get<NocoReachConfig>('nocoreach')?.publicDns ?? '');
      const plugin = new Connections(legacy, variables, { basePath, publicOrigin: identity?.publicOrigin, browserCollectors: this.app.config.get<NocoReachConfig>('nocoreach')?.browserCollectors ?? [], mock: this.app.container.has(mockEngineToken) ? this.app.container.resolve(mockEngineToken) : undefined, startedAt });
      // A firing abandoned at shutdown neither writes (above) nor sends: it could not record what it got back.
      plugin.network.refuseWhen(() => legacy.abandoned());
      plugin.agents = this.app.container.resolve(agentsToken);
      const ready = new Promise<void>((resolve) => (this.markReady = resolve));
      const analysisRuns = new ScheduledRuns(db, 'daily-analysis:occurrence');
      const schedules = new ScheduleManagement(db, workflows, this.app.container.resolve(schedulerServiceToken));
      return { legacy, plugin, users, variables, inboxNotices, cache: new LegacyCache(), connectionStatus: new ConnectionStatusCache(), logger, workflows, analysisRuns, schedules, ready };
    });
  }

  // The daily analysis schedule (classic: the "NocoReach 每日分析" workflow at 9:00 server time). A firing is accepted at
  // once and run on a job executor; the run's record answers the Scheduler's questions after a restart. The service's
  // own minute timer still retries a failed day and catches up a missed one (DailyAnalysis.tick), as before.
  public override async boot(): Promise<void> {
    registerNocoReachSampleData(this.app, () => this.app.container.resolve(nocoReachToken).plugin as DemoHost);
    if (!this.app.container.has(schedulerServiceToken)) return;
    const scheduler = this.app.container.resolve(schedulerServiceToken);
    const runtime = () => this.app.container.resolve(nocoReachToken);
    const handle: ScheduleTargetHandle = scheduler.registerTarget({
      type: ANALYSIS_TARGET,
      title: WORKFLOW_TITLE,
      validate: (config) =>
        config !== null && typeof config === 'object' && !Array.isArray(config)
          ? { valid: true }
          : { valid: false, reason: 'config-must-be-an-object' },
      start: async (_config, { occurrenceId: jobId, recordedId }) => {
        // Keep the durable snapshot keyed by the public occurrence ID. The governor expects the backend job ID.
        const occurrenceId = recordedId ?? jobId;
        // A recovered start of the same firing returns the same reference and submits nothing new.
        if (!(await runtime().analysisRuns.get(occurrenceId))) {
          await runtime().analysisRuns.put(occurrenceId, { status: 'pending' });
          await (await this.analysisJobs()).addJob(new this.analysisJob!({ occurrenceId, jobId }));
        }
        return { state: 'accepted', reference: analysisReference(occurrenceId) };
      },
      inspect: async (reference) => analysisObservation(await runtime().analysisRuns.get(reference.id)),
      describe: async () => ({
        targetLabel: WORKFLOW_TITLE,
        description: '逐个项目计算信号，由在线 AI 写本期观察和建议',
        state: 'ready',
      }),
    });

    // The job reaches the services and the handle by closure: a job receives only its payload.
    this.analysisJob = class DailyAnalysisJob extends Job<AnalysisPayload> {
      public static readonly jobName = ANALYSIS_JOB;

      public async execute({ signal }: JobExecutionContext): Promise<void> {
        const { occurrenceId, jobId = occurrenceId } = this.payload;
        const nr = runtime();
        await nr.ready;
        const reference = analysisReference(occurrenceId);
        const done = await nr.analysisRuns.get(occurrenceId);
        if (done && (done.status === 'succeeded' || done.status === 'failed' || done.status === 'cancelled')) {
          const observed = analysisObservation(done);
          if (observed.state === 'completed') await handle.reportCompletion(jobId, reference, observed.completion);
          return;
        }
        await nr.analysisRuns.put(occurrenceId, { status: 'running' });
        let completion: ScheduleExecutionCompletion;
        try {
          // The classic instruction: every project in turn, skipping one that already succeeded today.
          const Instruction = nr.workflows.instruction(NODE_TYPE);
          if (!Instruction) throw new Error('每日分析没有注册');
          // While the classic import holds NocoReach's background work, the firing does not run; the minute timer
          // catches the day up after the import (DailyAnalysis.tick). The check and the start are one synchronous
          // step, so an import that begins later waits for this run.
          if (nr.legacy.importHold.held) completion = { status: 'cancelled', reason: '导入旧版数据期间未运行；当天的分析在导入完成后补跑' };
          else {
            const { status, result } = await nr.legacy.importHold.track(new Instruction({}).run());
            completion = analysisCompletion(status, result);
          }
        } catch (error) {
          // Shutdown: the task returns to waiting and runs again after the restart.
          if (signal.aborted) throw new JobInterruptedError();
          completion = { status: 'failed', reason: limitCharacters(String((error as Error)?.message || '分析失败'), 300) };
        }
        await nr.analysisRuns.put(occurrenceId, {
          status: completion.status === 'succeeded' || completion.status === 'cancelled' ? completion.status : 'failed',
          ...(completion.reason ? { reason: completion.reason } : {}),
          ...(completion.result ? { result: completion.result } : {}),
        });
        await handle.reportCompletion(jobId, reference, schedulerCompletion(completion));
      }
    };

    scheduler.registerTimingResolver(ANALYSIS_SCHEDULE, async () => {
      const { cron, timezone } = await runtime().schedules.timing();
      return { cron, timezone };
    });

    // Keep the original server-local default until the user saves a task timezone.
    scheduler.defineSchedule({
      key: ANALYSIS_SCHEDULE,
      title: WORKFLOW_TITLE,
      description: '每天运行一次 NocoReach 分析：计算信号并由在线 AI 写本期观察和建议。没跑成的当天会补跑或重试。',
      schedule: { cron: DEFAULT_CRON, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      target: { type: ANALYSIS_TARGET, config: {} },
    });
  }

  public override async start(): Promise<void> {
    const runtime = this.app.container.resolve(nocoReachToken);
    await runtime.variables.load();
    // Demo projects are answered in process from the first request any service makes, timers included.
    const demoProjects = new DemoProjects(async (id) => (await demoProjectsOf(runtime.plugin, id))[0]);
    runtime.plugin.demoProjects = demoProjects;
    runtime.plugin.network.useDemoUpstream(demoProjects);
    demoProjects.replace(await demoProjectsOf(runtime.plugin));
    await runtime.plugin.load();
    registerClassicImport(runtime);
    const access = new ReachAccess(this.app.container.resolve(databaseManagerToken), this.app.container.resolve(authorizationToken), () => String(this.app.container.resolve(idGeneratorToken).generate()), async connection => {
      const keys = new ApiKeyService(this.app.container.resolve(authenticationToken), 'default').withConnection(connection);
      const rows = await connection.query.selectFrom('apikey').select(['id', 'permissions']).where('configId', '=', 'default').where('enabled', '=', true).execute();
      let retired = 0;
      for (const row of rows) if (decodeKeyScope(row.permissions) === null) { await keys.disable(String(row.id)); retired++; }
      return retired;
    });
    access.register([...runtime.legacy.resources.list(), ...taskCommandActions,
      { resource: 'nrKeys', action: 'manage' },
      { resource: 'nrTasks', action: 'createManual' },
      { resource: 'nrTasks', action: 'draftManual' },
      { resource: 'nrOnline', action: 'read' },
      { resource: 'nrOnline', action: 'manage' },
      { resource: 'nrSchedules', action: 'manage' },
    ]);
    await access.upgrade();
    runtime.legacy.db.access = access;
    runtime.management = new ReachManagement(access, this.app.container.resolve(userAdministrationServiceToken));
    const users = this.app.container.resolve(userManagementServiceToken);
    runtime.invitations = new ReachInvitations(runtime.management, users, this.app.config.get<AppIdentityConfig>('app')!, async (email, url) => {
      const channel = this.app.config.get<{ invitations?: { emailChannel?: string } }>('users')?.invitations?.emailChannel ?? 'system-email';
      const configured = this.app.config.get<NotificationConfig>('notification')?.channels?.[channel];
      if (!configured || configured.enabled === false || !this.app.container.has(notificationServiceToken)) return false;
      try {
        const results = await this.app.container.resolve(notificationServiceToken).sendTransient({ channel, message: {
          to: email, subject: 'NocoReach invitation / NocoReach 邀请',
          text: `You have been invited to NocoReach. Sign in with this email address and accept within seven days.\n你已获邀加入 NocoReach。请使用此邮箱账号登录，并在七天内主动接受邀请。\n${url}`,
        } });
        return results.every(result => result.status === 'accepted');
      } catch { return false; }
    });
    users.onInvitationAccepted(context => runtime.invitations!.onFrameworkAccepted(context));
    const scopes = this.app.container.resolve(apiKeyScopesToken);
    // Interactive management and online sessions are not API-key operations.
    const actions = access.catalogue().filter(({ resource, action }) =>
      !['nrKeys', 'nrOnline', 'nrSchedules'].includes(resource) && !(resource === 'nrMembers' && action === 'setRole'));
    const ref = ({ resource, action }: { resource: string; action: string }) => ({ kind: 'business' as const, id: resource, action });
    const readonly = new Set(['list', 'get', 'view', 'status', 'overview', 'search', 'pages', 'members', 'results', 'result']);
    scopes.mapAccess((item) => item.kind === 'business'
      ? { resource: { type: BUSINESS_TYPE, id: '*' }, action: `${item.id}.${item.action}` }
      : item.kind === 'page' ? { resource: { type: 'page', id: item.id }, action: 'access' }
      : { resource: { type: 'resource', id: item.id }, action: item.action });
    scopes.groups.add({
      id: 'nocoreach.business', title: 'NocoReach', category: 'business',
      levels: {
        read: actions.filter(a => readonly.has(a.action) && !administratorAction(a.resource, a.action)).map(ref),
        write: actions.filter(a => !readonly.has(a.action) && !administratorAction(a.resource, a.action)).map(ref),
        admin: actions.filter(a => administratorAction(a.resource, a.action)).map(ref),
      },
      objects: { business: 'nocoreach.projects', title: 'Projects', allowsUnscoped: actions.filter(a => applicationAction(a.resource, a.action)).map(ref) },
    }, {
      list: async ({ identity, ids, search }) => {
        const context = access.authorization.for(identity);
        const rows = (await runtime.plugin.projects.list()) as { id: string | number; name: string }[];
        const result = [];
        for (const row of rows) {
          const id = String(row.id);
          if (ids && !ids.includes(id) || search && !String(row.name).includes(search)) continue;
          if (await context.can({ resource: { type: BUSINESS_TYPE, id }, action: 'nrProjects.list' })) result.push({ id, title: String(row.name) });
        }
        return result;
      },
    });
    scopes.groups.add({ id: 'nocoreach.import', title: 'Classic data import (system administrator)', category: 'administration', levels: { admin: runtime.legacy.resources.list().filter(action => action.resource === 'nrImport').map(ref) } });
    // The scoped-key registry maps actions to the business type, while the resource id selects project data.
    access.authorization.use(async (request, next) => {
      const scope = request.keyScope;
      if (scope) request.keyScope = { ...scope, allows: (resource, action) => scope.allows(resource.type === BUSINESS_TYPE ? { ...resource, id: '*' } : resource, action) };
      await next();
    });
    access.authorization.use(pluginBoundary(access, id => this.app.container.resolve(agentsToken).runs.get(id)));
    runtime.keys = new ReachKeys(access, this.app.container.resolve(authenticationToken), scopes, this.app.container.resolve(userAdministrationServiceToken));
    this.app.container.resolve(scopedApiKeysToken).setOwnKeyPolicy(async () => false);
    await runtime.plugin.agents.agents.applyDefaults();
    if (this.app.container.has(demoDataToken)) {
      const demoData = this.app.container.resolve(demoDataToken);
      demoData.register(createNocoReachDemo(runtime.plugin, this.app.container.resolve(driveManagerToken), () => { runtime.cache.clear(); runtime.connectionStatus.invalidate(); }, users));
      const configuration = this.app.container.resolve(demoConfigurationToken);
      registerDemoAdapters(runtime.plugin, configuration);
      runtime.plugin.demoConfiguration = configuration;
      demoProjects.configuration = configuration;
      runtime.plugin.demoData = demoData;
      runtime.plugin.demoModels = demoData.models;
      // Outside Demo Mode there is no policy to consult, which the plugin's adapter refuses; sample projects still get simulated answers.
      if (!configuration.enabled) demoData.models.setAdapter((request) => demoData.models.simulate(request));
    }
    const agents = this.app.container.resolve(agentsToken);
    const inConnection = <T>(conn: Parameters<LegacyDatabase['withConnection']>[0], fn: () => Promise<T>) => runtime.legacy.db.withConnection(conn, fn);
    agents.people.provide({
      list: conn => inConnection(conn, async () => runtime.plugin.members.joined()),
      names: (conn, ids) => inConnection(conn, async () => {
        const rows = await Promise.all(ids.map(id => runtime.users.findOne({ filterByTk: id })));
        return new Map(rows.filter(Boolean).map(row => [String(row!.id), String(row!.nickname || row!.username || row!.id)]));
      }),
      inactive: (conn, ids) => inConnection(conn, async () => {
        const roles = await Promise.all(ids.map(id => roleOf(runtime.legacy.db, id)));
        return new Set(ids.filter((_, index) => !roles[index]));
      }),
    });
    agents.conversations.contextKinds.register('nocoreachProject', (conn, userId, ids) => inConnection(conn, async () => {
      const found = new Map();
      if (!await roleOf(runtime.legacy.db, userId)) return found;
      await access.as(userId, async () => {
        for (const id of ids) {
          if (!await access.allows('nrProjects', 'list', id)) continue;
          const row = (await runtime.plugin.projects.row(id, undefined)) as { get(name: 'payload'): { name: string } } | null;
          if (row) found.set(id, { title: row.get('payload').name, key: null, url: null });
        }
      });
      return found;
    }));
    // The one-time import of the classic installation's data (`pnpm nocobase app import-classic`).
    this.markReady();
    await runtime.legacy.emit('afterStart');
    if (this.analysisJob) await this.analysisJobs();
    // Classic timers ran in the server's local time; so do these.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    this.executor = this.app.container.resolve(jobExecutorServiceToken).getScheduleExecutor('nocoreach');
    for (const job of runtime.legacy.jobs) await this.executor.addJob(runtime.legacy.scheduleJob(job, tz));
    await this.executor.setup();
  }

  public override async shutdown(): Promise<void> {
    await this.executor?.shutdown();
    const runtime = this.app.container.resolveIfCreated?.(nocoReachToken);
    // A timer firing the executor no longer waits for gets a moment to finish before the sources and the network close;
    // one still running then writes nothing more, so the closing network is not recorded as its failure.
    if (runtime && !(await runtime.legacy.settle(SHUTDOWN_GRACE_MS)))
      runtime.logger.warn('NocoReach timers still running at shutdown write nothing more', {
        firings: runtime.legacy.abandon(),
      });
    const analysis = await this.analysisExecutor?.catch(() => undefined);
    this.analysisExecutor = undefined;
    await analysis?.shutdown();
    try {
      await runtime?.plugin.afterDisable?.();
    } finally {
      await runtime?.plugin.network.close();
    }
  }

  // The Scheduler may fire before this provider's start(): both share one setup.
  private analysisJobs(): Promise<JobExecutor> {
    this.analysisExecutor ??= (async () => {
      const executor = this.app.container.resolve(jobExecutorServiceToken).getJobExecutor('nocoreach');
      executor.registerJob(this.analysisJob!);
      await executor.setup();
      return executor;
    })();
    return this.analysisExecutor;
  }
}
