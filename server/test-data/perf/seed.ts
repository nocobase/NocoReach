/**
 * The performance dataset (APP_TEST_DATA=perf): a fixed baseline for NocoBase Studio's page and API measurements, the
 * same on every fresh database. Four projects hold 5,000 tasks each across the board's columns, with the plan, review
 * and deliverable records their stage leaves (`nrSnapshots`); one finished task in six delivered an article draft.
 * Around them, through NocoReach's own services: knowledge, saved keywords, a member, a custom role, proxy profiles,
 * personal API keys and an online agent; the Skill and playbook libraries are seeded as a first read seeds them.
 *
 * Tasks and their records are written in batches with fixed ids, dates and a pseudo-random spread from the fixed seed,
 * without hooks, notifications or work dispatch, as Studio's own generator does; they take the shapes the task service
 * writes for a simple content task (execution/service.ts: startSimple, saveResult, approveResult, recordExecution,
 * verify). A marker snapshot keeps what the services created, so a repeat start on the same database rebuilds the same
 * manifest without writing. Only ids, relationships and counts reach the manifest.
 */
import { createHash, randomBytes } from 'node:crypto';
import { authorizationToken } from '@nocobase/app-plugin-authorization/server';
import { userManagementServiceToken } from '@nocobase/app-plugin-users/server';
import type { Application } from '@nocobase/app-server/application';
import { demoProjectsOf } from '../../nocoreach/demo-data/index.js';
import type { DemoHost } from '../../nocoreach/demo-data/host.js';
import type { Work } from '../../nocoreach/execution/model.js';
import { ANALYSIS_SCHEDULE } from '../../nocoreach/schedule-management.js';
import { nocoReachToken } from '../../providers/nocoreach.js';
import { onlineAgentsToken } from '../../providers/online-agents.js';
import { analysisScheduleId } from '../quality/samples.js';

export const PERF_SEED = 1367;
/** The baseline: tasks per project, and the knowledge items and saved keywords each project holds. */
export const PERF_SCALE = {
  projects: 4,
  tasksPerProject: 5_000,
  knowledgePerProject: 50,
  keywordsPerProject: 250,
} as const;
export type PerfScale =
  typeof PERF_SCALE | { [K in keyof typeof PERF_SCALE]: number };

/** The snapshot that records what the generator created. */
export const PERF_MARKER = 'performance:dataset-v1';
const PERF_ROLE = 'nr.perf-viewer';
const ARTICLE_TARGET = 'perf-cms';
const MEMBER = 'perf_member';
const DAY = 86_400_000;
const epoch = Date.parse('2026-09-01T00:00:00.000Z');
// Fixed id ranges, far below the Snowflake ids NocoReach generates (about 4e14), so later records never collide.
const TASK_ID = 136_700_000_000;
const SNAPSHOT_ID = 136_710_000_000;

type Stage = 'todo' | 'doing' | 'review' | 'done';
/** Of every 20 tasks: 6 to do, 5 in progress, 3 in review, 6 done; one done task in six delivered an article. */
const stageOf = (index: number): Stage => {
  const slot = index % 20;
  return slot < 6
    ? 'todo'
    : slot < 11
      ? 'doing'
      : slot < 14
        ? 'review'
        : 'done';
};
const isArticle = (index: number) => index % 20 === 14;
const TOPICS = [
  'pricing page',
  'onboarding guide',
  'integration docs',
  'release notes',
  'comparison page',
  'customer story',
  'FAQ',
  'blog post',
  'landing page',
  'API reference',
];

interface PerfState {
  version: 1;
  scale: PerfScale;
  actorId: string;
  memberId: string;
  projects: string[];
  knowledge: Record<string, string[]>;
  keywords: Record<string, number>;
  profiles: string[];
  keys: { id: string; ownerId: string }[];
  onlineAgent: string;
}

