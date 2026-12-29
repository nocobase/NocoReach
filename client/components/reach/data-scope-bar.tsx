import type { ReactNode } from 'react';
import { cn } from '#lib/utils';

/**
 * Page-level global scope strip unifying date range, traffic mode, and site filters
 * into one cohesive control bar so users immediately see what governs the cards below.
 */
export function DataScopeBar({
  primary,
  secondary,
  className,
}: {
  primary: ReactNode;
  secondary?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot='data-scope-bar'
      className={cn(
        'rounded-lg border border-border/80 bg-muted/35',
        className,
      )}
    >
      <div className='flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5'>
        {primary}
      </div>
      {secondary ? (
        <div className='flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/60 px-3.5 py-2'>
          {secondary}
        </div>
      ) : null}
    </div>
  );
}

/** A labelled group of global filter controls inside `DataScopeBar`. */
export function DataScopeGroup({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex flex-wrap items-center gap-2', className)}>
      <span className='text-xs font-medium whitespace-nowrap text-muted-foreground'>
        {label}
      </span>
      {children}
    </div>
  );
}

/** Subtle vertical hairline separating peer filter groups inside a bar. */
export function DataScopeDivider({ className }: { className?: string }) {
  return (
    <span
      aria-hidden='true'
      className={cn('hidden h-4 w-px bg-border sm:inline-block', className)}
    />
  );
}
