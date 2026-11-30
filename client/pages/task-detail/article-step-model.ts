import { $t, getCurrentLocale } from '#i18n';
import { confirmAction } from '#components/reach/confirm';
import {
  ARTICLE_FIELDS,
  articleStepIndex,
  type ArticleField,
} from '../../../shared/article-publishing.js';
import { editPlaces } from '../../../shared/article-edit-places.js';
import {
  languageRestoreProblem,
  nextVersion,
  writtenByHand,
} from '../../../shared/article-versions.js';
import { attemptOf } from '../../../shared/playbook-change.js';
import { localeName } from '../article-targets-api';
import type {
  ArticleProposal,
  Artifact,
  TaskData,
} from '../task-execution-types';
import type { EditForm } from './article-edit-model.js';
import { articleContext, joinNames, revisedText } from './article-model';

// The article card (2026-11-30, T-98: a primary approved by mistake locked, the translation failed, and the page showed
// only a failure, with the article out of reach). From its first version on, the article stays on the task page
// whatever the step: each language a tab with its state, the primary editable after approval, a banner once it changed
// since the other languages were written from it, and each language's own versions to read and restore.

export type LanguageText = Record<ArticleField, string>;

const hasText = (t: LanguageText) => ARTICLE_FIELDS.some((f) => t[f].trim());
const sameText = (a: LanguageText, b: LanguageText) =>
  ARTICLE_FIELDS.every((f) => (a[f] || '') === (b[f] || ''));
export const languageName = (l: string) => localeName(l, getCurrentLocale());
export const languageNames = (list: string[]) =>
  joinNames(list.map(languageName));

/** The languages an Agent run writes now (queued or running), which nobody can edit meanwhile (`run.writes`). */
export function writingLocales(data: TaskData): string[] {
  return data.runs
    .filter(
      (r) =>
        (r.status === 'queued' || r.status === 'running') &&
        r.mode === 'article',
    )
    .flatMap((r) => r.writes || []);
}

/**
 * Where the article's languages stand, for the tabs' tags and the card's banner. `form` is what the page shows when it
 * edits the version, so the tags follow edits not made a version yet.
 *
 * - `approved`, `editedAfterApproval`: the primary once the others were written from it, as it was then or changed.
 * - `agentWriting`: the primary while an Agent writes it (a first draft or a change asked for).
 * - `translating`: another language an Agent writes now; `notTranslated`: one with no text yet;
 *   `primaryChanged`: one written from the primary as it was before it changed.
 */
export type LanguageState =
  | 'approved'
  | 'editedAfterApproval'
  | 'agentWriting'
  | 'translating'
  | 'notTranslated'
  | 'primaryChanged';

export function articleProgress(
  data: TaskData,
  a: ArticleProposal,
  form?: EditForm | null,
) {
  const d = data.work.delivery,
    L = d?.locales || [],
    primary = L[0] || '',
    others = L.slice(1),
    t = d?.translateFrom;
  const { base } = articleContext(data, a);
  const now = (l: string): LanguageText =>
    form?.locales[l] ? { ...form.locales[l] } : revisedText(a, base, l);
  const writing = writingLocales(data);
  // The other languages were written, or are being written, from the primary: it was approved.
  const started = Boolean(t && !t.published && others.length);
  // What they were written from: while an Update translations for the changes has not landed, the text before it, so
  // the page goes on saying the primary changed if that run fails or is stopped (article-flow.ts translationBasis).
  const since = started ? (t?.pending ? t.since : t?.text) : undefined;
  const current = primary ? now(primary) : null;
  const changed =
    since && current
      ? ARTICLE_FIELDS.filter((f) => current[f] !== (since[f] || ''))
      : [];
  const translated = started ? others.filter((l) => hasText(now(l))) : [];
  // A language a person updated by hand after the primary changed follows it already (article-flow.ts saveVersion), and
  // one the Agent is updating now is said by the card's first line.
  const behind = changed.length
    ? translated.filter(
        (l) => !t?.handUpdated?.includes(l) && !writing.includes(l),
      )
    : [];
  // The primary's own tag compares it with the version approved, which the translations need not have come from: a
  // language first filled in by hand is written from the primary as it is then (article-flow.ts editArticleDraft).
  const approvedVersion =
    started && t?.artifactId
      ? [...(data.artifacts || []), ...data.work.results].find(
          (v) => v?.id === t.artifactId,
        )
      : undefined;
  const approvedText =
    approvedVersion && primary
      ? versionText(data, approvedVersion, primary)
      : since;
  const edited = Boolean(
    current &&
    approvedText &&
    ARTICLE_FIELDS.some((f) => current[f] !== (approvedText[f] || '')),
  );
  const states: Record<string, LanguageState> = {};
  if (primary && writing.includes(primary)) states[primary] = 'agentWriting';
  else if (started)
    states[primary] = edited ? 'editedAfterApproval' : 'approved';
  if (started)
    for (const l of others)
      if (writing.includes(l)) states[l] = 'translating';
      else if (!hasText(now(l))) states[l] = 'notTranslated';
      else if (behind.includes(l)) states[l] = 'primaryChanged';
  return {
    primary,
    others,
    started,
    writing,
    states,
    /** The primary's fields changed since the other languages were written from it. */
    changed,
    /** How many places they changed in, as Activity counts a person's edits. */
    places:
      since && current && changed.length
        ? Math.max(
            1,
            editPlaces(
              { locales: { [primary]: since } },
              { locales: { [primary]: current } },
            ),
          )
        : 0,
    /** The other languages that have text. */
    translated,
    /** The ones written from the primary before it changed: Update translations for the changes edits these. */
    behind,
    since,
    current,
    /** When the primary was approved, or the translations last asked for. */
    approvedAt: started ? t?.at : undefined,
    approvedFrom: started ? t?.artifactId || undefined : undefined,
  };
}
export type ArticleProgress = ReturnType<typeof articleProgress>;

