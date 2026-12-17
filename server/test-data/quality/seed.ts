/**
 * The quality dataset (APP_TEST_DATA=quality): two projects, the identities on NocoReach's permission ladder
 * (identities.ts) with their memberships, a task and a knowledge item in each project, the sample records dynamic pages
 * need (samples.ts), and the manifest the quality test's dimensions read from application storage
 * (quality/manifest.json). Records are created through NocoReach's own
 * services as their creators, after checking that each creator holds the action, so they carry the same history and
 * hooks as real ones.
 *
 * Ids come from the database, so they differ between fresh databases; a repeat start on the same database rebuilds the
 * manifest from the marker snapshot without writing anything. Credentials and record content never enter the manifest:
 * only ids, memberships, synthetic markers and permission lists, all read from the running permission settings.
 */
import { createHash, randomUUID } from 'node:crypto';
import { agentsToken } from '@nocobase/app-plugin-agents/server/tokens';
import { authorizationToken } from '@nocobase/app-plugin-authorization/server';
import { userManagementServiceToken } from '@nocobase/app-plugin-users/server';
import type { Application } from '@nocobase/app-server/application';
import { apiDocsToken } from '@nocobase/app-server/router';
import { demoProjectsOf } from '../../nocoreach/demo-data/index.js';
import type { DemoHost } from '../../nocoreach/demo-data/host.js';
import type { TaskService } from '../../nocoreach/execution/service.js';
import { nocoReachToken } from '../../providers/nocoreach.js';
import { manualTasksToken } from '../../providers/manual-tasks.js';
import { applicationAction } from '../../access/catalog.js';
import { ANALYSIS_SCHEDULE } from '../../nocoreach/schedule-management.js';
import {
  analysisScheduleId,
  generateSamples,
  sampleMarker,
  type QualitySamples,
} from './samples.js';
import {
  QUALITY_AUTHENTICATION,
  QUALITY_CONDITIONS,
  QUALITY_DISPOSABLE_OPERATIONS,
  QUALITY_IDENTITIES,
  QUALITY_KNOWLEDGE_EDITOR,
  QUALITY_MISMATCHES,
  QUALITY_PROJECTS,
  QUALITY_SEED,
  QUALITY_VIEWER_ACCESS,
  QUALITY_VIEWER_ROLE,
  type QualityProject,
} from './identities.js';

/** The snapshot that records what the generator created. */
export const QUALITY_MARKER = 'quality:dataset-v1';

interface QualityState {
  version: 1;
  identities: Record<string, string>;
  projects: Record<QualityProject, string>;
  disposable: { operation: string; id: string; targetId?: string }[];
  /** By project: the task its owner created and took, and the knowledge item the knowledge editor added. */
  records: Record<
    QualityProject,
    { owner: string; task: string; knowledge: string; knowledgeBy: string }
  >;
  /** Absent from a dataset generated before the samples were added. */
  samples?: QualitySamples;
}

interface ManifestIdentity {
  id: string;
  key: string;
  role: string;
  username: string;
  source: 'generated';
  purpose: string;
  signIn: { username: string; email: string };
  /**
   * Business actions held: the actions the API document declares, and NocoReach's own. A plain action reaches every
   * record; `<action>.member`, from a role on its holder's projects, only the records whose lists name the identity.
   */
  grants: string[];
}

interface ProtectedRecord {
  entity: string;
  id: string;
  markers: string[];
  read: string[];
  write: string[];
  readBack?: string;
  boundary: 'container' | 'record-action';
}

/**
 * Every record has one entry, its lists applying to every operation. `readBack` must be a GET path, and NocoReach's
 * project actions read their input from a POST body only, so only the project list has one; tasks and knowledge are
 * read back with `nrTaskWork/get` and `nrKnowledge/get` (POST, the ids in `bindings`), which the read lists are proven
 * against (tests/nocoreach/quality-test-data-app.test.ts). No entry narrows its lists with `on`: NocoReach's actions
 * share the documented `/api/nocoreach/{resource}/{action}`, so a key naming one action matches no operation.
 */

