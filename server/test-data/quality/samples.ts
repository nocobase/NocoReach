/**
 * The quality dataset's sample records beyond the permission ladder (PM-2970): what a page reached by an id needs to be
 * non-empty. In the first project, owned by the person who owns its task: tasks in progress, waiting for review and
 * done with a deliverable (the Results entry), two days of daily analysis citing a public source, an article
 * publishing target; and application-wide a proxy profile, a pending invitation, a personal API key and an online
 * agent. All are created through NocoReach's own services except the analyses, written as the daily analysis stores
 * them (strategy-service.ts), because running one needs collected data and a model.
 *
 * Nothing here reaches the network: the publishing target is never checked, the proxy profile is never selected, the
 * online agent is disabled and has no model, and the invitation goes to an account at example.test, by the in-app
 * channel or an email channel when one is configured.
 */
import { randomUUID } from 'node:crypto';
import type { Application } from '@nocobase/app-server/application';
import type { DemoHost } from '../../nocoreach/demo-data/host.js';
import type { TaskService } from '../../nocoreach/execution/service.js';
import { slimBatch } from '../../nocoreach/analysis-evidence.js';
import { ANALYSIS_SCHEDULE } from '../../nocoreach/schedule-management.js';
import { nocoReachToken } from '../../providers/nocoreach.js';
import { manualTasksToken } from '../../providers/manual-tasks.js';
import { onlineAgentsToken } from '../../providers/online-agents.js';
import type { AppIdentityConfig } from '@nocobase/app-server/config';
import { QUALITY_SEED } from './identities.js';

export type SampleStage = 'doing' | 'review' | 'done';

export interface QualitySamples {
  project: string;
  owner: string;
  tasks: { id: string; stage: SampleStage }[];
  result: { taskId: string; artifactId: string };
  /** Calendar days (UTC) of the latest analysis and the one before it, newest first. */
  analyses: string[];
  source: string;
  target: string;
  profile: string;
  invitation: { id: string; invitee: string };
  key: { id: string; owner: string };
  onlineAgent: string;
}

type Host = DemoHost & {
  taskExecution: TaskService;
  articleTargets: {
    list(project: string): { revision: number };
    save(project: string, values: Record<string, unknown>): Promise<unknown>;
  };
  proxyProfiles: { save(input: unknown): Promise<{ id: string }> };
};

export const sampleMarker = (kind: string, name: string) =>
  `QUALITY-${QUALITY_SEED}-${kind.toUpperCase()}-${name.toUpperCase()}`;

const ARTICLE_TARGET = 'quality-cms';
const SOURCE = 'quality-public-page';
const day = (at: Date) => at.toISOString().slice(0, 10);

/** One daily analysis as the strategy state keeps it: an observation, one opportunity, and the source it read. */
function analysisBatch(project: string, at: Date, domain: string) {
  const generatedAt = at.toISOString();
  const name = `${project}-${day(at)}`;
  return {
    generatedAt,
    observations: [sampleMarker('analysis', name)],
    sourceReviews: [
      {
        sourceId: SOURCE,
        reason: sampleMarker('source', name),
        result: 'opportunity',
      },
    ],
    evidence: {
      capturedAt: generatedAt,
      availableThrough: day(at),
      periodDays: 28,
      publicSources: [
        {
          id: SOURCE,
          title: sampleMarker('source', project),
          url: `https://${domain}/`,
          kind: 'page',
          capturedAt: generatedAt,
          warnings: [],
        },
      ],
      signals: {
        computedAt: generatedAt,
        coverage: {},
        missing: [],
        items: [],
      },
      searchQueries: [],
      pages: [],
      industryCandidates: [],
      limitations: [],
    },
    items: [
      {
        id: randomUUID(),
        title: sampleMarker('opportunity', name),
        observation: sampleMarker('opportunity', name),
        meaning: sampleMarker('opportunity', name),
        evidenceText: sampleMarker('opportunity', name),
        limitation: '',
        suggestion: sampleMarker('opportunity', name),
        objective: sampleMarker('opportunity', name),
        source: SOURCE,
        sources: [SOURCE],
        category: 'content',
        priority: 'medium',
        lifecycle: 'evergreen',
        target: `https://${domain}/`,
        firstSeenAt: generatedAt,
        updatedAt: generatedAt,
      },
    ],
  };
}