/** Every article version of the article step under the task's current playbook, oldest first. */
export function stepVersions(data: TaskData, out: Artifact): Artifact[] {
  const all = new Map(
    [
      ...(data.artifacts || []),
      ...(data.work.results.filter(Boolean) as Artifact[]),
    ].map((v) => [v.id, v]),
  );
  return [...all.values()]
    .filter(
      (v) =>
        v.article &&
        v.stepId === out.stepId &&
        !v.planVersion &&
        attemptOf(v) === attemptOf(out),
    )
    .sort((x, y) => x.version - y.version);
}

/** One language of a version as its readers see it. */
export function versionText(
  data: TaskData,
  v: Artifact,
  locale: string,
): LanguageText {
  if (!v.article) return { title: '', description: '', body: '' };
  const base = v.article.baseKey
    ? data.articleBases?.[v.article.baseKey] || null
    : null;
  return revisedText(v.article, base, locale);
}

/**
 * One language's versions (2026-11-30): the versions of the step that changed it, newest first, each with whether it
 * can be restored over the current one and, when not, why (shared/article-versions.ts `languageRestoreProblem`).
 */
export function languageVersions(
  data: TaskData,
  out: Artifact,
  locale: string,
) {
  const writing = writingLocales(data);
  const current = versionText(data, out, locale);
  let before: LanguageText | null = null;
  const list: {
    v: Artifact;
    current: boolean;
    same: boolean;
    problem: ReturnType<typeof languageRestoreProblem>;
  }[] = [];
  for (const v of stepVersions(data, out)) {
    const text = versionText(data, v, locale);
    if (hasText(text) && (!before || !sameText(before, text)))
      list.push({
        v,
        current: v.id === out.id,
        same: sameText(text, current),
        problem: languageRestoreProblem(out, v, locale, writing),
      });
    before = text;
  }
  // The current version is listed even when it left this language as the one before it.
  if (!list.some((x) => x.current) && hasText(current)) {
    const last = list.at(-1);
    if (last?.same) last.current = true;
  }
  return list.reverse();
}

/** Who made a version, as its line says it: the Agent, a person by hand, or a restore. */
export function madeBy(v: Artifact, who: string) {
  if (v.restoredFrom)
    return $t('articleCard.restoredBy', { 0: who, 1: v.restoredFrom.version });
  return writtenByHand(v) ? $t('articleCard.editedBy', { 0: who }) : who;
}

/** The article step's index in the flow, -1 for a task that publishes no article. */
export const articleStepOf = (data: TaskData) => articleStepIndex(data.work);

/**
 * The header's steps for an article task in several languages (2026-11-30): its primary and its other languages
 * apart, each step named with its languages, "Agent Edit (English) › Review (English) › Agent Translate (German,
 * French) › Review (German, French)". The article step and its review are the same two flow stages for both; which
 * one the task is at follows the task's languages and whether the others are written from an approved primary. A task
 * in one language, or one that translates an article as published, keeps one step per stage.
 */
