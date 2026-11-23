import clsx from 'clsx';
import { Loader2 } from 'lucide-react';

/** Grey pulsing block for loading states: <Skeleton className="h-4 w-32" />. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={clsx('animate-pulse rounded bg-slate-200 motion-reduce:animate-none', className)}
    />
  );
}

/** Centered spinner with an accessible label (pass a translated `label`). */
export function Spinner({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" className={clsx('grid place-items-center text-slate-400', className)}>
      <Loader2 aria-hidden className="size-6 animate-spin" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
