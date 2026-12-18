import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import EditProfile from '../../client/pages/proxy-profiles/edit.js';
import { setDictionary } from '../../client/i18n/index.js';
import english from '../../shared/i18n/en.json';

type Guard = () => boolean | Promise<boolean>;
const { guards, navigate, request, confirmLeave } = vi.hoisted(() => ({
  guards: [] as Guard[],
  navigate: vi.fn(),
  request: vi.fn(),
  confirmLeave: vi.fn(),
}));
vi.mock('@nocobase/app-client', async (original) => ({
  ...(await original<typeof import('@nocobase/app-client')>()),
  useNavigationGuard: (guard: Guard) => guards.push(guard),
}));
vi.mock('react-router', () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ search: '' }),
  useParams: () => ({}),
}));
vi.mock('../../client/pages/proxy-profiles/api.js', async (original) => ({
  ...(await original<
    typeof import('../../client/pages/proxy-profiles/api.js')
  >()),
  proxyRequest: request,
}));
vi.mock('../../client/components/route-dialog.js', () => ({
  RouteDialog: ({
    children,
    footer,
  }: {
    children: ReactNode;
    footer: ReactNode;
  }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));
vi.mock('../../client/components/reach/confirm.js', () => ({
  confirmUnsavedLeave: confirmLeave,
}));
vi.mock('../../client/lib/toast.js', () => ({ toast: { success: vi.fn() } }));

// The guard the latest render registered decides every way out: Cancel, Close, Escape and browser back.
const leave = () => guards[guards.length - 1]();
const name = () => screen.getByLabelText(/^Name/);

function renderForm() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EditProfile />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  guards.length = 0;
  navigate.mockReset();
  request.mockReset();
  request.mockImplementation((action: string) =>
    Promise.resolve(action === 'capabilities' ? { mockEnabled: false } : {}),
  );
  confirmLeave.mockReset();
  setDictionary(english);
});
afterEach(cleanup);

it('leaves an unchanged form, or one typed back to how it opened, without asking', async () => {
  renderForm();
  expect(await leave()).toBe(true);
  fireEvent.change(name(), { target: { value: 'Office proxy' } });
  fireEvent.change(name(), { target: { value: '' } });
  expect(await leave()).toBe(true);
  expect(confirmLeave).not.toHaveBeenCalled();
});

it('asks before discarding typed input and stays when the answer is to keep editing', async () => {
  renderForm();
  fireEvent.change(name(), { target: { value: 'Office proxy' } });
  confirmLeave.mockResolvedValueOnce(false);
  expect(await leave()).toBe(false);
  expect(name()).toHaveProperty('value', 'Office proxy');
  confirmLeave.mockResolvedValueOnce(true);
  expect(await leave()).toBe(true);
  expect(confirmLeave).toHaveBeenCalledTimes(2);
});

it('closes after a successful save without asking, and keeps asking after a failed one', async () => {
  renderForm();
  fireEvent.change(name(), { target: { value: 'Office proxy' } });
  fireEvent.change(screen.getByLabelText(/^Proxy address/), {
    target: { value: 'http://proxy.example.com:7890' },
  });
  request.mockImplementationOnce(() =>
    Promise.reject(Object.assign(new Error('failed'), { status: 500 })),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('alert');
  confirmLeave.mockResolvedValueOnce(false);
  expect(await leave()).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
  expect(await leave()).toBe(true);
  expect(confirmLeave).toHaveBeenCalledTimes(1);
});
