import { NavigationGuardProvider } from '@nocobase/app-client';
import {
  fireEvent,
  cleanup,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setDictionary } from '../../client/i18n';
import { TaskDraftProvider } from '../../client/pages/task-detail/drafts';
import { TaskDetail } from '../../client/pages/task-detail';
import type { TaskData } from '../../client/pages/task-execution-types';

// Accept and start (2026-10-24 user report, T-44): accepting an outline with a next playbook starts the new task and
// takes the person to it; the old task names it with where it stands; a new task that could not start says why.
const { action } = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock('../../client/lib/nocoreach-api', async (original) => {
  const module =
    await original<typeof import('../../client/lib/nocoreach-api')>();
  return {
    ...module,
    nocobaseClient: { ...module.nocobaseClient, action, wrapRequests: vi.fn() },
  };
});
vi.mock('../../client/pages/me', () => ({
  useMe: () => ({ me: { id: '1' }, can: () => true }),
}));
vi.mock('../../client/components/app-shell/nav-badges', () => ({
  refreshNavBadges: vi.fn(),
}));

const PLAYBOOKS = [
  {
    id: 'content-outline',
    name: '内容选题与大纲',
    kind: 'plan',
    category: 'create',
    steps: [
      { key: 'analyze', name: '写大纲', kind: 'analyze' },
      { key: 'accept', name: '审核', kind: 'review' },
    ],
    next: ['blog-post', 'new-doc'],
  },
  {
    id: 'blog-post',
    name: '写博客文章',
    kind: 'build',
    category: 'create',
    steps: [
      { key: 'change', name: '修改', kind: 'change' },
      { key: 'review', name: '审核', kind: 'review' },
    ],
  },
  {
    id: 'new-doc',
    name: '新建文档页',
    kind: 'build',
    category: 'create',
    steps: [
      { key: 'change', name: '修改', kind: 'change' },
      { key: 'review', name: '审核', kind: 'review' },
    ],
  },
];
const STAGES = [
  { key: 'analyze', name: '写大纲', kind: 'agent', mode: 'analyze' },
  { key: 'accept', name: '审核', kind: 'review' },
];
const OUTLINE = {
  id: 'outline-1',
  stepId: 'analyze',
  planVersion: 0,
  version: 1,
  content: '# 给 AI 概览补可引用问答页\n\n- 问题一',
  createdAt: '2026-10-24T02:00:00Z',
  createdBy: 'agent',
};
const NEXT_TITLE = '写博客文章：给 AI 概览补可引用问答页';

// T-43 on Studio: an accepted-outline task waiting at its review, before and after the hand-over.
function outlineTask(done = false): TaskData {
  return {
    task: {
      id: 43,
      title: '给 AI 概览补可引用问答页',
      brief: '',
      evidence: { no: 43 },
    },
    work: {
      revision: 6,
      stage: done ? 'done' : 'flow',
      plan: null,
      planVersion: 0,
      step: 0,
      stageIndex: done ? 2 : 1,
      humanOwnerId: '1',
      humanOwnerName: 'Super Admin',
      playbook: {
        id: 'content-outline',
        name: '内容选题与大纲',
        kind: 'plan',
        version: 3,
        next: ['blog-post', 'new-doc'],
      },
      flow: {
        id: 'content-outline',
        name: '内容选题与大纲',
        version: 3,
        stages: STAGES,
      },
      results: [
        done
          ? {
              ...OUTLINE,
              approvedAt: '2026-10-24T03:00:00Z',
              approvedBy: '1',
            }
          : OUTLINE,
      ],
      history: [],
      ...(done ? { nextTaskId: '44' } : {}),
    },
    runs: [],
    artifacts: [],
    reviews: [],
    related: done
      ? [
          {
            id: 44,
            no: 44,
            title: NEXT_TITLE,
            relation: 'next',
            state: 'doing',
          },
        ]
      : [],
    agent: {
      repo: null,
      online: true,
      agentId: 'codex',
      options: [{ id: 'codex', name: 'Codex' }],
    },
  } as unknown as TaskData;
}

// T-44 as it would wait when nothing could be decided for it: two Agents, no project default, no repository.
function waitingTask(): TaskData {
  return {
    task: {
      id: 44,
      title: NEXT_TITLE,
      brief: '',
      evidence: {
        no: 44,
        handoff: {
          taskId: '43',
          playbook: '内容选题与大纲',
          content: '# 给 AI 概览补可引用问答页',
        },
      },
    },
    work: {
      revision: 0,
      stage: 'plan',
      plan: null,
      planVersion: 0,
      step: 0,
      results: [],
      history: [],
      playbookId: 'new-doc',
      prevTaskId: '43',
      humanOwnerId: '1',
      humanOwnerName: 'Super Admin',
    },
    runs: [],
    artifacts: [],
    reviews: [],
    playbookDefault: 'new-doc',
    related: [
      {
        id: 43,
        no: 43,
        title: '给 AI 概览补可引用问答页',
        relation: 'prev',
        state: 'done',
      },
    ],
    agent: {
      repo: null,
      online: true,
      agentId: null,
      options: [
        { id: 'codex', name: 'Codex' },
        { id: 'claude', name: 'Claude Code' },
      ],
    },
  } as unknown as TaskData;
}

