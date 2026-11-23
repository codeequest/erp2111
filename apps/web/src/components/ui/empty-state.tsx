import clsx from 'clsx';
import { Inbox, type LucideIcon } from 'lucide-react';
import type { ErpModuleKey } from '@erp/shared';
import { MODULE_COLORS } from '@/components/icons';

/** Centered "nothing here" block: icon tile, title, text, optional action. */
export function EmptyState({
  icon: Icon = Inbox,
  module,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  module?: ErpModuleKey;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Usually a primary <Button>; show it only when the user may use it. */
  action?: React.ReactNode;
  className?: string;
}) {
  const color = module ? MODULE_COLORS[module] : null;
  return (
    <div className={clsx('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}>
      <div
        className={clsx(
          'grid size-12 place-items-center rounded-full',
          color ? [color.soft, color.strong] : 'bg-slate-100 text-slate-500',
        )}
      >
        <Icon aria-hidden className="size-6" />
      </div>
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {description && <div className="max-w-sm text-sm text-slate-500">{description}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
