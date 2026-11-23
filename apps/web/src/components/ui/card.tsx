import clsx from 'clsx';

type DivProps = React.ComponentProps<'div'>;

/** <Card><CardHeader title="…" actions={…} /><CardBody>…</CardBody><CardFooter>…</CardFooter></Card> */
export function Card({ className, ...props }: DivProps) {
  return (
    <div
      {...props}
      className={clsx('rounded-xl border border-slate-200 bg-white shadow-xs', className)}
    />
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
  children,
  titleAs: Title = 'h2',
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
  titleAs?: 'h2' | 'h3';
}) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 md:px-5',
        className,
      )}
    >
      <div className="min-w-0">
        {title && <Title className="text-sm font-semibold text-slate-900">{title}</Title>}
        {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: DivProps) {
  return <div {...props} className={clsx('p-4 md:p-5', className)} />;
}

export function CardFooter({ className, ...props }: DivProps) {
  return (
    <div
      {...props}
      className={clsx(
        'flex items-center justify-end gap-2 rounded-b-xl border-t border-slate-100 bg-slate-50/60 px-4 py-3',
        className,
      )}
    />
  );
}
