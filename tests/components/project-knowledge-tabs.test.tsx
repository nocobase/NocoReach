import '@testing-library/jest-dom/vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import english from '../../shared/i18n/en.json';
import { setDictionary } from '../../client/i18n';
import { mountProjectKnowledge } from '../fixtures/project-knowledge-routes';

const { action, project } = vi.hoisted(() => ({
  action: vi.fn(),
  project: {
    id: 1,
    name: 'Example',
    memory: {
      brand: 'Example builds business apps.',
      product: 'Core and Studio.',
    },
  },
}));
vi.mock('../../client/hooks/use-business-access', () => ({
  useBusinessAccess: () => ({ can: true }),
}));
vi.mock('../../client/pages/reach-data', () => ({
  useProject: () => ({ project }),
  useUnsavedWarning: () => {},
}));
vi.mock('../../client/lib/nocoreach-api', () => ({
  nocobaseClient: { action, wrapRequests: () => {} },
  resolvePortalUrl: (p: string) => p,
  getPortalBase: () => '/',
}));

const items = [
  {
    id: 'a1',
    title: 'Competitor pricing',
    category: 'competitor',
    kind: 'text',
    chars: 1200,
    summary: 'Plans and prices',
    addedAt: '2026-10-15T00:00:00Z',
  },
  {
    id: 'b2',
    title: 'Customer interview',
    category: 'customer',
    kind: 'file',
    fileName: 'interview.docx',
    chars: 800,
    summary: 'What customers said',
    addedAt: '2026-10-13T00:00:00Z',
  },
];
const suggestion = {
  id: 's1',
  section: 'product',
  label: '产品',
  text: 'A CLI ships with it.',
  reason: 'New docs pages',
  examples: ['CLI reference'],
  source: 'site',
  at: '2026-10-19T00:00:00Z',
};
beforeEach(() => {
  action.mockImplementation(async (resource: string, command: string) => {
    if (resource === 'nrKnowledge' && command === 'list') return { items };
    if (resource === 'nrKnowledge' && command === 'get')
      return { text: 'Full text of the material.' };
    if (resource === 'nrMemory')
      return {
        running: null,
        aiReady: true,
        draft: null,
        lastCheck: { at: '2026-10-19T00:00:00Z', ok: true, added: 1 },
        suggestions: [suggestion],
      };
    return {};
  });
});
afterEach(() => {
  setDictionary(null);
  cleanup();
  vi.clearAllMocks();
});

test('opens 记忆 from /project, keeps the query and moves between tabs through the URL', async () => {
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project?projectId=1');
  const memoryTab = await screen.findByRole('link', { name: /记忆/ });
  expect(router.state.location.pathname).toBe('/project/memory');
  expect(router.state.location.search).toBe('?projectId=1');
  expect(router.state.historyAction).toBe('REPLACE');
  expect(memoryTab).toHaveAttribute('aria-current', 'page');
  // The pending suggestions are counted on the tab.
  expect(
    await within(memoryTab).findByText('1 条更新建议'),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: /知识库/ }));
  expect(
    await screen.findByRole('table', { name: '知识库资料' }),
  ).toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/project/knowledge');
  // The knowledge tab's own search stays in its URL and is dropped on the way back to 记忆.
  await user.type(
    screen.getByRole('textbox', { name: '搜索知识库' }),
    'pricing',
  );
  expect(new URLSearchParams(router.state.location.search).get('q')).toBe(
    'pricing',
  );
  expect(screen.getAllByRole('row')).toHaveLength(2);
  await user.click(screen.getByRole('link', { name: /记忆/ }));
  expect(router.state.location.search).toBe('?projectId=1');
  await router.navigate(-1);
  expect(
    await screen.findByRole('table', { name: '知识库资料' }),
  ).toBeInTheDocument();
});

