// Earlier versions of an article (2026-11-04, T-62: the owner wanted back a version they had edited by hand, and could
// neither open it nor restore it). Activity lists every version; each opens against the version before it, and an
// earlier version can be restored as a new version, without an Agent run. Since 2026-11-30 (T-98: a primary approved
// by mistake could no longer be brought back) a restore is no longer limited to the round under review: each language
// of the article has its own versions, and any of them can be restored while no Agent is writing that language
// (`languageRestoreProblem`). The task page and the server's `restoreArticleVersion` share these rules. A step's
// versions are those of the task's attempt that made them (shared/playbook-change.ts): a step of an earlier playbook
// under the same key is another step.

import { attemptOf } from './playbook-change.js';

/** Where a restored version's text came from; `byHand` says whether a person wrote that text. */
export type RestoredFrom = {
  artifactId: string;
  version: number;
  byHand: boolean;
  /** The one language restored (2026-11-30); none when the whole article was. */
  locale?: string;
};

type Proposal = {
  baseKey: string | null;
  also?: readonly { targetId: string; baseKey: string | null }[];
};
export type ArticleVersion = {
  id: string;
  stepId: string;
  planVersion?: number;
  attempt?: number;
  version: number;
  createdAt: string;
  createdBy: string;
  article?: Proposal | null;
  restoredFrom?: RestoredFrom;
};

/**
 * Whether a person wrote the version's text: saved with Edit directly, or restored from a version a person wrote. A
 * restored version is made by a person, but its text is the restored one's.
 */
export const writtenByHand = (
  a: Pick<ArticleVersion, 'createdBy' | 'restoredFrom'>,
) =>
  a.restoredFrom ? Boolean(a.restoredFrom.byHand) : a.createdBy !== 'agent';

type StepVersion = Pick<ArticleVersion, 'stepId' | 'planVersion' | 'attempt'>;
const ofStep = <T extends StepVersion>(
  versions: readonly T[],
  step: Pick<ArticleVersion, 'stepId' | 'attempt'>,
) =>
  versions.filter(
    (v) =>
      v.stepId === step.stepId &&
      !v.planVersion &&
      attemptOf(v) === attemptOf(step),
  );

/** The version of the same step before this one, which its Changes compare with; the first has none. */
export function previousVersion<
  T extends Pick<
    ArticleVersion,
    'stepId' | 'planVersion' | 'attempt' | 'version'
  >,
>(versions: readonly T[], a: T): T | undefined {
  return ofStep(versions, a)
    .filter((v) => v.version < a.version)
    .sort((x, y) => y.version - x.version)[0];
}

/** The number the step's next version gets, as `TaskService.flowArtifact` numbers it: after `of` and its step's others. */
export const nextVersion = (
  versions: readonly Pick<
    ArticleVersion,
    'stepId' | 'planVersion' | 'attempt' | 'version'
  >[],
  of: Pick<ArticleVersion, 'stepId' | 'attempt'>,
) => 1 + Math.max(0, ...ofStep(versions, of).map((v) => v.version));

const bases = (a: Proposal) =>
  JSON.stringify([
    a.baseKey,
    ...(a.also || []).map((x) => [x.targetId, x.baseKey]),
  ]);

/**
 * Whether `chosen` can be restored whole over `current`, the version under review: another article version of the same
 * step, written against the same copies of the article (a rebase reads the article again), so a whole restore never
 * brings back a base the task has moved past. Clients since 2026-11-30 restore one language instead
 * (`languageRestoreProblem`), which has no such limit.
 */
export function restorable(
  current: ArticleVersion | null | undefined,
  chosen: ArticleVersion | null | undefined,
): boolean {
  if (!current?.article || !chosen?.article) return false;
  if (
    chosen.id === current.id ||
    chosen.stepId !== current.stepId ||
    attemptOf(chosen) !== attemptOf(current)
  )
    return false;
  return bases(chosen.article) === bases(current.article);
}

/**
 * Why one language of `chosen` cannot be restored over the current version (2026-11-30), or null when it can. Its text
 * is applied to the current version as an edit would be, on the article as the task now has it, so a version written
 * before a rebase is restored as safely as any other. Two limits stay: a version of the playbook the task had before a
 * change of playbook (`otherPlaybook`), which may have been written for another article or target, and a language an
 * Agent is writing now (`agentWriting`), whose run would overwrite it.
 */
export function languageRestoreProblem(
  current: ArticleVersion | null | undefined,
  chosen: ArticleVersion | null | undefined,
  locale: string,
  writing: readonly string[],
): 'missing' | 'otherPlaybook' | 'agentWriting' | null {
  if (!current?.article || !chosen?.article || chosen.stepId !== current.stepId)
    return 'missing';
  if (attemptOf(chosen) !== attemptOf(current)) return 'otherPlaybook';
  if (writing.includes(locale)) return 'agentWriting';
  return null;
}
