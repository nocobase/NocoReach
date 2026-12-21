import { createContext, useContext } from 'react';

/**
 * The projects the signed-in person belongs to, from `nrMembers.me`. `projects` is undefined while it is read or when
 * it could not be read. Without a provider (outside the signed-in application) there is no membership to count.
 */
export type MemberProjects = {
  pending: boolean;
  projects?: ReadonlySet<string>;
};
export const MemberProjectsContext = createContext<MemberProjects | null>(null);
export const useMemberProjects = () => useContext(MemberProjectsContext);
