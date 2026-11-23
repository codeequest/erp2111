'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { TriangleAlert, X } from 'lucide-react';
import { useT } from '@/i18n/provider';
import { Button } from './button';
import { useEscape, useFocusTrap } from './utils';

const SIZES = { sm: 'sm:max-w-sm', lg: 'sm:max-w-lg', '2xl': 'sm:max-w-2xl' } as const;

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  /** Buttons at the bottom (cancel `secondary`, then the action `primary`/`danger`). */
  footer?: React.ReactNode;
  size?: keyof typeof SIZES;
  /** While true, Escape and backdrop clicks do not close the modal. */
  loading?: boolean;
}

/**
 * Accessible dialog: focus trapped, Escape / backdrop close, focus returned to
 * the trigger. Bottom sheet on phones, centered from sm.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'lg',
  loading = false,
}: ModalProps) {
  const tc = useT('common');
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const close = useCallback(() => {
    if (!loading) onClose();
  }, [loading, onClose]);
  useEscape(open, close);
  useFocusTrap(panelRef, open && mounted);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 grid items-end p-0 sm:place-items-center sm:p-4">
      <div
        aria-hidden
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
        onClick={close}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={clsx(
          'relative flex max-h-[90dvh] w-full flex-col rounded-2xl rounded-b-none bg-white shadow-2xl sm:rounded-b-2xl',
          SIZES[size],
        )}
      >
        <div className="px-5 pt-5 pe-14">
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">
            {title}
          </h2>
          {description && (
            <div id={descId} className="mt-1 text-sm text-slate-500">
              {description}
            </div>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          icon={X}
          aria-label={tc('actions.close')}
          onClick={close}
          disabled={loading}
          className="absolute end-3 top-3"
        />
        {children && <div className="overflow-y-auto px-5 py-4 text-sm text-slate-700">{children}</div>}
        {footer && (
          <div className={clsx('flex flex-wrap justify-end gap-2 px-5 pb-5', !children && 'pt-5')}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirmation for an irreversible action (confirm / validate / cancel / delete a document).
 * <ConfirmDialog open title={tc('confirm.validateDocumentTitle', { name })} onConfirm={…} />
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  danger = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: React.ReactNode;
  /** Defaults to "This action cannot be undone." */
  message?: React.ReactNode;
  confirmLabel?: React.ReactNode;
  danger?: boolean;
  loading?: boolean;
}) {
  const tc = useT('common');
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      loading={loading}
      title={title ?? tc('confirm.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {tc('actions.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel ?? tc('actions.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <TriangleAlert
          aria-hidden
          className={clsx('mt-0.5 size-5 shrink-0', danger ? 'text-red-600' : 'text-amber-600')}
        />
        <div>{message ?? tc('confirm.irreversible')}</div>
      </div>
    </Modal>
  );
}