export interface PerformanceManifest {
  scale: 'baseline';
  seed: number;
  counts: Record<string, number>;
  identities: {
    id: string;
    key: string;
    role: string;
    source: 'existing' | 'generated';
  }[];
  projects: { id: string; members: string[] }[];
  entities: Record<string, Record<string, string | number>[]>;
}
export interface PerformanceParams {
  seed: number;
  scale: 'baseline';
  params: Record<string, string>;
  missing: Record<string, string>;
}
export interface PerformanceSeedResult {
  seed: number;
  digest: string;
  durationMs: number;
  reused: boolean;
  dialect: string;
  counts: Record<string, number>;
  manifest: PerformanceManifest;
  params: PerformanceParams;
}

type Host = DemoHost & {
  keywordService: {
    saveQueries(project: string, values: object): Promise<unknown>;
  };
  skills: { list(): Promise<unknown> };
  taskExecution: { playbooks: { list(project: string): Promise<unknown> } };
  articleTargets: {
    list(project: string): { revision: number };
    saveFixture(
      project: string,
      values: Record<string, unknown>,
    ): Promise<unknown>;
  };
  proxyProfiles: { save(input: unknown): Promise<{ id: string }> };
};

type KnowledgeAdd = {
  add(
    project: string,
    values: object,
    actor: string,
  ): Promise<{ item: { id: string } }>;
};

function runtimeOf(app: Application) {
  const runtime = app.container.resolve(nocoReachToken);
  const host = runtime.plugin as unknown as Host;
  return { runtime, host, access: host.db.access! };
}

/** The pseudo-random sequence of the fixed seed (a linear congruential generator, as Studio's). */
function sequence(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
}

interface TaskRow {
  id: string;
  projectId: string;
  taskKey: string;
  title: string;
  brief: string;
  status: string;
  evidence: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}