export type ArticleBarStep = {
  key: string;
  index: number;
  kind: string;
  name: string;
  /** The languages the step is about, or none for a stage of its own (publishing, watching). */
  locales?: string[];
  part?: 'primary' | 'others';
  state: 'todo' | 'current' | 'done';
};
export function articleBarSteps(
  stages: readonly { key: string; kind: string; name: string }[],
  w: TaskData['work'],
): ArticleBarStep[] | null {
  const A = articleStepIndex(w),
    d = w.delivery,
    L = d?.locales || [];
  if (A < 0 || L.length < 2 || d?.translateFrom?.published) return null;
  const started = Boolean(w.flow),
    done = w.stage === 'done',
    at = w.stageIndex || 0;
  // The others are written, or being written, from an approved primary, unless the Agent rewrites the primary itself.
  const others = Boolean(d?.translateFrom) && d?.rewrite !== 'primary';
  const pos = (i: number, part?: 'primary' | 'others') =>
    i < A
      ? i
      : i === A
        ? part === 'others'
          ? A + 2
          : A
        : i === A + 1
          ? part === 'others'
            ? A + 3
            : A + 1
          : i + 2;
  const current = pos(
    at,
    at === A || at === A + 1 ? (others ? 'others' : 'primary') : undefined,
  );
  const list: ArticleBarStep[] = [];
  const add = (
    s: (typeof stages)[number],
    i: number,
    part?: 'primary' | 'others',
  ) => {
    const p = pos(i, part);
    list.push({
      key: part ? `${s.key}:${part}` : s.key,
      index: i,
      kind: s.kind,
      name: s.name,
      ...(part
        ? { part, locales: part === 'primary' ? L.slice(0, 1) : L.slice(1) }
        : {}),
      state: !started
        ? 'todo'
        : done || p < current
          ? 'done'
          : p === current
            ? 'current'
            : 'todo',
    });
  };
  stages.forEach((s, i) => {
    if (i === A) add(s, i, 'primary');
    else if (i === A + 1) {
      add(s, i, 'primary');
      add(stages[A], A, 'others');
      add(s, i, 'others');
    } else add(s, i);
  });
  return list;
}

/** What the shown tab needs said, if anything: the Agent writes it, it can be filled in, or edits during translation. */
export function tabHint(
  progress: ArticleProgress,
  tab: string,
  editable: boolean,
) {
  const state = progress.states[tab];
  // A language with no text yet has no version before it to show, only that it comes.
  if (state === 'translating' && !progress.translated.includes(tab))
    return $t('articleCard.agentWritingEmptyHint', { 0: languageName(tab) });
  if (state === 'agentWriting' || state === 'translating')
    return $t('articleCard.agentWritingHint', { 0: languageName(tab) });
  if (state === 'notTranslated' && editable)
    return $t('articleCard.fillInHint');
  if (
    tab === progress.primary &&
    progress.started &&
    progress.writing.some((l) => progress.others.includes(l))
  )
    return $t('articleCard.translatingHint', {
      0: languageName(progress.primary),
      1: languageNames(progress.writing),
    });
  return '';
}

/** Why a version's language cannot be restored, in words, or nothing when it can (shared/article-versions.ts). */
export function restoreReason(problem: string | null, locale: string) {
  if (problem === 'otherPlaybook') return $t('articleCard.cannotOtherPlaybook');
  if (problem === 'agentWriting')
    return $t('articleCard.cannotAgentWriting', { 0: languageName(locale) });
  return '';
}

/** Asked first: what the restore makes and that nothing is lost. */
export function restoreAsked(
  data: TaskData,
  out: Artifact,
  chosen: Artifact,
  locale: string,
) {
  const name = languageName(locale),
    next = nextVersion(stepVersions(data, out), out);
  const L = data.work.delivery?.locales || [],
    others = L.slice(1);
  const primaryWithOthers =
    locale === L[0] &&
    Boolean(data.work.delivery?.translateFrom) &&
    others.length > 0;
  return confirmAction({
    title: () => $t('articleCard.restoreTitle', { 0: name, 1: chosen.version }),
    description: () =>
      [
        $t('articleCard.restoreDescription', {
          0: name,
          1: chosen.version,
          2: next,
          3: out.version,
        }),
        primaryWithOthers
          ? $t('articleCard.restorePrimaryNote', {
              0: name,
              1: languageNames(others),
            })
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    action: 'articleCard.restore',
    destructive: false,
  });
}
