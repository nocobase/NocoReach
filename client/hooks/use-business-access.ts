import { useEffect, useMemo, useState } from 'react';
import {
  useAuthorizationClient,
  useAuthorizationRevision,
  type UseCanResult,
} from '@nocobase/app-plugin-authorization/client';

const PROJECT_ID = /^[1-9]\d{0,15}$/;
const MEMBER_PROJECTS = '$member';

/** Checks one business action, or any action needed to open a shared management panel. */
export function useBusinessAccess(
  actions: string | readonly string[],
  projectId: string | number | null = '$app',
): UseCanResult {
  const client = useAuthorizationClient();
  const revision = useAuthorizationRevision();
  const request = useMemo(
    () => ({ client, revision, actions, projectId }),
    [client, revision, actions, projectId],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    can: boolean;
    error?: unknown;
  }>();
  const active = projectId !== null && actions.length > 0;
  useEffect(() => {
    if (!active) return;
    const { actions, client, projectId } = request;
    let current = true;
    const finish = (can: boolean, error?: unknown) => {
      if (current) setResult({ request, can, error });
    };
    const list = typeof actions === 'string' ? [actions] : actions;
    const id = String(projectId);
    // A role that reaches only its holder's projects is granted on `$member`, which the server matches against the
    // project's members (server/access/service.ts). The project here is one the member was given (Projects lists only
    // those), so a `$member` grant counts for it; the server still decides each request.
    const targets = PROJECT_ID.test(id) ? [id, MEMBER_PROJECTS] : [id];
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
  }, [request, active]);
  const fresh = result?.request === request;
  return {
    can: active && fresh && result.can,
    isPending: active && !fresh,
    error: active && fresh ? result.error : undefined,
    retry: () => client.invalidate(),
  };
}
