import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TestI18nProvider,
  createTestI18nRuntime,
} from '@nocobase/i18n/testing';
import type { ReactNode } from 'react';
import { UserMenu } from '../../client/layouts/components/user-menu.tsx';
import enUS from '../../client/locales/en-US.js';
import { AppThemeProvider } from '../../client/theme/index.js';

const runtime = await createTestI18nRuntime({
  application: { namespace: '@nocobase/app-template-default', resources: enUS },
});

function I18n({ children }: { readonly children: ReactNode }) {
  return (
    <MemoryRouter>
      <TestI18nProvider runtime={runtime}>
        <AppThemeProvider>{children}</AppThemeProvider>
      </TestI18nProvider>
    </MemoryRouter>
  );
}

const { signOut, signedOut, showToast, resolveError } = vi.hoisted(() => ({
  resolveError: vi.fn(),
  signOut: vi.fn(),
  signedOut: vi.fn(),
  showToast: vi.fn(),
}));
vi.mock('@nocobase/app-plugin-authentication/client/actions', () => ({
  useAuthenticationErrorResolver: () => resolveError,
}));
vi.mock('@nocobase/app-client', async (original) => {
  const toaster = { show: showToast, close: vi.fn() };
  return {
    ...(await original<typeof import('@nocobase/app-client')>()),
    useClientApplication: () => ({ config: { get: () => 'page' } }),
    useApiClient: () => ({ request: vi.fn() }),
    useToaster: () => toaster,
  };
});
vi.mock('@nocobase/app-plugin-authentication/client', () => ({
  useAuthentication: () => ({
    client: { signOut },
    session: {
      user: { id: 'operator', name: 'Operator', email: 'operator@example.com' },
    },
    isPending: false,
    signedOut,
  }),
}));
vi.mock('../../client/layouts/components/language-switcher.js', () => ({
  LanguageSwitcher: () => null,
}));
// Your invitations is covered by tests/components/agent-setup.test.tsx and member-access.test.tsx.
vi.mock('../../client/pages/access/api.js', () => ({
  usePendingInvitationCount: () => 0,
}));

/**
 * Opens the account menu from the keyboard. A pointer opens it on hover and again on the press, one frame later, which
 * can reopen the menu after a test has already chosen an item and closed it.
 */
async function openAccountMenu(): Promise<void> {
  act(() => screen.getByRole('button', { name: 'Open account menu' }).focus());
  await userEvent.keyboard('{Enter}');
}

describe('account menu sign out', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addListener() {},
      removeListener() {},
    }));
    resolveError.mockReturnValue({ message: 'Localized authentication error' });
  });
  async function signOutFromMenu() {
    render(<UserMenu />, { wrapper: I18n });
    await openAccountMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
  }
  it('clears the session after successful sign-out', async () => {
    signOut.mockResolvedValue({ data: { success: true }, error: null });
    await signOutFromMenu();
    await waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
    expect(showToast).not.toHaveBeenCalled();
  });
  it('reports a rejected origin without pretending the session ended', async () => {
    signOut.mockResolvedValue({
      data: null,
      error: { status: 403, code: 'INVALID_ORIGIN' },
    });
    await signOutFromMenu();
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({
        type: 'error',
        title: 'Localized authentication error',
      }),
    );
    expect(resolveError).toHaveBeenCalledWith({
      status: 403,
      code: 'INVALID_ORIGIN',
    });
    expect(signedOut).not.toHaveBeenCalled();
    await openAccountMenu();
    expect(
      await screen.findByRole('menuitem', { name: 'Sign out' }),
    ).not.toHaveAttribute('aria-disabled', 'true');
  });
  it('reports network failures and allows retry', async () => {
    signOut.mockRejectedValue(new Error('Network unavailable'));
    await signOutFromMenu();
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(signedOut).not.toHaveBeenCalled();
  });
});
