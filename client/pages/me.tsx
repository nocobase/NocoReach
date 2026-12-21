/* eslint-disable react-refresh/only-export-components -- provider, gates and their existing companion hooks are intentionally colocated */
import { $t } from '#i18n';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { usePermissionGeneration } from '#hooks/use-permission-generation';
import { MemberProjectsContext } from '#hooks/member-projects';
import { UserRoundX } from 'lucide-react';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { Button } from '#components/ui/button';
import { Link } from 'react-router';
import { ListSkeleton, LoadError } from '#components/reach/states';
import { usePendingInvitationCount } from './access/api';

// NocoReach membership remains an application policy; the official provider owns session invalidation.
export type Role = 'admin' | 'member';
export type Me = {
  id: string;
  name: string;
  role: Role | null;
  /** The projects this person belongs to. */
  projects: readonly string[];
};
type MeState = { me?: Me; error?: string; reload: () => void };
const Context = createContext<MeState | null>(null);

export function MeProvider({ children }: PropsWithChildren): ReactNode {
  const { session, isPending } = useAuthentication();
  const revision = usePermissionGeneration();
  if (isPending || !session) return null;
  // A new session or permission revision cannot render the previous member or retain its page state.
  const key = JSON.stringify([session.user.id, session.session.id, revision]);
  return (
    <MemberProvider key={key} userId={session.user.id}>
      {children}
    </MemberProvider>
  );
}

function MemberProvider({
  children,
  userId,
}: PropsWithChildren<{ userId: string }>): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    attempt: number;
    me?: Me;
    error?: string;
  }>();
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void api
      .action<Partial<Me>>('nrMembers', 'me', {
        method: 'POST',
        body: {},
        unwrap: 'data',
        signal: controller.signal,
      })
      .then((value) => {
        if (
          !value ||
          String(value.id ?? '') !== userId ||
          (value.role !== 'admin' &&
            value.role !== 'member' &&
            value.role !== null)
        ) {
          throw new Error('me.membershipResponseInvalidTryAgain');
        }
        if (active)
          setState({
            attempt,
            me: {
              id: userId,
              name: String(value.name ?? ''),
              role: value.role ?? null,
              projects: Array.isArray(value.projects)
                ? value.projects.map(String)
                : [],
            },
          });
      })
      .catch(() => {
        if (active)
          setState({
            attempt,
            error: 'me.unableCheckNocoreachAccessRight',
          });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt, userId]);
  const current = state?.attempt === attempt ? state : undefined;
  const projects = current?.me?.projects;
  const membership = useMemo(
    () => ({
      pending: !current,
      projects: projects ? new Set(projects) : undefined,
    }),
    [current, projects],
  );
  return (
    <Context.Provider
      value={{
        me: current?.me,
        error: current?.error,
        reload: () => setAttempt((value) => value + 1),
      }}
    >
      <MemberProjectsContext.Provider value={membership}>
        {children}
      </MemberProjectsContext.Provider>
    </Context.Provider>
  );
}

// A task's owner is its assigned human, or its creator before anything happened on it.
export { taskOwner } from '../../shared/task-pending.js';
export function useMe() {
  const value = useContext(Context);
  if (!value) throw new Error('NocoReach member provider is not mounted.');
  const isAdmin = value.me?.role === 'admin';
  const joined = Boolean(value.me?.role);
  return {
    ...value,
    isAdmin,
    can: (ownerId?: string | null) =>
      joined && (isAdmin || !ownerId || String(ownerId) === value.me?.id),
    mine: (ownerId?: string | null) =>
      joined && (ownerId ? String(ownerId) === value.me?.id : isAdmin),
  };
}

export function MemberGate({ children }: { children: ReactNode }): ReactNode {
  const { me, error, reload } = useMe();
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const { client, refresh } = useAuthentication();
  const logout = async () => {
    setLeaving(true);
    setLogoutError('');
    try {
      // Better Auth reports API errors in the result, just as the shell's account menu handles them.
      const result = await client.signOut();
      if (result.error) throw new Error('Sign-out failed');
      await refresh();
    } catch {
      setLogoutError('me.unableSignOutTryAgain');
    } finally {
      setLeaving(false);
    }
  };
  if (!me && !error)
    return (
      <div className='p-6 md:p-8'>
        <ListSkeleton rows={4} />
      </div>
    );
  if (me?.role) return children;
  return (
    <div className='grid flex-1 place-items-center p-6 md:p-8'>
      <div
        data-not-joined={!error || undefined}
        className='w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm'
      >
        {error ? (
          <LoadError
            title={$t('me.unableCheckMembership')}
            message={$t(error)}
            onRetry={reload}
          />
        ) : (
          <>
            <UserRoundX
              className='mx-auto mb-3 size-8 text-muted-foreground'
              aria-hidden='true'
            />
            <h1 className='text-lg font-semibold tracking-tight'>
              {$t('me.notJoinedNocoreachYet')}
            </h1>
            <p className='mt-1 mb-5 text-sm text-muted-foreground'>
              {$t('me.askAdminPickRoleSettings')}
            </p>
            <Button variant='outline' onClick={reload}>
              {$t('common.checkAgain')}
            </Button>
            <InvitationsButton />
          </>
        )}
        <Button
          className='mt-3'
          variant='outline'
          disabled={leaving}
          onClick={() => void logout()}
        >
          {$t('me.signOut')}
        </Button>
        {logoutError ? (
          <p role='alert' className='mt-3 text-sm text-destructive'>
            {$t(logoutError)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Your invitations on the Not joined card, shown only while an invitation waits for this account. */
function InvitationsButton(): ReactNode {
  const invitations = usePendingInvitationCount();
  if (!invitations) return null;
  return (
    <Button
      nativeButton={false}
      className='ml-2'
      variant='outline'
      render={<Link to='/member-invitations' />}
    >
      {$t('accessMembers.yourInvitations')}
      <span className='rounded-full bg-attention px-1.5 text-xs leading-4 text-attention-foreground tabular-nums'>
        {invitations > 99 ? '99+' : invitations}
      </span>
    </Button>
  );
}
