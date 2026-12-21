import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { NavigationGuardProvider } from '@nocobase/app-client';
import {
  MemoryRouter,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from 'react-router';
import { useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { $t, connectLocale } from '../../client/i18n';
import locales from '../../client/locales';
import { SchemeManager } from '../../client/pages/analysis-rules/schemes';
import type { View } from '../../client/pages/analysis-rules/types';

vi.mock('../../client/hooks/use-business-access', () => ({
  useBusinessAccess: () => ({ can: true, isPending: false }),
}));

let disconnect: (() => void) | undefined;
afterEach(() => {
  cleanup();
  disconnect?.();
  disconnect = undefined;
});

const view = {
  schemeId: 's1',
  activeSchemeId: 's1',
  schemeName: 'Main',
  schemes: [{ id: 's1', name: 'Main' }],
  storeRevision: 'r1',
  revision: 'r1',
  rules: [],
} as unknown as View;

// What the page sees (inside the navigation guard) and where the router really is (outside it).
const where: {
  search: string;
  router: string;
  path: string;
  go?: NavigateFunction;
} = {
  search: '',
  router: '',
  path: '',
};
function Probe() {
  const { search } = useLocation(),
    go = useNavigate();
  useEffect(() => {
    where.search = search;
    where.go = go;
  });
  return null;
}
function RouterProbe() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    where.router = search;
    where.path = pathname;
  });
  return null;
}

// The page's rule editor: loading after Edit parameters was clicked, or open.
type Lock = { editing?: boolean; editLoading?: boolean };
let relock: (lock: Lock) => void = () => {};
async function show(
  entries: string[],
  execute = vi.fn(async () => view),
  lock: Lock = {},
) {
  const runtime = new I18nRuntime({
    defaultLocale: 'en-US',
    locales: ['en-US'],
    applicationNamespace: 'nocoreach',
  });
  runtime.registerApplicationNamespace('nocoreach', locales);
  await runtime.init();
  disconnect = connectLocale(runtime);
  const tree = ({ editing = false, editLoading = false }: Lock) => (
    <I18nProvider runtime={runtime}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <NavigationGuardProvider>
          <SchemeManager
            view={view}
            disabled={editing || editLoading}
            editing={editing}
            editLoading={editLoading}
            projectId={1}
            select={() => {}}
            execute={execute}
          />
          <Probe />
        </NavigationGuardProvider>
        <RouterProbe />
      </MemoryRouter>
    </I18nProvider>
  );
  const { rerender } = render(tree(lock));
  relock = (next) => rerender(tree(next));
  return execute;
}
const nameInput = () =>
  screen.getByRole('textbox', { name: new RegExp($t('analysisSchemes.name')) });
const dialogOpen = () =>
  screen.queryByRole('dialog', { name: $t('analysisSchemes.new') });
const cancelIn = (title: string) =>
  screen
    .getAllByRole('button', { name: $t('common.cancel') })
    .find((b) =>
      b
        .closest('[role="dialog"],[role="alertdialog"]')
        ?.textContent?.includes(title),
    )!;

it('reopens New scheme from its address after a refresh and keeps the page parameters on close', async () => {
  await show(['/rules?project=1&newScheme=1']);
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  fireEvent.click(cancelIn($t('analysisSchemes.new')));
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(where.search).toBe('?project=1');
});

it('opens New scheme on its own address and goes back to the page when closed unchanged', async () => {
  await show(['/rules?project=1']);
  fireEvent.click(
    screen.getByRole('button', { name: $t('analysisSchemes.new') }),
  );
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  expect(where.search).toBe('?project=1&newScheme=1');
  fireEvent.change(nameInput(), { target: { value: 'Draft' } });
  fireEvent.change(nameInput(), { target: { value: '' } });
  fireEvent.click(cancelIn($t('analysisSchemes.new')));
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(where.search).toBe('?project=1');
});

