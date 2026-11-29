'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { useT } from '@/i18n/provider';
import { ALERT_TONES, type AlertTone } from './alert';

export interface ToastOptions {
  tone?: AlertTone;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** ms; default 4000, errors stay until closed. 0 = sticky. */
  duration?: number;
}

type ToastItem = ToastOptions & { tone: AlertTone; id: number };

interface ToastApi {
  show: (options: ToastOptions) => number;
  success: (title: React.ReactNode, description?: React.ReactNode) => number;
  error: (title: React.ReactNode, description?: React.ReactNode) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Mounted once in app/layout.tsx. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const tc = useT('common');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      const id = nextId.current++;
      const tone = options.tone ?? 'info';
      setToasts((list) => [...list.slice(-4), { ...options, tone, id }]);
      const duration = options.duration ?? (tone === 'error' ? 0 : 4000);
      if (duration > 0) setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (title, description) => show({ tone: 'success', title, description }),
      error: (title, description) => show({ tone: 'error', title, description }),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-label={tc('toast.notifications')}
        className="pointer-events-none fixed end-4 bottom-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      >
        {toasts.map((t) => {
          const tone = ALERT_TONES[t.tone];
          const Icon = tone.icon;
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={clsx(
                'pointer-events-auto flex gap-3 rounded-xl border-s-4 bg-white p-4 shadow-lg ring-1 ring-slate-200',
                tone.bar,
              )}
            >
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-slate-500" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-slate-900">{t.title}</p>
                {t.description && <div className="mt-0.5 text-slate-600">{t.description}</div>}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label={tc('toast.dismiss')}
                className="-m-2 grid size-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 pointer-fine:size-8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <X aria-hidden className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

/** const toast = useToast(); toast.success(tc('toast.saved')); toast.error(message) */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