function Where() {
  const at = useLocation();
  return <output data-testid='at'>{at.pathname}</output>;
}
function taskView(data: TaskData) {
  return (
    <MemoryRouter initialEntries={[`/actions/${data.task.id}`]}>
      <NavigationGuardProvider>
        <TaskDraftProvider>
          <TaskDetail
            key={data.work.stageIndex}
            projectId={1}
            taskId={String(data.task.id)}
            initial={data}
          />
          <Where />
        </TaskDraftProvider>
      </NavigationGuardProvider>
    </MemoryRouter>
  );
}
function mount(data: TaskData) {
  return render(taskView(data));
}
const commands: Record<string, unknown>[] = [];
beforeEach(() => {
  setDictionary(null);
  commands.length = 0;
  action.mockReset();
  action.mockImplementation(
    (
      resource: string,
      command: string,
      init?: { body?: Record<string, unknown> },
    ) => {
      if (resource === 'nrPlaybooks')
        return Promise.resolve({ playbooks: PLAYBOOKS });
      if (command === 'members')
        return Promise.resolve([{ id: '1', name: 'Super Admin' }]);
      if (resource === 'nrTaskWork' && command === 'advance') {
        commands.push(init!.body!);
        return Promise.resolve(
          init?.body?.command === 'editStageOutput'
            ? atStep(1)
            : outlineTask(true),
        );
      }
      return Promise.resolve([]);
    },
  );
});
afterEach(() => cleanup());

test('Accept and start names the next playbook, hands the outline over and lands on the new task', async () => {
  const user = userEvent.setup();
  mount(outlineTask());
  const button = await screen.findByRole('button', {
    name: '接受并开始写博客文章',
  });
  await user.click(button);
  await vi.waitFor(() =>
    expect(screen.getByTestId('at').textContent).toBe('/actions/44'),
  );
  expect(commands).toEqual([
    expect.objectContaining({
      command: 'approveStage',
      stageKey: 'accept',
      artifactId: 'outline-1',
      next: 'blog-post',
    }),
  ]);
});

test('without a next playbook, accepting stays on the task', async () => {
  const user = userEvent.setup();
  mount(outlineTask());
  await user.click(await screen.findByRole('combobox', { name: '接着做' }));
  await user.click(await screen.findByRole('option', { name: '不接着做' }));
  await user.click(screen.getByRole('button', { name: '接受' }));
  await vi.waitFor(() => expect(commands).toHaveLength(1));
  expect(commands[0].next).toBeUndefined();
  expect(screen.getByTestId('at').textContent).toBe('/actions/43');
});

test('the old task names the task it was handed over to, with where it stands, in its card and its properties', async () => {
  const user = userEvent.setup();
  mount(outlineTask(true));
  const card = screen.getByRole('region', { name: '已完成' });
  const line = card.querySelector('[data-handed-over]') as HTMLElement;
  expect(line.textContent).toBe(`已交给 T-44 ${NEXT_TITLE}进行中`);
  const properties = screen.getByRole('complementary', { name: '属性' });
  const next = properties.querySelector('[data-related="next"]') as HTMLElement;
  expect(within(next).getByRole('button').textContent).toBe(
    `T-44${NEXT_TITLE}进行中`,
  );
  await user.click(
    within(line).getByRole('button', { name: `T-44 ${NEXT_TITLE}` }),
  );
  expect(screen.getByTestId('at').textContent).toBe('/actions/44');
});

test('a handed-over task that could not start says so, and marks the Agent and repository it is missing', async () => {
  mount(waitingTask());
  const card = screen.getByRole('region', { name: '等你处理' });
  expect(
    await within(card).findByText(
      '这个任务由“内容选题与大纲”交接而来，它交付的文档就是任务说明。下面有需要你先确定的内容，所以没有自动开始。',
    ),
  ).toBeVisible();
  expect(within(card).getByText('请先为任务选择 Agent。')).toBeVisible();
  const repo = card.querySelector(
    '[data-start-blocker="noRepository"]',
  ) as HTMLElement;
  expect(repo.textContent).toContain('还没有接入网站源码仓库');
  expect(
    within(repo).getByRole('button', { name: '去数据接入' }),
  ).toBeVisible();
  expect(
    within(card).getByRole('button', { name: '确定开始执行' }),
  ).toBeDisabled();
});

