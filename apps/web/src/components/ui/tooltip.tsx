'use client';

import { cloneElement, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '@/i18n/provider';

type TriggerProps = {
  onMouseEnter?: (e: React.MouseEvent) => void;
  onMouseLeave?: (e: React.MouseEvent) => void;
  onFocus?: (e: React.FocusEvent) => void;
  onBlur?: (e: React.FocusEvent) => void;
  'aria-describedby'?: string;
};

/**
 * Tooltip on hover and focus, rendered with position: fixed in a portal so it is
 * never clipped by overflow. Placed on the end side (right in LTR, left in RTL).
 * The trigger keeps its own aria-label; the tooltip is visual only.
 */
export function Tooltip({
  content,
  children,
  delay = 300,
  disabled = false,
}: {
  content: React.ReactNode;
  children: React.ReactElement<TriggerProps>;
  delay?: number;
  disabled?: boolean;
}) {
  const { dir } = useLocale();
  const [pos, setPos] = useState<{ top: number; x: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const target = useRef<HTMLElement | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setPos(null);
  }, []);

  const show = useCallback(
    (el: HTMLElement, immediate = false) => {
      if (disabled) return;
      target.current = el;
      if (timer.current) clearTimeout(timer.current);
      const place = () => {
        const r = el.getBoundingClientRect();
        setPos({
          top: r.top + r.height / 2,
          x: dir === 'rtl' ? window.innerWidth - r.left + 8 : r.right + 8,
        });
      };
      if (immediate) place();
      else timer.current = setTimeout(place, delay);
    },
    [delay, dir, disabled],
  );

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
    };
  }, [pos, hide]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (disabled) hide();
  }, [disabled, hide]);

  const p = children.props;
  const trigger = cloneElement(children, {
    onMouseEnter: (e: React.MouseEvent) => {
      p.onMouseEnter?.(e);
      show(e.currentTarget as HTMLElement);
    },
    onMouseLeave: (e: React.MouseEvent) => {
      p.onMouseLeave?.(e);
      hide();
    },
    onFocus: (e: React.FocusEvent) => {
      p.onFocus?.(e);
      // Only for keyboard focus, not after a click.
      if ((e.currentTarget as HTMLElement).matches(':focus-visible')) show(e.currentTarget as HTMLElement);
    },
    onBlur: (e: React.FocusEvent) => {
      p.onBlur?.(e);
      hide();
    },
  });

  return (
    <>
      {trigger}
      {pos &&
        createPortal(
          <div
            aria-hidden
            style={{
              position: 'fixed',
              top: pos.top,
              [dir === 'rtl' ? 'right' : 'left']: pos.x,
              transform: 'translateY(-50%)',
            }}
            className="pointer-events-none z-[70] rounded-md bg-slate-950 px-2 py-1 text-xs font-medium whitespace-nowrap text-white shadow-lg"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
