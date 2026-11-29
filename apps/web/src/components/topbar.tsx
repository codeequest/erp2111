'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Bell, LogOut, Menu as MenuIcon, Search, Settings } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/ui/menu';

const iconButton =
  'grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 pointer-fine:size-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

export function Topbar({
  onMenu,
  menuOpen,
  menuButtonRef,
}: {
  onMenu: () => void;
  menuOpen: boolean;
  menuButtonRef?: React.Ref<HTMLButtonElement>;
}) {
  const { user, logout, can } = useAuth();
  const router = useRouter();
  const tn = useT('nav');
  const [mobileSearch, setMobileSearch] = useState(false);
  const initials = user?.fullName
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="flex h-16 items-center gap-2 px-4 md:px-6">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onMenu}
          aria-label={tn('sidebar.openMenu')}
          aria-expanded={menuOpen}
          aria-controls="erp-drawer"
          className={clsx(iconButton, 'lg:hidden')}
        >
          <MenuIcon aria-hidden className="size-5" />
        </button>

        <div className="relative hidden max-w-md flex-1 sm:block">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            disabled
            aria-label={tn('topbar.search')}
            placeholder={tn('topbar.searchSoon')}
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 ps-9 pe-14 text-sm placeholder:text-slate-500 disabled:cursor-not-allowed"
          />
          <kbd
            dir="ltr"
            className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-500"
          >
            {tn('topbar.shortcut')}
          </kbd>
        </div>
        <button
          type="button"
          onClick={() => setMobileSearch((v) => !v)}
          aria-label={tn('topbar.openSearch')}
          aria-expanded={mobileSearch}
          aria-controls="erp-mobile-search"
          className={clsx(iconButton, 'sm:hidden')}
        >
          <Search aria-hidden className="size-5" />
        </button>

        <div className="ms-auto flex items-center gap-1">
          <LanguageSwitcher />
          <button
            type="button"
            aria-label={tn('topbar.notifications')}
            className={iconButton}
          >
            <Bell aria-hidden className="size-5" />
          </button>
          <Menu
            label={tn('topbar.userMenu')}
            panelClassName="w-64"
            buttonClassName="flex items-center gap-2 rounded-lg p-1 hover:bg-slate-100 md:pe-2"
            buttonContent={
              <>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-white">
                  {initials}
                </span>
                <span className="hidden max-w-40 text-start md:block">
                  <span className="block truncate text-sm leading-tight font-medium text-slate-900">
                    {user?.fullName}
                  </span>
                  <span className="block truncate text-xs leading-tight text-slate-500">
                    {user?.roles.join(', ')}
                  </span>
                </span>
              </>
            }
          >
            <MenuHeader>
              <p className="truncate font-medium text-slate-900">{user?.fullName}</p>
              <p dir="ltr" className="truncate text-start text-xs text-slate-500">
                {user?.email}
              </p>
              {user && user.roles.length > 0 && (
                <p className="mt-1 truncate text-xs text-slate-500">
                  {tn('topbar.roles', { roles: user.roles.join(', ') })}
                </p>
              )}
            </MenuHeader>
            {can('admin.settings.manage') && (
              <MenuItem href="/admin/settings" icon={Settings}>
                {tn('topbar.settings')}
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem
              danger
              icon={LogOut}
              iconClassName="rtl:rotate-180"
              onSelect={async () => {
                await logout();
                router.replace('/login');
              }}
            >
              {tn('topbar.logout')}
            </MenuItem>
          </Menu>
        </div>
      </div>

      {mobileSearch && (
        <div id="erp-mobile-search" className="border-t border-slate-200 px-4 py-2 sm:hidden">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              disabled
              aria-label={tn('topbar.search')}
              placeholder={tn('topbar.searchSoon')}
              className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 ps-9 pe-3 text-sm placeholder:text-slate-500"
            />
          </div>
        </div>
      )}
    </header>
  );
}
