import { createContext, useContext } from 'react';

const NO_PROJECTS: readonly string[] = [];

/**
 * The projects the signed-in person belongs to, where a role scoped to its holder's projects (`$member`) applies.
 * `MemberProvider` (client/pages/me.tsx) supplies them from nrMembers.me; outside it, or before it has loaded, the list
 * is empty and such a role grants nothing.
 */
export const MemberProjectsContext =
  createContext<readonly string[]>(NO_PROJECTS);

export function useMemberProjects(): readonly string[] {
  return useContext(MemberProjectsContext);
}
