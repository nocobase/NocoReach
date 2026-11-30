import { useState, type ReactNode } from 'react';
import { Check, History, Info } from 'lucide-react';
import { $t } from '#i18n';
import { formatDateTime } from '#lib/format';
import { cn } from '#lib/utils';
import { Button } from '#components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#components/ui/popover';
import { Tag } from '#components/reach/tag';
import { ChangeView } from '../change-view';
import { DocReader } from '../doc-view';
import type { Artifact, TaskData } from '../task-execution-types';
import { fieldChange, joinNames } from './article-model';
import {
  languageName,
  languageNames,
  languageVersions,
  madeBy,
  restoreAsked,
  restoreReason,
  stepVersions,
  type ArticleProgress,
  type LanguageState,
} from './article-step-model.js';
import { text } from './styles.js';

// The parts of the article card (2026-11-30, T-98; ui-references/stage-results-stay-2026-11-30) that every step shows
// alike: each language's state on its tab, the line under the tabs, the banner once the primary changed since the other
// languages were written from it, and each language's footer with its own versions to read and restore.

/** A language's state on its tab (article-step-model.ts `articleProgress`). */
export function LanguageStateTag({
  state,
  primary,
}: {
  state?: LanguageState;
  primary: string;
}) {
  switch (state) {
    case 'approved':
      return (
        <Tag tone='green' icon={<Check />}>
          {$t('articleCard.stateApproved')}
        </Tag>
      );
    case 'editedAfterApproval':
      return (
        <Tag tone='amber'>{$t('articleCard.stateEditedAfterApproval')}</Tag>
      );
    case 'agentWriting':
      return (
        <Tag tone='blue' dot>
          {$t('articleCard.stateAgentWriting')}
        </Tag>
      );
    case 'translating':
      return (
        <Tag tone='blue' dot>
          {$t('articleCard.stateTranslating')}
        </Tag>
      );
    case 'notTranslated':
      return <Tag tone='red'>{$t('articleCard.stateNotTranslated')}</Tag>;
    case 'primaryChanged':
      return (
        <Tag tone='amber'>
          {$t('articleCard.statePrimaryChanged', { 0: languageName(primary) })}
        </Tag>
      );
    default:
      return null;
  }
}

/** One line of help under the tabs, with ⓘ (a note, not a warning). */
export function CardHint({ children }: { children: ReactNode }) {
  return (
    <p className={cn(text.muted, 'flex items-start gap-1.5')}>
      <Info aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
      <span>{children}</span>
    </p>
  );
}

/**
 * The primary changed after the other languages were written from it (2026-11-30): where, and Update translations for
 * the changes, which has the Agent edit only what changed (phase `update`). Never by itself: the person decides.
 */
