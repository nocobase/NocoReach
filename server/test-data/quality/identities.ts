/**
 * The people of the quality dataset (APP_TEST_DATA=quality) and the permission boundaries they stand on either side
 * of. NocoReach's model (server/access/): a role is a set of capabilities with a project scope, every project or only
 * the projects its holder joined (`$member`); `nr.admin` holds every capability on every project, `nr.member` views,
 * analyzes, works on tasks and uses the data sources of its own projects, and a person with no `nr.` role is not a
 * NocoReach member at all. On top of the grants, a task with an owner takes most commands only from its owner or an
 * administrator (execution/service.ts), and project knowledge is edited only with the knowledge capability. Each
 * identity is the nearest outsider of the next.
 */
import type { RoleAccess } from '../../../shared/access-capabilities.js';

export const QUALITY_SEED = 7301;

export type QualityProject = 'alpha' | 'beta';

export interface QualityIdentitySpec {
  /** The name the manifest's read and write lists use. */
  readonly key: string;
  /** Permission sets assigned to it; none for a person who is not a NocoReach member. */
  readonly roles: readonly string[];
  /** The projects it joins. */
  readonly projects: readonly QualityProject[];
  /** The project in which it creates and takes a task. */
  readonly owns?: QualityProject;
  readonly purpose: string;
}

/** A view-only role on the holder's own projects: reads everything there, changes nothing. */
export const QUALITY_VIEWER_ROLE = 'nr.quality-viewer';
export const QUALITY_VIEWER_ACCESS: RoleAccess = {
  scope: 'member',
  capabilities: ['view'],
};

export const QUALITY_IDENTITIES: readonly QualityIdentitySpec[] = [
  {
    key: 'administrator',
    roles: ['root'],
    projects: [],
    purpose: 'Administrator (root): every project, record and settings page.',
  },
  {
    key: 'reachAdmin',
    roles: ['nr.admin'],
    projects: [],
    owns: 'beta',
    purpose:
      'NocoReach administrator (nr.admin): every capability on every project without joining one, and the application settings.',
  },
  {
    key: 'member',
    roles: ['nr.member'],
    projects: ['alpha'],
    owns: 'alpha',
    purpose:
      'Member of the alpha project: views and works on its tasks, owns one of them, reads but may not edit its knowledge.',
  },
  {
    key: 'memberPeer',
    roles: ['nr.member'],
    projects: ['alpha'],
    purpose:
      'A second member of the alpha project: the nearest outsider for the owner-only commands on the first member’s task, and their peer for personal data.',
  },
  {
    key: 'viewer',
    roles: [QUALITY_VIEWER_ROLE],
    projects: ['alpha'],
    purpose:
      'View-only role on the alpha project: reads its records but may not work on tasks or edit knowledge.',
  },
  {
    key: 'otherMember',
    roles: ['nr.member'],
    projects: ['beta'],
    purpose:
      'Member of the beta project only: the nearest outsider for everything in the alpha project.',
  },
  {
    key: 'outsider',
    roles: [],
    projects: [],
    purpose:
      'Signs in but holds no NocoReach role: refused every NocoReach action.',
  },
];

export const QUALITY_PROJECTS: readonly QualityProject[] = ['alpha', 'beta'];

/** Who adds each project's knowledge item: editing knowledge is not part of the member role. */
export const QUALITY_KNOWLEDGE_EDITOR = 'reachAdmin';

/** The operations that end the acting session, each given its own person. */
export const QUALITY_DISPOSABLE_OPERATIONS = [
  'POST /api/auth/sign-out',
  'POST /api/auth/change-password',
  'POST /api/auth/revoke-sessions',
  'POST /api/auth/revoke-other-sessions',
  'POST /api/users/{userId}/resetPassword',
  'POST /api/users/{userId}/revokeSessions',
  'POST /api/users/{userId}/disable',
  'DELETE /api/users/{userId}',
] as const;

export const QUALITY_AUTHENTICATION = {
  password: {
    method: 'POST',
    path: '/api/auth/sign-in/username',
    body: { username: '{username}', password: '{password}' },
    secretEnv: 'QUALITY_SEED_PASSWORD',
  },
  session: { path: '/api/auth/get-session' },
  document: { path: '/api/swagger', identity: 'administrator' },
  /** NocoReach actions check a NocoReach role besides the sign-in, so none admits any signed-in caller. */
  signedInActions: [] as string[],
};

/**
 * Operations whose allowed callers cannot get past a system the isolated instance lacks, and the error that system
 * answers with; the permission scan counts those answers as unverified rather than as missing data.
 */
export const QUALITY_CONDITIONS = [
  {
    on: ['POST /api/agents/runners/register'],
    reason:
      'Registering a Runner needs a one-time registration token issued for a real Runner, which the isolated instance has not issued (app-plugin-agents routes/runners/runner.js, REGISTRATION_TOKEN_INVALID).',
    errors: [{ status: 401 }],
  },
];

/** Operations whose documented access is wider than the check their code makes. */
export const QUALITY_MISMATCHES = [
  {
    on: ['GET /api/nocoreach/{resource}/{action}'],
    reason:
      'Documented public (security: []) for the OAuth callback, but every other action needs a session (server/routes/nocoreach.ts:86) and the NocoReach permission (server/routes/nocoreach.ts:128).',
  },
];