test('one Edit opens every item in a dialog and sends only what changed', async () => {
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project/memory');
  // Rows carry no edit buttons of their own; an empty item says so.
  await screen.findAllByText('受众');
  const audience = document.querySelector<HTMLElement>(
    '[data-memory-item="audience"]',
  )!;
  expect(within(audience).getByText('未填写')).toBeInTheDocument();
  expect(within(audience).queryByRole('button')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '编辑' }));
  expect(router.state.location.pathname).toBe('/project/memory/edit');
  const dialog = await screen.findByRole('dialog', { name: '编辑记忆' });
  const product = within(dialog).getByRole('textbox', { name: /^产品/ });
  expect(product).toHaveValue('Core and Studio.');
  expect(within(dialog).getByRole('button', { name: '保存' })).toBeDisabled();
  await user.clear(product);
  await user.type(product, 'Core, Studio and the CLI.');
  await user.type(
    within(dialog).getByRole('textbox', { name: /^受众/ }),
    'Business teams',
  );
  await user.click(within(dialog).getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(router.state.location.pathname).toBe('/project/memory');
  expect(action).toHaveBeenCalledWith('nrKnowledge', 'saveMemory', {
    method: 'POST',
    // Only the changed items: the server merges them into what is saved now.
    body: {
      projectId: '1',
      sections: {
        product: 'Core, Studio and the CLI.',
        audience: 'Business teams',
      },
    },
    unwrap: 'data',
  });
});

test('asks before closing edited memory and keeps it open on cancel', async () => {
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project/memory/edit');
  const dialog = await screen.findByRole('dialog', { name: '编辑记忆' });
  await user.type(
    within(dialog).getByRole('textbox', { name: /^品牌基础/ }),
    ' More.',
  );
  await user.click(within(dialog).getByRole('button', { name: '取消' }));
  const ask = await screen.findByRole('alertdialog');
  await user.click(within(ask).getByRole('button', { name: '取消' }));
  expect(router.state.location.pathname).toBe('/project/memory/edit');
  expect(
    action.mock.calls.filter(([, command]) => command === 'saveMemory'),
  ).toHaveLength(0);
});

const sources = {
  urls: ['https://example.com/', 'https://example.com/pricing'],
  custom: false,
  auto: ['https://example.com/', 'https://example.com/pricing'],
  items: [
    {
      id: 'a1',
      title: 'Competitor pricing',
      category: 'competitor',
      addedAt: '',
    },
    {
      id: 'b2',
      title: 'Customer interview',
      category: 'customer',
      addedAt: '',
    },
  ],
  itemIds: ['a1', 'b2'],
  itemsCustom: false,
  autoItemIds: ['a1', 'b2'],
};
function withSources(value: typeof sources) {
  const base = action.getMockImplementation()!;
  action.mockImplementation(async (resource: string, command: string, o) =>
    resource === 'nrMemory' && command === 'sources'
      ? value
      : base(resource, command, o),
  );
}

