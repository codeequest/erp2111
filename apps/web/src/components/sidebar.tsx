'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { NAVIGATION, type ErpModuleKey, type NavItem } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { APP_VERSION } from '@/lib/version';
import { useT } from '@/i18n/provider';
import { Tooltip } from '@/components/ui/tooltip';
import { readStorage, writeStorage } from '@/components/ui/utils';
import { DIRECTIONAL_ITEM_ICONS, ITEM_ICONS, MODULE_COLORS, MODULE_ICONS } from './icons';

const GROUPS_KEY = 'erp.sidebar.groups';

const focusDark =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-dark';

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + '/');
}

export interface SidebarProps {
  /** Icons-only mode (desktop ≥ lg only; the drawer is always expanded). */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Drawer variant: shows a close button instead of the collapse toggle. */
  onClose?: () => void;
  onNavigate?: () => void;
  /** Ref to the close button so the drawer can focus it on open. */
  closeButtonRef?: React.Ref<HTMLButtonElement>;
  id?: string;
}

export function Sidebar({
  collapsed = false,
  onToggleCollapsed,
  onClose,
  onNavigate,
  closeButtonRef,
  id,
}: SidebarProps) {
  const pathname = usePathname();
  const { can } = useAuth();
  const tn = useT('nav');
  const tc = useT('common');

  const modules = NAVIGATION.map((m) => ({
    ...m,
    items: m.items.filter((i) => can(i.permission)),
  })).filter((m) => m.items.length > 0);
  const activeModule = modules.find((m) => m.items.some((i) => isActive(pathname, i.href)))?.key;

  // Initial render = every group closed except the active one (same on server and client);
  // the saved state is applied after mount.
  const [openGroups, setOpenGroups] = useState<ErpModuleKey[]>(activeModule ? [activeModule] : []);
  useEffect(() => {
    try {
      const saved = JSON.parse(readStorage(GROUPS_KEY) ?? 'null') as unknown;
      if (Array.isArray(saved)) {
        setOpenGroups((current) =>
          Array.from(new Set([...(saved as ErpModuleKey[]), ...current])),
        );
      }
    } catch {
      /* ignore corrupted value */
    }
  }, []);
  // The group of the current page always opens.
  useEffect(() => {
    if (activeModule) {
      setOpenGroups((g) => (g.includes(activeModule) ? g : [...g, activeModule]));
    }
  }, [activeModule]);

  function toggleGroup(key: ErpModuleKey) {
    setOpenGroups((g) => {
      const next = g.includes(key) ? g.filter((k) => k !== key) : [...g, key];
      writeStorage(GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  }

  const itemLabel = (item: NavItem) => tn.raw(`items.${item.key}.label`, undefined, item.label);
  const moduleLabel = (key: ErpModuleKey, fallback: string) =>
    tn.raw(`modules.${key}.label`, undefined, fallback);

  return (
    <div
      id={id}
      className={clsx(
        'flex h-dvh flex-col border-e border-slate-800 bg-slate-900 text-slate-300 transition-[width] duration-200 motion-reduce:transition-none',
        collapsed ? 'w-[4.5rem]' : 'w-full',
      )}
    >
      {/* Brand */}
      <div
        className={clsx(
          'flex h-16 shrink-0 items-center gap-3 border-b border-slate-800',
          collapsed ? 'justify-center px-2' : 'px-4',
        )}
      >
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-linear-to-br from-blue-500 to-violet-600 font-bold text-white">
          E
        </div>
        {!collapsed && (
          <span className="min-w-0 flex-1 truncate text-base font-semibold text-white">
            {tc('appName')}
          </span>
        )}
        {onClose && (
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={tn('sidebar.closeMenu')}
            className={clsx(
              'ms-auto grid size-11 place-items-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white',
              focusDark,
            )}
          >
            <X aria-hidden className="size-5" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav
        aria-label={tn('sidebar.mainMenu')}
        className={clsx(
          'flex-1 overflow-y-auto py-4 [scrollbar-color:#334155_transparent] [scrollbar-width:thin]',
          collapsed ? 'px-2' : 'px-3',
        )}
      >
        {collapsed ? (
          <ul className="space-y-1">
            {modules.map((m, mi) => {
              const color = MODULE_COLORS[m.key];
              return (
                <Fragment key={m.key}>
                  {mi > 0 && (
                    <li role="separator" aria-hidden className="mx-3 my-2 h-px bg-slate-800" />
                  )}
                  {m.items.map((item, ii) => {
                    const Icon = ITEM_ICONS[item.key] ?? MODULE_ICONS[m.key];
                    const active = isActive(pathname, item.href);
                    const label = itemLabel(item);
                    return (
                      <li key={item.key}>
                        <Tooltip content={label}>
                          <Link
                            href={item.href}
                            onClick={onNavigate}
                            aria-label={label}
                            aria-current={active ? 'page' : undefined}
                            className={clsx(
                              'relative mx-auto grid size-11 place-items-center rounded-lg transition duration-150 pointer-fine:size-10',
                              'before:absolute before:inset-y-1.5 before:start-0 before:w-1 before:rounded-e-full',
                              focusDark,
                              active
                                ? ['bg-white/10 text-white', color.bar]
                                : 'text-slate-400 before:hidden hover:bg-white/5 hover:text-white',
                            )}
                          >
                            <Icon
                              aria-hidden
                              className={clsx(
                                'size-5',
                                active && color.dark,
                                DIRECTIONAL_ITEM_ICONS.has(item.key) && 'rtl:rotate-180',
                              )}
                            />
                            {ii === 0 && (
                              <span
                                aria-hidden
                                className={clsx(
                                  'absolute end-1.5 top-1.5 size-1.5 rounded-full',
                                  color.bg,
                                )}
                              />
                            )}
                          </Link>
                        </Tooltip>
                      </li>
                    );
                  })}
                </Fragment>
              );
            })}
          </ul>
        ) : (
          <ul className="space-y-1">
            {modules.map((m) => {
              const color = MODULE_COLORS[m.key];
              const ModuleIcon = MODULE_ICONS[m.key];
              const open = openGroups.includes(m.key);
              const groupActive = m.key === activeModule;
              const listId = `${id ?? 'nav'}-group-${m.key}`;
              return (
                <li key={m.key}>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={listId}
                    onClick={() => toggleGroup(m.key)}
                    className={clsx(
                      'group flex h-11 w-full items-center gap-3 rounded-lg px-2 text-sm font-semibold hover:bg-white/5 pointer-fine:h-10',
                      groupActive ? 'text-white' : 'text-slate-200',
                      focusDark,
                    )}
                  >
                    <span
                      className={clsx(
                        'grid size-7 shrink-0 place-items-center rounded-md',
                        color.softDark,
                        color.dark,
                      )}
                    >
                      <ModuleIcon aria-hidden className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-start">
                      {moduleLabel(m.key, m.label)}
                    </span>
                    <ChevronDown
                      aria-hidden
                      className={clsx(
                        'size-4 shrink-0 text-slate-500 transition-transform duration-150 motion-reduce:transition-none',
                        !open && '-rotate-90 rtl:rotate-90',
                      )}
                    />
                  </button>
                  <div
                    id={listId}
                    inert={!open}
                    className={clsx(
                      'grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none',
                      open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
                    )}
                  >
                    <ul className="ms-5 space-y-0.5 overflow-hidden border-s border-slate-800 ps-2">
                      {m.items.map((item, ii) => {
                        const Icon = ITEM_ICONS[item.key] ?? MODULE_ICONS[m.key];
                        const active = isActive(pathname, item.href);
                        return (
                          <li key={item.key} className={clsx(ii === 0 && 'pt-1', ii === m.items.length - 1 && 'pb-1')}>
                            <Link
                              href={item.href}
                              onClick={onNavigate}
                              aria-current={active ? 'page' : undefined}
                              className={clsx(
                                'group relative flex h-11 items-center gap-3 rounded-lg px-2.5 text-sm transition duration-150 pointer-fine:h-9',
                                'before:absolute before:inset-y-1.5 before:start-0 before:w-1 before:rounded-e-full',
                                focusDark,
                                active
                                  ? ['bg-white/10 font-medium text-white', color.bar]
                                  : 'text-slate-300 before:hidden hover:bg-white/5 hover:text-white',
                              )}
                            >
                              <Icon
                                aria-hidden
                                className={clsx(
                                  'size-4 shrink-0',
                                  active ? color.dark : 'text-slate-500 group-hover:text-slate-300',
                                  DIRECTIONAL_ITEM_ICONS.has(item.key) && 'rtl:rotate-180',
                                )}
                              />
                              <span className="min-w-0 truncate">{itemLabel(item)}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Footer */}
      <div
        className={clsx(
          'flex shrink-0 items-center gap-2 border-t border-slate-800 p-3',
          collapsed && 'justify-center',
        )}
      >
        {onToggleCollapsed && (
          <Tooltip content={tn(collapsed ? 'sidebar.expand' : 'sidebar.collapse')} disabled={!collapsed}>
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={tn(collapsed ? 'sidebar.expand' : 'sidebar.collapse')}
              aria-pressed={collapsed}
              className={clsx(
                'grid size-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white pointer-fine:size-9',
                focusDark,
              )}
            >
              {collapsed ? (
                <PanelLeftOpen aria-hidden className="size-5 rtl:rotate-180" />
              ) : (
                <PanelLeftClose aria-hidden className="size-5 rtl:rotate-180" />
              )}
            </button>
          </Tooltip>
        )}
        {!collapsed && (
          <span className="truncate text-xs text-slate-500">
            {tn('sidebar.version', { version: APP_VERSION })}
          </span>
        )}
      </div>
    </div>
  );
}