test('a handed-over task with nothing missing keeps the usual hand-over line', async () => {
  const data = waitingTask();
  data.agent = {
    repo: { repo: 'org/site', baseBranch: 'main' },
    online: true,
    agentId: 'codex',
    options: [{ id: 'codex', name: 'Codex' }],
  };
  mount(data);
  const card = screen.getByRole('region', { name: '等你处理' });
  expect(
    await within(card).findByText(
      '这个任务由“内容选题与大纲”交接而来，它交付的文档就是任务说明。Agent 尚未开始，请先阅读再开始。',
    ),
  ).toBeVisible();
  expect(card.querySelector('[data-start-blocker]')).toBeNull();
  expect(
    within(card).getByRole('button', { name: '确定开始执行' }),
  ).toBeEnabled();
});

// 2026-10-28 user report (T-49): a task started before its playbook gained Write blog post offered only the older
// next steps. The choice follows the playbook as it is now, its first step preselected.
test('the next steps are the playbook’s current ones, not the ones the task started with', async () => {
  const user = userEvent.setup();
  const data = outlineTask();
  data.work.playbook!.next = ['new-doc'];
  mount(data);
  await vi.waitFor(() =>
    expect(
      screen.getByRole('button', { name: '接受并开始写博客文章' }),
    ).toBeVisible(),
  );
  await user.click(screen.getByRole('combobox', { name: '接着做' }));
  expect(
    (await screen.findAllByRole('option')).map((o) => o.textContent),
  ).toEqual(['写博客文章', '新建文档页', '不接着做']);
});

// 2026-10-28 user report (T-51 on Studio): the button read "Accept and start optimize-page" while the playbook list was
// loading.
test('before the playbook list arrives, next steps are named, never shown as their ids', async () => {
  action.mockImplementation((resource: string, command: string) =>
    resource === 'nrPlaybooks'
      ? new Promise(() => undefined)
      : command === 'members'
        ? Promise.resolve([{ id: '1', name: 'Super Admin' }])
        : Promise.resolve([]),
  );
  const data = outlineTask();
  data.work.playbook!.next = ['custom-x', 'optimize-page', 'blog-post'];
  mount(data);
  const user = userEvent.setup();
  const button = await screen.findByRole('button', {
    name: '接受并开始优化现有页面',
  });
  expect(button).toBeVisible();
  await user.click(screen.getByRole('combobox', { name: '接着做' }));
  expect(
    (await screen.findAllByRole('option')).map((o) => o.textContent),
  ).toEqual(['优化现有页面', '写博客文章', '不接着做']);
  expect(document.body.textContent).not.toMatch(
    /custom-x|optimize-page|blog-post/,
  );
});

test('before the playbook list arrives, the start card names its playbook', async () => {
  action.mockImplementation((resource: string, command: string) =>
    resource === 'nrPlaybooks'
      ? new Promise(() => undefined)
      : command === 'members'
        ? Promise.resolve([{ id: '1', name: 'Super Admin' }])
        : Promise.resolve([]),
  );
  mount(waitingTask());
  const select = await screen.findByRole('combobox', { name: '做法' });
  expect(select).toHaveTextContent('新建文档页（推荐）');
  expect(select).not.toHaveTextContent('new-doc');
});

function atStep(index: number, kind: 'release' | 'publish' = 'publish') {
  const data = outlineTask();
  data.work.flow!.stages = [
    ...data.work.flow!.stages,
    { key: 'ship', name: 'Publish', kind },
  ];
  data.work.stageIndex = index;
  return data;
}

