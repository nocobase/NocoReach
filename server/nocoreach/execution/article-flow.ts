// @ts-nocheck
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { systemMessageText } from '../../../shared/i18n/messages.js';
import { ARTICLE_CAPABILITIES, ARTICLE_FIELDS, articleLocales, articleStepIndex, inPlaceLocales, supportsStatus, translationDefault, type ArticleSnapshot } from '../../../shared/article-publishing.js';
import type { MaterialAttachment } from './task-materials.js';
import type { ArticleTargets } from '../articles/targets.js';
import { articlePages, draftImageIds, languageNames, draftRejection, failed, primaryOnly, usableImageUrls, verifyPhrase, withImageUrls, writesNone, type ArticleDelivery, type ArticleProposal, type PublishFailure, type PublishOutcome } from '../articles/delivery.js';
import { primaryChanges } from '../articles/edits.js';
import { articleText, editPlaces } from '../../../shared/article-edit-places.js';
import { languageRestoreProblem, restorable, writtenByHand } from '../../../shared/article-versions.js';
import type { ArticleEdits } from '../../../shared/article-edit.js';
import { ArticleError, providerErrorKey } from '../articles/provider.js';
import { languageOf } from './language';
import { digest, fail, projectWork, type Artifact, type Work } from './model';
import { changeSentence, languagesLine, releaseNote } from './release-note';
import { pagesById } from './task-scan.js';

// Article delivery inside the task flow (docs/ARTICLE-PUBLISHING.md). A task linked to a publishing target writes a
// structured article in its change step instead of a pull request; the approved version is published by the server.
// Target I/O happens outside business transactions; each state change is rechecked and saved under the task lock.

const HOUR = 3600000;
const now = () => new Date().toISOString();
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
// Published articles are watched this long for an overwrite in the target (accepted risk (b), shown on the task).
const DRIFT_DAYS = 14;
const EXPORT_HOURS = 6;
// How often a new article waiting as a draft is read again to see whether someone published it in the CMS.
const CMS_CHECK = 30 * 60000;
export const ARTICLE_COMMANDS = ['linkArticle', 'editArticleDraft', 'restoreArticleVersion', 'updateTranslations', 'retryPublish', 'rebaseArticle', 'repushDraft'];
// A task publishes to its primary target and at most this many others.
const MAX_ALSO = 4;
// Images one save of Edit directly may add; the person's unlinked uploads are capped lower still (manual-tasks.ts).
const PASTED_PER_EDIT = 40;
// What the page says of a version saved from the review card: the AI rewrites accepted in it (shared/article-edit.ts).
const articleEditsInput = z.object({ ai: z.number().int().min(0).max(10_000) }).strict();

// A release publishes to one target or several: the primary (`release.article`) and the others (`release.also`), each
// with its own record and state; `release.state` is the aggregate (settle). Leg 0 is the primary.
const legsOf = (r: any): any[] => [r.article, ...(r.also || [])];
const proposalOf = (artifact: any, i: number) => (i === 0 ? artifact?.article : artifact?.article?.also?.[i - 1]);
/** A leg that publishes again, or has published, no longer carries its last failure. */
function clearFailure(rec: any) {
  rec.error = undefined;
  rec.errorStep = undefined;
  rec.errorDetail = undefined;
  rec.errorAt = undefined;
}
/** A leg's state; single-target releases from before several targets carry it on the release only. */
function stateOf(r: any, rec: any) {
  if (rec.state) return rec.state;
  if (['publishing', 'publish_conflict', 'publish_failed'].includes(r.state)) return r.state;
  if (['exporting', 'export_late'].includes(r.state)) return rec.exported ? 'exported' : 'exporting';
  return rec.exported ? 'exported' : 'published';
}
/**
 * A leg that created a new article as a draft (2026-11-12): pushed to the CMS and waiting there for a person to set its
 * cover, check its layout and publish it. `rec.cms` holds the latest check (`draft`, `missing`, or `unseen` when the
 * target does not say and the page check found nothing), `rec.cmsLive` when and by whom it was seen published.
 */
const awaitsCms = (rec: any) => Boolean(rec?.draft && rec.state === 'drafted');
/**
 * When a leg's overwrite watch starts: once it was published. A new article pushed as a draft is edited in the CMS
 * before it goes out (its cover, layout, wording), so its watch starts when it is seen published there.
 */
function driftFrom(rec: any) {
  if (rec?.draft) return rec.cmsLive ? Date.parse(rec.cmsLive.at) : NaN;
  return rec?.published ? Date.parse(rec.published.at) : NaN;
}
const watched = (rec: any) => Date.now() - driftFrom(rec) < DRIFT_DAYS * 24 * HOUR;
/** Where a person opens the target's CMS: a NocoBase app at its address, an article API's site at its origin. */
function cmsUrl(t: any) {
  try {
    if (t.kind === 'nocobase-api') return new URL(t.baseUrl).href.replace(/\/+$/, '');
    if (t.kind === 'http') return new URL(t.baseUrl).origin;
  } catch {
    /* an address that does not parse opens nothing */
  }
  return '';
}
/** The article as a leg published it: its base with the draft applied, at the version the write returned. */
function publishedSnapshot(base: ArticleSnapshot | null, p: ArticleProposal, published: any): ArticleSnapshot {
  const locales: any = {};
  for (const l of new Set([...Object.keys(base?.locales || {}), ...Object.keys(p.draft.locales)])) locales[l] = { ...base?.locales[l], ...p.draft.locales[l] };
  const status = p.draft.status ?? base?.status;
  return { id: published.articleId, slug: published.slug, version: published.version, readAt: published.at, ...(status ? { status } : {}), locales };
}

// The article step (shared/article-publishing.ts `articleStepIndex`): its latest version (`w.results[index]`) is the
// article as the task has it now (2026-11-30), shown on the task page from the first version on, whatever the step,
// and changed by a person while no Agent writes the same language.
export { articleStepIndex };
type LanguageText = { title: string; description: string; body: string };
/** One language of a version as its readers will see it: the draft over the article it was written from. */
export function languageText(a: ArticleProposal, base: ArticleSnapshot | null, l: string): LanguageText {
  const d: any = a.draft.locales?.[l] || {},
    b: any = base?.locales?.[l] || {};
  return { title: d.title ?? b.title ?? '', description: d.description ?? b.description ?? '', body: d.body ?? b.body ?? '' };
}
const hasText = (t: LanguageText) => ARTICLE_FIELDS.some((f) => t[f].trim());
const sameText = (x: LanguageText, y: Partial<LanguageText> | undefined) => ARTICLE_FIELDS.every((f) => x[f] === (y?.[f] || ''));
/** A language's text as a draft: the fields that differ from the article it is written on, or with text for a new one. */
function overBase(base: ArticleSnapshot | null, l: string, t: LanguageText) {
  const out: Partial<LanguageText> = {};
  for (const f of ARTICLE_FIELDS) if (base ? t[f] !== (base.locales?.[l]?.[f] ?? '') : t[f]) out[f] = t[f];
  return out;
}
const runs = (r: { status: string }) => r.status === 'queued' || r.status === 'running';
/**
 * The primary's text the other languages were last written from: `text`, or while an Update translations for the
 * changes has not landed (`pending`, 2026-11-30), the text before it.
 */
export function translationBasis(t: { text?: Partial<LanguageText>; since?: Partial<LanguageText>; pending?: boolean }) {
  return t.pending ? t.since : t.text;
}
/** The languages an Agent run of the article step writes, as it was given them (`article.languages.write`). */
export function runWrites(run: { input?: string; mode?: string }): string[] {
  if (run.mode !== 'article') return [];
  try {
    const L = JSON.parse(run.input || '{}')?.article?.languages;
    return Array.isArray(L?.write) ? L.write : [];
  } catch {
    return [];
  }
}

