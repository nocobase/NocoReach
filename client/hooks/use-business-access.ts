import { useEffect, useMemo, useState } from 'react';
import {
  useAuthorizationClient,
  useAuthorizationRevision,
  type UseCanResult,
} from '@nocobase/app-plugin-authorization/client';
import { useMemberProjects } from './member-projects';

const PROJECT_ID = /^[1-9]\d{0,15}$/;
const MEMBER_PROJECTS = '$member';

/** Checks one business action, or any action needed to open a shared management panel. */
export function useBusinessAccess(
  actions: string | readonly string[],
  projectId: string | number | null = '$app',
): UseCanResult {
  const client = useAuthorizationClient();
  const revision = useAuthorizationRevision();
  const membership = useMemberProjects();
  const id = String(projectId);
  // A role that reaches only its holder's projects is granted on `$member`, which the authorization client matches
  // literally. The server counts it for a project only when the person belongs to it (server/access/service.ts), so the
  // browser does the same with the person's projects from `nrMembers.me`, and waits for them before answering.
  const project = projectId !== null && PROJECT_ID.test(id);
  const waiting = project && !!membership?.pending;
  const member = project && !!membership?.projects?.has(id);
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
    if (!active || waiting) return;
    const { actions, client, projectId, member } = request;
    let current = true;
    const finish = (can: boolean, error?: unknown) => {
      if (current) setResult({ request, can, error });
    };
    const list = typeof actions === 'string' ? [actions] : actions;
    const id = String(projectId);
    const targets = member ? [id, MEMBER_PROJECTS] : [id];
    void Promise.all(
      list.flatMap((action) =>
        targets.map((target) =>
          client.can({ resource: { type: 'nocoreach', id: target }, action }),
        ),
      ),
    ).then(
      (checks) => finish(checks.some(Boolean)),
      (error) => finish(false, error),
    );
    return () => {
      current = false;
    };
  }, [request, active, waiting]);
  const fresh = !waiting && result?.request === request;
  return {
    can: active && fresh && result.can,
    isPending: active && !fresh,
    error: active && fresh ? result.error : undefined,
    retry: () => client.invalidate(),
  };
}
