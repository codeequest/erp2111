'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { Check, type LucideIcon } from 'lucide-react';

const MenuContext = createContext<{ close: (focusButton?: boolean) => void } | null>(null);

const ITEM_SELECTOR = '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]';

/**
 * Dropdown menu: Escape closes and returns focus to the button, arrows / Home /
 * End move between items, Tab or an outside click closes.
 * <Menu label="User menu" buttonContent={…} buttonClassName="…"><MenuItem …/></Menu>
 */
export function Menu({
  label,
  buttonContent,
  buttonClassName,
  panelClassName,
  align = 'end',
  children,
}: {
  /** aria-label of the trigger button. */
  label: string;
  buttonContent: React.ReactNode;
  buttonClassName?: string;
  panelClassName?: string;
  align?: 'start' | 'end';
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((focusButton = false) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  const items = () =>
    Array.from(panelRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);

  useEffect(() => {
    if (!open) return;
    const list = items();
    const checked = list.find((el) => el.getAttribute('aria-checked') === 'true');
    (checked ?? list[0])?.focus();

    function onPointer(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    const list = items();
    const idx = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') next = (idx + 1) % list.length;
    else if (e.key === 'ArrowUp') next = (idx - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    if (next >= 0) {
      e.preventDefault();
      list[next]?.focus();
    }
  }

  return (
    <div ref={rootRef} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={clsx(
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          buttonClassName,
        )}
      >
        {buttonContent}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={clsx(
            'absolute z-30 mt-2 rounded-xl border border-slate-200 bg-white p-1 shadow-lg',
            align === 'end' ? 'end-0' : 'start-0',
            panelClassName ?? 'w-44',
          )}
        >
          <MenuContext.Provider value={{ close }}>{children}</MenuContext.Provider>
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  children,
  onSelect,
  href,
  icon: Icon,
  iconClassName,
  checked,
  danger,
  lang,
}: {
  children: React.ReactNode;
  onSelect?: () => void;
  href?: string;
  icon?: LucideIcon;
  iconClassName?: string;
  /** Turns the item into a menuitemradio with a check mark. */
  checked?: boolean;
  danger?: boolean;
  lang?: string;
}) {
  const ctx = useContext(MenuContext);
  const radio = checked !== undefined;
  const className = clsx(
    'flex h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-sm pointer-fine:h-9 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
    danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-100',
  );
  const content = (
    <>
      {Icon && <Icon aria-hidden className={clsx('size-4 shrink-0', iconClassName)} />}
      <span className="min-w-0 flex-1 truncate" lang={lang}>
        {children}
      </span>
      {checked && <Check aria-hidden className="ms-auto size-4 shrink-0 text-primary" />}
    </>
  );
  if (href) {
    return (
      <Link href={href} role="menuitem" tabIndex={-1} className={className} onClick={() => ctx?.close()}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      role={radio ? 'menuitemradio' : 'menuitem'}
      aria-checked={radio ? checked : undefined}
      tabIndex={-1}
      className={className}
      onClick={() => {
        onSelect?.();
        ctx?.close(true);
      }}
    >
      {content}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-slate-100" />;
}

/** Non-interactive block at the top of a menu (e.g. user name and e-mail). */
export function MenuHeader({ children }: { children: React.ReactNode }) {
  return <div className="px-3 py-2 text-sm">{children}</div>;
}