export interface QualityManifest {
  seed: number;
  identities: ManifestIdentity[];
  authentication: typeof QUALITY_AUTHENTICATION;
  protected: ProtectedRecord[];
  bindings: {
    values: Record<string, string>;
    paths: Record<string, Record<string, string>>;
  };
  conditions: typeof QUALITY_CONDITIONS;
  mismatches: typeof QUALITY_MISMATCHES;
  projects: {
    key: QualityProject;
    id: string;
    markers: string[];
    members: string[];
  }[];
  entities: Record<string, Record<string, string>[]>;
  /**
   * The application's dynamic page routes resolved, by route parameter: one id each opens a non-empty page. `missing`
   * names, by route, what the dataset cannot provide and why.
   */
  params: Record<string, string>;
  missing: Record<string, string>;
  disposableIdentities: {
    id: string;
    username: string;
    source: 'generated';
    purpose: 'session-invalidation';
    operation: string;
    targetUserId?: string;
    targetUsername?: string;
    signIn: { username: string; email: string };
  }[];
}

export interface QualitySeedResult {
  seed: number;
  digest: string;
  durationMs: number;
  reused: boolean;
  counts: Record<string, number>;
  manifest: QualityManifest;
}

const username = (key: string) =>
  `quality_${key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
const emailOf = (name: string) => `${name}@example.test`;
const marker = (entity: string, owner: string) =>
  `QUALITY-${QUALITY_SEED}-${entity.toUpperCase()}-${owner.toUpperCase()}`;
const business = (path: string) => `/api/nocoreach/${path}`;
const QUALITY_INVITEE = 'quality_invitee';

function runtimeOf(app: Application) {
  const runtime = app.container.resolve(nocoReachToken);
  const host = runtime.plugin as unknown as DemoHost & {
    taskExecution: TaskService;
  };
  return { runtime, host, access: host.db.access! };
}

/**
 * Refuses a database that holds business data the generator did not write: configuration alone cannot protect a real
 * database an isolated process was pointed at by mistake.
 */
export async function assertQualityIsolation(
  host: DemoHost,
  state: QualityState | undefined,
): Promise<void> {
  if ((await demoProjectsOf(host)).length)
    throw new Error(
      'Quality test data requires a database without the sample data.',
    );
  const projects = new Set(Object.values(state?.projects ?? {}));
  const rows = (await host.db.getRepository('nrSnapshots').find({
    filter: { key: { $like: 'project:%' } },
  })) as { get(name: string): unknown }[];
  if (
    rows.some(
      (row) => !projects.has(String(row.get('key')).slice('project:'.length)),
    )
  )
    throw new Error(
      'Quality test data requires an isolated database without other business data (nrProjects).',
    );
  const tasks = new Set([
    ...Object.values(state?.records ?? {}).map((records) => records.task),
    ...(state?.samples?.tasks ?? []).map((task) => task.id),
  ]);
  const own = (await host.db.getRepository('nrTasks').find({})) as {
    get(name: string): unknown;
  }[];
  if (own.some((row) => !tasks.has(String(row.get('id')))))
    throw new Error(
      'Quality test data requires an isolated database without other business data (nrTasks).',
    );
}

async function readState(host: DemoHost): Promise<QualityState | undefined> {
  const row = (await host.db
    .getRepository('nrSnapshots')
    .findOne({ filter: { key: QUALITY_MARKER } })) as {
    get(name: string): unknown;
  } | null;
  return (row?.get('payload') as QualityState | undefined) ?? undefined;
}

async function createPerson(
  app: Application,
  name: string,
  roles: readonly string[],
  password: string,
): Promise<string> {
  const created = await app.container
    .resolve(userManagementServiceToken)
    .create({
      name: `QUALITY-${QUALITY_SEED}-${name}`,
      username: name,
      email: emailOf(name),
      password,
    });
  const id = String(created.id);
  const sets = app.container.resolve(authorizationToken).permissionSets;
  for (const permissionSet of roles)
    await sets.assign({ subject: { type: 'user', id }, permissionSet });
  return id;
}

async function generate(
  app: Application,
  password: string,
): Promise<QualityState> {
  const { runtime, host, access } = runtimeOf(app);
  const sets = app.container.resolve(authorizationToken).permissionSets;
  if (!(await sets.get(QUALITY_VIEWER_ROLE)))
    await sets.create({
      key: QUALITY_VIEWER_ROLE,
      title: `QUALITY-${QUALITY_SEED}-VIEWER`,
      grants: access.roleGrants(QUALITY_VIEWER_ACCESS),
    });

  const projects = {} as Record<QualityProject, string>;
  for (const key of QUALITY_PROJECTS) {
    const project = (await host.projects.create({
      name: marker('project', key),
      domain: `${key}.quality.example.test`,
    })) as { id: number | string };
    projects[key] = String(project.id);
  }

  const identities: Record<string, string> = {};
  for (const spec of QUALITY_IDENTITIES) {
    const id = await createPerson(
      app,
      username(spec.key),
      spec.roles,
      password,
    );
    identities[spec.key] = id;
    if (!spec.projects.length) continue;
    await access.database.transaction(async (connection) => {
      await access.joinProjects(
        connection,
        id,
        spec.projects.map((key) => projects[key]),
      );
      await access.authorization.permissionSets
        .withTransaction(connection)
        .notifyAssignmentsChanged({ type: 'user', id });
    });
  }

  const disposable: QualityState['disposable'] = [];
  for (const [index, operation] of QUALITY_DISPOSABLE_OPERATIONS.entries()) {
    const onUser = operation.includes('/users/');
    disposable.push({
      operation,
      // Acting on another account needs the administrator; ending one's own session needs nothing.
      id: await createPerson(
        app,
        `quality_disposable_${index}`,
        onUser ? ['root'] : ['nr.member'],
        password,
      ),
      ...(onUser
        ? {
            targetId: await createPerson(
              app,
              `quality_target_${index}`,
              ['nr.member'],
              password,
            ),
          }
        : {}),
    });
  }

  const tasks = app.container.resolve(manualTasksToken);
  const records = {} as QualityState['records'];
  for (const spec of QUALITY_IDENTITIES.filter((spec) => spec.owns)) {
    const project = projects[spec.owns!];
    const actorId = identities[spec.key];
    const name = username(spec.key);
    try {
      const task = await tasks.create(
        { id: actorId, name, sessionId: `quality-${QUALITY_SEED}` },
        {
          projectId: project,
          requestId: randomUUID(),
          title: marker('task', spec.key),
          description: marker('task', spec.key),
          attachmentIds: [],
        },
      );
      // The creator takes the task, which makes most of its commands theirs and an administrator's alone.
      const { work } = await host.taskExecution.view(project, task.id);
      await host.taskExecution.update(
        project,
        {
          taskId: task.id,
          command: 'takeOwnership',
          requestId: randomUUID(),
          revision: work.revision,
        },
        actorId,
        name,
      );
      // A member may not edit knowledge, so the NocoReach administrator adds each project's item.
      const editor = identities[QUALITY_KNOWLEDGE_EDITOR];
      const knowledge = await access.as(editor, async () => {
        await access.require('nrKnowledge', 'add', project);
        return (await host.knowledge.add(
          project,
          {
            title: marker('knowledge', spec.owns!),
            text: marker('knowledge', spec.owns!),
            category: 'other',
          },
          editor,
        )) as { item: { id: string } };
      });
      records[spec.owns!] = {
        owner: spec.key,
        task: task.id,
        knowledge: knowledge.item.id,
        knowledgeBy: QUALITY_KNOWLEDGE_EDITOR,
      };
    } catch (cause) {
      throw new Error(
        `Quality test data could not create the records of ${spec.key}.`,
        { cause },
      );
    }
  }

  // Invited to the first project and never accepting: an account without a role, signed in by nobody.
  await createPerson(app, QUALITY_INVITEE, [], password);
  const owner = QUALITY_IDENTITIES.find((spec) => spec.owns === 'alpha')!;
  const samples = await generateSamples(app, {
    project: projects.alpha,
    domain: 'alpha.quality.example.test',
    owner: {
      key: owner.key,
      id: identities[owner.key],
      name: username(owner.key),
    },
    administrator: identities[QUALITY_KNOWLEDGE_EDITOR],
    invitee: QUALITY_INVITEE,
  }).catch((cause) => {
    throw new Error('Quality test data could not create the sample records.', {
      cause,
    });
  });

  const state: QualityState = {
    version: 1,
    identities,
    projects,
    disposable,
    records,
    samples,
  };
  await runtime.legacy.db
    .getRepository('nrSnapshots')
    .create({ values: { key: QUALITY_MARKER, payload: state } });
  return state;
}

/** Whether a person holds a business action, as a request of theirs is checked; a non-member holds none. */
function allowsAs(app: Application, userId: string) {
  const { access } = runtimeOf(app);
  let member: Promise<boolean> | undefined;
  return async (resource: string, action: string, project?: string) => {
    member ??= access.role(userId).then((role) => role !== null);
    if (!(await member)) return false;
    return access.as(userId, () => access.allows(resource, action, project));
  };
}

/** The business actions the API document declares (`x-cli.action`), by which the permission scan judges operations. */
async function documentedActions(app: Application): Promise<string[]> {
  const document = await app.container.resolve(apiDocsToken).getDocument();
  const actions = new Set<string>();
  for (const item of Object.values(document.paths ?? {}))
    for (const operation of Object.values(item ?? {})) {
      const action = (operation as { 'x-cli'?: { action?: unknown } } | null)?.[
        'x-cli'
      ]?.action;
      if (typeof action === 'string') actions.add(action);
    }
  return [...actions];
}

/** The business actions a person holds, from the permission sets the application is running with. */
async function grantsOf(
  app: Application,
  state: QualityState,
  userId: string,
  documented: readonly string[],
): Promise<string[]> {
  const { access } = runtimeOf(app);
  const can = allowsAs(app, userId);
  const grants: string[] = [];
  // NocoReach's own actions (access/catalog.ts): a role on every project reaches every record, a role on its holder's
  // projects only theirs.
  for (const { resource, action } of access.catalogue()) {
    const name = `${resource}.${action}`;
    if (applicationAction(resource, action)) {
      if (await can(resource, action)) grants.push(name);
      continue;
    }
    const held: QualityProject[] = [];
    for (const key of QUALITY_PROJECTS)
      if (await can(resource, action, state.projects[key])) held.push(key);
    if (
      held.length === QUALITY_PROJECTS.length &&
      (await can(resource, action))
    )
      grants.push(name);
    else if (held.length) grants.push(`${name}.member`);
  }
  // The document's actions: `<type>:<id>/<action>` is a grant the authorization checks (pages, settings items, mail),
  // any other an action the Agents caller gate allows a person, which on the Agents routes also needs a NocoReach role
  // (access/plugin-boundary.ts).
  const member = (await access.role(userId)) !== null;
  const authorization = app.container.resolve(authorizationToken);
  const principal = { type: 'user', id: userId };
  const context = authorization.for({
    principal,
    subjects: [
      { type: 'authenticated', id: '*' },
      ...(await authorization.subjects.resolveFor(principal)),
    ],
  });
  const gate = await app.container
    .resolve(agentsToken)
    .gate.allowed({ kind: 'user', userId, displayName: userId });
  for (const action of documented) {
    const typed = /^([^:/]+):(.+)\/([^/]+)$/.exec(action);
    if (
      typed
        ? await context.can({
            resource: { type: typed[1], id: typed[2] },
            action: typed[3],
          })
        : member && gate.has(action)
    )
      grants.push(action);
  }
  return [...new Set(grants)].sort();
}

/** The identities holding a business action in a project, optionally limited further by the code that serves it. */
async function holders(
  app: Application,
  state: QualityState,
  resource: string,
  action: string,
  project: string,
  also: (key: string) => boolean = () => true,
): Promise<string[]> {
  const keys: string[] = [];
  for (const spec of QUALITY_IDENTITIES)
    if (
      also(spec.key) &&
      (await allowsAs(app, state.identities[spec.key])(
        resource,
        action,
        project,
      ))
    )
      keys.push(spec.key);
  return keys;
}

async function manifestOf(
  app: Application,
  state: QualityState,
): Promise<QualityManifest> {
  const documented = await documentedActions(app);
  const identities: ManifestIdentity[] = [];
  for (const spec of QUALITY_IDENTITIES) {
    const name = username(spec.key);
    identities.push({
      id: state.identities[spec.key],
      key: spec.key,
      role: spec.roles.join(',') || 'none',
      username: name,
      source: 'generated',
      purpose: spec.purpose,
      signIn: { username: name, email: emailOf(name) },
      grants: await grantsOf(
        app,
        state,
        state.identities[spec.key],
        documented,
      ),
    });
  }
  const administrators = new Set(
    QUALITY_IDENTITIES.filter(
      (spec) => spec.roles.includes('root') || spec.roles.includes('nr.admin'),
    ).map((spec) => spec.key),
  );

  const protectedRecords: ProtectedRecord[] = [];
  const entities: QualityManifest['entities'] = {
    nrProjects: [],
    nrTasks: [],
    nrKnowledge: [],
  };
  const projects: QualityManifest['projects'] = [];
  for (const key of QUALITY_PROJECTS) {
    const project = state.projects[key];
    const members = QUALITY_IDENTITIES.filter((spec) =>
      spec.projects.includes(key),
    ).map((spec) => spec.key);
    projects.push({
      key,
      id: project,
      markers: [marker('project', key)],
      members,
    });
    entities.nrProjects.push({ id: project, key });
    protectedRecords.push({
      entity: 'nrProjects',
      id: project,
      markers: [marker('project', key)],
      read: await holders(app, state, 'nrProjects', 'list', project),
      write: await holders(app, state, 'nrProjects', 'edit', project),
      readBack: business('nrProjects/list'),
      boundary: 'container',
    });

    const records = state.records[key];
    if (!records) continue;
    const { owner, task, knowledge, knowledgeBy } = records;
    entities.nrTasks.push({
      id: task,
      projectId: project,
      ownerKey: owner,
      ownerId: state.identities[owner],
      stage: 'todo',
    });
    entities.nrKnowledge.push({
      id: knowledge,
      projectId: project,
      createdByKey: knowledgeBy,
      createdById: state.identities[knowledgeBy],
    });
    protectedRecords.push(
      {
        entity: 'nrTasks',
        id: task,
        markers: [marker('task', owner)],
        read: await holders(app, state, 'nrTaskWork', 'get', project),
        // A taken task's commands are its owner's or an administrator's (execution/service.ts); only a comment is open
        // to every member who works on tasks, which the application test proves.
        write: await holders(
          app,
          state,
          'nrTaskWork',
          'command.moveWork',
          project,
          (k) => k === owner || administrators.has(k),
        ),
        boundary: 'container',
      },
      {
        entity: 'nrKnowledge',
        id: knowledge,
        markers: [marker('knowledge', key)],
        read: await holders(app, state, 'nrKnowledge', 'get', project),
        write: await holders(app, state, 'nrKnowledge', 'edit', project),
        boundary: 'record-action',
      },
    );
  }

  const { params, missing } = await samplesOf(app, state, entities);
  const alpha = state.records.alpha;
  return {
    seed: QUALITY_SEED,
    identities,
    authentication: QUALITY_AUTHENTICATION,
    protected: protectedRecords,
    bindings: {
      values: {
        userId: state.identities.member,
        projectId: state.projects.alpha,
        ...(alpha ? { taskId: alpha.task, itemId: alpha.knowledge } : {}),
      },
      paths: {
        // The generic route serves every NocoReach action; a read of the project list stands for it.
        'GET /api/nocoreach/{resource}/{action}': {
          resource: 'nrProjects',
          action: 'list',
        },
        '/api/nocoreachAccess/members/*': { id: state.identities.memberPeer },
        '/api/nocoreachAccess/roles/*': { id: QUALITY_VIEWER_ROLE },
      },
    },
    conditions: QUALITY_CONDITIONS,
    mismatches: QUALITY_MISMATCHES,
    projects,
    entities,
    params,
    missing,
    disposableIdentities: state.disposable.map((person, index) => ({
      id: person.id,
      username: `quality_disposable_${index}`,
      source: 'generated',
      purpose: 'session-invalidation',
      operation: person.operation,
      ...(person.targetId
        ? {
            targetUserId: person.targetId,
            targetUsername: `quality_target_${index}`,
          }
        : {}),
      signIn: {
        username: `quality_disposable_${index}`,
        email: emailOf(`quality_disposable_${index}`),
      },
    })),
  };
}

/** The sample records' rows, and the route parameters they and the permission records resolve. */
async function samplesOf(
  app: Application,
  state: QualityState,
  entities: QualityManifest['entities'],
): Promise<Pick<QualityManifest, 'params' | 'missing'>> {
  const params: Record<string, string> = {
    memberId: state.identities.memberPeer,
    roleKey: QUALITY_VIEWER_ROLE,
  };
  const missing: Record<string, string> = {};
  const alpha = state.records.alpha;
  if (alpha) params.itemId = alpha.knowledge;
  const scheduleId = await analysisScheduleId(app);
  if (scheduleId) {
    params.scheduleId = scheduleId;
    entities.schedules = [{ id: scheduleId, key: ANALYSIS_SCHEDULE }];
  } else
    missing['/schedules/:scheduleId'] =
      'The daily analysis schedule is defined only where the Scheduler plugin runs.';
  entities.roles = [{ id: QUALITY_VIEWER_ROLE }];

  const samples = state.samples;
  if (!samples) {
    for (const route of [
      '/actions/:taskId',
      '/results/:taskId',
      '/proxy-profiles/:profileId/edit',
      '/keys/:ownerId/:keyId',
      '/member-invitations/:invitationId',
      '/agents/chat/:onlineAgentId',
    ])
      missing[route] =
        'This dataset was generated before its sample records were added; generate it again on a fresh database.';
    return { params, missing };
  }
  const projectId = samples.project;
  const ownerId = state.identities[samples.owner];
  for (const task of samples.tasks)
    entities.nrTasks.push({
      id: task.id,
      projectId,
      ownerKey: samples.owner,
      ownerId,
      stage: task.stage,
    });
  entities.nrTaskResults = [
    {
      id: samples.result.artifactId,
      taskId: samples.result.taskId,
      projectId,
    },
  ];
  // Insights shows the latest analysis as today's and the history by day; the Online agent asks about a day.
  entities.analyses = samples.analyses.map((day) => ({
    id: `${projectId}:${day}`,
    projectId,
    day,
    marker: sampleMarker('opportunity', `${projectId}-${day}`),
  }));
  entities.analysisSources = [{ id: samples.source, projectId }];
  entities.nrArticleTargets = [{ id: samples.target, projectId }];
  entities.nrProxyProfiles = [{ id: samples.profile }];
  entities.nrInvitations = [
    {
      id: samples.invitation.id,
      projectId,
      inviteeUsername: samples.invitation.invitee,
    },
  ];
  entities.nrKeys = [
    { id: samples.key.id, ownerId, ownerKey: samples.key.owner },
  ];
  entities.onlineAgents = [{ id: samples.onlineAgent }];
  Object.assign(params, {
    // The finished task: its page and its Results entry.
    taskId: samples.result.taskId,
    profileId: samples.profile,
    ownerId,
    keyId: samples.key.id,
    onlineAgentId: samples.onlineAgent,
    invitationId: samples.invitation.id,
  });
  missing['/actions/:taskId/article'] =
    'The article reader needs a task in the article workflow, whose draft an Agent writes; the dataset runs no Agent.';
  missing['/member-invitations/:invitationId'] =
    `Only the invited account opens it: ${samples.invitation.invitee}, signed in with the dataset password, is no manifest identity so that the permission scan never accepts the invitation.`;
  return { params, missing };
}

export async function seedQualityData(
  app: Application,
  password: string,
): Promise<QualitySeedResult> {
  const started = performance.now();
  const { runtime, host } = runtimeOf(app);
  await runtime.ready;
  const existing = await readState(host);
  await assertQualityIsolation(host, existing);
  const state = existing ?? (await generate(app, password));
  const manifest = await manifestOf(app, state);
  const counts: Record<string, number> = {
    identities: manifest.identities.length,
    disposableIdentities: manifest.disposableIdentities.length,
    protected: manifest.protected.length,
  };
  for (const [entity, rows] of Object.entries(manifest.entities))
    counts[entity] = rows.length;
  return {
    seed: QUALITY_SEED,
    digest: createHash('sha256')
      .update(JSON.stringify(manifest))
      .digest('hex')
      .slice(0, 16),
    durationMs: Math.round(performance.now() - started),
    reused: Boolean(existing),
    counts,
    manifest,
  };
}
