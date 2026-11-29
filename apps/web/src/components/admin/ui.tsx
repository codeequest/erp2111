'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Check, Loader2, type LucideIcon } from 'lucide-react';
import { Breadcrumbs } from '@/components/page-header';

/** Building blocks shared by the Administration screens (accent: mod-admin). */

export const adminField =
  'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-mod-admin focus:ring-2 focus:ring-mod-admin/20 disabled:bg-slate-50 disabled:text-slate-500';
export const adminInput = `w-full ${adminField}`;

export const adminBtnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-md bg-gradient-to-b from-slate-600 to-slate-700 px-3 py-2 text-sm font-medium text-white shadow-sm ring-1 ring-slate-700/40 transition hover:from-slate-500 hover:to-slate-700 hover:shadow active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100';
export const adminBtnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';
export const adminIconBtn =
  'rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40';

export const card = 'rounded-xl border border-slate-200 bg-white shadow-sm';

export function AdminPageHeader({
  icon: Icon,
  title,
  description,
  crumb,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  crumb: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="animate-fade-up">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/dashboard' },
          { label: 'Administration' },
          { label: crumb },
        ]}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-slate-500 to-slate-800 shadow-md ring-1 ring-white/20">
            <Icon className="size-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
            <p className="text-sm text-slate-500">{description}</p>
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={clsx('block', className)}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <span className={clsx('block', error && 'animate-shake')}>{children}</span>
      {error ? (
        <span className="animate-fade-up mt-1 block text-xs text-red-600">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-slate-500">{hint}</span>
      ) : null}
    </label>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="animate-fade-up rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
    >
      {message}
    </div>
  );
}

/** Spinner while saving, then a short "Saved" check that fades away. */
export function SaveButton({
  busy,
  savedAt,
  disabled,
  children = 'Save changes',
  type = 'submit',
  onClick,
  className = adminBtnPrimary,
}: {
  busy: boolean;
  /** Set to Date.now() after a successful save */
  savedAt: number | null;
  disabled?: boolean;
  children?: React.ReactNode;
  type?: 'submit' | 'button';
  onClick?: () => void;
  /** Button style; the admin style by default */
  className?: string;
}) {
  const [showSaved, setShowSaved] = useState(false);
  useEffect(() => {
    if (!savedAt) return;
    setShowSaved(true);
    const t = setTimeout(() => setShowSaved(false), 2200);
    return () => clearTimeout(t);
  }, [savedAt]);

  return (
    <div className="flex items-center gap-3">
      {showSaved && !busy && (
        <span
          role="status"
          className="animate-fade-up inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700"
        >
          <span className="animate-pop grid size-5 place-items-center rounded-full bg-emerald-500 text-white shadow-sm shadow-emerald-500/40">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
          Saved
        </span>
      )}
      <button type={type} onClick={onClick} disabled={busy || disabled} className={className}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {children}
      </button>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="animate-fade-up flex flex-col items-center px-6 py-16 text-center">
      <div className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200 shadow-inner">
        <Icon className="size-6 text-slate-500" />
      </div>
      <h2 className="mt-4 font-semibold text-slate-900">{title}</h2>
      {children && <p className="mt-1 max-w-md text-sm text-slate-500">{children}</p>}
    </div>
  );
}
