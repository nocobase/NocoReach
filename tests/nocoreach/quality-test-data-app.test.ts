// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createAppTest } from '@nocobase/app-testing/server';
import { signIn } from '@nocobase/app-plugin-authentication/testing';
import { expect, it } from 'vitest';
import { createStandaloneServer } from '../../server/standalone.js';
import { boardState } from '../../server/nocoreach/execution/model.js';
import { nocoReachToken } from '../../server/providers/nocoreach.js';
import {
  seedQualityData,
  type QualityManifest,
} from '../../server/test-data/quality/seed.js';

const origin = 'http://127.0.0.1:13999';
const password = 'quality-test-password';
const test = createAppTest({
  scope: 'test',
  createServer: createStandaloneServer,
  config: {
    app: {
      publicOrigin: origin,
      testData: 'quality',
      testDataPassword: password,
    },
    auth: { trustedOrigins: [origin, 'http://localhost'] },
    secrets: { keys: [{ version: 1, key: randomBytes(32).toString('hex') }] },
  },
});

const json = { 'content-type': 'application/json', origin };

test('builds the quality dataset at startup, matching what the API enforces', async ({
  app,
  testApp,
}) => {
  const file = app.paths.storage('quality/manifest.json');
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const manifest = JSON.parse(await readFile(file, 'utf8')) as QualityManifest;
  const identity = (key: string) => {
    const found = manifest.identities.find((i) => i.key === key);
    if (!found) throw new Error(`No ${key} identity.`);
    return found;
  };
  const keys = manifest.identities.map((i) => i.key);
  expect(keys).toEqual([
    'administrator',
    'reachAdmin',
    'member',
    'memberPeer',
    'viewer',
    'otherMember',
    'outsider',
  ]);
  expect(JSON.stringify(manifest)).not.toContain(password);
  expect(manifest.disposableIdentities).toHaveLength(8);

  // Grants are read from the permission sets: a role on its holder's projects reaches only the records naming them.
  expect(identity('member').grants).toEqual(
    expect.arrayContaining([
      'nrMembers.me',
      'nrTaskWork.get.member',
      'nrTaskWork.command.moveWork.member',
      'nrKnowledge.get.member',
      'agents.agents/view',
    ]),
  );
  for (const grant of [
    'nrTaskWork.get',
    'nrKnowledge.edit.member',
    'nrMembers.manage',
    'page:mail.workspace/access',
  ])
    expect(identity('member').grants).not.toContain(grant);
  expect(identity('viewer').grants).toContain('nrTaskWork.get.member');
  expect(identity('viewer').grants).not.toContain(
    'nrTaskWork.command.moveWork.member',
  );
  expect(identity('reachAdmin').grants).toEqual(
    expect.arrayContaining(['nrKnowledge.edit', 'nrTaskWork.get']),
  );
  // The administrator holds the framework's documented actions too, so the scan has a positive control for them.
  expect(identity('administrator').grants).toEqual(
    expect.arrayContaining([
      'nrKnowledge.edit',
      'agents.agents/view',
      'page:mail.workspace/access',
      'settings:mail.admin/manage',
      'mail:mail.management/view',
    ]),
  );
  // Not a NocoReach member: refused on the Agents routes as well (server/access/plugin-boundary.ts).
  expect(identity('outsider').grants).toEqual([]);

  // The lists follow from the roles, memberships and task ownership; the loop below proves them against the API.
  const lists = (entity: string, project: string) =>
    manifest.protected
      .filter(
        (p) =>
          p.entity === entity &&
          (entity === 'nrProjects'
            ? p.id === project
            : manifest.entities[entity].some(
                (row) => row.id === p.id && row.projectId === project,
              )),
      )
      .map(({ read, write }) => ({ read, write }));
  const [alpha, beta] = manifest.projects.map((p) => p.id);
  const alphaReaders = [
    'administrator',
    'reachAdmin',
    'member',
    'memberPeer',
    'viewer',
  ];
  expect(lists('nrProjects', alpha)[0].read).toEqual(alphaReaders);
  expect(lists('nrTasks', alpha)).toEqual([
    { read: alphaReaders, write: ['administrator', 'reachAdmin', 'member'] },
  ]);
  expect(lists('nrKnowledge', alpha)).toEqual([
    { read: alphaReaders, write: ['administrator', 'reachAdmin'] },
  ]);
  expect(lists('nrTasks', beta)).toEqual([
    {
      read: ['administrator', 'reachAdmin', 'otherMember'],
      write: ['administrator', 'reachAdmin'],
    },
  ]);

  // A comment is the one task command open to every member who works on the project's tasks, not only the owner.
  const commenters: Record<string, string[]> = {
    [alpha]: ['administrator', 'reachAdmin', 'member', 'memberPeer'],
    [beta]: ['administrator', 'reachAdmin', 'otherMember'],
  };

  const sessions = new Map<string, Awaited<ReturnType<typeof signIn>>>();
  for (const key of keys)
    sessions.set(
      key,
      await signIn(testApp, { email: identity(key).signIn.email, password }),
    );
  // The manifest as Studio's permission scan reads it (quality-dimension-permissions/scan/method.md): every identity
  // signs in through the described password sign-in, each record has one entry for every operation, and every key
  // naming an operation matches one the API document describes.
  const { password: described } = manifest.authentication;
  const placeholders = [
    ...JSON.stringify(described.body).matchAll(/\{(\w+)\}/g),
  ].map((m) => m[1]);
  for (const person of [
    ...manifest.identities,
    ...manifest.disposableIdentities,
  ])
    for (const field of placeholders.filter((f) => f !== 'password'))
      expect(person.signIn, `${person.username} signs in`).toHaveProperty(
        field,
      );
  const signedIn = await testApp.request(described.path.replace(/^\/api/, ''), {
    method: described.method,
    headers: json,
    body: JSON.stringify(
      JSON.parse(
        JSON.stringify(described.body).replace(
          /\{(\w+)\}/g,
          (_, field: string) =>
            field === 'password'
              ? password
              : String(identity('member').signIn[field as 'username']),
        ),
      ),
    ),
  });
  expect(signedIn.status).toBe(200);
  expect(manifest.protected.every((p) => !('on' in p))).toBe(true);
  expect(new Set(manifest.protected.map((p) => p.id)).size).toBe(
    manifest.protected.length,
  );
  for (const p of manifest.protected)
    for (const key of [...p.read, ...p.write]) expect(keys).toContain(key);
  const document = (await (
    await sessions.get('administrator')!.fetch('/swagger')
  ).json()) as {
    paths: Record<string, Record<string, { 'x-cli'?: { action?: string } }>>;
  };
  const operations = Object.entries(document.paths).flatMap(([path, item]) =>
    Object.keys(item).map((method) => ({
      method: method.toUpperCase(),
      path,
      action: item[method]?.['x-cli']?.action,
    })),
  );
  const matches = (key: string) => {
    const [method, path] = /^[A-Z]+ /.test(key)
      ? [key.slice(0, key.indexOf(' ')), key.slice(key.indexOf(' ') + 1)]
      : [undefined, key];
    return operations.some(
      (op) =>
        (!method || op.method === method) &&
        (path.endsWith('*')
          ? op.path.startsWith(path.slice(0, -1))
          : op.path === path),
    );
  };
  for (const key of [
    ...Object.keys(manifest.bindings.paths),
    ...[...manifest.conditions, ...manifest.mismatches].flatMap((e) => e.on),
  ])
    expect(matches(key), `${key} names a documented operation`).toBe(true);
  // A grant is a documented action or a NocoReach action, `.member` where it reaches only the holder's projects.
  const documented = new Set(operations.map((op) => op.action).filter(Boolean));
  for (const { key, grants } of manifest.identities)
    for (const grant of grants)
      expect(
        documented.has(grant) || /^nr\w+\.[\w.]+$/.test(grant),
        `${key}: ${grant}`,
      ).toBe(true);

  const host = app.container.resolve(nocoReachToken).plugin as unknown as {
    taskExecution: {
      view(project: string, task: string): Promise<{ work: never }>;
    };
  };

  for (const record of manifest.protected) {
    const project = manifest.entities[record.entity].find(
      (row) => row.id === record.id,
    );
    const projectId =
      record.entity === 'nrProjects' ? record.id : project!.projectId;
    for (const key of keys) {
      const person = sessions.get(key)!;
      {
        // Only the project list has a GET read; tasks and knowledge are read with a POST body.
        const read = record.readBack
          ? await person.fetch(record.readBack.replace(/^\/api/, ''))
          : await person.fetch(
              record.entity === 'nrTasks'
                ? '/nocoreach/nrTaskWork/get'
                : '/nocoreach/nrKnowledge/get',
              {
                method: 'POST',
                headers: json,
                body: JSON.stringify(
                  record.entity === 'nrTasks'
                    ? { projectId, taskId: record.id }
                    : { projectId, itemId: record.id },
                ),
              },
            );
        const text = await read.text();
        // A project list answers every member; the boundary is which projects it holds.
        const sees = read.ok && text.includes(record.markers[0]);
        expect(sees, `${key} reading ${record.entity} ${record.id}`).toBe(
          record.read.includes(key),
        );
      }
      if (record.entity === 'nrTasks')
        for (const command of ['moveWork', 'comment'] as const) {
          const { work } = await host.taskExecution.view(projectId, record.id);
          const { revision } = work as { revision: number };
          // Moving a task to the column it is in changes nothing once the move is allowed; a comment is added.
          const write = await person.fetch('/nocoreach/nrTaskWork/advance', {
            method: 'POST',
            headers: json,
            body: JSON.stringify({
              projectId,
              taskId: record.id,
              command,
              requestId: randomUUID(),
              revision,
              ...(command === 'moveWork'
                ? { state: boardState(work) }
                : { comment: record.markers[0] }),
            }),
          });
          expect(
            write.ok,
            `${key} ${command} on task ${record.id}: ${write.status}`,
          ).toBe(
            command === 'moveWork'
              ? record.write.includes(key)
              : commenters[projectId].includes(key),
          );
        }
      if (record.entity === 'nrKnowledge') {
        // Removing an item that does not exist reaches the not-found answer only past the permission check.
        const write = await person.fetch('/nocoreach/nrKnowledge/remove', {
          method: 'POST',
          headers: json,
          body: JSON.stringify({ projectId, itemId: 'not-an-item' }),
        });
        expect(
          write.status === 404,
          `${key} removing knowledge in ${projectId}: ${write.status}`,
        ).toBe(record.write.includes(key));
      }
    }
  }

  // The sample records: each route parameter opens a page whose read answers with the record (PM-2970).
  const { params, entities } = manifest;
  expect(Object.keys(params).sort()).toEqual([
    'invitationId',
    'itemId',
    'keyId',
    'memberId',
    'onlineAgentId',
    'ownerId',
    'profileId',
    'roleKey',
    'scheduleId',
    'taskId',
  ]);
  expect(Object.keys(manifest.missing)).toEqual([
    '/actions/:taskId/article',
    '/member-invitations/:invitationId',
  ]);
  const stages = Object.fromEntries(
    await Promise.all(
      entities.nrTasks.map(async (row) => {
        const { work } = await host.taskExecution.view(row.projectId, row.id);
        expect(boardState(work), `task ${row.id}`).toBe(row.stage);
        return [row.stage, row.id];
      }),
    ),
  );
  expect(Object.keys(stages).sort()).toEqual([
    'doing',
    'done',
    'review',
    'todo',
  ]);
  expect(params.taskId).toBe(stages.done);
  const member = sessions.get('member')!;
  const administrator = sessions.get('administrator')!;
  const read = async (
    person: typeof member,
    path: string,
    body?: Record<string, unknown>,
  ) => {
    const response = await person.fetch(
      path,
      body
        ? { method: 'POST', headers: json, body: JSON.stringify(body) }
        : undefined,
    );
    expect(response.status, `reading ${path}`).toBe(200);
    return response.text();
  };
  const results = await read(member, '/nocoreach/nrTaskWork/results', {
    projectId: alpha,
  });
  expect(results).toContain(params.taskId);
  expect(
    await read(member, '/nocoreach/nrTaskWork/result', {
      projectId: alpha,
      taskId: params.taskId,
    }),
  ).toContain('QUALITY-7301-TASK-MEMBER-DONE');
  const strategy = await read(member, '/nocoreach/nrStrategy/state', {
    projectId: alpha,
    view: 'page',
  });
  for (const { marker } of entities.analyses)
    expect(strategy).toContain(marker);
  expect(strategy).toContain(entities.analysisSources[0].id);
  expect(
    await read(member, '/nocoreach/nrArticles/targets', { projectId: alpha }),
  ).toContain(entities.nrArticleTargets[0].id);
  expect(
    await read(administrator, '/nocoreach/nrProxyProfiles/list', {}),
  ).toContain(params.profileId);
  expect(await read(administrator, '/nocoreachAccess/invitations')).toContain(
    params.invitationId,
  );
  expect(
    await read(
      member,
      `/nocoreachKeys/history?keyId=${params.keyId}&ownerId=${params.ownerId}`,
    ),
  ).toContain('"action":"key.create"');
  expect(await read(administrator, '/onlineAgents/definitions')).toContain(
    params.onlineAgentId,
  );
  expect(await read(administrator, '/scheduler/schedules')).toContain(
    params.scheduleId,
  );
  expect(
    await read(administrator, `/nocoreachAccess/roles/${params.roleKey}`),
  ).toContain(params.roleKey);

  // A second start on the same database writes nothing new.
  const again = await seedQualityData(app, password);
  expect(again.reused).toBe(true);
  expect(again.manifest).toEqual(manifest);
  // Every identity signs in and probes every record, and the repeat start reads every grant again: slow on CI runners.
}, 120000);