test('generating shows the pages and materials to read; an untouched choice stays automatic', async () => {
  withSources(sources);
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project/memory');
  await user.click(
    await screen.findByRole('button', { name: '根据官网和资料生成' }),
  );
  expect(router.state.location.pathname).toBe('/project/memory/generate');
  const dialog = await screen.findByRole('dialog', {
    name: '根据官网和资料生成记忆',
  });
  expect(
    await within(dialog).findByRole('link', {
      name: 'https://example.com/pricing',
    }),
  ).toBeInTheDocument();
  expect(within(dialog).getByText('自动选择')).toBeInTheDocument();
  expect(within(dialog).getByText('最新的资料')).toBeInTheDocument();
  expect(
    within(dialog).getByRole('checkbox', { name: 'Competitor pricing' }),
  ).toBeChecked();
  await user.click(within(dialog).getByRole('button', { name: '开始生成' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(action).toHaveBeenCalledWith(
    'nrMemory',
    'draft',
    expect.objectContaining({
      body: { projectId: '1', urls: null, itemIds: null },
    }),
  );
});

test('pages and materials can be changed before generating, and the change is sent', async () => {
  withSources(sources);
  const user = userEvent.setup();
  await mountProjectKnowledge('/project/memory/generate');
  const dialog = await screen.findByRole('dialog', {
    name: '根据官网和资料生成记忆',
  });
  await user.click(
    await within(dialog).findByRole('button', {
      name: '移除 https://example.com/pricing',
    }),
  );
  const input = within(dialog).getByRole('textbox', {
    name: '添加网页',
  });
  await user.type(input, 'http://docs.example.com/');
  await user.click(within(dialog).getByRole('button', { name: '添加' }));
  expect(within(dialog).getByRole('alert')).toHaveTextContent(
    '请填一个完整的 https 网址',
  );
  await user.clear(input);
  await user.type(input, 'https://docs.example.com/guide{Enter}');
  expect(
    within(dialog).getByRole('link', {
      name: 'https://docs.example.com/guide',
    }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole('button', { name: '恢复自动选择' }),
  ).toBeInTheDocument();
  await user.click(
    within(dialog).getByRole('checkbox', { name: 'Customer interview' }),
  );
  await user.click(within(dialog).getByRole('button', { name: '开始生成' }));
  await waitFor(() =>
    expect(action).toHaveBeenCalledWith(
      'nrMemory',
      'draft',
      expect.objectContaining({
        body: {
          projectId: '1',
          urls: ['https://example.com/', 'https://docs.example.com/guide'],
          itemIds: ['a1'],
        },
      }),
    ),
  );
  // A started draft closes the changed dialog without asking to discard it.
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

test('opens a material in a drawer by its URL and deletes it from there', async () => {
  const user = userEvent.setup();
  const router = await mountProjectKnowledge(
    '/project/knowledge?category=customer',
  );
  expect(
    await screen.findByRole('link', { name: 'Customer interview' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Competitor pricing' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Customer interview' }));
  expect(router.state.location).toMatchObject({
    pathname: '/project/knowledge/b2',
    search: '?category=customer',
  });
  const drawer = await screen.findByRole('dialog', {
    name: 'Customer interview',
  });
  expect(
    await within(drawer).findByText('Full text of the material.'),
  ).toBeInTheDocument();
  await user.click(within(drawer).getByRole('button', { name: '删除' }));
  const ask = await screen.findByRole('alertdialog');
  await user.click(within(ask).getByRole('button', { name: '删除' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(router.state.location).toMatchObject({
    pathname: '/project/knowledge',
    search: '?category=customer',
  });
  expect(action).toHaveBeenCalledWith(
    'nrKnowledge',
    'remove',
    expect.objectContaining({ body: { projectId: '1', itemId: 'b2' } }),
  );
});

test('clears the search and category from the toolbar', async () => {
  const user = userEvent.setup();
  const router = await mountProjectKnowledge(
    '/project/knowledge?category=customer&q=interview',
  );
  expect(
    await screen.findByRole('link', { name: 'Customer interview' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '清除筛选' }));
  expect(router.state.location.search).toBe('');
  expect(
    screen.getByRole('link', { name: 'Competitor pricing' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '清除筛选' }),
  ).not.toBeInTheDocument();
});

test('a material that no longer exists says so', async () => {
  await mountProjectKnowledge('/project/knowledge/gone');
  expect(
    await screen.findByRole('dialog', { name: '资料不存在' }),
  ).toBeInTheDocument();
});

test('accepts a suggestion and shows its examples behind the ⓘ', async () => {
  const user = userEvent.setup();
  await mountProjectKnowledge('/project/memory');
  const region = await screen.findByRole('region', { name: '更新建议' });
  // The suggestions stay folded under their line until Review opens them.
  expect(within(region).getByText('1 条更新建议')).toBeInTheDocument();
  expect(within(region).queryByText('A CLI ships with it.')).toBeNull();
  await user.click(within(region).getByRole('button', { name: '查看' }));
  expect(within(region).getByText('A CLI ships with it.')).toBeInTheDocument();
  // The status line reads "Updated", with Check now beside it in the same line.
  expect(
    within(region).getByText('更新于 10-19 · 1 条建议'),
  ).toBeInTheDocument();
  expect(
    within(region).getByRole('button', { name: '立即检查' }),
  ).toBeEnabled();
  await user.click(within(region).getByRole('button', { name: '补充' }));
  await waitFor(() =>
    expect(action).toHaveBeenCalledWith(
      'nrMemory',
      'accept',
      expect.objectContaining({ body: { projectId: '1', ids: ['s1'] } }),
    ),
  );
});

test('the summary names the empty items and each one leads to its row', async () => {
  const user = userEvent.setup();
  await mountProjectKnowledge('/project/memory');
  const summary = await waitFor(() =>
    document.querySelector<HTMLElement>('[data-memory-summary]')!,
  );
  expect(summary).toHaveTextContent(/^还没填：受众、/);
  expect(within(summary).queryByRole('button', { name: '产品' })).toBeNull();
  await user.click(within(summary).getByRole('button', { name: '受众' }));
  const audience = document.querySelector<HTMLElement>(
    '[data-memory-item="audience"]',
  )!;
  expect(audience).toHaveAttribute('data-highlight', 'true');
  expect(audience).toHaveFocus();
});

test('the tabs and their dialogs follow a language change in place', async () => {
  await mountProjectKnowledge('/project/memory/edit');
  expect(await screen.findByText(/还没填/)).toBeInTheDocument();
  expect(
    await screen.findByRole('dialog', { name: '编辑记忆' }),
  ).toBeInTheDocument();
  act(() => setDictionary(english));
  expect(await screen.findByText(/Not filled yet/)).toBeInTheDocument();
  expect(
    screen.getByRole('dialog', { name: 'Edit memory' }),
  ).toBeInTheDocument();
});

test('ticking a material away and back keeps the automatic choice; a refused start keeps the dialog open', async () => {
  withSources(sources);
  const base = action.getMockImplementation()!;
  action.mockImplementation(async (resource: string, command: string, o) => {
    if (resource === 'nrMemory' && command === 'draft')
      throw new Error('正在生成或检查记忆，请等它结束后再试');
    return base(resource, command, o);
  });
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project/memory/generate');
  const material = await screen.findByRole('checkbox', {
    name: 'Customer interview',
  });
  await user.click(material);
  expect(screen.getAllByRole('button', { name: '恢复自动选择' })).toHaveLength(
    1,
  );
  await user.click(material);
  expect(
    screen.queryByRole('button', { name: '恢复自动选择' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '开始生成' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '正在生成或检查记忆，请等它结束后再试',
  );
  expect(router.state.location.pathname).toBe('/project/memory/generate');
  expect(action).toHaveBeenCalledWith(
    'nrMemory',
    'draft',
    expect.objectContaining({
      body: { projectId: '1', urls: null, itemIds: null },
    }),
  );
});

// The question before dropping changes, and the answer.
async function answerDiscard(
  user: ReturnType<typeof userEvent.setup>,
  discard: boolean,
) {
  const ask = await screen.findByRole('alertdialog', {
    name: '放弃未保存的修改？',
  });
  await user.click(
    within(ask).getByRole('button', { name: discard ? '放弃' : '取消' }),
  );
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
  );
}

test('leaving a changed generate dialog asks first: Cancel, Close, Escape and Back keep the changes until discarded', async () => {
  withSources(sources);
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project/memory');
  await user.click(
    await screen.findByRole('button', { name: '根据官网和资料生成' }),
  );
  const dialog = await screen.findByRole('dialog', {
    name: '根据官网和资料生成记忆',
  });
  const material = await within(dialog).findByRole('checkbox', {
    name: 'Customer interview',
  });
  expect(material).toBeChecked();
  await user.click(material);
  // Cancel, then keep editing: the dialog stays with the changed choice.
  await user.click(within(dialog).getByRole('button', { name: '取消' }));
  await answerDiscard(user, false);
  expect(router.state.location.pathname).toBe('/project/memory/generate');
  expect(material).not.toBeChecked();
  // The close button and Escape ask the same way.
  await user.click(within(dialog).getByRole('button', { name: /关闭|Close/ }));
  await answerDiscard(user, false);
  await user.keyboard('{Escape}');
  await answerDiscard(user, false);
  expect(router.state.location.pathname).toBe('/project/memory/generate');
  expect(material).not.toBeChecked();
  // The browser's Back asks too; discarding leaves without generating.
  act(() => void router.navigate(-1));
  await answerDiscard(user, true);
  await waitFor(() =>
    expect(router.state.location.pathname).toBe('/project/memory'),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(action).not.toHaveBeenCalledWith(
    'nrMemory',
    'draft',
    expect.anything(),
  );
});

test('an unchanged or restored generate dialog closes without asking; a typed page address counts as a change', async () => {
  withSources(sources);
  const user = userEvent.setup();
  const router = await mountProjectKnowledge('/project/memory/generate');
  let dialog = await screen.findByRole('dialog', {
    name: '根据官网和资料生成记忆',
  });
  const material = await within(dialog).findByRole('checkbox', {
    name: 'Customer interview',
  });
  await user.click(material);
  await user.click(material);
  await user.click(within(dialog).getByRole('button', { name: '取消' }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe('/project/memory'),
  );
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  await act(() => router.navigate('/project/memory/generate'));
  dialog = await screen.findByRole('dialog', {
    name: '根据官网和资料生成记忆',
  });
  await user.type(
    await within(dialog).findByRole('textbox', { name: '添加网页' }),
    'https://docs.example.com/',
  );
  await user.click(within(dialog).getByRole('button', { name: '取消' }));
  await answerDiscard(user, true);
  await waitFor(() =>
    expect(router.state.location.pathname).toBe('/project/memory'),
  );
});

// Whether the browser would ask before leaving the application (Back to another website, reload, closing the tab).
function browserAsks() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

test('leaving the application from a changed generate dialog makes the browser ask, until restored or started', async () => {
  withSources(sources);
  const user = userEvent.setup();
  await mountProjectKnowledge('/project/memory/generate');
  const dialog = await screen.findByRole('dialog', {
    name: '根据官网和资料生成记忆',
  });
  const material = await within(dialog).findByRole('checkbox', {
    name: 'Customer interview',
  });
  expect(browserAsks()).toBe(false);
  await user.click(material);
  expect(browserAsks()).toBe(true);
  // Staying on the page keeps the changed choice.
  expect(material).not.toBeChecked();
  await user.click(material);
  expect(browserAsks()).toBe(false);
  await user.type(
    within(dialog).getByRole('textbox', { name: '添加网页' }),
    'https://docs.example.com/',
  );
  expect(browserAsks()).toBe(true);
  await user.click(within(dialog).getByRole('button', { name: '开始生成' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(browserAsks()).toBe(false);
});

function withTopics(topics: string[]) {
  const memory = project.memory as Record<string, unknown>;
  memory.topics = topics;
  return () => delete memory.topics;
}

test('Followed topics sit below Competitors as chips, with the sources that search them and the cost per topic', async () => {
  const restore = withTopics(['workflow automation', 'internal tools']);
  try {
    await mountProjectKnowledge('/project/memory');
    const row = await waitFor(() =>
      document.querySelector<HTMLElement>('[data-memory-item="topics"]')!,
    );
    expect(row.previousElementSibling?.getAttribute('data-memory-item')).toBe(
      'competitors',
    );
    expect(
      [...row.querySelectorAll('[data-topic]')].map((x) => x.textContent),
    ).toEqual(['workflow automation', 'internal tools']);
    expect(row.querySelector('[data-topic-sources]')).toHaveTextContent(
      'Reddit、Hacker News、YouTube、趋势、GitHub 热点、AI 问题都按这些话题找讨论和热点 · 每个话题每月约 $0.56 的 DataForSEO 费用',
    );
    expect(within(row).queryByText('请删减到 10 个')).not.toBeInTheDocument();
    // Filled topics leave the list of empty items.
    const summary = document.querySelector('[data-memory-summary]')!;
    expect(summary).toHaveTextContent(/^还没填：/);
    expect(
      within(summary as HTMLElement).queryByRole('button', {
        name: '关注的话题',
      }),
    ).toBeNull();
  } finally {
    restore();
  }
});

test('more than ten topics moved from the sources are all kept, and the page asks to trim them', async () => {
  const restore = withTopics(
    Array.from({ length: 12 }, (_, i) => `topic ${i + 1}`),
  );
  try {
    await mountProjectKnowledge('/project/memory');
    const row = await waitFor(() =>
      document.querySelector<HTMLElement>('[data-memory-item="topics"]')!,
    );
    expect(row.querySelectorAll('[data-topic]')).toHaveLength(12);
    expect(within(row).getByText('请删减到 10 个')).toBeInTheDocument();
    expect(row.querySelector('[data-topic="topic 11"]')).toHaveClass(
      'border-dashed',
    );
  } finally {
    restore();
  }
});

test('topics are edited as tags in the Memory dialog: Enter adds, × removes, only the list is sent', async () => {
  const restore = withTopics(['workflow automation', 'internal tools']);
  try {
    const user = userEvent.setup();
    const router = await mountProjectKnowledge(
      '/project/memory/edit?field=topics',
    );
    const dialog = await screen.findByRole('dialog', { name: '编辑记忆' });
    const input = within(dialog).getByRole('textbox', { name: /^关注的话题/ });
    // Opened from a source page's Edit in Memory, the field has the focus.
    await waitFor(() => expect(input).toHaveFocus());
    await user.type(input, 'Low code{Enter}');
    await user.type(input, 'low-code{Enter}');
    await user.type(input, 'x{Enter}');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      '话题“x”不能用',
    );
    await user.clear(input);
    await user.click(
      within(dialog).getByRole('button', { name: '移除 internal tools' }),
    );
    expect(
      [...dialog.querySelectorAll('[data-topic]')].map((x) => x.textContent),
    ).toEqual(['workflow automation', 'Low code']);
    await user.click(within(dialog).getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/project/memory'),
    );
    expect(action).toHaveBeenCalledWith('nrKnowledge', 'saveMemory', {
      method: 'POST',
      body: { projectId: '1', topics: ['workflow automation', 'Low code'] },
      unwrap: 'data',
    });
  } finally {
    restore();
  }
});

test('a topic the weekly check found is offered with its evidence, under the suggestions', async () => {
  const base = action.getMockImplementation()!;
  action.mockImplementation(async (resource: string, command: string, o) =>
    resource === 'nrMemory' && command === 'status'
      ? {
          running: null,
          aiReady: true,
          draft: null,
          lastCheck: { at: '2026-10-19T00:00:00Z', ok: true, added: 1 },
          suggestions: [
            {
              id: 't1',
              section: 'topics',
              label: '关注的话题',
              text: 'AI agents',
              reason: '3 new popular repositories carry this topic',
              examples: ['acme/agent-kit'],
              source: 'signals',
              at: '2026-10-19T00:00:00Z',
            },
          ],
        }
      : base(resource, command, o),
  );
  const user = userEvent.setup();
  await mountProjectKnowledge('/project/memory');
  const region = await screen.findByRole('region', { name: '更新建议' });
  await user.click(within(region).getByRole('button', { name: '查看' }));
  const card = await waitFor(() =>
    region.querySelector<HTMLElement>('[data-suggestion="t1"]')!,
  );
  expect(card).toHaveTextContent('关注的话题AI agents');
  expect(card).toHaveTextContent(
    '市场信号 · 3 new popular repositories carry this topic',
  );
  await user.click(within(card).getByRole('button', { name: '补充' }));
  await waitFor(() =>
    expect(action).toHaveBeenCalledWith(
      'nrMemory',
      'accept',
      expect.objectContaining({ body: { projectId: '1', ids: ['t1'] } }),
    ),
  );
});
