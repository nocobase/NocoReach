import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NavigationGuardProvider } from '@nocobase/app-client';
import { MemoryRouter, useLocation } from 'react-router';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { $t, setDictionary } from '../../client/i18n';
import SkillsPage from '../../client/pages/skills';
import type { Skill } from '../../client/pages/skill-model';

// Skills on a phone: each Skill is a card, New skill has its own address, asks before throwing input away and marks
// its required fields.

vi.mock('../../client/hooks/use-business-access', () => ({
  useBusinessAccess: () => ({ can: true, isPending: false }),
}));
vi.mock('../../client/pages/reach-data', () => ({
  useProject: () => ({ project: { id: 1, name: 'Example' } }),
  useUnsavedWarning: () => {},
}));
const { action } = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock('../../client/lib/nocoreach-api', () => ({
  nocobaseClient: { wrapRequests: () => {}, action },
  resolvePortalUrl: (p: string) => p,
  getPortalBase: () => '/',
}));
vi.mock('../../client/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const skill: Skill = {
  id: 'seo-title',
  name: 'seo-title',
  description: 'Use for page titles.',
  files: [{ path: 'example.md', chars: 10 }] as unknown as Skill['files'],
  chars: 1,
  enabled: true,
  createdAt: '2026-10-01',
  updatedAt: '2026-10-01',
};
let wide = false;
beforeEach(() => {
  setDictionary(null);
  wide = false;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  action.mockReset();
  action.mockImplementation(async (resource: string, op: string) => {
    if (resource === 'nrSkills' && op === 'list')
      return { revision: 1, skills: [skill] };
    if (resource === 'nrPlaybooks') return { revision: 1, playbooks: [] };
    throw new Error(`Unexpected mock ${resource}/${op}`);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const where = { search: '' };
function Probe() {
  const { search } = useLocation();
  useEffect(() => {
    where.search = search;
  });
  return null;
}
const show = (entry = '/skills') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <NavigationGuardProvider>
        <SkillsPage />
        <Probe />
      </NavigationGuardProvider>
    </MemoryRouter>,
  );
const newSkill = () => screen.queryByRole('dialog');
const dialogCancel = () =>
  within(screen.getByRole('dialog')).getByRole('button', {
    name: $t('common.cancel'),
  });

it('shows each Skill as a card with its switch on a phone and keeps the table on a wide screen', async () => {
  show();
  const card = (
    await screen.findByRole('button', { name: 'seo-title', exact: true })
  ).closest('li')!;
  expect(document.querySelector('table')).toBeNull();
  expect(
    within(card).getByRole('switch', {
      name: $t('skills.enableProjectValue', { 0: 'seo-title' }),
    }),
  ).toBeVisible();
  expect(within(card).getByText('Use for page titles.')).toBeVisible();
  cleanup();
  wide = true;
  show();
  expect(
    (
      await screen.findByRole('button', { name: 'seo-title', exact: true })
    ).closest('tr'),
  ).not.toBeNull();
});

it('lets a long playbook name wrap inside its card', async () => {
  action.mockImplementation(async (resource: string, op: string) => {
    if (resource === 'nrSkills' && op === 'list')
      return { revision: 1, skills: [skill] };
    if (resource === 'nrPlaybooks')
      return {
        revision: 1,
        playbooks: [
          {
            id: 'long',
            name: 'PERFORMANCE MARKETING AND SEO BENCHMARKS',
            steps: [{ key: 'a', name: 'Write', skills: ['seo-title'] }],
          },
        ],
      };
    throw new Error(`Unexpected mock ${resource}/${op}`);
  });
  show();
  const tag = await screen.findByText(
    'PERFORMANCE MARKETING AND SEO BENCHMARKS',
  );
  expect(tag.closest('li')).not.toBeNull();
  expect(tag).toHaveClass('max-w-full', 'whitespace-normal');
});

it('opens New skill on its own address, reopens it from there and keeps the other parameters on close', async () => {
  show('/skills?project=1');
  await userEvent.click(
    await screen.findByRole('button', { name: $t('skills.newSkill') }),
  );
  expect(newSkill()).toBeVisible();
  expect(where.search).toBe('?project=1&new=1');
  cleanup();
  show('/skills?project=1&new=1');
  expect(await screen.findByRole('dialog')).toBeVisible();
  await userEvent.click(dialogCancel());
  await waitFor(() => expect(newSkill()).toBeNull());
  expect(where.search).toBe('?project=1');
});

it('asks before throwing away typed input and keeps it when the person stays', async () => {
  show('/skills?new=1');
  const name = await screen.findByRole('textbox', {
    name: (n) => n.startsWith($t('common.name')),
  });
  await userEvent.type(name, 'draft');
  await userEvent.click(dialogCancel());
  const ask = await screen.findByRole('alertdialog');
  await userEvent.click(
    within(ask).getByRole('button', { name: $t('common.cancel') }),
  );
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(name).toHaveValue('draft');
  expect(where.search).toBe('?new=1');
  await userEvent.click(dialogCancel());
  await userEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: $t('common.discard'),
    }),
  );
  await waitFor(() => expect(newSkill()).toBeNull());
  expect(where.search).toBe('');
});

// Back to another document, a refresh or closing the tab never reaches the application's guard; the browser asks.
const leavingAsks = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

it('has the browser ask before leaving the document with typed input, and not once it is discarded', async () => {
  show('/skills?new=1');
  const name = await screen.findByRole('textbox', {
    name: (n) => n.startsWith($t('common.name')),
  });
  expect(leavingAsks()).toBe(false);
  await userEvent.type(name, 'draft');
  expect(leavingAsks()).toBe(true);
  await userEvent.click(dialogCancel());
  await userEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: $t('common.discard'),
    }),
  );
  await waitFor(() => expect(newSkill()).toBeNull());
  expect(leavingAsks()).toBe(false);
});

it('marks the required fields of New skill', async () => {
  show('/skills?new=1');
  await screen.findByRole('dialog');
  for (const label of [
    $t('common.name'),
    $t('skills.whenUse'),
    $t('skills.how'),
  ]) {
    // A field's name also holds the hint below it.
    const field = screen.getByRole('textbox', {
      name: (n) => n.startsWith(label),
    });
    expect(field).toHaveAttribute('aria-required', 'true');
    expect(field.closest('label')).toHaveTextContent(`${label} *`);
  }
});
