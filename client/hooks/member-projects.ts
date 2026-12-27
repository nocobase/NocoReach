import { createContext, useContext } from 'react';

const NONE: readonly string[] = [];

/**
 * The projects the signed-in person joined, provided by the member provider: undefined while they are read, none
 * after a failed read or outside the provider, so a grant limited to its holder's projects then reaches no project.
 */
export const MemberProjectsContext = createContext<
  readonly string[] | undefined
>(NONE);

export function useMemberProjects(): readonly string[] | undefined {
  return useContext(MemberProjectsContext);
}