test('review and publishing drafts survive step changes and only a successful edit clears the review', async () => {
  const user = userEvent.setup();
  const view = mount(atStep(1));
  await user.click(await screen.findByRole('button', { name: '直接编辑' }));
  const editor = screen.getByRole('textbox', { name: '编辑内容' });
  fireEvent.change(editor, { target: { value: 'Edited outline' } });
  view.rerender(taskView(atStep(2)));
  const publish = screen.getByRole('button', { name: '确认已发布' });
  expect(publish).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: '发布说明' }), {
    target: { value: 'Release note' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '发布后的页面' }), {
    target: { value: 'https://example.org/' },
  });
  view.rerender(taskView(atStep(1)));
  expect(screen.getByRole('textbox', { name: '编辑内容' })).toHaveValue(
    'Edited outline',
  );
  const original = action.getMockImplementation()!;
  action.mockImplementation(
    (resource: string, method: string, init: unknown) =>
      method === 'advance'
        ? Promise.reject(new Error('Save failed'))
        : original(resource, method, init),
  );
  await user.click(screen.getByRole('button', { name: '保存修改' }));
  await screen.findByRole('alert');
  action.mockImplementation(original);
  expect(screen.getByRole('textbox', { name: '编辑内容' })).toHaveValue(
    'Edited outline',
  );
  await user.click(screen.getByRole('button', { name: '保存修改' }));
  await screen.findByRole('button', { name: '直接编辑' });
  expect(commands[0]).toMatchObject({
    command: 'editStageOutput',
    stageKey: 'accept',
    artifactId: OUTLINE.id,
    content: 'Edited outline',
  });
  view.rerender(taskView(atStep(2)));
  expect(screen.getByRole('textbox', { name: '发布说明' })).toHaveValue(
    'Release note',
  );
  expect(screen.getByRole('textbox', { name: '发布后的页面' })).toHaveValue(
    'https://example.org/',
  );
  await user.click(screen.getByRole('button', { name: '确认已发布' }));
  expect(commands[1]).toMatchObject({
    command: 'confirmPublish',
    stageKey: 'ship',
    note: 'Release note',
    url: 'https://example.org/',
  });
});

test('manual execution keeps its own record while reviewing another step', async () => {
  const user = userEvent.setup();
  const view = mount(atStep(0));
  await user.click(screen.getByRole('button', { name: '更多' }));
  await user.click(
    await screen.findByRole('menuitem', { name: '手动完成这一步' }),
  );
  fireEvent.change(screen.getByRole('textbox', { name: '分析结果' }), {
    target: { value: 'Manual analysis' },
  });
  view.rerender(taskView(atStep(1)));
  expect(screen.queryByRole('textbox', { name: '分析结果' })).toBeNull();
  view.rerender(taskView(atStep(0)));
  expect(screen.getByRole('textbox', { name: '分析结果' })).toHaveValue(
    'Manual analysis',
  );
  await user.click(screen.getByRole('button', { name: '记录并继续' }));
  expect(commands[0]).toMatchObject({
    command: 'recordManual',
    stageKey: 'analyze',
    content: 'Manual analysis',
  });
});

test.each([
  ['merge_failed', '再试一次', 'retryMerge'],
  ['merge_failed', '已手动发布', 'markMerged'],
  ['verifying', '我确认已上线', 'confirmLive'],
  ['not_seen', '再等 24 小时', 'waitLonger'],
  ['publish_failed', '重试', 'retryPublish'],
  ['publish_conflict', '重新审核', 'rebaseArticle'],
  ['export_late', '再等 24 小时', 'waitLonger'],
] as const)(
  '%s offers %s for the current release',
  async (state, name, command) => {
    const data = atStep(2, 'release');
    data.work.release = { state, note: '', pages: [] };
    if (state.startsWith('publish_') || state === 'export_late') {
      data.work.release.article = {
        targetId: 'blog',
        articleId: '42',
        conflict:
          state === 'publish_conflict'
            ? { reason: 'changed', at: OUTLINE.createdAt, fields: [] }
            : undefined,
      };
    }
    mount(data);
    await userEvent.setup().click(await screen.findByRole('button', { name }));
    expect(commands[0]).toMatchObject({ command, stageKey: 'ship' });
  },
);

test('a handoff puts the project language first when the article target supports it', async () => {
  const data = outlineTask();
  data.language = 'en';
  data.articleTargets = [
    {
      id: 'blog',
      name: 'Blog',
      kind: 'cms',
      locales: ['fr', 'en'],
      capabilities: { concurrency: 'version' },
    },
  ];
  mount(data);
  await screen.findByRole('combobox', { name: '主语言' });
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: '接受并开始写博客文章' }));
  expect(commands[0]).toMatchObject({
    next: 'blog-post',
    nextLocales: ['en', 'fr'],
  });
});

test('release review restores the note and sends it with the artifact approval', async () => {
  const user = userEvent.setup();
  const view = mount(atStep(1, 'release'));
  await user.click(screen.getByText('编辑发布说明'));
  fireEvent.change(screen.getByRole('textbox', { name: '发布说明' }), {
    target: { value: 'Publish guide' },
  });
  view.rerender(taskView(atStep(0, 'release')));
  view.rerender(taskView(atStep(1, 'release')));
  expect(screen.getByRole('textbox', { name: '发布说明' })).toHaveValue(
    'Publish guide',
  );
  await user.click(screen.getByRole('button', { name: /通过并(模拟)?发布/ }));
  expect(commands[0]).toMatchObject({
    command: 'approveStage',
    stageKey: 'accept',
    artifactId: OUTLINE.id,
    release: { note: 'Publish guide' },
  });
});