test('refuses a database holding business data it did not write', async ({
  app,
}) => {
  await app.container.resolve(nocoReachToken).plugin.projects.create({
    name: 'A real project',
    domain: 'real.example.test',
  });
  await expect(seedQualityData(app, password)).rejects.toThrow(
    /isolated database without other business data \(nrProjects\)/,
  );
});

it('refuses to start the dataset outside an isolated instance', async () => {
  const { default: TestDataProvider } =
    await import('../../server/test-data/provider.js');
  const start = (settings: Record<string, unknown>) => {
    const values: Record<string, unknown> = {
      'app.testData': 'quality',
      'app.publicOrigin': origin,
      'drive.disks.local.driver': 'fs',
      'app.testDataPassword': password,
      ...settings,
    };
    const app = {
      config: { get: (key: string) => values[key] },
      container: { has: () => false },
    };
    return new TestDataProvider(app as never).ready();
  };
  await expect(start({ 'app.testData': undefined })).resolves.toBeUndefined();
  await expect(
    start({ 'app.publicOrigin': 'https://reach.example.com' }),
  ).rejects.toThrow(/127\.0\.0\.1/);
  await expect(
    start({ 'app.publicOrigin': 'http://127.0.0.1' }),
  ).rejects.toThrow(/explicit port/);
  await expect(start({ 'app.sampleData': true })).rejects.toThrow(
    /sampleData=false/,
  );
  await expect(start({ 'drive.disks.local.driver': 's3' })).rejects.toThrow(
    /driver=fs/,
  );
  await expect(start({ 'app.testDataPassword': 'short' })).rejects.toThrow(
    /QUALITY_SEED_PASSWORD/,
  );
  // The performance dataset passes the same isolation checks, and needs no password.
  await expect(
    start({
      'app.testData': 'perf',
      'app.publicOrigin': 'https://reach.example.com',
    }),
  ).rejects.toThrow(/127\.0\.0\.1/);
});
