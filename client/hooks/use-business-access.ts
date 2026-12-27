import { useEffect, useMemo, useState } from 'react';
import {
  useAuthorizationClient,
  useAuthorizationRevision,
  type UseCanResult,
} from '@nocobase/app-plugin-authorization/client';
import { useMemberProjects } from './member-projects';

const MEMBER_PROJECTS = '$member';

/** Checks one business action, or any action needed to open a shared management panel. */
export function useBusinessAccess(
  actions: string | readonly string[],
  projectId: string | number | null = '$app',
): UseCanResult {
  const client = useAuthorizationClient();
  const revision = useAuthorizationRevision();
  const projects = useMemberProjects();
  // A role limited to its holder's projects is granted on `$member`, never on project ids: it reaches a project only
  // once its holder joined that one. The server decides the same way for each request.
  const member =
    projects?.includes(String(projectId)) ??
    (projectId === '$app' ? false : undefined);
  const request = useMemo(
    () => ({ client, revision, actions, projectId, member }),
    [client, revision, actions, projectId, member],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    can: boolean;
    error?: unknown;
  }>();
  const wanted = projectId !== null && actions.length > 0;
  const active = wanted && member !== undefined;
  useEffect(() => {
    if (!active) return;
    const { actions, client, projectId, member } = request;
    let current = true;
    const finish = (can: boolean, error?: unknown) => {
      if (current) setResult({ request, can, error });
    };
    const list = typeof actions === 'string' ? [actions] : actions;
    const targets = member
      ? [String(projectId), MEMBER_PROJECTS]
      : [String(projectId)];
    void Promise.all(
      list.flatMap((action) =>
        targets.map((id) =>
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
    isPending: wanted && !(active && fresh),
    error: active && fresh ? result.error : undefined,
    retry: () => client.invalidate(),
  };
}
