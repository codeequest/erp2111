import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';

export type AlertTone = 'info' | 'success' | 'warning' | 'error';

export const ALERT_TONES: Record<AlertTone, { box: string; icon: LucideIcon; bar: string }> = {
  info: { box: 'border-blue-200 bg-blue-50 text-blue-800', icon: Info, bar: 'border-s-blue-500' },
  success: {
    box: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    icon: CircleCheck,
    bar: 'border-s-emerald-500',
  },
  warning: {
    box: 'border-amber-200 bg-amber-50 text-amber-900',
    icon: TriangleAlert,
    bar: 'border-s-amber-500',
  },
  error: { box: 'border-red-200 bg-red-50 text-red-800', icon: CircleAlert, bar: 'border-s-red-500' },
};

/** <Alert tone="error" title="…">message</Alert>; errors get role="alert". */
export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  /** e.g. a "Retry" button, shown at the end. */
  action?: React.ReactNode;
  className?: string;
}) {
  const t = ALERT_TONES[tone];
  const Icon = t.icon;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx('flex gap-3 rounded-lg border px-4 py-3 text-sm', t.box, className)}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={clsx(title && 'mt-0.5')}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
