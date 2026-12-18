import type { ReactNode } from 'react';
import { cn } from '#lib/utils';
import { show } from './model';

// Shares of sessions, which add up across the rows of one dimension (users do not). Traffic draws its channels, visitors
// and devices with it, and AI Search › AI traffic each AI and AI against the other channels.
export function Bars<T extends { key: string; sessions?: number | null }>({
  rows,
  total,
  name,
  accent,
  color,
  mark,
}: {
  rows: T[];
  total: number;
  name: (r: T) => string;
  accent?: (r: T) => boolean;
  /** A bar's own colour, for rows that keep one wherever they are drawn (each AI). */
  color?: (r: T) => string;
  /** A mark before a row's name, such as a ⚠ explaining data that may be off. */
  mark?: (r: T) => ReactNode;
}) {
  return (
    <ul className='flex flex-col gap-1.5'>
      {rows.map((r) => {
        const share = total ? (r.sessions ?? 0) / total : 0;
        return (
          <li
            key={r.key}
            className='grid grid-cols-[7rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-sm'
          >
            <span className='flex min-w-0 items-center gap-1'>
              {mark?.(r)}
              <span className='truncate' title={name(r)}>
                {name(r)}
              </span>
            </span>
            <span className='h-2 overflow-hidden rounded-sm bg-muted'>
              <span
                className={cn(
                  'block h-full rounded-sm',
                  color
                    ? ''
                    : accent?.(r)
                      ? 'bg-nr-ink-violet'
                      : 'bg-primary/70',
                )}
                style={{
                  width: `${Math.max(share * 100, share ? 1 : 0)}%`,
                  ...(color ? { background: color(r) } : {}),
                }}
              />
            </span>
            <span className='text-right tabular-nums text-muted-foreground'>
              {show(share, 'percent')}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