it('asks before Cancel throws away a typed name, and Keep editing keeps it', async () => {
  await show(['/rules?project=1&newScheme=1']);
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  fireEvent.change(nameInput(), { target: { value: 'Launch' } });
  fireEvent.click(cancelIn($t('analysisSchemes.new')));
  await screen.findByRole('alertdialog', {
    name: $t('common.discardUnsavedChanges'),
  });
  fireEvent.click(cancelIn($t('common.discardUnsavedChanges')));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(nameInput()).toHaveValue('Launch');
  expect(where.search).toBe('?project=1&newScheme=1');

  fireEvent.click(cancelIn($t('analysisSchemes.new')));
  fireEvent.click(
    await screen.findByRole('button', { name: $t('common.discard') }),
  );
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(where.search).toBe('?project=1');
});

it('asks before browser Back throws away a typed name', async () => {
  await show(['/rules?project=1', '/rules?project=1&newScheme=1']);
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  fireEvent.change(nameInput(), { target: { value: 'Launch' } });
  act(() => void where.go!(-1));
  await screen.findByRole('alertdialog', {
    name: $t('common.discardUnsavedChanges'),
  });
  expect(where.search).toBe('?project=1&newScheme=1');
  fireEvent.click(cancelIn($t('common.discardUnsavedChanges')));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(nameInput()).toHaveValue('Launch');
});

it('throws away a typed name when browser Back is confirmed', async () => {
  await show(['/rules?project=1', '/rules?project=1&newScheme=1']);
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  fireEvent.change(nameInput(), { target: { value: 'Launch' } });
  act(() => void where.go!(-1));
  fireEvent.click(
    await screen.findByRole('button', { name: $t('common.discard') }),
  );
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(where.router).toBe('?project=1');
});

it('leaves the address without asking once the new scheme is saved', async () => {
  const execute = await show(['/rules?project=1&newScheme=1']);
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  fireEvent.change(nameInput(), { target: { value: 'Launch' } });
  fireEvent.click(screen.getByRole('button', { name: $t('common.save') }));
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(execute).toHaveBeenCalledWith(
    'create',
    expect.objectContaining({ name: 'Launch' }),
  );
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(where.search).toBe('?project=1');
});

it('holds browser Back while a new scheme is being saved, then leaves the dialog once', async () => {
  let finish: (value: View) => void = () => {};
  const execute = vi.fn(
    () => new Promise<View>((resolve) => (finish = resolve)),
  );
  await show(['/home', '/rules?project=1'], execute);
  fireEvent.click(
    screen.getByRole('button', { name: $t('analysisSchemes.new') }),
  );
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  fireEvent.change(nameInput(), { target: { value: 'Launch' } });
  fireEvent.click(screen.getByRole('button', { name: $t('common.save') }));
  await waitFor(() => expect(execute).toHaveBeenCalled());

  act(() => void where.go!(-1));
  // Back is refused without a question and the address comes back to the dialog.
  await waitFor(() => expect(where.router).toBe('?project=1&newScheme=1'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(nameInput()).toHaveValue('Launch');

  await act(async () => finish(view));
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(where.path).toBe('/rules');
  expect(where.router).toBe('?project=1');
});

it('leaves an open rule editor alone when Forward returns to New scheme', async () => {
  await show(['/rules?project=1&newScheme=1'], undefined, { editing: true });
  await waitFor(() => expect(where.router).toBe('?project=1'));
  expect(dialogOpen()).toBeNull();
});

it('waits while Edit parameters loads, then drops New scheme once the editor opens', async () => {
  await show(['/rules?project=1&newScheme=1'], undefined, {
    editLoading: true,
  });
  // Forward arrived while the rule was loading: nothing covers the page and the address is kept for now.
  await act(async () => {});
  expect(dialogOpen()).toBeNull();
  expect(where.router).toBe('?project=1&newScheme=1');

  act(() => relock({ editing: true }));
  await waitFor(() => expect(where.router).toBe('?project=1'));
  expect(dialogOpen()).toBeNull();
});

it('opens New scheme as usual when Edit parameters fails to load', async () => {
  await show(['/rules?project=1&newScheme=1'], undefined, {
    editLoading: true,
  });
  await act(async () => {});
  expect(dialogOpen()).toBeNull();

  act(() => relock({}));
  await screen.findByRole('dialog', { name: $t('analysisSchemes.new') });
  expect(nameInput()).toBeEnabled();
  fireEvent.click(cancelIn($t('analysisSchemes.new')));
  await waitFor(() => expect(dialogOpen()).toBeNull());
  expect(where.router).toBe('?project=1');
});
