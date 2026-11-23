'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { Loader2, type LucideIcon } from 'lucide-react';
import { focusRing } from './utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white shadow-xs hover:bg-primary-hover',
  secondary: 'border border-slate-300 bg-white text-slate-700 shadow-xs hover:bg-slate-50',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-danger text-white shadow-xs hover:bg-danger-hover',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-11 pointer-fine:h-8 px-3 text-xs',
  md: 'h-11 pointer-fine:h-10 px-4 text-sm',
  lg: 'h-12 px-5 text-base',
  icon: 'size-11 pointer-fine:size-9',
};

export function buttonClasses(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
) {
  return clsx(
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition duration-150 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
    focusRing,
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Lucide icon shown on the start side (replaced by a spinner while loading). */
  icon?: LucideIcon;
  /** Extra classes for the icon, e.g. 'rtl:rotate-180' for directional icons. */
  iconClassName?: string;
  loading?: boolean;
}

type ButtonAsButton = CommonProps &
  React.ComponentProps<'button'> & { href?: undefined };
type ButtonAsLink = CommonProps &
  Omit<React.ComponentProps<typeof Link>, 'href'> & { href: string; disabled?: boolean };

export type ButtonProps = ButtonAsButton | ButtonAsLink;

/**
 * <Button variant="primary" icon={Plus} onClick={…}>New</Button>
 * <Button href="/sales/orders/new">…</Button> renders a Next.js link.
 * size="icon" needs an aria-label.
 */
export function Button(props: ButtonProps) {
  const {
    variant = 'primary',
    size = 'md',
    icon: Icon,
    iconClassName,
    loading = false,
    className,
    children,
    ...rest
  } = props;
  const iconSize = size === 'lg' ? 'size-5' : 'size-4';
  const content = (
    <>
      {loading ? (
        <Loader2 aria-hidden className={clsx(iconSize, 'animate-spin')} />
      ) : (
        Icon && <Icon aria-hidden className={clsx(iconSize, iconClassName)} />
      )}
      {children}
    </>
  );
  const classes = buttonClasses(variant, size, className);

  if (rest.href !== undefined) {
    const { disabled, ...linkProps } = rest as Omit<ButtonAsLink, keyof CommonProps>;
    return (
      <Link
        {...linkProps}
        className={classes}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : linkProps.tabIndex}
      >
        {content}
      </Link>
    );
  }

  const { disabled, type = 'button', ...buttonProps } = rest as Omit<
    ButtonAsButton,
    keyof CommonProps
  >;
  return (
    <button
      {...buttonProps}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {content}
    </button>
  );
}
