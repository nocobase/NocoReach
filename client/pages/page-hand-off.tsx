import { useEffect, useState, type ReactElement } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { $t, $legacyText, type Message, useMessageState } from '#i18n';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { joinList } from '#lib/format';
import { Button } from '#components/ui/button';
import { Tag } from '#components/reach/tag';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { pageKey, type PageIdentity } from '../../shared/page-identity.js';
import { MAX_TASK_PAGES } from '../../shared/task-start.js';
import { createDraftTask, type TaskDraft } from './keyword-hand-off';
import { linkText, type SiteHit } from './task-detail/page-hits';
import './task-detail.css';

// Hand off to agent from a page of Website content (2026-12-02): the page comes picked, and more of the site's pages
// are added before the task is created, at most MAX_TASK_PAGES, the way Related pages adds them on the task page. The
// page it was handed off from stays picked, as the task's title, goal and brief are about it. The task is created with
// every page picked saved as its related pages in the same request (confirmDirection `linkPages`); when that is
// refused, nothing is created and the dialog stays open with the pages, to send again.

type Picked = { url: string; title: string };
const pathOf = (url: string) => {
  try {
    return decodeURI(new URL(url).pathname || '/');
  } catch {
    return url;
  }
};

export function PageHandOffDialog({
  projectId,
  page,
  identity,
  draft,
  playbookId,
  onClose,
  onDone,
}: {
  projectId: number;
  page: Picked;
  identity?: PageIdentity | null;
  /** The task's draft for the pages picked, the first one the page the hand-off started from. */
  draft: (pages: Picked[]) => TaskDraft;
  playbookId: string;
  onClose: () => void;
  onDone: (r: { ok: boolean; text: Message; taskId?: number }) => void;
}): ReactElement {
  const [picked, setPicked] = useState<Picked[]>([page]),
    [q, setQ] = useState(''),
    [hits, setHits] = useState<SiteHit[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useMessageState(''),
    full = picked.length >= MAX_TASK_PAGES;
  useEffect(() => {
    if (full) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      void api
        .action<SiteHit[]>('nrTaskWork', 'pages', {
          method: 'POST',
          body: { projectId: String(projectId), q },
          unwrap: 'data',
          signal: controller.signal,
        })
        .then((r) => {
          if (!controller.signal.aborted) setHits(Array.isArray(r) ? r : []);
        })
        .catch(() => {
          if (!controller.signal.aborted) setHits([]);
        });
    }, 250);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [q, full, projectId]);
  const keys = new Set(picked.map((p) => pageKey(p.url, identity))),
    fresh = (hits || []).filter((h) => !keys.has(pageKey(h.url, identity))),
    link = fresh.find((h) => h.link),
    shown = [
      ...fresh.filter((h) => !h.link).slice(0, link ? 5 : 6),
      ...(link ? [link] : []),
    ];
  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const d = draft(picked),
        r = await createDraftTask(
          projectId,
          d,
          playbookId,
          picked.map((p) => p.url),
        );
      if (!r.taskId) throw new Error($t('keywordHandOff.notHandedOffTryAgain'));
      onDone({
        ok: true,
        text: () =>
          $t('common.taskCreatedReadClickStart', { 0: r.title || d.title }),
        taskId: r.taskId,
      });
    } catch (e) {
      setError(() =>
        e instanceof Error
          ? $legacyText(e.message)
          : $t('keywordHandOff.notHandedOffTryAgain'),
      );
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{$t('common.handOffAgent')}</DialogTitle>
          <DialogDescription>{$t('pageHandOff.description')}</DialogDescription>
        </DialogHeader>
        <div className='flex min-w-0 flex-col gap-3 text-sm'>
          <ul
            className='-mr-1 flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-1'
            data-hand-off-pages=''
          >
            {picked.map((p) => (
              <li
                key={p.url}
                className='flex items-start justify-between gap-2 rounded-md border px-2.5 py-1.5'
              >
                <div className='nr-td-page min-w-0'>
                  <a
                    className='nr-link'
                    href={p.url}
                    target='_blank'
                    rel='noreferrer'
                  >
                    {p.title || pathOf(p.url)}
                    <ExternalLink aria-hidden='true' className='shrink-0' />
                  </a>
                  <small>{pathOf(p.url)}</small>
                </div>
                {p === picked[0] ? (
                  <Tag tone='grey' data-source-page=''>
                    {$t('pageHandOff.sourcePage')}
                  </Tag>
                ) : (
                  <Button
                    size='sm'
                    variant='ghost'
                    disabled={busy}
                    aria-label={$t('taskDetail.removeRelatedPage', {
                      0: p.title || pathOf(p.url),
                    })}
                    onClick={() =>
                      setPicked((list) => list.filter((x) => x !== p))
                    }
                  >
                    {$t('common.remove')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {full ? (
            <p className='nr-td-muted' data-pages-full=''>
              {$t('taskDetail.relatedPagesFull', { 0: MAX_TASK_PAGES })}
            </p>
          ) : (
            <>
              <label className='nr-td-search'>
                <Search aria-hidden='true' />
                <input
                  aria-label={$t('common.searchPages')}
                  value={q}
                  disabled={busy}
                  placeholder={$t('taskDetail.addRelatedPage')}
                  onChange={(e) => setQ(e.target.value)}
                />
              </label>
              {hits &&
                (shown.length ? (
                  <ul className='nr-td-hits'>
                    {shown.map((h) => (
                      <li key={`${h.link ? 'link' : 'page'}:${h.url}`}>
                        <button
                          type='button'
                          data-use-link={h.link ? '' : undefined}
                          disabled={busy}
                          onClick={() => {
                            setPicked((list) => [
                              ...list,
                              { url: h.url, title: h.link ? '' : h.title },
                            ]);
                            setQ('');
                          }}
                        >
                          <b>
                            {h.link
                              ? $t('taskPages.useLink')
                              : h.title || pathOf(h.url)}
                          </b>
                          <small>
                            {h.link ? linkText(h.url) : pathOf(h.url)}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className='nr-td-muted'>
                    {$t('taskDetail.noMatchingPages')}
                  </p>
                ))}
              <p className='nr-td-muted' data-pages-count=''>
                {$t('pageHandOff.count', {
                  0: picked.length,
                  1: MAX_TASK_PAGES,
                })}
              </p>
            </>
          )}
          {error && (
            <p role='alert' className='nr-error'>
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant='outline' disabled={busy} onClick={onClose}>
            {$t('common.cancel')}
          </Button>
          <Button disabled={busy} onClick={() => void create()}>
            {busy
              ? $t('pageHandOff.creating')
              : $t('pageHandOff.create', { 0: picked.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The other pages picked, as a line of the brief after the first page's numbers. */
export const otherPagesLine = (pages: Picked[]) =>
  pages.length > 1
    ? $t('pageHandOff.otherPages', {
        0: joinList(pages.slice(1).map((p) => p.url)),
      })
    : '';
