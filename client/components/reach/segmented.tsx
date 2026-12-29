import type { ReactNode } from 'react';
import { cn } from '#lib/utils';

/** The group and item classes, for markup that cannot use `Segmented` (tabs with a tabpanel, buttons in a form). */
export const segmentedListClass =
  'inline-flex max-w-full shrink-0 flex-wrap overflow-hidden rounded-md border';
export const segmentedItemClass =
  'inline-flex h-8 items-center gap-1.5 px-3 text-sm whitespace-nowrap text-muted-foreground tabular-nums transition-colors hover:text-foreground focus-visible:relative focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-muted aria-pressed:font-medium aria-pressed:text-foreground aria-selected:bg-muted aria-selected:font-medium aria-selected:text-foreground';
export const segmentedTrackListClass =
  'inline-flex max-w-full shrink-0 flex-wrap items-center gap-0.5 rounded-md border border-border/70 bg-muted/75 p-0.5';
export const segmentedTrackItemClass =
  'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums transition-all hover:text-foreground focus-visible:relative focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-background aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-2xs aria-selected:bg-background aria-selected:font-medium aria-selected:text-foreground aria-selected:shadow-2xs';

export type SegmentedOption = {
  id: string;
  label: ReactNode;
  /** Shown on hover; also the accessible name when `label` is only an icon. */
  title?: string;
  disabled?: boolean;
};

/**
 * One look for every "pick one of a few" control:
 * - `default`: bordered inline segmented control for local view/metric switches.
 * - `track`: recessed track with an elevated active pill for global scope controls (date range, traffic mode).
 * `size='sm'` is for narrow side cards or compact toolbars.
 */
export function Segmented({
  label,
  options,
  value,
  onChange,
  size = 'default',
  variant = 'default',
  className,
}: {
  label: string;
  options: SegmentedOption[];
  value: string;
  onChange: (id: string) => void;
  size?: 'default' | 'sm';
  variant?: 'default' | 'track';
  className?: string;
}) {
  const isTrack = variant === 'track';
  return (
    <div
      className={cn(
        isTrack ? segmentedTrackListClass : segmentedListClass,
        className,
      )}
      role='group'
      aria-label={label}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type='button'
          aria-pressed={o.id === value}
          aria-label={typeof o.label === 'string' ? undefined : o.title}
          title={o.title}
          disabled={o.disabled}
          onClick={() => onChange(o.id)}
          className={cn(
            isTrack ? segmentedTrackItemClass : segmentedItemClass,
            !isTrack && size === 'sm' && 'h-6 px-2 text-xs',
            isTrack && size === 'sm' && 'h-6 px-2 text-xs',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
