import { pageAccess } from '@nocobase/authorization/core';

// NocoReach tabs have their own page grants. The plugin checks the corresponding API actions.
export const RUNNER_ACCESS = pageAccess('nocoreach.runnerAgents');
export const MODELS_ACCESS = pageAccess('nocoreach.models');
export const USAGE_ACCESS = pageAccess('nocoreach.usage');

/**
 * The Runtimes tab stays behind the `runtimes` page every role holds (server/access/roles.ts), not the plugin's
 * `agents.runners` read (Agents 2.0.0-beta.19): anyone signed in may add a personal runner and see their own, which
 * the plugin's API still allows; only managers of runners see every runner and share one with the team.
 */
export const RUNTIMES_ACCESS = {
  resource: { type: 'page', id: 'runtimes' },
  action: 'access',
} as const;