export async function generateSamples(
  app: Application,
  input: {
    project: string;
    domain: string;
    owner: { key: string; id: string; name: string };
    administrator: string;
    invitee: string;
  },
): Promise<QualitySamples> {
  const runtime = app.container.resolve(nocoReachToken);
  const host = runtime.plugin as unknown as Host;
  const access = host.db.access!;
  const { project, domain, owner } = input;
  const manual = app.container.resolve(manualTasksToken);
  const command = async (
    taskId: string,
    values: Record<string, unknown> & { command: string },
  ) => {
    const { work } = await host.taskExecution.view(project, taskId);
    await host.taskExecution.update(
      project,
      { taskId, requestId: randomUUID(), revision: work.revision, ...values },
      owner.id,
      owner.name,
    );
  };
  const tasks: QualitySamples['tasks'] = [];
  let result: QualitySamples['result'] | undefined;
  for (const stage of ['doing', 'review', 'done'] as const) {
    const title = sampleMarker('task', `${owner.key}-${stage}`);
    const { id } = await manual.create(
      { id: owner.id, name: owner.name, sessionId: `quality-${QUALITY_SEED}` },
      {
        projectId: project,
        requestId: randomUUID(),
        title,
        description: title,
        attachmentIds: [],
      },
    );
    // A simple content task: its scope confirmed by its owner, which puts it in progress with one step to deliver.
    await command(id, {
      command: 'startSimple',
      kind: 'content',
      scope: title,
    });
    if (stage !== 'doing') {
      await command(id, {
        command: 'saveResult',
        content: sampleMarker('deliverable', `${owner.key}-${stage}`),
      });
      const { work } = await host.taskExecution.view(project, id);
      if (work.boardState !== 'review' && stage === 'review')
        await command(id, { command: 'moveWork', state: 'review' });
      if (stage === 'done') {
        const artifactId = String(work.results[0]!.id);
        await command(id, { command: 'approveResult', artifactId });
        await command(id, {
          command: 'recordExecution',
          note: sampleMarker('receipt', owner.key),
        });
        await command(id, {
          command: 'verify',
          outcome: 'met',
          note: sampleMarker('verification', owner.key),
        });
        result = { taskId: id, artifactId };
      }
    }
    tasks.push({ id, stage });
  }

  // Two days of daily analysis: today's batch and yesterday's, kept slim in the history as the analysis keeps it.
  const now = new Date();
  const earlier = new Date(now.getTime() - 86_400_000);
  const snapshots = host.db.getRepository('nrSnapshots');
  const key = `strategy:${project}`;
  const existing = (await snapshots.findOne({ filter: { key } })) as {
    id: unknown;
    get(name: string): unknown;
  } | null;
  const state = {
    revision: 0,
    goal: null,
    proposals: [],
    ...((existing?.get('payload') as object | undefined) ?? {}),
    insights: analysisBatch(project, now, domain),
    insightHistory: [slimBatch(analysisBatch(project, earlier, domain))],
  };
  state.revision += 1;
  if (existing)
    await snapshots.update({
      filterByTk: existing.id,
      values: { payload: state },
    });
  else await snapshots.create({ values: { key, payload: state } });

  // The administrator configures the application: publishing target, proxy profile, invitation and online agent.
  const administrator = input.administrator;
  await access.as(administrator, async () => {
    await access.require('nrArticles', 'saveTarget', project);
    await host.articleTargets.save(project, {
      revision: host.articleTargets.list(project).revision,
      // A placeholder credential the target is never called with.
      secret: sampleMarker('secret', 'cms'),
      target: {
        id: ARTICLE_TARGET,
        name: sampleMarker('target', 'cms'),
        kind: 'http',
        baseUrl: `https://cms.${domain}`,
        locales: ['en'],
      },
    });
  });
  const profile = await host.proxyProfiles.save({
    name: sampleMarker('profile', 'proxy'),
    url: `http://proxy.${domain}:3128`,
  });
  const identity = app.config.get<AppIdentityConfig>('app');
  const invitation = await access.as(administrator, () =>
    runtime.invitations!.create(
      administrator,
      `${input.invitee.toLowerCase()}@example.test`,
      ['nr.member'],
      identity?.publicOrigin ?? 'http://localhost',
      [project],
    ),
  );
  const agent = await app.container.resolve(onlineAgentsToken).saveDefinition({
    name: sampleMarker('agent', 'online'),
    instructions: sampleMarker('agent', 'online'),
    enabled: false,
    model: null,
    revision: 0,
  });
  // The owner's own key, read-only on the project; its secret is discarded.
  const created = await access.as(owner.id, () =>
    runtime.keys!.create(owner.id, {
      name: sampleMarker('key', owner.key),
      type: 'personal',
      scope: {
        groups: { 'nocoreach.business': { level: 'read', objects: [project] } },
      },
    }),
  );

  return {
    project,
    owner: owner.key,
    tasks,
    result: result!,
    analyses: [day(now), day(earlier)],
    source: SOURCE,
    target: ARTICLE_TARGET,
    profile: profile.id,
    invitation: { id: invitation.invitationId, invitee: input.invitee },
    key: { id: String(created.key.id), owner: owner.key },
    onlineAgent: agent.id,
  };
}

/** The daily analysis schedule's id, by which Schedules opens it. */
export async function analysisScheduleId(
  app: Application,
): Promise<string | undefined> {
  const row = await app.container
    .resolve(nocoReachToken)
    .workflows.definition(ANALYSIS_SCHEDULE);
  return row?.id === undefined ? undefined : String(row.id);
}
