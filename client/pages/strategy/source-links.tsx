import { $t, $tj } from '#i18n';
import type { ReactElement } from 'react';
import { ExternalLinkIcon } from 'lucide-react';
import { pageKey } from '../../../shared/page-identity.js';
import { safeLink } from '../analytics';
import { citedSignals, type Row } from './board';
import { titleOf } from './insights-view';

type SourceLink = { url: string; title: string; host: string };

/**
 * What a growth opportunity was found in and a reader can open: the discussion, the video or the competitor's page of
 * each change it cites, in the order it cites them (Growth potential shows the first one's figures). The page to
 * change is left out, as Where to change links to it.
 */
function sourceLinksOf(row: Row): SourceLink[] {
  const order = row.card.signalIds ?? [],
    target = pageKey(row.card.target),
    seen = new Set<string>();
  return [...citedSignals(row)]
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .flatMap((s) => {
      const url = s.url ? safeLink(s.url) : undefined;
      if (!url || seen.has(url) || (target && pageKey(url) === target))
        return [];
      seen.add(url);
      return [
        {
          url,
          title: titleOf(s),
          host: new URL(url).hostname.replace(/^www\./, ''),
        },
      ];
    });
}

/** Sources: each a link in a new tab, with the site it opens. */
export function SourceLinks({ row }: { row: Row }): ReactElement | null {
  const links = sourceLinksOf(row);
  if (!links.length) return null;
  return (
    <section
      className='flex flex-col gap-1.5'
      aria-label={$t('strategy.briefSources')}
      data-source-links=''
    >
      <h3 className='text-xs font-medium text-muted-foreground'>
        {$t('strategy.briefSources')}
      </h3>
      <ul className='flex flex-col gap-1 text-sm leading-relaxed'>
        {links.map((l) => (
          <li key={l.url} className='break-words'>
            <a
              className='nr-link'
              href={l.url}
              target='_blank'
              rel='noreferrer'
            >
              {l.title}
              <ExternalLinkIcon
                className='ml-1 inline size-3.5 align-[-2px]'
                aria-hidden='true'
              />
            </a>
            <span className='ml-2 text-xs text-muted-foreground'>{l.host}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Existing page · <address>": the address opens the page when it is one, and stays text when it is a description. */
export function ExistingPage({ target }: { target: string }): ReactElement {
  const url = safeLink(target);
  return (
    <span className='break-words' data-where='existing'>
      {$tj('growth.where.existing', {
        0: url ? (
          <a className='nr-link' href={url} target='_blank' rel='noreferrer'>
            {target}
          </a>
        ) : (
          target
        ),
      })}
    </span>
  );
}