interface SnapshotRow {
  id: string;
  key: string;
  payload: unknown;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * One project's tasks and records, in batches, the same for the same project position and people. A record's kind is
 * the second part of its key's prefix (`nr-task-<kind>`).
 */
export function* taskBatches(
  scale: PerfScale,
  position: number,
  project: string,
  people: { id: string; name: string }[],
) {
  const next = sequence(PERF_SEED + position);
  const statuses: Record<Stage, string> = {
    todo: '待处理',
    doing: '进行中',
    review: '待确认',
    done: '已完成',
  };
  let snapshot = SNAPSHOT_ID + position * scale.tasksPerProject * 4;
  for (let offset = 0; offset < scale.tasksPerProject; offset += 250) {
    const tasks: TaskRow[] = [];
    const records: (SnapshotRow & { taskId: string; kind: string })[] = [];
    for (
      let index = offset;
      index < Math.min(offset + 250, scale.tasksPerProject);
      index++
    ) {
      const id = String(TASK_ID + position * scale.tasksPerProject + index);
      const stage = stageOf(index);
      const article = stage === 'done' && isArticle(index);
      const owner = people[next() % people.length];
      const created = epoch + (next() % 90) * DAY + (next() % 86_400) * 1000;
      const at = (days: number) => new Date(created + days * DAY).toISOString();
      const topic = TOPICS[next() % TOPICS.length];
      const title = `Perf ${String(index + 1).padStart(5, '0')} · Update the ${topic}`;
      const brief = `Performance baseline task ${index + 1} of project ${position + 1}: update the ${topic}.`;
      const evidence = {
        origin: 'manual',
        source: 'manual',
        createdBy: { id: owner.id, name: owner.name },
        attachmentIds: [],
        no: index + 1,
        performanceSeed: PERF_SEED,
      };
      const work: Work = {
        schemaVersion: 2,
        revision: 0,
        stage: 'plan',
        plan: null,
        planVersion: 0,
        step: 0,
        results: [],
        history: [],
        operations: [],
        receipt: null,
        verification: null,
        humanOwnerId: owner.id,
        humanOwnerName: owner.name,
      };
      const record = (kind: string, payload: unknown, day: number) => {
        const recordId = String(snapshot++);
        records.push({
          id: recordId,
          key: `nr-task-${kind}:${project}:${id}:${kind === 'plan' ? '1' : `perf-${recordId}`}`,
          payload,
          taskId: id,
          kind,
          createdAt: new Date(at(day)),
          updatedAt: new Date(at(day)),
        });
        return `perf-${recordId}`;
      };
      const event = (action: string, day: number, extra: object = {}) =>
        work.history.push({
          at: at(day),
          actor: owner.id,
          action,
          stage: work.stage,
          step: work.step,
          ...extra,
        });
      let updated = at(0);
      if (stage !== 'todo') {
        // startSimple: the owner confirms the scope, which approves a one-step plan.
        event('startSimple', 1);
        const stepId = `perf-step-${id}`;
        Object.assign(work, {
          simple: true,
          kind: 'content',
          plan: {
            deliverable: brief,
            verification: 'The published page shows the change.',
            steps: [
              {
                id: stepId,
                title: 'Complete the confirmed work',
                owner: 'human',
                instruction: brief,
                acceptance: 'Stays within the confirmed scope.',
              },
            ],
          },
          planVersion: 1,
          approvedPlanVersion: 1,
          stage: 'work',
          boardState: 'doing',
          revision: 1,
        } satisfies Partial<Work>);
        record(
          'plan',
          {
            version: 1,
            plan: work.plan,
            createdAt: at(1),
            createdBy: owner.id,
          },
          1,
        );
        record(
          'review',
          {
            kind: 'plan',
            planVersion: 1,
            decision: 'approve',
            reviewerId: owner.id,
            at: at(1),
          },
          1,
        );
        updated = at(1);
        if (stage === 'review' || stage === 'done') {
          const content = article
            ? `# ${title}\n\n${brief}`
            : `${brief} The draft of the ${topic} is ready for review.`;
          const artifact: Record<string, unknown> = {
            stepId,
            planVersion: 1,
            version: 1,
            content,
            createdAt: at(2),
            createdBy: owner.id,
            ...(article
              ? {
                  article: {
                    slug: `perf-${position + 1}-${index + 1}`,
                    status: 'draft',
                    locales: {
                      en: {
                        title,
                        description: brief,
                        body: `<p>${brief}</p>`,
                      },
                    },
                  },
                }
              : {}),
          };
          artifact.id = record('artifact', artifact, 2);
          work.results = [artifact as Work['results'][number]];
          event('saveResult', 2, { artifactId: artifact.id });
          work.boardState = 'review';
          work.revision = 2;
          updated = at(2);
          if (stage === 'done') {
            record(
              'review',
              {
                kind: 'artifact',
                artifactVersionId: artifact.id,
                decision: 'approve',
                reviewerId: owner.id,
                at: at(3),
                comment: '',
              },
              3,
            );
            work.results = [
              {
                ...artifact,
                approvedAt: at(3),
                approvedBy: owner.id,
              } as Work['results'][number],
            ];
            event('approveResult', 3, { artifactId: artifact.id });
            work.step = 1;
            work.stage = 'execution';
            work.receipt = {
              note: `Published the ${topic}.`,
              url: '',
              recordedAt: at(3),
              recordedBy: owner.id,
            };
            event('recordExecution', 3);
            work.stage = 'verification';
            work.verification = {
              outcome: 'met',
              note: 'Checked on the page.',
              at: at(4),
              actor: owner.id,
            };
            event('verify', 4);
            work.stage = 'done';
            delete work.boardState;
            work.revision = 5;
            updated = at(4);
            if (article)
              work.delivery = {
                kind: 'article',
                targetId: ARTICLE_TARGET,
                articleId: null,
                sourceKey: null,
                locales: ['en'],
              };
          }
        }
      }
      tasks.push({
        id,
        projectId: project,
        taskKey: `perf:${project}:${index + 1}`,
        title,
        brief,
        status: statuses[stage],
        evidence: { ...evidence, work },
        createdAt: new Date(at(0)),
        updatedAt: new Date(updated),
      });
    }
    yield { tasks, records };
  }
}

/**
 * Refuses a database holding business data the generator did not write, before anything is written: demo projects,
 * other projects, or tasks outside the fixture keys.
 */
export async function assertPerformanceIsolation(
  host: DemoHost,
  state: PerfState | undefined,
): Promise<void> {
  if ((await demoProjectsOf(host)).length)
    throw new Error(
      'Performance test data requires a database without the sample data.',
    );
  const projects = new Set(state?.projects ?? []);
  const rows = (await host.db.getRepository('nrSnapshots').find({
    filter: { key: { $like: 'project:%' } },
  })) as { get(name: string): unknown }[];
  if (
    rows.some(
      (row) => !projects.has(String(row.get('key')).slice('project:'.length)),
    )
  )
    throw new Error(
      'Performance test data requires an isolated database without other business data (nrProjects).',
    );
  const query = host.db.access!.database.connection().query;
  const other = await query
    .selectFrom('nrTasks')
    .select('id')
    .where('taskKey', 'not like', 'perf:%')
    .limit(1)
    .executeTakeFirst();
  if (other)
    throw new Error(
      'Performance test data requires an isolated database without other business data (nrTasks).',
    );
}

async function readState(host: DemoHost): Promise<PerfState | undefined> {
  const row = (await host.db
    .getRepository('nrSnapshots')
    .findOne({ filter: { key: PERF_MARKER } })) as {
    get(name: string): unknown;
  } | null;
  return (row?.get('payload') as PerfState | undefined) ?? undefined;
}

async function initialAdministrator(
  app: Application,
): Promise<{ id: string; name: string }> {
  const name =
    app.config.get<string>('users.initialAdmin.username') ?? 'nocobase';
  const row: { id: unknown; username: string } | undefined = await runtimeOf(
    app,
  )
    .access.database.connection()
    .query.selectFrom('user')
    .select(['id', 'username'])
    .where('username', '=', name.toLowerCase())
    .executeTakeFirst();
  if (!row)
    throw new Error(
      'Performance test data requires the initial administrator.',
    );
  return { id: String(row.id), name: row.username };
}

async function generate(
  app: Application,
  scale: PerfScale,
): Promise<PerfState> {
  const { runtime, host, access } = runtimeOf(app);
  const actor = await initialAdministrator(app);
  const sets = app.container.resolve(authorizationToken).permissionSets;
  if (!(await sets.get(PERF_ROLE)))
    await sets.create({
      key: PERF_ROLE,
      title: 'Performance viewer',
      grants: access.roleGrants({ scope: 'member', capabilities: ['view'] }),
    });

  const projects: string[] = [];
  for (let position = 0; position < scale.projects; position++) {
    const project = (await host.projects.create({
      name: `Perf project ${position + 1}`,
      domain: `p${position + 1}.perf.example.test`,
    })) as { id: number | string };
    projects.push(String(project.id));
  }
  // A member of every project, who owns about half the tasks. Nobody signs in as them: the password is thrown away.
  const created = await app.container
    .resolve(userManagementServiceToken)
    .create({
      name: 'Perf member',
      username: MEMBER,
      email: `${MEMBER}@example.test`,
      password: randomBytes(24).toString('base64url'),
    });
  const memberId = String(created.id);
  await sets.assign({
    subject: { type: 'user', id: memberId },
    permissionSet: 'nr.member',
  });
  await access.database.transaction(async (connection) => {
    await access.joinProjects(connection, memberId, projects);
    await access.authorization.permissionSets
      .withTransaction(connection)
      .notifyAssignmentsChanged({ type: 'user', id: memberId });
  });
  const people = [actor, { id: memberId, name: MEMBER }];

  for (const [position, project] of projects.entries()) {
    for (const { tasks, records } of taskBatches(
      scale,
      position,
      project,
      people,
    ))
      await access.database.transaction(async (connection) => {
        // A hundred rows a statement: SQLite takes at most 500 in one insert.
        const insert = async (table: string, rows: object[]) => {
          for (let start = 0; start < rows.length; start += 100)
            await connection
              .repository(table)
              .createMany({ values: rows.slice(start, start + 100) as never });
        };
        await insert('nrTasks', tasks);
        await insert(
          'nrSnapshots',
          records.map(({ taskId: _, kind: __, ...row }) => row),
        );
      });
    // The next task a person creates continues the numbering (strategy-service.ts numberTask).
    await host.db.getRepository('nrSnapshots').create({
      values: {
        key: `task-numbers:${project}`,
        payload: { next: scale.tasksPerProject + 1 },
      },
    });
  }

  const knowledge: PerfState['knowledge'] = {};
  const keywords: PerfState['keywords'] = {};
  for (const [position, project] of projects.entries()) {
    knowledge[project] = [];
    for (let index = 0; index < scale.knowledgePerProject; index++) {
      const topic = TOPICS[index % TOPICS.length];
      const { item } = await (host.knowledge as unknown as KnowledgeAdd).add(
        project,
        {
          title: `Perf knowledge ${index + 1} · ${topic}`,
          text: `Performance baseline knowledge item ${index + 1} of project ${position + 1}, about the ${topic}.`,
          category: 'other',
        },
        actor.id,
      );
      knowledge[project].push(item.id);
    }
    const terms = Array.from(
      { length: scale.keywordsPerProject },
      (_, index) =>
        `perf ${TOPICS[index % TOPICS.length]} ${position + 1}-${index + 1}`,
    );
    for (let start = 0; start < terms.length; start += 500)
      await host.keywordService.saveQueries(project, {
        keywords: terms.slice(start, start + 500),
      });
    keywords[project] = terms.length;
    // The libraries a project shows are seeded on their first read.
    await host.taskExecution.playbooks.list(project);
  }
  await host.skills.list();
  await access.as(actor.id, async () => {
    await access.require('nrArticles', 'saveTarget', projects[0]);
    await host.articleTargets.saveFixture(projects[0], {
      revision: host.articleTargets.list(projects[0]).revision,
      // A placeholder credential the target is never called with.
      secret: `perf-${PERF_SEED}-placeholder`,
      target: {
        id: ARTICLE_TARGET,
        name: 'Perf CMS',
        kind: 'http',
        baseUrl: 'https://cms.p1.perf.example.test',
        locales: ['en'],
      },
    });
  });

  const profiles: string[] = [];
  for (const index of [1, 2])
    profiles.push(
      (
        await host.proxyProfiles.save({
          name: `Perf proxy ${index}`,
          url: `http://proxy${index}.perf.example.test:3128`,
        })
      ).id,
    );
  const keys: PerfState['keys'] = [];
  for (const person of people) {
    const key = await access.as(person.id, () =>
      runtime.keys!.create(person.id, {
        name: `Perf key ${person.name}`,
        type: 'personal',
        scope: {
          groups: {
            'nocoreach.business': { level: 'read', objects: projects },
          },
        },
      }),
    );
    keys.push({ id: String(key.key.id), ownerId: person.id });
  }
  const agent = await app.container.resolve(onlineAgentsToken).saveDefinition({
    name: 'Perf assistant',
    instructions: 'Performance baseline online agent.',
    enabled: false,
    model: null,
    revision: 0,
  });

  const state: PerfState = {
    version: 1,
    scale,
    actorId: actor.id,
    memberId,
    projects,
    knowledge,
    keywords,
    profiles,
    keys,
    onlineAgent: agent.id,
  };
  await host.db
    .getRepository('nrSnapshots')
    .create({ values: { key: PERF_MARKER, payload: state } });
  return state;
}

/** The manifest and the route parameters, rebuilt from the fixed generation and what the marker kept. */
async function outputOf(
  app: Application,
  state: PerfState,
  digest: ReturnType<typeof createHash>,
): Promise<{ manifest: PerformanceManifest; params: PerformanceParams }> {
  const people = [
    { id: state.actorId, name: (await initialAdministrator(app)).name },
    { id: state.memberId, name: MEMBER },
  ];
  const entities: PerformanceManifest['entities'] = {
    nrProjects: [],
    nrTasks: [],
    nrTaskRecords: [],
  };
  for (const [position, project] of state.projects.entries()) {
    entities.nrProjects.push({ id: project });
    for (const { tasks, records } of taskBatches(
      state.scale,
      position,
      project,
      people,
    )) {
      digest.update(JSON.stringify({ tasks, records }));
      for (const task of tasks) {
        const work = task.evidence.work as Work;
        entities.nrTasks.push({
          id: task.id,
          projectId: project,
          no: task.evidence.no as number,
          stage: stageOf((task.evidence.no as number) - 1),
          ownerId: work.humanOwnerId!,
          ...(work.delivery ? { article: 'draft' } : {}),
        });
      }
      for (const { id, taskId, kind } of records)
        entities.nrTaskRecords.push({ id, taskId, projectId: project, kind });
    }
  }
  entities.nrKnowledge = Object.entries(state.knowledge).flatMap(
    ([projectId, ids]) => ids.map((id) => ({ id, projectId })),
  );
  entities.nrSavedKeywords = Object.entries(state.keywords).map(
    ([projectId, count]) => ({
      id: `${projectId}:saved`,
      projectId,
      count,
    }),
  );
  entities.nrArticleTargets = [
    { id: ARTICLE_TARGET, projectId: state.projects[0] },
  ];
  entities.nrProxyProfiles = state.profiles.map((id) => ({ id }));
  entities.nrKeys = state.keys.map(({ id, ownerId }) => ({ id, ownerId }));
  entities.onlineAgents = [{ id: state.onlineAgent }];
  entities.roles = [{ id: PERF_ROLE }];
  const scheduleId = await analysisScheduleId(app);
  if (scheduleId)
    entities.schedules = [{ id: scheduleId, key: ANALYSIS_SCHEDULE }];

  const count = (stage: Stage) =>
    entities.nrTasks.filter((t) => t.stage === stage).length;
  const counts: Record<string, number> = {
    projects: entities.nrProjects.length,
    tasks: entities.nrTasks.length,
    tasksTodo: count('todo'),
    tasksDoing: count('doing'),
    tasksReview: count('review'),
    tasksDone: count('done'),
    articleDrafts: entities.nrTasks.filter((t) => t.article).length,
    taskRecords: entities.nrTaskRecords.length,
    knowledge: entities.nrKnowledge.length,
    savedKeywords: Object.values(state.keywords).reduce((a, b) => a + b, 0),
    proxyProfiles: entities.nrProxyProfiles.length,
    keys: entities.nrKeys.length,
    onlineAgents: 1,
  };
  const done = entities.nrTasks.find((t) => t.stage === 'done' && t.article)!;
  const params: Record<string, string> = {
    // A finished task that delivered an article draft: its page, its Results entry and its article reader.
    taskId: String(done.id),
    itemId: state.knowledge[state.projects[0]][0],
    roleKey: PERF_ROLE,
    memberId: state.memberId,
    ownerId: state.keys[0].ownerId,
    keyId: state.keys[0].id,
    profileId: state.profiles[0],
    onlineAgentId: state.onlineAgent,
  };
  const missing: Record<string, string> = {
    invitationId:
      'An invitation page opens only for the account it invites, by the link its one-time email carries; the baseline measures as the administrator and creates none.',
  };
  if (scheduleId) params.scheduleId = scheduleId;
  else
    missing.scheduleId =
      'The daily analysis schedule is defined only where the Scheduler plugin runs.';
  return {
    manifest: {
      scale: 'baseline',
      seed: PERF_SEED,
      counts,
      identities: [
        {
          id: state.actorId,
          key: 'administrator',
          role: 'root',
          source: 'existing',
        },
        {
          id: state.memberId,
          key: 'member',
          role: 'nr.member',
          source: 'generated',
        },
      ],
      projects: state.projects.map((id) => ({
        id,
        members: [state.actorId, state.memberId],
      })),
      entities,
    },
    params: { seed: PERF_SEED, scale: 'baseline', params, missing },
  };
}

export async function seedPerformanceData(
  app: Application,
  scale: PerfScale = PERF_SCALE,
): Promise<PerformanceSeedResult> {
  const started = performance.now();
  const { runtime, host, access } = runtimeOf(app);
  await runtime.ready;
  const existing = await readState(host);
  await assertPerformanceIsolation(host, existing);
  const state = existing ?? (await generate(app, scale));
  const digest = createHash('sha256');
  const { manifest, params } = await outputOf(app, state, digest);
  return {
    seed: PERF_SEED,
    digest: digest.digest('hex').slice(0, 16),
    durationMs: Math.round(performance.now() - started),
    reused: Boolean(existing),
    dialect: access.database.connection().dialect,
    counts: manifest.counts,
    manifest,
    params,
  };
}