export function PrimaryChangedBanner({
  progress,
  busy,
  onUpdate,
}: {
  progress: ArticleProgress;
  busy: boolean;
  /** Left out for whoever may not change the task, or while an Agent runs. */
  onUpdate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { primary, changed, places, translated, since, current } = progress;
  if (!changed.length || !translated.length || !since || !current) return null;
  const fields = changed.map((f) => $t(`articleTask.field.${f}`));
  return (
    <div
      role='status'
      className='flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-nr-tint-violet bg-nr-tint-violet/40 px-3 py-2 text-sm'
    >
      <p className='min-w-0 flex-1'>
        {$t(
          places === 1
            ? 'articleCard.primaryChangedOne'
            : 'articleCard.primaryChangedMany',
          {
            0: languageName(primary),
            1: places,
            2: joinNames(fields),
            3: languageNames(translated),
          },
        )}
      </p>
      <div className='flex shrink-0 items-center gap-1'>
        {onUpdate && (
          <Button size='sm' disabled={busy} onClick={onUpdate}>
            {$t('articleCard.updateTranslations')}
          </Button>
        )}
        <Button size='sm' variant='ghost' onClick={() => setOpen(true)}>
          {$t('taskDetail.viewChanges')}
        </Button>
      </div>
      <DocReader
        open={open}
        onClose={() => setOpen(false)}
        title={$t('articleCard.changesTitle', { 0: languageName(primary) })}
        content=''
      >
        <ChangeView
          changes={changed.map((f) =>
            fieldChange(`${primary}.${f}`, since[f] || '', current[f]),
          )}
        />
      </DocReader>
    </div>
  );
}

export type RestoreLanguage = (
  chosen: Artifact,
  locale: string,
) => Promise<unknown>;

/**
 * Under each language: which version it is at and, for the primary, when it was approved; then its versions, each to
 * read or restore while no Agent writes that language (2026-11-30). A version that cannot be restored says why.
 */
export function LanguageFoot({
  data,
  out,
  locale,
  progress,
  who,
  onView,
  onRestore,
}: {
  data: TaskData;
  /** The version the card shows. */
  out: Artifact;
  locale: string;
  progress: ArticleProgress;
  /** A person's name by id, or the Agent's. */
  who: (v: Artifact) => string;
  onView: (v: Artifact, locale: string) => void;
  /** Left out where nothing can be restored (published, or whoever may not change the task). */
  onRestore?: RestoreLanguage;
}) {
  const list = languageVersions(data, out, locale),
    name = languageName(locale);
  // The language's own version, as its History lists it: the one it last changed in, not the article's latest.
  const own = list.find((x) => x.current)?.v || out;
  const approved =
    locale === progress.primary && progress.approvedAt
      ? stepVersions(data, out).find((v) => v.id === progress.approvedFrom)
      : undefined;
  const at = progress.approvedAt ? formatDateTime(progress.approvedAt) : '';
  const line =
    approved &&
    approved.id !== own.id &&
    progress.states[locale] === 'editedAfterApproval'
      ? $t('articleCard.footApprovedEarlier', {
          0: name,
          1: own.version,
          2: approved.version,
          3: at,
        })
      : locale === progress.primary && at
        ? $t('articleCard.footApproved', { 0: name, 1: own.version, 2: at })
        : $t('articleCard.foot', { 0: name, 1: own.version });
  return (
    <div className='flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5 text-xs text-muted-foreground'>
      <span>{line}</span>
      {list.length > 0 && (
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant='link'
                size='sm'
                className='h-auto p-0 text-xs font-normal'
              />
            }
          >
            <History className='size-3.5' aria-hidden='true' />
            {$t('articleCard.history', { 0: list.length })}
          </PopoverTrigger>
          <PopoverContent
            align='start'
            className='w-[28rem] max-w-[90vw] gap-0 p-0'
          >
            <p className='border-b px-3 py-2 text-xs text-muted-foreground'>
              {$t(
                list.length === 1
                  ? 'articleCard.historyTitleOne'
                  : 'articleCard.historyTitle',
                { 0: name, 1: list.length },
              )}
            </p>
            <ul className='flex max-h-80 flex-col overflow-y-auto py-1'>
              {list.map(({ v, current, same, problem }) => (
                <VersionRow
                  key={v.id}
                  data={data}
                  v={v}
                  out={out}
                  locale={locale}
                  current={current}
                  same={same}
                  problem={problem}
                  approved={v.id === progress.approvedFrom}
                  who={who(v)}
                  onView={() => onView(v, locale)}
                  onRestore={onRestore}
                />
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

function VersionRow({
  data,
  v,
  out,
  locale,
  current,
  same,
  problem,
  approved,
  who,
  onView,
  onRestore,
}: {
  data: TaskData;
  v: Artifact;
  out: Artifact;
  locale: string;
  current: boolean;
  same: boolean;
  problem: string | null;
  approved: boolean;
  who: string;
  onView: () => void;
  onRestore?: RestoreLanguage;
}) {
  const reason = restoreReason(problem, locale);
  return (
    <li
      className={cn(
        'grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-1.5 text-sm',
        current && 'bg-muted/60',
      )}
    >
      <span className='font-medium'>
        {$t('taskDetail.versionNumber', { 0: v.version })}
      </span>
      <span className='min-w-0'>
        <span className='flex flex-wrap items-center gap-x-2 gap-y-0.5'>
          <span className='min-w-0 break-words'>{madeBy(v, who)}</span>
          {approved && (
            <Tag tone='green' icon={<Check />}>
              {$t('articleCard.stateApproved')}
            </Tag>
          )}
        </span>
        <span className='block text-xs text-muted-foreground'>
          {formatDateTime(v.createdAt)}
          {!current && reason && onRestore ? ` · ${reason}` : ''}
        </span>
      </span>
      <span className='flex items-center gap-2 whitespace-nowrap text-xs'>
        {current ? (
          <span className='text-muted-foreground'>
            {$t('articleCard.versionCurrent')}
          </span>
        ) : (
          <>
            <Button
              variant='link'
              size='sm'
              className='h-auto p-0 text-xs font-normal'
              onClick={onView}
            >
              {$t('common.view')}
            </Button>
            {onRestore && !reason && !same && (
              <Button
                variant='link'
                size='sm'
                className='h-auto p-0 text-xs font-normal'
                onClick={() =>
                  void restoreAsked(data, out, v, locale).then((ok) =>
                    ok ? onRestore(v, locale) : undefined,
                  )
                }
              >
                {$t('articleCard.restore')}
              </Button>
            )}
          </>
        )}
      </span>
    </li>
  );
}