export class ArticleFlow {
  private readonly running = new Set<string>();
  private readonly checked = new Map<string, number>();
  constructor(private readonly s: any) {}
  get delivery(): ArticleDelivery | undefined {
    return this.s.p.articles;
  }
  private need(): ArticleDelivery {
    if (!this.delivery) return fail(systemMessageText('articles.notConfigured'), 409);
    return this.delivery;
  }
  /**
   * The project's targets for the task page, without credentials; `pages` are the public address patterns. `cmsUrl` is
   * where Open CMS goes when the target gives no address for the article itself (2026-11-12): the NocoBase app, or the
   * site that serves the article API.
   */
  targets(project: string) {
    try {
      const list = (this.s.p.articleTargets as ArticleTargets | undefined)?.list(project);
      return (list?.targets || []).map((t) => ({ id: t.id, name: t.name, kind: t.kind, locales: t.locales, capabilities: t.capabilities, status: supportsStatus(t), default: t.id === list?.defaultTargetId, ...(t.pages ? { pages: t.pages } : {}), ...(cmsUrl(t) ? { cmsUrl: cmsUrl(t) } : {}) }));
    } catch {
      return [];
    }
  }
  /** Where each playbook's new tasks publish by default (`'repo'` for a pull request). */
  playbookTargets(project: string): Record<string, string> {
    try {
      return (this.s.p.articleTargets as ArticleTargets | undefined)?.list(project).playbookTargets || {};
    } catch {
      return {};
    }
  }
  /**
   * The article versions the task page compares with: each shown draft's base (every target's), a conflict's current
   * version, and the bases of earlier versions, which Activity opens too (`versions`, after the current ones).
   */
  async bases(project: string, taskId: string, w: Work, tx: any, versions: Artifact[] = []) {
    const keys = new Set<string>();
    for (const a of w.results) for (const p of a?.article ? [a.article, ...(a.article.also || [])] : []) if (p.baseKey) keys.add(p.baseKey);
    if (w.release?.article?.conflict?.currentKey) keys.add(w.release.article.conflict.currentKey);
    if (w.release?.article?.artifactId) {
      const approved = await this.s.snapshot(this.s.key('artifact', project, taskId, w.release.article.artifactId), tx);
      if (approved?.article?.baseKey) keys.add(approved.article.baseKey);
    }
    for (const a of [...versions].reverse()) for (const p of a?.article ? [a.article, ...(a.article.also || [])] : []) if (p.baseKey) keys.add(p.baseKey);
    const out: Record<string, ArticleSnapshot> = {};
    for (const key of [...keys].slice(0, 12)) {
      const snap = await this.s.snapshot(key, tx);
      if (snap) out[key] = snap;
    }
    return out;
  }
  owned(project: string, paths: string[]): string[] {
    try {
      return this.s.p.articleTargets?.owned(project, paths) || [];
    } catch {
      return [];
    }
  }
  ownedTemplates(project: string): string[] {
    try {
      return this.s.p.articleTargets?.ownedTemplates(project) || [];
    } catch {
      return [];
    }
  }
  private providerError(error: unknown): never {
    if (error instanceof ArticleError) return fail(systemMessageText(providerErrorKey(error.code)), error.status);
    throw error;
  }
  /** Reads a command needs from the target, before the task lock (no I/O inside business transactions). */
  async preRead(project: string, taskId: string, v: any): Promise<{ snapshot?: ArticleSnapshot | null; legs?: Record<number, ArticleSnapshot>; also?: Record<string, ArticleSnapshot | null>; alsoSlug?: string }> {
    if (v.command === 'startTask') return this.preReadAlso(project, taskId, v.delivery?.also);
    if (v.command === 'linkArticle' && v.targetId && v.articleId) {
      try {
        return { snapshot: await this.need().read(project, String(v.targetId), String(v.articleId)) };
      } catch (error) {
        return this.providerError(error);
      }
    }
    // A change of playbook links its article and starts in one command: the article it links, and the same slug in the
    // other targets it publishes to (the linked article's, or the one it keeps).
    if (v.command === 'restartWithPlaybook') {
      let snapshot: ArticleSnapshot | undefined;
      if (v.link?.targetId && v.link.articleId) {
        try {
          snapshot = await this.need().read(project, String(v.link.targetId), String(v.link.articleId));
        } catch (error) {
          return this.providerError(error);
        }
      }
      const linking = snapshot ? { slug: snapshot.slug, targetId: String(v.link.targetId) } : v.link === null || (v.link && !v.link.articleId) ? { slug: '' } : undefined;
      return { ...(snapshot ? { snapshot } : {}), ...(await this.preReadAlso(project, taskId, v.delivery?.also, linking)) };
    }
    if (v.command === 'rebaseArticle') {
      // Each conflicting leg's article as it is now; a leg whose slug was taken uses the article found then.
      const w = projectWork(await this.s.task(project, taskId)),
        r = w.release;
      if (!r?.article || r.state !== 'publish_conflict') return {};
      const legs: Record<number, ArticleSnapshot> = {};
      try {
        for (const [i, rec] of legsOf(r).entries()) {
          if (stateOf(r, rec) !== 'publish_conflict' || !rec.articleId || !['changed', 'downstream'].includes(rec.conflict?.reason)) continue;
          legs[i] = await this.need().read(project, rec.targetId, rec.articleId);
        }
      } catch (error) {
        return this.providerError(error);
      }
      return { snapshot: legs[0], legs };
    }
    return {};
  }
  /** For a linked article, the article with the same slug in each other chosen target (null: created there). */
  private async preReadAlso(project: string, taskId: string, also: unknown, linking?: { slug: string; targetId?: string }) {
    if (!Array.isArray(also) || !also.length) return {};
    if (also.length > MAX_ALSO) return fail(systemMessageText('articles.tooManyTargets'), 400);
    const w = projectWork(await this.s.task(project, taskId)),
      slug = linking ? linking.slug : w.article?.articleId ? w.article.slug : '',
      own = linking ? linking.targetId : w.article?.targetId;
    if (!slug) return {};
    const targets = this.targets(project),
      out: Record<string, ArticleSnapshot | null> = {};
    for (const id of new Set(also.filter((x) => typeof x === 'string'))) {
      const t = targets.find((x) => x.id === id);
      if (!t || id === own) continue;
      try {
        out[id] = await this.need().provider(project, id).findBySlug(slug);
      } catch {
        return fail(systemMessageText('articles.alsoUnreadable', { 0: t.name }), 502);
      }
    }
    return { also: out, alsoSlug: slug };
  }
  /**
   * Decide at start: the linked article; else a new article on the chosen target (`{ targetId }`); with nothing chosen,
   * the playbook's target, or the default target for a blog post. `'repo'` keeps the pull request. `also` lists other
   * targets: a linked article's slug found there (pre-read) is updated, otherwise the article is created there.
   * `translate` (a translation playbook) starts the linked article's translation instead (startTranslation).
   */
  async startDelivery(project: string, taskId: string, w: Work, playbookId: string, changes: boolean, choice: any, tx: any, pre: any = {}, translate?: { by: string; at: string }) {
    if (!changes || choice === 'repo') return;
    const targets = this.targets(project);
    const linked = w.article?.targetId ? targets.find((t) => t.id === w.article.targetId) : undefined;
    if (w.article?.targetId && !linked) return fail(systemMessageText('articles.targetMissing'), 409);
    const named = choice && typeof choice === 'object' && typeof choice.targetId === 'string';
    const chosen = named ? targets.find((t) => t.id === choice.targetId) : undefined;
    if (named && !chosen && !linked) return fail(systemMessageText('articles.targetMissing'), 409);
    let target = linked || chosen;
    if (!target && !named) {
      const entry = this.playbookTargets(project)[playbookId];
      if (entry === 'repo') return;
      target = (entry && targets.find((t) => t.id === entry)) || (playbookId === 'blog-post' ? targets.find((t) => t.default) || targets[0] : undefined);
    }
    if (!target) return;
    // A translation publishes to the article's own target only.
    const ids = !translate && Array.isArray(choice?.also) ? [...new Set(choice.also.filter((x) => typeof x === 'string' && x !== target.id))] : [];
    if (ids.length > MAX_ALSO) return fail(systemMessageText('articles.tooManyTargets'), 400);
    if (ids.some((id) => !targets.some((t) => t.id === id))) return fail(systemMessageText('articles.targetMissing'), 409);
    // The slugs were looked up before the lock: they must still be the linked article's.
    if (ids.length && linked && w.article.articleId && pre.alsoSlug !== w.article.slug) return fail(systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'), 409);
    const also = [];
    for (const id of ids) {
      const found = w.article?.articleId ? pre.also?.[id] : null;
      let sourceKey = null;
      if (found) {
        sourceKey = this.s.key('article', project, taskId, randomUUID());
        await this.s.put(sourceKey, found, tx);
      }
      also.push({ targetId: id, articleId: found?.id || null, sourceKey });
    }
    // The languages chosen at start, primary first (2026-10-24): the target's own, in the order given. Without them (a
    // task started before, or by a client that sends none) the Agent writes every language at once, as it always did.
    const locales = Array.isArray(choice?.locales) ? [...new Set<string>(choice.locales.filter((l: unknown) => typeof l === 'string' && target.locales.includes(l)))] : [];
    w.delivery = { kind: 'article', targetId: target.id, articleId: linked ? w.article.articleId || null : null, sourceKey: linked ? w.article.sourceKey || null : null, ...(also.length ? { also } : {}), ...(locales.length ? { locales } : {}) };
    if (translate) await this.startTranslation(w, target, locales, translate, tx, (await this.s.p.project(project).catch(() => null))?.language);
  }
  /**
   * A translation (2026-10-25): the linked article as it is published stands in for an approved primary version, so the
   * first run already translates (phase `translate`) and the source language is neither written nor reviewed again.
   * `locales` is the source first, then the languages to write; without it, the source is the target's first language
   * the article has, translated into the ones it lacks (all others when it lacks none).
   */
  private async startTranslation(w: Work, target: any, locales: string[], { by, at }: { by: string; at: string }, tx: any, language?: string | null) {
    const d = w.delivery!;
    const source: ArticleSnapshot | null = d.articleId && d.sourceKey ? await this.s.snapshot(d.sourceKey, tx) : null;
    if (!source) return fail(systemMessageText('articles.translateNeedsArticle'), 409);
    const present = articleLocales(source),
      fallback = translationDefault(target.locales, present, undefined, language);
    const from = locales[0] || fallback.from,
      to = locales.length ? locales.slice(1) : fallback.to;
    if (!present.includes(from)) return fail(systemMessageText('articles.translateNoSource'), 409);
    if (!to.length) return fail(systemMessageText('articles.translateNoLanguages'), 400);
    const was = source.locales[from] || {};
    const text = { title: was.title || '', description: was.description || '', body: was.body || '' };
    // Every field the source has: whether a translation is out of date is not known, so all of it is translated.
    const fields = ARTICLE_FIELDS.filter((f) => text[f].trim());
    w.delivery = { ...d, locales: [from, ...to], translateFrom: { artifactId: null, at, by, draft: { locales: {} }, text, fields, published: true } };
  }
  /** Whether an approval of this version is of the primary language only, with other languages still to translate. */
  needsTranslation(w: Work, output: Artifact) {
    const d = w.delivery;
    return Boolean(d?.locales && d.locales.length > 1 && !d.translateFrom && output.article);
  }
  /**
   * The approved primary version, kept for the run that writes the other languages: its draft (merged back under them)
   * and the primary language's text as readers will see it, with the fields this version changed. Returns `update` when
   * the article already has some of those languages (they are edited in place, 2026-10-28), else `translate`.
   */
  async approvePrimary(w: Work, output: Artifact, actor: string, at: string, tx: any): Promise<'update' | 'translate'> {
    const d = w.delivery!, primary = d.locales![0], a: ArticleProposal = output.article;
    const base = d.sourceKey ? await this.s.snapshot(d.sourceKey, tx) : null;
    const draft = a.draft.locales?.[primary] || {}, was = base?.locales?.[primary] || {};
    const text = { title: draft.title ?? was.title ?? '', description: draft.description ?? was.description ?? '', body: draft.body ?? was.body ?? '' };
    // A new article translates every field; an update only the fields this version changed in the primary language.
    const fields = d.articleId ? a.changes.filter((c) => c.startsWith(`${primary}.`)).map((c) => c.slice(primary.length + 1)) : ['title', 'description', 'body'].filter((f) => (text as any)[f]);
    w.delivery = { ...d, translateFrom: { artifactId: output.id, at, by: actor, draft: a.draft, text, fields } };
    return inPlaceLocales(d, base ? articleLocales(base) : null).length ? 'update' : 'translate';
  }
  /** What the Runner gets for an article step: the target's shape and the current source article. */
  async runInput(project: string, w: Work, tx: any) {
    const d = w.delivery,
      target = this.need().target(project, d.targetId);
    const source = d.sourceKey ? await this.s.snapshot(d.sourceKey, tx) : null;
    const fields = Object.fromEntries(
      target.locales.map((l) => [
        l,
        target.kind === 'nocobase-api' ? Object.keys(target.fields.locales[l] || {}) : target.kind === 'git-files' ? ['body', ...(target.format === 'frontmatter' ? (target.frontmatter ? ['title', 'description'] : []) : Object.keys(target.metadata?.keys[l] || {}))] : ['title', 'description', 'body'],
      ]),
    );
    // With languages chosen at start: the primary first, then, once it is approved, the others. Without them (a task
    // started before 2026-10-24, or by a caller that sends none) every language is written at once (phase `all`), and
    // the target's first language is named as the primary (2026-10-27): the Agent always knows which language the
    // article is written in, whatever language the project, the brief or the outline use.
    const L = d.locales?.length ? d.locales : null, t = L && L.length > 1 ? d.translateFrom : null;
    let languages: any = L ? { primary: L[0], others: L.slice(1), phase: 'primary', write: [L[0]] } : { primary: target.locales[0], others: target.locales.slice(1), phase: 'all', write: target.locales };
    // A change requested to the primary once it was approved (2026-11-30) rewrites the primary alone; the languages
    // already translated stay, and say the primary changed until a person updates them.
    if (t && d.rewrite !== 'primary') {
      // The other languages once the primary is approved. A language the article already has is updated in place with
      // the primary's changes (phase `update`, 2026-10-28, T-53: translating the whole new primary replaced wording
      // nobody asked to change); one it lacks, and every language of a new article or of a translation, is translated
      // from the whole approved text. Update translations for the changes (2026-11-30, `since`) updates the languages
      // the task translated with what the primary changed since.
      // Languages a person updated by hand since stay as they are, and on Try again (2026-11-30) a language a person
      // filled in by hand after the translation failed is not translated over.
      const inPlace = t.update ?? inPlaceLocales(d, source ? articleLocales(source) : null),
        index = articleStepIndex(w),
        cur: ArticleProposal | undefined = index >= 0 ? w.results[index]?.article : undefined,
        curBase = cur?.baseKey ? await this.s.snapshot(cur.baseKey, tx) : null;
      let write = L!.slice(1).filter((l) => !(t.update && t.handUpdated?.includes(l)));
      const fresh = write.filter((l) => !inPlace.includes(l)),
        empty = cur ? fresh.filter((l) => !hasText(languageText(cur, curBase, l))) : fresh;
      if (empty.length < fresh.length && (empty.length || inPlace.length)) write = write.filter((l) => inPlace.includes(l) || empty.includes(l));
      const update = inPlace.filter((l) => write.includes(l));
      const approved = { ...t.text, fields: ARTICLE_FIELDS.filter((f) => t.text?.[f]?.trim()) };
      const changes = () => primaryChanges(t.since || source?.locales[L![0]], t.text, t.fields || []);
      languages = { ...languages, phase: update.length ? 'update' : 'translate', write, approved, ...(update.length ? { update, translate: write.filter((l) => !update.includes(l)), changes: changes() } : {}) };
    }
    return { target: { name: target.name, locales: target.locales, fields, status: supportsStatus(target) }, action: d.articleId ? 'update' : 'create', source: source ? { id: source.id, slug: source.slug, status: source.status, locales: source.locales } : null, languages, ...((await this.previous(w, tx, languages.phase)) || {}) };
  }
  /**
   * The version the change request is about, whole, for the run that revises it (2026-11-04, T-62: asked only to add
   * screenshots to a version the owner had edited by hand, the Agent rewrote the article from its source, since it was
   * never given that version). `editedByHand` says a person wrote its text: saved it with Edit directly, recorded it
   * themselves, or restored a version they wrote (`writtenByHand`; a restored Agent version is still the Agent's text).
   */
  private async previous(w: Work, tx: any, phase?: string) {
    const out = w.results[w.stageIndex ?? 0];
    if (!out?.article) return null;
    // Also the version a person made on the step itself (2026-11-30: edited or restored after the Agent stopped or
    // failed), which Try again continues from, and the translated version Update translations for the changes edits.
    const given = out.rejectedAt || (phase === 'primary' && out.createdBy !== 'agent') || (phase === 'update' && w.delivery?.translateFrom?.since);
    if (!given) return null;
    const a: ArticleProposal = out.article;
    const base: ArticleSnapshot | null = a.baseKey ? await this.s.snapshot(a.baseKey, tx) : null;
    const locales = {};
    for (const l of new Set([...Object.keys(base?.locales || {}), ...Object.keys(a.draft.locales)])) locales[l] = { ...base?.locales[l], ...a.draft.locales[l] };
    const slug = a.draft.slug || base?.slug, status = a.draft.status ?? base?.status;
    return { previous: { version: out.version, editedByHand: writtenByHand(out), article: { ...(slug ? { slug } : {}), ...(status ? { status } : {}), locales } } };
  }
  /**
   * A Runner's article for the phase it was asked for: the primary language alone (other languages it wrote anyway are
   * left for the translation), or the approved primary version with the other languages added (the primary as approved).
   */
  private byPhase(input: any, article: unknown) {
    const L = input?.article?.languages, a = article && typeof article === 'object' ? (article as any) : null;
    if (!L || !a || !a.locales || typeof a.locales !== 'object') return article;
    if (L.phase === 'primary') return { ...a, locales: a.locales[L.primary] ? { [L.primary]: a.locales[L.primary] } : {} };
    const approved = input.delivery?.translateFrom?.draft;
    if ((L.phase !== 'translate' && L.phase !== 'update') || !approved) return article;
    // Field by field (2026-11-30): an update returns only the fields it changed, over the text the task translated.
    const written = Object.fromEntries((L.write as string[]).filter((l) => a.locales[l]).map((l) => [l, { ...approved.locales?.[l], ...a.locales[l] }]));
    return { ...approved, ...(typeof a.summary === 'string' ? { summary: a.summary } : {}), locales: { ...approved.locales, ...written } };
  }
  /** Validate a Runner's article against the target; the artifact keeps the proposal and its base. */
  async proposal(project: string, input: any, article: unknown): Promise<ArticleProposal> {
    const d = input.delivery;
    const base = d.sourceKey ? await this.s.snapshot(d.sourceKey) : null;
    // Only the primary is kept in phase `primary`: an article in other languages only would otherwise read as empty.
    // Only the other languages are kept once it is approved: an article in the primary only would pass as the approved
    // version again (T-53).
    const L = input?.article?.languages, wrong = L?.phase === 'primary' ? primaryOnly(L.primary, article) : L?.phase === 'translate' || L?.phase === 'update' ? writesNone(L.write || [], L.primary, article) : undefined;
    if (wrong) return fail(draftRejection(wrong), 422);
    return this.proposalOf(project, d, base, this.byPhase(input, article), 422);
  }
  private async proposalOf(project: string, d: any, base: ArticleSnapshot | null, draft: unknown, status: number, tx?: any) {
    let p: ArticleProposal;
    try {
      p = this.need().proposal(project, { targetId: d.targetId, articleId: d.articleId, base, baseKey: d.sourceKey, draft, primary: this.primaryOn(project, d, d.targetId) });
    } catch (error) {
      if (error instanceof ArticleError) return fail(draftRejection(error), status);
      throw error;
    }
    if (!p.changes.length) return fail(systemMessageText('articles.noChanges'), status);
    if (d.also?.length) p.also = await this.alsoProposals(project, d, p, d.also.map((x) => ({ targetId: x.targetId, articleId: x.articleId, baseKey: x.sourceKey })), base, status, tx);
    return p;
  }
  /**
   * A run's article on the version the task has when the run finishes (2026-11-30): the languages the run was given to
   * write, over the current version's others. While the other languages are translated a person may edit or restore
   * the primary, and a primary rewritten after the translation keeps the translations, which then say it changed.
   * `raw` is the article as the Agent returned it, for the fields an update left as they were. A result that does not
   * fit the version any more throws, and the run fails with the reason (service.ts finish), to be tried again.
   */
  async onto(project: string, run: any, w: Work, p: ArticleProposal, raw: any, tx: any): Promise<ArticleProposal> {
    let L: any;
    try {
      L = JSON.parse(run.input || '{}')?.article?.languages;
    } catch {
      return p;
    }
    const cur: ArticleProposal | undefined = w.results[run.flowStage]?.article;
    if (!L || L.phase === 'all' || !cur || !raw?.locales || !w.delivery) return p;
    const d = w.delivery,
      primary = L.phase === 'primary';
    // A primary written before approval stands alone: what else the version has is a primary language changed since
    // (Change primary language), not a translation of it.
    const locales: any = primary && !(d.translateFrom && !d.translateFrom.published) ? {} : { ...cur.draft.locales };
    for (const l of (L.write || []) as string[]) {
      const own = p.draft.locales[l];
      if (!own || !raw.locales[l]) continue;
      // A primary is written whole; an update returns the fields it changed, the rest of the language staying as is.
      locales[l] = primary ? own : { ...cur.draft.locales[l], ...Object.fromEntries(Object.keys(raw.locales[l]).filter((f) => (own as any)[f] !== undefined).map((f) => [f, (own as any)[f]])) };
    }
    const { locales: _, ...rest } = p.draft;
    let draft: any;
    if (primary) {
      // What a person changed on the version while the run wrote (its slug, a status) stays theirs.
      draft = { ...rest, locales };
      if (run.movedBase) {
        const startId = run.startArtifactId || run.baseArtifactId,
          start: any = startId ? (await this.s.snapshot(this.s.key('artifact', run.projectId, run.taskId, startId), tx))?.article?.draft : null,
          now: any = cur.draft;
        for (const k of ['slug', 'status', 'verifyText'])
          if (!start || now[k] !== start[k]) {
            if (now[k] === undefined) delete draft[k];
            else draft[k] = now[k];
          }
      }
    } else draft = { ...cur.draft, ...(rest.summary !== undefined ? { summary: rest.summary } : {}), locales };
    if (digest(draft) === digest(p.draft)) return p;
    return this.proposalOf(project, d, d.sourceKey ? await this.s.snapshot(d.sourceKey, tx) : null, draft, 409, tx);
  }
  /**
   * The language a new article must have a title and body in (cleanDraft's `primary`, 2026-10-27): on the task's target,
   * its primary language, whichever the person chose. Another target is checked once the article has every language:
   * its own first language when the task writes it, else the first of the task's languages it has. A task started
   * without languages keeps each target's own first language. A draft with the primary alone (2026-11-30: rewritten,
   * edited or restored after approval, before the other languages have text) is not checked there either, as before
   * approval: the target needs the translation, which comes later.
   */
  private primaryOn(project: string, d: any, targetId: string, draft?: { locales?: Record<string, Partial<Record<string, unknown>>> }) {
    const L: string[] = d?.locales || [];
    if (!L.length) return undefined;
    if (targetId === d.targetId) return L[0];
    const primaryOnly = draft && !L.slice(1).some((l) => ARTICLE_FIELDS.some((f) => String(draft.locales?.[l]?.[f] ?? '').trim()));
    if (L.length > 1 && (!d.translateFrom || primaryOnly)) return null;
    const own = this.need().target(project, targetId).locales;
    return L.includes(own[0]) ? own[0] : (L.find((l) => own.includes(l)) ?? own[0]);
  }
  /** The proposals for the other targets, from the primary's draft. `source` is the primary's base. */
  private async alsoProposals(project: string, d: any, primary: ArticleProposal, legs: any[], source: ArticleSnapshot | null, status: number, tx?: any) {
    const out = [];
    for (const l of legs) {
      const base = l.baseKey ? await this.s.snapshot(l.baseKey, tx) : null;
      try {
        out.push({
          ...this.need().alsoProposal(project, { targetId: l.targetId, articleId: l.articleId, base, baseKey: l.baseKey, source, draft: primary.draft, primary: this.primaryOn(project, d, l.targetId, primary.draft) }),
          ...(l.conflicts?.length ? { conflicts: l.conflicts } : {}),
          ...(l.carried?.length ? { carried: l.carried } : {}),
        });
      } catch (error) {
        if (error instanceof ArticleError) return fail(draftRejection(error), status);
        throw error;
      }
    }
    return out;
  }
  /**
   * The release record for an approved article. Pages and the check phrase come from the target and the draft; the note
   * is the owner's, else what the approved primary version changed and which languages followed it (releaseNote).
   */
  async release(project: string, task: any, w: Work, output: Artifact, note: string, tx: any) {
    const a: ArticleProposal = output.article;
    const legs = [a, ...(a.also || [])];
    if (!legs.some((l) => l.changes.length || l.carried?.length)) return fail(systemMessageText('articles.noChanges'), 409);
    // The task images the article shows are uploaded when it is published (2026-11-03): only to a target that takes
    // images, and only images of this task.
    const linked = new Set([...(projectWork(task).images || []), ...(task.evidence?.attachmentIds || [])]);
    for (const l of legs) {
      const ids = draftImageIds(l.draft);
      if (!ids.length) continue;
      const target = this.need().target(project, l.targetId);
      if (!ARTICLE_CAPABILITIES[target.kind]?.images) return fail(systemMessageText('articles.imagesUnsupported', { 0: target.name }), 409);
      if (ids.some((id) => !linked.has(id))) return fail(systemMessageText('articles.imageMissing'), 409);
    }
    const pages = [],
      drafts: string[] = w.delivery?.drafts || [];
    const records = legs.map((l, i) => {
      const slug = l.draft.slug || (i ? l.slug : '') || '';
      const target = this.need().target(project, l.targetId);
      if (slug) pages.push(...articlePages(target, slug, l.changes.length ? l.changes : l.carried || []));
      // A new article goes to a target that keeps a status as a draft, for a person to publish there (cmsStatus).
      const draft = (!l.articleId || drafts.includes(l.targetId)) && supportsStatus(target);
      return { targetId: l.targetId, articleId: l.articleId, key: randomUUID(), slug, ...(a.also?.length ? { state: 'publishing' } : {}), ...(draft ? { draft: true } : {}) };
    });
    // The phrase is looked for in the primary language first. It must be new against what the draft was written on
    // and against the article as the task linked it (`w.article`), which a rebase leaves as it was.
    const target = this.need().target(project, a.targetId),
      first = this.primaryOn(project, w.delivery, a.targetId) || target.locales[0],
      sourceKey = w.article?.sourceKey;
    const base = a.baseKey ? await this.s.snapshot(a.baseKey, tx) : null,
      source = sourceKey && sourceKey !== a.baseKey ? await this.s.snapshot(sourceKey, tx) : base;
    const verifyText = verifyPhrase(a.draft, base, [...new Set([first, ...a.changes.filter((c) => c.includes('.')).map((c) => c.split('.')[0])])], source);
    return {
      state: 'publishing',
      note: releaseNote({ owner: note, ...(await this.recordOf(project, w, a, tx)), title: task.title }),
      pages: [...new Set(pages)].slice(0, 10),
      ...(verifyText ? { verifyText } : {}),
      article: { artifactId: output.id, ...records[0] },
      ...(records.length > 1 ? { also: records.slice(1) } : {}),
    };
  }
  /**
   * What the record says this task changed: the sentence of the primary-language version that was approved (the version
   * the other languages were translated from, not that step's own summary), and the languages updated in place or
   * translated in this task, in the project language. `a` is the version being published.
   */
  private async recordOf(project: string, w: Work, a: ArticleProposal, tx: any) {
    const d = w.delivery,
      t = d?.translateFrom;
    const change = changeSentence(t ? t.draft : a.draft);
    if (!t || !d.locales || d.locales.length < 2) return { change, languages: '' };
    const source = d.sourceKey ? await this.s.snapshot(d.sourceKey, tx) : null,
      inPlace = inPlaceLocales(d, source ? articleLocales(source) : null);
    const written = d.locales.slice(1).filter((l) => a.changes.some((c) => c.startsWith(`${l}.`)));
    const language = languageOf(await this.s.p.project(project).catch(() => null));
    return { change, languages: languagesLine(language, written.filter((l) => inPlace.includes(l)), written.filter((l) => !inPlace.includes(l))) };
  }
  /**
   * Once (2026-11-04): article releases recorded before `releaseNote` copied the published version's summary for the
   * reviewer, or fell back to the title. Their notes are written again by the same rule from what the task kept, without
   * a model call: the approved primary version's summary for the record and the languages line. A note the owner wrote
   * stays, and so does a receipt that is not a copy of the note. No line in Activity.
   */
  async repairNotes() {
    const flag = 'nr-migrations:release-notes-1';
    if (await this.s.snapshot(flag)) return 0;
    let n = 0;
    for await (const rows of pagesById(this.s.repo('nrTasks'))) {
      for (const row of rows) {
        const t = row.toJSON ? row.toJSON() : row,
          project = String(t.projectId),
          taskId = String(t.id);
        if (!projectWork(t).release?.article?.artifactId) continue;
        await this.s.lock(project, taskId, async (tx) => {
          const task = await this.s.task(project, taskId, tx),
            w = projectWork(task),
            r = w.release,
            id = r?.article?.artifactId;
          if (!id) return;
          const shipped = (await this.s.snapshot(this.s.key('artifact', project, taskId, id), tx)) || w.results.find((x) => x?.id === id);
          if (!shipped?.article || ![shipped.article.draft?.summary, task.title].includes(r.note)) return;
          const note = releaseNote({ change: '', languages: '', ...(await this.recordOf(project, w, shipped.article, tx)), title: task.title });
          if (note === r.note) return;
          if (w.receipt?.note === r.note) w.receipt = { ...w.receipt, note };
          r.note = note;
          await this.s.save(task, w, tx);
          n++;
        });
      }
    }
    await this.s.p.db.sequelize.transaction(async (tx: any) => this.s.put(flag, { at: now(), repaired: n }, tx));
    return n;
  }
  kick(project: string, taskId: string, tx: any) {
    const go = () => {
      void this.publish(project, taskId).catch(() => undefined);
    };
    if (typeof tx?.afterCommit === 'function') tx.afterCommit(go);
    else go();
  }
  /**
   * The article a task changes, linked before it starts (`linkArticle`), or with a change of playbook after it started
   * (`restartWithPlaybook`, 2026-11-11): `{ targetId, articleId }` read before the lock (`pre.snapshot`), a target alone
   * for a new article, or no target to unlink.
   */
  async link(project: string, taskId: string, w: Work, v: any, at: string, tx: any, pre: { snapshot?: ArticleSnapshot | null }, event: any) {
    const s = this.s;
    if (!v?.targetId) {
      w.article = undefined;
      event.note = '';
      return;
    }
    const target = this.need().target(project, String(v.targetId));
    let sourceKey = null;
    if (v.articleId) {
      if (!pre.snapshot || pre.snapshot.id !== String(v.articleId)) return fail(systemMessageText('articles.provider.notFound'), 404);
      sourceKey = s.key('article', project, taskId, randomUUID());
      await s.put(sourceKey, pre.snapshot, tx);
    }
    const title = pre.snapshot ? pre.snapshot.locales[target.locales[0]]?.title || pre.snapshot.slug : '';
    // The languages it has text in, for a translation's choice of what to translate (2026-10-25).
    w.article = { targetId: target.id, articleId: v.articleId ? String(v.articleId) : null, slug: pre.snapshot?.slug || '', title: clip(title, 300), sourceKey, linkedAt: at, ...(pre.snapshot ? { locales: articleLocales(pre.snapshot) } : {}) };
    event.note = w.article.title || target.name;
  }
  /**
   * The article version a person changes with a command (2026-11-30): the version under review, or on the article step
   * itself its latest version, while the step's Agent runs (the languages it does not write) or after it stopped or
   * failed. Not once the article is published: it is then changed in the CMS.
   */
  private changing(w: Work, stageKey: unknown): { index: number; review: boolean } {
    const index = w.stageIndex ?? 0,
      stage = w.flow?.stages[index];
    if (w.stage !== 'flow' || !stage || stage.key !== stageKey) return fail(systemMessageText('taskExecution.workflowMovedAnotherStageRefresh'), 409);
    if (stage.kind === 'review' && w.flow!.stages[index + 1]?.kind === 'release') return { index: index - 1, review: true };
    if (index === articleStepIndex(w)) return { index, review: false };
    return fail(systemMessageText('taskExecution.actionNotSupportedCurrentStage'), 409);
  }
  /**
   * A person's version of the article: `draft` over the current version's base, as Edit directly and a restore make it.
   * On the article step while its Agent runs, the languages the run writes cannot change (its result writes them), and
   * the run continues on this version instead (`movedBase`), its result written over it (`onto`). Translations a person
   * fills in where there were none are taken as translated from the primary as it is now.
   */
  private async saveVersion(project: string, taskId: string, task: any, w: Work, index: number, review: boolean, draftInput: any, content: string, actor: string, at: string, tx: any, event: any, extra: { pasted?: boolean; restoredFrom?: any } = {}) {
    const s = this.s,
      output = w.results[index]!,
      a: ArticleProposal = output.article;
    const base = a.baseKey ? await s.snapshot(a.baseKey, tx) : null;
    let next: ArticleProposal;
    try {
      next = this.need().proposal(project, { targetId: a.targetId, articleId: a.articleId, base, baseKey: a.baseKey, draft: { ...draftInput, ...(a.draft.verifyText && draftInput?.verifyText === undefined ? { verifyText: a.draft.verifyText } : {}) }, primary: this.primaryOn(project, w.delivery, a.targetId) });
    } catch (error) {
      if (error instanceof ArticleError) return fail(draftRejection(error), 400);
      throw error;
    }
    if (a.carried) next.carried = a.carried;
    if (a.also?.length) next.also = await this.alsoProposals(project, w.delivery, next, a.also, base, 400, tx);
    if (![next, ...(next.also || [])].some((l) => l.changes.length || l.carried?.length)) return fail(systemMessageText('articles.noChanges'), 409);
    const locales = [...new Set([...(w.delivery?.locales || []), ...Object.keys(a.draft.locales), ...Object.keys(next.draft.locales)])];
    const changed = locales.filter((l) => !sameText(languageText(a, base, l), languageText(next, base, l)));
    const active: any[] = review ? [] : (await s.list('run', project, taskId, tx)).filter((r: any) => runs(r) && r.flowStage === index);
    const writing = active.flatMap(runWrites).filter((l) => changed.includes(l));
    if (writing.length) return fail(systemMessageText('articles.agentWriting', { 0: languageNames(writing) }), 409);
    // Images pasted into Edit directly (2026-11-03) are the person's own uploads until the edit is saved: linked now.
    const linked = new Set([...(w.images || []), ...(task.evidence?.attachmentIds || [])]);
    const unlinked = draftImageIds(next.draft).filter((id) => !linked.has(id));
    if (unlinked.length && !extra.pasted) return fail(systemMessageText('articles.imageMissing'), 409);
    if (unlinked.length) await s.linkImages(project, taskId, w, { imageIds: unlinked }, actor, tx, PASTED_PER_EDIT);
    const producer = w.flow!.stages[index];
    const artifact: any = { ...(await s.flowArtifactOf(project, taskId, w, producer.key, content, actor, at, tx)), article: { ...next, ...(a.conflicts ? { conflicts: a.conflicts } : {}) }, ...(extra.restoredFrom ? { restoredFrom: extra.restoredFrom } : {}) };
    await s.put(s.key('artifact', project, taskId, artifact.id), artifact, tx);
    w.results[index] = artifact;
    for (const r of active) await s.put(s.key('run', project, taskId, r.id), { ...r, baseArtifactId: artifact.id, baseRejectedAt: undefined, movedBase: true, startArtifactId: r.startArtifactId ?? r.baseArtifactId }, tx);
    const d = w.delivery,
      t = d?.translateFrom,
      L = d?.locales || [];
    if (t && !t.published && L.length > 1 && L.slice(1).some((l) => hasText(languageText(next, base, l)))) {
      const now = languageText(next, base, L[0]),
        translated = L.slice(1).filter((l) => hasText(languageText(next, base, l)));
      if (!L.slice(1).some((l) => hasText(languageText(a, base, l)))) w.delivery = { ...d!, translateFrom: { ...t, text: now, since: undefined, update: undefined, pending: undefined, handUpdated: undefined } };
      else if (!sameText(now, translationBasis(t))) {
        // The languages a person updated by hand after the primary changed (2026-11-30): once every translated one is,
        // they follow the primary as it is now, and the page stops saying it changed. A change to the primary after
        // them asks for them again.
        const hand = [...new Set([...(changed.includes(L[0]) ? [] : t.handUpdated || []), ...changed.filter((l) => l !== L[0] && translated.includes(l))])];
        w.delivery = { ...d!, translateFrom: translated.every((l) => hand.includes(l)) ? { ...t, text: now, since: undefined, update: undefined, pending: undefined, handUpdated: undefined } : { ...t, handUpdated: hand.length ? hand : undefined } };
      } else if (t.handUpdated) w.delivery = { ...d!, translateFrom: { ...t, handUpdated: undefined } };
    }
    // The changes kept while editing (article-edit.ts) are this version now.
    await s.articleEditing.clear(project, taskId, tx);
    event.artifactId = artifact.id;
    if (changed.length) event.locales = changed;
    return artifact;
  }
  /**
   * One language of an earlier version as the current one (2026-11-30): its text, applied to the article as the task
   * has it now like an edit, so the other languages stay as they are and a rebase since makes no difference. Any version
   * of the step, while no Agent writes that language (shared/article-versions.ts).
   */
  private async restoreLanguage(project: string, taskId: string, task: any, w: Work, v: any, actor: string, at: string, tx: any, event: any) {
    const s = this.s,
      { index, review } = this.changing(w, v.stageKey),
      output = w.results[index],
      locale = String(v.locale);
    if (!output?.article || output.id !== v.currentId || (review && output.rejectedAt)) return fail(systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'), 409);
    const chosen: Artifact | null = typeof v.artifactId === 'string' ? await s.snapshot(s.key('artifact', project, taskId, v.artifactId), tx) : null;
    const writing = review ? [] : (await s.list('run', project, taskId, tx)).filter((r: any) => runs(r) && r.flowStage === index).flatMap(runWrites);
    const problem = languageRestoreProblem(output, chosen, locale, writing);
    if (problem === 'agentWriting') return fail(systemMessageText('articles.agentWriting', { 0: languageNames([locale]) }), 409);
    if (problem) return fail(systemMessageText('articles.cannotRestore'), 409);
    const a: ArticleProposal = output.article,
      base = a.baseKey ? await s.snapshot(a.baseKey, tx) : null;
    // The fields that version changed in the article it was written on, over the article as it is now: what someone
    // changed in the CMS since (a rebase brought it in) stays, as the version never changed it.
    const was = chosen!.article.baseKey ? await s.snapshot(chosen!.article.baseKey, tx) : null,
      own: any = chosen!.article.draft.locales?.[locale] || {};
    const text = Object.fromEntries(ARTICLE_FIELDS.map((f) => [f, own[f] !== undefined && own[f] !== (was?.locales?.[locale]?.[f] ?? (was ? '' : undefined)) ? own[f] : (base?.locales?.[locale]?.[f] ?? '')])) as LanguageText;
    if (!hasText(text) || sameText(text, languageText(a, base, locale))) return fail(systemMessageText('articles.cannotRestore'), 409);
    const draft = { ...a.draft, locales: { ...a.draft.locales, [locale]: overBase(base, locale, text) } };
    await this.saveVersion(project, taskId, task, w, index, review, draft, output.content, actor, at, tx, event, { restoredFrom: { artifactId: chosen!.id, version: chosen!.version, byHand: writtenByHand(chosen!), locale } });
    event.restoredFrom = chosen!.id;
    event.note = locale;
    return true;
  }
  /** A change request to one language of a version that has its others (2026-11-30): the primary is rewritten alone. */
  aim(w: Work, locale: unknown) {
    const d = w.delivery;
    if (!d || typeof locale !== 'string') return;
    w.delivery = { ...d, rewrite: d.translateFrom && !d.translateFrom.published && locale === d.locales?.[0] ? 'primary' : undefined };
  }
  /**
   * A run that wrote the other languages landed (2026-11-30): they now follow the primary it was given, and Update
   * translations for the changes is no longer waiting.
   */
  landed(w: Work, run: { input?: string; mode?: string }) {
    const d = w.delivery,
      t = d?.translateFrom;
    if (t && (t.pending || t.handUpdated) && runWrites(run).some((l) => l !== d!.locales?.[0])) w.delivery = { ...d!, translateFrom: { ...t, pending: undefined, handUpdated: undefined } };
  }
  /** A version reached review, by a run or a person: what the last change request was about is settled. */
  settled(w: Work) {
    if (w.delivery?.rewrite) w.delivery = { ...w.delivery, rewrite: undefined };
  }
  /**
   * Try again on a translation that wrote nothing yet (2026-11-30): it translates the primary as it is now, which a
   * person may have changed since it was approved. Languages already written stay translated from what they were.
   */
  async beforeRetry(w: Work, tx: any) {
    const d = w.delivery,
      t = d?.translateFrom,
      L = d?.locales || [],
      index = articleStepIndex(w),
      out = index >= 0 ? w.results[index] : null;
    if (!t || t.published || d!.rewrite || L.length < 2 || !out?.article || w.stageIndex !== index) return;
    const a: ArticleProposal = out.article,
      base = a.baseKey ? await this.s.snapshot(a.baseKey, tx) : null;
    // Every language to translate filled in by hand since: there is nothing left to write, and the version goes to
    // review as it is (a change request, an update asked for, or one in place still runs).
    const source = d!.sourceKey ? await this.s.snapshot(d!.sourceKey, tx) : null,
      inPlace = t.update ?? inPlaceLocales(d, source ? articleLocales(source) : null);
    if (!inPlace.length && !out.rejectedAt && !t.pending && L.slice(1).every((l) => hasText(languageText(a, base, l)))) return fail(systemMessageText('articles.nothingToTranslate'), 409);
    if (L.slice(1).some((l) => hasText(languageText(a, base, l)))) return;
    const now = languageText(a, base, L[0]);
    if (!sameText(now, t.text)) w.delivery = { ...d!, translateFrom: { ...t, artifactId: out.id, text: now, draft: a.draft, since: undefined, update: undefined, pending: undefined, handUpdated: undefined } };
  }
  /** Commands that belong to article delivery. Returns false for any other command. */
  async command(project: string, taskId: string, task: any, w: Work, v: any, actor: string, at: string, tx: any, pre: { snapshot?: ArticleSnapshot | null }, event: any) {
    const s = this.s;
    if (v.command === 'linkArticle') {
      if (w.stage !== 'plan' || w.flow) return fail(systemMessageText('articles.linkBeforeStart'), 409);
      await this.link(project, taskId, w, v, at, tx, pre, event);
      return true;
    }
    if (v.command === 'editArticleDraft') {
      if (v.edits !== undefined && !articleEditsInput.safeParse(v.edits).success) return fail(systemMessageText('taskExecution.articleEditInvalid'), 400);
      const { index, review } = this.changing(w, v.stageKey);
      const output = w.results[index];
      if (!output?.article || output.id !== v.artifactId || (review && output.rejectedAt)) return fail(systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'), 409);
      const a: ArticleProposal = output.article;
      // Languages filled in by hand on the article step go to review as the Agent's would (2026-11-30, T-98: the
      // translation failed and nobody could write it instead): `submit`, with the edits made a version first, or with
      // no `article` the version as it is (one restored or saved before).
      const submit = async () => {
        if ((await s.list('run', project, taskId, tx)).some(runs)) return fail(systemMessageText('taskExecution.runInProgress'), 409);
        // Once the primary is approved the review is of every language: one still empty is translated or filled first.
        const d = w.delivery,
          L = d?.locales || [],
          sent: ArticleProposal = w.results[index]!.article,
          sentBase = sent.baseKey ? await s.snapshot(sent.baseKey, tx) : null;
        const missing = d?.translateFrom ? L.slice(1).filter((l) => !hasText(languageText(sent, sentBase, l))) : [];
        if (missing.length) return fail(systemMessageText('articles.languagesMissing', { 0: languageNames(missing) }), 409);
        event.submitted = true;
        this.settled(w);
        await s.enterStage(project, taskId, task, w, index + 1, tx, actor, at);
      };
      if (v.submit === true && !review && v.article === undefined) {
        // A version sent back with a change request goes to review again only changed (a new version).
        if (output.rejectedAt) return fail(systemMessageText('articles.noChanges'), 409);
        event.artifactId = output.id;
        await submit();
        return true;
      }
      const content = typeof v.content === 'string' && v.content.trim() ? v.content.trim().slice(0, 30000) : output.content;
      const artifact = await this.saveVersion(project, taskId, task, w, index, review, v.article, content, actor, at, tx, event, { pasted: true });
      // How many places AI rewrote (as the page counted them) and the person changed by hand, for its Activity line.
      const base = a.baseKey ? await s.snapshot(a.baseKey, tx) : null;
      const places = editPlaces(articleText(a.draft, base), articleText(artifact.article.draft, base));
      artifact.edits = { ai: v.edits?.ai ?? 0, hand: Math.max(0, places - (v.edits?.ai ?? 0)) } satisfies ArticleEdits;
      await s.put(s.key('artifact', project, taskId, artifact.id), artifact, tx);
      w.results[index] = artifact;
      if (v.submit === true && !review) await submit();
      return true;
    }
    if (v.command === 'restoreArticleVersion') {
      if (typeof v.locale === 'string') return this.restoreLanguage(project, taskId, task, w, v, actor, at, tx, event);
      // An earlier version back under review whole (2026-11-04, T-62), as clients before 2026-11-30 ask: a new version
      // with the chosen one's whole article and notes, every language, field, image, slug and status as they were.
      // Nothing is deleted and no Agent runs; the version it replaces stays in Activity and can be restored in turn.
      const { index } = s.flowStageOf(w, v.stageKey, ['review']);
      const producer = w.flow.stages[index - 1],
        output = w.results[index - 1];
      if (!output?.article || output.id !== v.currentId || output.rejectedAt) return fail(systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'), 409);
      const chosen: Artifact | null = typeof v.artifactId === 'string' ? await s.snapshot(s.key('artifact', project, taskId, v.artifactId), tx) : null;
      if (!restorable(output, chosen)) return fail(systemMessageText('articles.cannotRestore'), 409);
      // Not one that lacks a language the current version has, or the primary (2026-11-30: rounds no longer limit it, and
      // a version from before the translation would drop it; one from before Change primary language has none).
      const L = w.delivery?.locales || [],
        same = chosen.article.baseKey ? await s.snapshot(chosen.article.baseKey, tx) : null,
        has = (x: ArticleProposal, l: string) => hasText(languageText(x, same, l));
      if (L.length > 1 && (!has(chosen.article, L[0]) || L.some((l) => has(output.article, l) && !has(chosen.article, l)))) return fail(systemMessageText('articles.cannotRestore'), 409);
      // Its images were linked to the task when that version was saved; checked again, as approval will.
      const linked = new Set([...(w.images || []), ...(task.evidence?.attachmentIds || [])]);
      if (draftImageIds(chosen.article.draft).some((id) => !linked.has(id))) return fail(systemMessageText('articles.imageMissing'), 409);
      const { rebasedFrom: _rebased, ...article } = structuredClone(chosen.article);
      const artifact = { ...(await s.flowArtifactOf(project, taskId, w, producer.key, chosen.content, actor, at, tx)), article, restoredFrom: { artifactId: chosen.id, version: chosen.version, byHand: writtenByHand(chosen) } };
      await s.put(s.key('artifact', project, taskId, artifact.id), artifact, tx);
      w.results[index - 1] = artifact;
      await s.articleEditing.clear(project, taskId, tx);
      event.artifactId = artifact.id;
      event.restoredFrom = chosen.id;
      return true;
    }
    if (v.command === 'updateTranslations') {
      // Update translations for the changes (2026-11-30): the primary changed after the other languages were written
      // from it. The Agent edits the languages already translated with what changed since (phase `update`, as for an
      // article that has them, T-53) and translates the ones still missing; never by itself, only when asked.
      const { index, review } = this.changing(w, v.stageKey);
      const d = w.delivery!, t = d.translateFrom, L = d.locales || [], output = w.results[index];
      if (!output?.article || output.id !== v.artifactId || (review && output.rejectedAt)) return fail(systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'), 409);
      if (!review && (await s.list('run', project, taskId, tx)).some(runs)) return fail(systemMessageText('taskExecution.runInProgress'), 409);
      const a: ArticleProposal = output.article, base = a.baseKey ? await s.snapshot(a.baseKey, tx) : null;
      const now = languageText(a, base, L[0]),
        was = t ? translationBasis(t) : undefined;
      const fields = t ? ARTICLE_FIELDS.filter((f) => now[f] !== (was?.[f] || '')) : [];
      if (!t || t.published || L.length < 2 || !fields.length) return fail(systemMessageText('articles.translationsCurrent'), 409);
      // The languages updated by hand since are left as they are. Until the run lands (`pending`) the translations still
      // follow `since`, so the page keeps saying the primary changed if it fails or is stopped.
      const translated = L.slice(1).filter((l) => hasText(languageText(a, base, l)) && !t.handUpdated?.includes(l));
      w.delivery = { ...d, rewrite: undefined, translateFrom: { artifactId: output.id, at, by: actor, draft: { ...a.draft, ...(t.draft?.summary !== undefined ? { summary: t.draft.summary } : {}) }, text: now, fields, since: was, update: translated, pending: true, ...(t.handUpdated ? { handUpdated: t.handUpdated } : {}) } };
      event.artifactId = output.id;
      event.note = translated.length ? 'update' : 'translate';
      await s.enterStage(project, taskId, task, w, index, tx, actor, at);
      return true;
    }
    if (v.command === 'retryPublish') {
      // Every leg that failed goes back to publishing, with its own idempotency key.
      s.flowStageOf(w, v.stageKey, ['release']);
      const r = w.release;
      if (!r?.article || r.state !== 'publish_failed') return fail(systemMessageText('articles.nothingToRetry'), 409);
      for (const rec of legsOf(r))
        if (stateOf(r, rec) === 'publish_failed') {
          if (r.also) rec.state = 'publishing';
          clearFailure(rec);
        }
      r.state = 'publishing';
      this.kick(project, taskId, tx);
      return true;
    }
    if (v.command === 'rebaseArticle') {
      // Both versions are kept: the approved draft goes back to review against each conflicting article as it is now,
      // with the fields both sides changed marked for a person to decide. A leg already published is based on what it
      // published, so its own write is not taken for someone else's. Publishing needs a fresh approval.
      const { index } = s.flowStageOf(w, v.stageKey, ['release']);
      const r = w.release;
      const legs = r?.article ? legsOf(r) : [];
      if (!r?.article || r.state !== 'publish_conflict' || !legs.some((rec) => stateOf(r, rec) === 'publish_conflict' && rec.conflict)) return fail(systemMessageText('articles.nothingToRebase'), 409);
      if (stateOf(r, r.article) === 'publish_conflict' && r.article.conflict?.reason === 'missing') return fail(systemMessageText('articles.articleMissing'), 409);
      const producer = w.flow.stages[index - 2],
        approved = await s.snapshot(s.key('artifact', project, taskId, r.article.artifactId), tx);
      if (!producer || !approved?.article) return fail(systemMessageText('taskExecution.contentUpdatedRefreshBeforeSaving'), 409);
      const old: ArticleProposal = approved.article;
      // Each leg's next base: the article now (a conflict), what it published (done), or the base it had (failed).
      const rebased = async (i: number) => {
        const rec = legs[i],
          p = proposalOf(approved, i),
          st = stateOf(r, rec),
          was = p.baseKey ? await s.snapshot(p.baseKey, tx) : null;
        const keep = async (snap: ArticleSnapshot) => {
          const key = s.key('article', project, taskId, randomUUID());
          await s.put(key, snap, tx);
          return key;
        };
        if (st === 'publish_conflict') {
          const c = rec.conflict || {},
            conflicts = (c.fields || []).map((f) => ({ ...f, base: clip(f.base, 20000), current: clip(f.current, 20000), draft: clip(f.draft, 20000) }));
          if (pre.legs?.[i]) return { articleId: p.articleId, base: pre.legs[i], baseKey: await keep(pre.legs[i]), conflicts };
          if (i && c.reason === 'missing') return { articleId: null, base: null, baseKey: null, conflicts };
          if (i && c.reason === 'slug_taken' && c.currentKey) {
            const current = await s.snapshot(c.currentKey, tx);
            if (current) return { articleId: current.id, base: current, baseKey: c.currentKey, conflicts };
          }
          return { articleId: p.articleId, base: was, baseKey: p.baseKey, conflicts };
        }
        if (rec.published) {
          const snap = publishedSnapshot(was, withImageUrls(p, w.imageUrls?.[rec.targetId]), rec.published);
          return { articleId: rec.published.articleId, base: snap, baseKey: await keep(snap), carried: [...new Set([...(p.carried || []), ...rec.published.written])] };
        }
        return { articleId: p.articleId, base: was, baseKey: p.baseKey, ...(p.carried ? { carried: p.carried } : {}) };
      };
      const primary = await rebased(0);
      let next: ArticleProposal;
      try {
        // Images already uploaded to the target are written at their address there, which the base now holds too. An
        // address that cannot be an image's stays the task image, uploaded again when the new version is published.
        next = this.need().proposal(project, { targetId: old.targetId, articleId: primary.articleId, base: primary.base, baseKey: primary.baseKey, draft: withImageUrls(old, usableImageUrls(w.imageUrls?.[old.targetId])).draft, primary: this.primaryOn(project, w.delivery, old.targetId) });
      } catch (error) {
        if (error instanceof ArticleError) return fail(draftRejection(error), 409);
        throw error;
      }
      if (primary.carried) next.carried = primary.carried;
      const others = [];
      for (let i = 1; i < legs.length; i++) others.push({ targetId: legs[i].targetId, ...(await rebased(i)) });
      if (others.length) next.also = await this.alsoProposals(project, w.delivery, next, others, primary.base, 409, tx);
      const artifact = { ...(await s.flowArtifactOf(project, taskId, w, producer.key, approved.content, actor, at, tx)), article: { ...next, ...(primary.conflicts?.length ? { conflicts: primary.conflicts } : {}), rebasedFrom: approved.id } };
      await s.put(s.key('artifact', project, taskId, artifact.id), artifact, tx);
      w.results[index - 2] = artifact;
      // A new article already waiting as a draft is updated in place by the next approval, and still waits there.
      const drafts = legs.filter(awaitsCms).map((rec) => rec.targetId);
      if (w.delivery) w.delivery = { ...w.delivery, articleId: primary.articleId, sourceKey: primary.baseKey, ...(others.length ? { also: others.map((o) => ({ targetId: o.targetId, articleId: o.articleId, sourceKey: o.baseKey })) } : {}), ...(drafts.length ? { drafts } : {}) };
      w.release = undefined;
      event.artifactId = artifact.id;
      await s.enterStage(project, taskId, task, w, index - 1, tx, actor, at);
      return true;
    }
    if (v.command === 'repushDraft') {
      // A draft someone deleted in the CMS before publishing it is created again, as approved, with a fresh key.
      s.flowStageOf(w, v.stageKey, ['release']);
      const r = w.release;
      const gone = r?.state === 'awaiting_cms' ? legsOf(r).filter((rec) => awaitsCms(rec) && rec.cms?.status === 'missing') : [];
      if (!gone.length) return fail(systemMessageText('articles.nothingToRepush'), 409);
      for (const rec of gone) {
        const i = legsOf(r).indexOf(rec);
        Object.assign(rec, { key: randomUUID(), articleId: null, published: undefined, cms: undefined, editUrl: undefined });
        if (r.also) rec.state = 'publishing';
        else delete rec.state;
        if (i === 0 && w.delivery) w.delivery = { ...w.delivery, articleId: null };
        if (i && w.delivery?.also?.[i - 1]) w.delivery.also[i - 1] = { ...w.delivery.also[i - 1], articleId: null };
      }
      r.state = 'publishing';
      event.note = gone.map((rec) => this.nameOf(project, rec.targetId)).join(', ');
      this.kick(project, taskId, tx);
      return true;
    }
    return false;
  }
  /**
   * Someone says they published the article in the CMS (I've published it): its primary leg counts as published from
   * now, with the article as it then is as the overwrite watch's baseline (read on the next check). Other targets
   * keep being checked.
   */
  confirmCms(w: Work, actor: string, at: string) {
    const rec = w.release?.article;
    if (!awaitsCms(rec)) return;
    rec.state = 'published';
    rec.cms = { ...rec.cms, at, status: 'published', nextAt: undefined };
    rec.cmsLive = { at, by: actor };
  }
  /** Publish the approved article of one task to each target still publishing. Safe to call repeatedly: a write is adopted, never repeated. */
  async publish(project: string, taskId: string) {
    const key = `${project}:${taskId}`;
    if (this.running.has(key) || !this.delivery) return;
    this.running.add(key);
    try {
      const claim = await this.s.lock(project, taskId, async (tx) => {
        const task = await this.s.task(project, taskId, tx),
          w = projectWork(task),
          r = w.release;
        if (!r?.article || r.state !== 'publishing' || w.cancelledAt || w.archivedAt) return null;
        const artifact = await this.s.snapshot(this.s.key('artifact', project, taskId, r.article.artifactId), tx);
        if (!artifact?.article) return null;
        const legs = [];
        for (const [i, rec] of legsOf(r).entries()) {
          const p = proposalOf(artifact, i);
          if (stateOf(r, rec) === 'publishing' && p) legs.push({ i, p, key: rec.key, base: p.baseKey ? await this.s.snapshot(p.baseKey, tx) : null });
        }
        // The task images the legs show that their target has not taken yet, read here on the task's connection. A kept
        // address that cannot be an image's (2026-11-17: a storage's bare origin) counts as not taken.
        const urls = Object.fromEntries(Object.entries(w.imageUrls || {}).map(([t, m]) => [t, usableImageUrls(m)]));
        const wanted = [...new Set(legs.flatMap((l) => draftImageIds(l.p.draft).filter((id) => !urls[l.p.targetId]?.[id])))];
        const files: MaterialAttachment[] = wanted.length && this.s.p.taskAttachments ? await this.s.p.taskAttachments.forAgent(tx.connection, project, taskId, wanted) : [];
        return { r, artifact, legs, urls, files };
      });
      if (!claim) return;
      const outcomes = [];
      for (const l of claim.legs) {
        // The images first: the article is written with their addresses in the target.
        const images = await this.uploadImages(project, taskId, l.p, claim.urls[l.p.targetId] || {}, claim.files);
        const outcome = 'urls' in images ? await this.delivery.publish(project, withImageUrls(l.p, images.urls), l.base, l.key) : images;
        // Every failed leg leaves a line in the application log (`nb-studio app logs`), whether or not it is recorded.
        if (outcome.kind === 'failed') this.s.p.app?.logger?.warn?.('NocoReach article publish failed', { projectId: project, taskId, targetId: l.p.targetId, step: outcome.step, code: outcome.code, detail: outcome.detail });
        outcomes.push(outcome);
      }
      await this.s.lock(project, taskId, async (tx) => {
        const task = await this.s.task(project, taskId, tx),
          w = projectWork(task),
          r = w.release;
        if (!r?.article || r.state !== 'publishing' || r.article.artifactId !== claim.r.article.artifactId) return;
        const legs = legsOf(r);
        for (const [n, l] of claim.legs.entries()) {
          const rec = legs[l.i];
          if (rec && stateOf(r, rec) === 'publishing') await this.record(project, taskId, w, r, l.i, rec, l.p, outcomes[n], tx);
        }
        this.settle(r, now());
        await this.s.save(task, w, tx);
      });
    } finally {
      this.running.delete(key);
    }
  }
  /**
   * Upload the task images a leg's draft shows that its target has not taken yet (2026-11-03), and keep each address
   * on the task at once (`imageUrls`, per target): a retry, an export check or a rebase uses the same address, and an
   * image is never uploaded twice. Images the article does not show are not uploaded. An address is kept only once it
   * opened as an image (ArticleDelivery.uploadImage); one that does not stops the leg at `images` with
   * `image_address_unusable`, and the next attempt uploads that image again.
   */
  private async uploadImages(project: string, taskId: string, p: ArticleProposal, known: Record<string, string>, files: MaterialAttachment[]): Promise<{ urls: Record<string, string> } | PublishFailure> {
    const uploaded: Record<string, string> = {};
    for (const id of draftImageIds(p.draft).filter((x) => !known[x])) {
      const file = files.find((f) => f.id === id);
      if (!file?.read) {
        await this.keepUrls(project, taskId, p.targetId, uploaded);
        return { kind: 'failed', code: 'image_missing', step: 'images', detail: id };
      }
      try {
        uploaded[id] = await this.delivery.uploadImage(project, p.targetId, { name: file.name, type: file.type, bytes: await file.read() });
      } catch (error) {
        await this.keepUrls(project, taskId, p.targetId, uploaded);
        const f = failed('images', error);
        return { ...f, code: error instanceof ArticleError && error.message === 'images_unsupported' ? 'images_unsupported' : f.code === 'unauthorized' ? 'image_upload_denied' : f.code };
      }
    }
    await this.keepUrls(project, taskId, p.targetId, uploaded);
    return { urls: { ...known, ...uploaded } };
  }
  private async keepUrls(project: string, taskId: string, targetId: string, uploaded: Record<string, string>) {
    if (!Object.keys(uploaded).length) return;
    await this.s.lock(project, taskId, async (tx) => {
      const task = await this.s.task(project, taskId, tx),
        w = projectWork(task);
      w.imageUrls = { ...w.imageUrls, [targetId]: { ...w.imageUrls?.[targetId], ...uploaded } };
      await this.s.save(task, w, tx);
    });
  }
  /** Keep an article as read from a target, for a later comparison; returns its key. */
  private async keep(project: string, taskId: string, snap: ArticleSnapshot, tx: any) {
    const key = this.s.key('article', project, taskId, randomUUID());
    await this.s.put(key, snap, tx);
    return key;
  }
  private nameOf(project: string, targetId: string) {
    try {
      return this.delivery.target(project, targetId).name;
    } catch {
      return targetId;
    }
  }
  private async record(project: string, taskId: string, w: Work, r: any, i: number, a: any, p: ArticleProposal, outcome: PublishOutcome, tx: any) {
    const at = now(),
      name = this.nameOf(project, a.targetId);
    const note = (text: string) => (r.also ? `${name}: ${text}` : text);
    if (outcome.kind === 'published') {
      const snap = outcome.snapshot;
      // A draft's status is the person's to change in the CMS: it is not a field the overwrite watch compares.
      const written = [...new Set([...(p.carried || []), ...outcome.written])].filter((f) => !a.draft || f !== 'status');
      a.published = { articleId: snap.id, slug: snap.slug, version: snap.version, written, at, ...(outcome.adopted ? { adopted: true } : {}) };
      if (!a.slug) {
        try {
          // The primary's pages come first.
          const mine = articlePages(this.delivery.target(project, a.targetId), snap.slug, p.changes);
          r.pages = [...new Set(i ? [...r.pages, ...mine] : [...mine, ...r.pages])].slice(0, 10);
        } catch {
          /* the target was removed after publishing */
        }
      }
      a.articleId = snap.id;
      a.slug = snap.slug;
      if (w.delivery && i === 0 && !w.delivery.articleId) w.delivery = { ...w.delivery, articleId: snap.id };
      if (i && w.delivery?.also?.[i - 1] && !w.delivery.also[i - 1].articleId) w.delivery.also[i - 1] = { ...w.delivery.also[i - 1], articleId: snap.id };
      a.conflict = undefined;
      clearFailure(a);
      if (snap.editUrl) a.editUrl = snap.editUrl;
      // A new article now waits in the CMS as a draft; its export, if the target has one, follows its publication
      // there. A target that published it at once keeps no drafts after all, and goes on as any other.
      if (a.draft && snap.status !== 'published') {
        a.state = 'drafted';
        a.cms = { at, status: snap.status === 'draft' ? 'draft' : 'unseen', nextAt: new Date(Date.now() + CMS_CHECK).toISOString() };
        w.history.push({ at, actor: 'system', action: 'articleDrafted', note: name });
        return;
      }
      a.draft = undefined;
      a.state = this.s.p.articleTargets?.downstream(project, a.targetId) ? 'exporting' : 'published';
      w.history.push({ at, actor: 'system', action: 'articlePublished', note: note(snap.slug) });
      return;
    }
    if (outcome.kind === 'conflict') {
      let currentKey;
      if (outcome.current) {
        currentKey = this.s.key('article', project, taskId, randomUUID());
        await this.s.put(currentKey, outcome.current, tx);
      }
      a.conflict = {
        reason: outcome.reason,
        at,
        ...(currentKey ? { currentKey } : {}),
        ...(outcome.fields ? { fields: outcome.fields.slice(0, 30).map((f) => ({ field: f.field, base: clip(f.base, 20000), current: clip(f.current, 20000), draft: clip(f.draft, 20000) })) } : {}),
        ...(outcome.divergence ? { divergence: outcome.divergence.slice(0, 30).map((d) => ({ path: clip(d.path, 500), field: d.field, git: clip(d.git, 20000), target: clip(d.target, 20000) })) } : {}),
      };
      a.state = 'publish_conflict';
      w.history.push({ at, actor: 'system', action: 'articleConflict', note: note(outcome.reason) });
      return;
    }
    a.error = outcome.code;
    // For Technical details: where it stopped and what the target or the error said.
    a.errorStep = outcome.step;
    a.errorDetail = outcome.detail ? clip(outcome.detail, 500) : undefined;
    a.errorAt = at;
    a.state = 'publish_failed';
    w.history.push({ at, actor: 'system', action: 'articlePublishFailed', note: note(outcome.code) });
  }
  /**
   * The release's state from its legs: publishing while any leg publishes; then a conflict, then a failure, waits for a
   * person; then exports pending; then the page check over every target's pages. A single-target release keeps the
   * shape it had before several targets (no state on its record).
   */
  private settle(r: any, at: string) {
    const states = legsOf(r).map((rec) => stateOf(r, rec)),
      was = r.state;
    if (!r.also && r.article.state !== 'drafted') delete r.article.state;
    if (states.includes('publishing')) r.state = 'publishing';
    else if (states.includes('publish_conflict')) r.state = 'publish_conflict';
    else if (states.includes('publish_failed')) r.state = 'publish_failed';
    else if (states.includes('exporting')) {
      if (was !== 'exporting' && was !== 'export_late') Object.assign(r, { state: 'exporting', nextCheckAt: new Date(Date.now() + 60000).toISOString(), deadline: new Date(Date.now() + EXPORT_HOURS * HOUR).toISOString() });
    } else this.published(r, at);
  }
  /** Once every leg is written: a primary pushed as a draft waits for a person in the CMS, anything else is checked online. */
  private published(r: any, at: string) {
    if (stateOf(r, r.article) === 'drafted') this.toCms(r, at);
    else this.toVerify(r, at);
  }
  /**
   * Waiting for a person to publish the draft in the CMS (2026-11-12). No deadline: the article is read every half
   * hour (checkCms) until it is published there, or someone says they published it.
   */
  private toCms(r: any, at: string) {
    Object.assign(r, { state: 'awaiting_cms', reason: undefined, mergedAt: at, checks: 0, nextCheckAt: undefined, deadline: undefined });
  }
  private toVerify(r: any, at: string) {
    const can = Boolean(r.verifyText && r.pages.length);
    Object.assign(r, { state: can ? 'verifying' : 'not_seen', ...(can ? {} : { reason: 'cannot_verify' }), mergedAt: at, checks: 0, nextCheckAt: at, deadline: new Date(Date.now() + 24 * HOUR).toISOString() });
  }
  /** The published content of one leg: its approved draft with the slug it was published under. */
  private publishedContent(p: ArticleProposal, slug: string) {
    return { slug, status: p.draft.status, locales: p.draft.locales };
  }
  /** Background work: interrupted publishes, export tracking, drafts waiting in the CMS and the post-publish overwrite watch. */
  async tick() {
    if (!this.delivery) return;
    for await (const rows of pagesById(this.s.repo('nrTasks'))) {
      for (const row of rows) {
        const t = row.toJSON ? row.toJSON() : row,
          w = projectWork(t),
          r = w.release,
          project = String(t.projectId),
          taskId = String(t.id);
        if (!r?.article || w.cancelledAt) continue;
        try {
          if (r.state === 'publishing') await this.publish(project, taskId);
          else if (r.state === 'exporting' && Date.parse(r.nextCheckAt || '') <= Date.now()) await this.checkExport(project, taskId);
          if (!w.archivedAt && legsOf(r).some((rec) => awaitsCms(rec) && !(Date.parse(rec.cms?.nextAt || '') > Date.now()))) await this.checkCms(project, taskId);
          if (legsOf(r).some((rec) => rec?.published && watched(rec))) await this.checkDrift(project, taskId);
        } catch {
          /* checked again on the next pass */
        }
      }
    }
  }
  private async checkExport(project: string, taskId: string) {
    const t = await this.s.task(project, taskId),
      work = projectWork(t),
      r = work.release;
    const artifact = await this.s.snapshot(this.s.key('artifact', project, taskId, r.article.artifactId));
    const results = new Map<number, { done: boolean; commit?: string } | null>();
    for (const [i, rec] of legsOf(r).entries()) {
      if (stateOf(r, rec) !== 'exporting' || !rec.published) continue;
      const p = proposalOf(artifact, i);
      try {
        results.set(i, p ? await this.delivery.exported(project, rec.targetId, this.publishedContent(withImageUrls(p, work.imageUrls?.[rec.targetId]), rec.published.slug), rec.published.written) : null);
      } catch {
        results.set(i, { done: false });
      }
    }
    await this.s.lock(project, taskId, async (tx) => {
      const task = await this.s.task(project, taskId, tx),
        w = projectWork(task),
        rel = w.release;
      if (rel?.state !== 'exporting' || rel.article?.artifactId !== r.article.artifactId) return;
      const at = now(),
        legs = legsOf(rel);
      for (const [i, result] of results) {
        const rec = legs[i];
        if (!rec || stateOf(rel, rec) !== 'exporting' || (result && !result.done)) continue;
        rec.exported = { at, ...(result?.commit ? { commit: result.commit } : {}) };
        if (rel.also) rec.state = 'exported';
        w.history.push({ at, actor: 'system', action: 'articleExported', note: result?.commit?.slice(0, 12) || '' });
      }
      if (!legs.some((rec) => stateOf(rel, rec) === 'exporting')) this.published(rel, at);
      else if (Date.now() > Date.parse(rel.deadline || '')) {
        rel.state = 'export_late';
        w.history.push({ at, actor: 'system', action: 'articleExportLate' });
      } else rel.nextCheckAt = new Date(Date.now() + 5 * 60000).toISOString();
      await this.s.save(task, w, tx);
    });
  }
  /**
   * Whether the drafts waiting in the CMS were published there (2026-11-12): each is read through the target. A target
   * that does not say has its pages opened for the release's phrase, as the page check does. A draft the target no
   * longer has is shown as missing, for a person to push again. Once the primary is published the task goes live.
   */
  private async checkCms(project: string, taskId: string) {
    const t = await this.s.task(project, taskId),
      r = projectWork(t).release;
    const seen = new Map<number, { status: string; snapshot?: ArticleSnapshot } | null>();
    for (const [i, rec] of legsOf(r).entries()) {
      if (!awaitsCms(rec) || Date.parse(rec.cms?.nextAt || '') > Date.now()) continue;
      let snap: ArticleSnapshot;
      try {
        snap = await this.delivery.read(project, rec.targetId, rec.articleId);
      } catch (error) {
        seen.set(i, error instanceof ArticleError && error.code === 'not_found' ? { status: 'missing' } : null);
        continue;
      }
      if (snap.status) {
        seen.set(i, { status: snap.status, snapshot: snap });
        continue;
      }
      let pages: string[] = [];
      try {
        pages = articlePages(this.delivery.target(project, rec.targetId), snap.slug, rec.published?.written || []);
      } catch {
        /* the target was removed: nothing to open */
      }
      const live = Boolean(r.verifyText && pages.length) && (await this.s.seenOnPages(project, pages, r.verifyText));
      seen.set(i, { status: live ? 'published' : 'unseen', snapshot: snap });
    }
    if (!seen.size) return;
    await this.s.lock(project, taskId, async (tx) => {
      const task = await this.s.task(project, taskId, tx),
        w = projectWork(task),
        rel = w.release;
      if (!rel?.article || rel.article.artifactId !== r.article.artifactId || w.cancelledAt || w.archivedAt) return;
      const at = now(),
        nextAt = new Date(Date.now() + CMS_CHECK).toISOString(),
        legs = legsOf(rel);
      let live = '';
      for (const [i, result] of seen) {
        const rec = legs[i];
        if (!awaitsCms(rec)) continue;
        if (!result) {
          // The target could not be read: tried again at the next check.
          rec.cms = { ...rec.cms, nextAt };
          continue;
        }
        const name = this.nameOf(project, rec.targetId);
        if (result.snapshot?.editUrl) rec.editUrl = result.snapshot.editUrl;
        if (result.status === 'published') {
          rec.state = 'published';
          rec.cms = { at, status: 'published' };
          // What the CMS holds as it goes out (the person's cover, layout and wording) is what later reads compare with.
          rec.cmsLive = { at, by: 'system', ...(result.snapshot ? { baselineKey: await this.keep(project, taskId, result.snapshot, tx) } : {}) };
          if (i === 0 && rel.state === 'awaiting_cms') live = name;
          else w.history.push({ at, actor: 'system', action: 'articleCmsPublished', note: name });
          continue;
        }
        if (result.status === 'missing' && rec.cms?.status !== 'missing') w.history.push({ at, actor: 'system', action: 'articleDraftMissing', note: name });
        rec.cms = { at, status: result.status === 'missing' ? 'missing' : result.status === 'draft' ? 'draft' : 'unseen', nextAt };
      }
      if (rel.state === 'awaiting_cms') rel.checks = (rel.checks || 0) + 1;
      if (live) await this.s.goLive(project, taskId, task, w, tx, 'system', at, { action: 'articleCmsLive', note: live });
      await this.s.save(task, w, tx);
    });
  }
  private async checkDrift(project: string, taskId: string) {
    const key = `${project}:${taskId}`;
    if (Date.now() - (this.checked.get(key) || 0) < HOUR) return;
    this.checked.set(key, Date.now());
    const t = await this.s.task(project, taskId),
      work = projectWork(t),
      r = work.release;
    const artifact = await this.s.snapshot(this.s.key('artifact', project, taskId, r.article.artifactId));
    if (!artifact?.article) return;
    const found = new Map<number, any[]>(),
      baselines = new Map<number, ArticleSnapshot>();
    for (const [i, rec] of legsOf(r).entries()) {
      const p = proposalOf(artifact, i);
      if (!rec.published || !p || !watched(rec)) continue;
      let fields: any[];
      try {
        // A draft is compared with what the CMS held when it was published, not with what was pushed. Seen published
        // by a person's word only, it is read once first and that becomes the baseline.
        let published: any = this.publishedContent(withImageUrls(p, work.imageUrls?.[rec.targetId]), rec.published.slug);
        if (rec.draft) {
          published = rec.cmsLive?.baselineKey ? await this.s.snapshot(rec.cmsLive.baselineKey) : null;
          if (!published) {
            baselines.set(i, await this.delivery.read(project, rec.targetId, rec.published.articleId));
            continue;
          }
        }
        ({ fields } = await this.delivery.drift(project, rec.targetId, rec.published.articleId, published, rec.published.written));
      } catch {
        continue;
      }
      const same = (x: any[] = []) => JSON.stringify(x.map((f) => f.field)) === JSON.stringify(fields.map((f) => f.field));
      if (!fields.length ? !rec.drift || rec.drift.resolvedAt : same(rec.drift?.fields) && !rec.drift?.resolvedAt) continue;
      found.set(i, fields);
    }
    if (!found.size && !baselines.size) return;
    await this.s.lock(project, taskId, async (tx) => {
      const task = await this.s.task(project, taskId, tx),
        w = projectWork(task),
        rel = w.release;
      if (!rel?.article) return;
      const at = now(),
        legs = legsOf(rel);
      for (const [i, snap] of baselines) {
        const rec = legs[i];
        if (rec?.cmsLive && !rec.cmsLive.baselineKey) rec.cmsLive = { ...rec.cmsLive, baselineKey: await this.keep(project, taskId, snap, tx) };
      }
      for (const [i, fields] of found) {
        const rec = legs[i];
        if (!rec?.published) continue;
        if (fields.length) {
          rec.drift = { at, fields: fields.slice(0, 30).map((f) => ({ field: f.field, published: clip(f.published, 20000), current: clip(f.current, 20000) })) };
          w.history.push({ at, actor: 'system', action: 'articleDrift', note: fields.map((f) => f.field).join(', ').slice(0, 200) });
        } else if (rec.drift) rec.drift = { ...rec.drift, resolvedAt: at };
      }
      await this.s.save(task, w, tx);
    });
  }
}
