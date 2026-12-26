import { useEffect, useMemo, useState } from 'react';
import {
  useAuthorizationClient,
  useAuthorizationRevision,
  type UseCanResult,
} from '@nocobase/app-plugin-authorization/client';
import { useMemberProjects } from '#hooks/member-projects';

const APP = '$app';
const MEMBER_PROJECTS = '$member';

/** Checks one business action, or any action needed to open a shared management panel. */
export function useBusinessAccess(
  actions: string | readonly string[],
  projectId: string | number | null = '$app',
): UseCanResult {
  const client = useAuthorizationClient();
  const revision = useAuthorizationRevision();
  const member = useMemberProjects().includes(String(projectId));
  const request = useMemo(
    () => ({ client, revision, actions, projectId, member }),
    [client, revision, actions, projectId, member],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    can: boolean;
    error?: unknown;
  }>();
  const active = projectId !== null && actions.length > 0;
  useEffect(() => {
    if (!active) return;
    const { actions, client, projectId, member } = request;
    let current = true;
    const finish = (can: boolean, error?: unknown) => {
      if (current) setResult({ request, can, error });
    };
    const list = typeof actions === 'string' ? [actions] : actions;
    // A role scoped to its holder's projects is granted on `$member` (server/access/roles.ts), not on each project id;
    // like the server (server/access/service.ts), it counts only in a project the person belongs to. Another role may
    // open other projects, where this one grants nothing.
    const ids =
      String(projectId) === APP
        ? [APP]
        : member
          ? [String(projectId), MEMBER_PROJECTS]
          : [String(projectId)];
    void Promise.all(
      list.flatMap((action) =>
        ids.map((id) =>
          client.can({ resource: { type: 'nocoreach', id }, action }),
        ),
      ),
    ).then(
      (checks) => finish(checks.some(Boolean)),
      (error) => finish(false, error),
    );
    return () => {
      current = false;
    };
  }, [request, active]);
  const fresh = result?.request === request;
  return {
    can: active && fresh && result.can,
    isPending: active && !fresh,
    error: active && fresh ? result.error : undefined,
    retry: () => client.invalidate(),
  };
}
