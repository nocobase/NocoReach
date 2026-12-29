import { brandImageSrc } from '#lib/brand-image';
import { useShellConfig } from '#lib/shell-config';
import { useState } from 'react';
import { cn } from 'cn';
import { useTranslation } from '@nocobase/i18n/client';
import type { ReactElement } from 'react';
import { Link } from 'react-router';

import { BrandWordmark, ReachMark } from '#components/app-shell/brand';

export interface AppBrandProps {
  readonly compact?: boolean;
}

// NocoReach's own mark and name instead of the template's NocoBase logo images (public/assets/logo*.png): the mark is
// the drawing the classic portal used (components/app-shell/brand.tsx), and the name follows the theme's text colour.
export function AppBrand(inputProps: AppBrandProps): ReactElement {
  const { t } = useTranslation();
  const { compact = false } = inputProps;

  const { brand } = useShellConfig();
  const { logo, title } = brand;
  const mark = compact ? (
    <ReachMark className='size-8 shrink-0 sm:size-9' />
  ) : title === 'NocoReach' ? (
    <BrandWordmark className='min-w-0' />
  ) : (
    <span className='truncate font-semibold'>{title}</span>
  );
  return (
    <Link
      aria-label={t('navigation.brandHome', { defaultValue: 'NocoReach home' })}
      className='flex min-w-0 items-center text-foreground'
      // Skip the root redirect so one click cannot ask draft guards twice.
      to='/home'
    >
      {brand.customLogo ? (
        <ThemedLogo
          alt={title}
          className={
            compact ? 'size-8 object-contain' : 'h-8 max-w-full object-contain'
          }
          dark={compact ? logo.markDark : logo.dark}
          light={compact ? logo.mark : logo.light}
          fallback={mark}
        />
      ) : (
        mark
      )}
    </Link>
  );
}

/**
 * One image per color scheme, switched by the `dark` class so the right one is on screen from the first paint. When
 * the image in use fails to load, `fallback` takes its place.
 */
export function ThemedLogo({
  alt,
  className,
  dark,
  fallback,
  light,
}: {
  readonly alt: string;
  readonly className?: string;
  readonly dark: string;
  readonly fallback: ReactElement;
  readonly light: string;
}): ReactElement {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const fail = (src: string) => () =>
    setFailed((current) => new Set(current).add(src));
  if (light === dark)
    return failed.has(light) ? (
      fallback
    ) : (
      <img
        alt={alt}
        className={className}
        onError={fail(light)}
        src={brandImageSrc(light)}
      />
    );
  return (
    <>
      {failed.has(light) ? (
        <span className='contents dark:hidden'>{fallback}</span>
      ) : (
        <img
          alt={alt}
          className={cn(className, 'dark:hidden')}
          onError={fail(light)}
          src={brandImageSrc(light)}
        />
      )}
      {failed.has(dark) ? (
        <span className='hidden dark:contents'>{fallback}</span>
      ) : (
        <img
          alt={alt}
          className={cn(className, 'hidden dark:block')}
          onError={fail(dark)}
          src={brandImageSrc(dark)}
        />
      )}
    </>
  );
}
