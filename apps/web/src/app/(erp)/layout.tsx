'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import { Sidebar } from '@/components/sidebar';
import { Topbar } from '@/components/topbar';
import { Spinner } from '@/components/ui/skeleton';
import { readStorage, useEscape, useFocusTrap, writeStorage } from '@/components/ui/utils';

const COLLAPSED_KEY = 'erp.sidebar.collapsed';

/** Shell for every logged-in page: sidebar + top bar. Redirects to /login when signed out. */
export default function ErpLayout({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const tc = useT('common');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const drawerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (status === 'anonymous') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  // Saved preference, read after mount (first render = expanded, no hydration mismatch).
  useEffect(() => {
    setCollapsed(readStorage(COLLAPSED_KEY) === '1');
  }, []);

  function toggleCollapsed() {
    setCollapsed((c) => {
      writeStorage(COLLAPSED_KEY, c ? '0' : '1');
      return !c;
    });
  }

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useEscape(drawerOpen, closeDrawer);
  useFocusTrap(drawerRef, drawerOpen, closeRef);

  // Close on route change.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // No page scroll behind the drawer; close it if the screen grows to desktop.
  useEffect(() => {
    if (!drawerOpen) return;
    document.body.classList.add('overflow-hidden');
    const mq = window.matchMedia('(min-width: 64rem)');
    const onChange = () => mq.matches && setDrawerOpen(false);
    mq.addEventListener('change', onChange);
    return () => {
      document.body.classList.remove('overflow-hidden');
      mq.removeEventListener('change', onChange);
    };
  }, [drawerOpen]);

  if (status !== 'authenticated') {
    return <Spinner label={tc('labels.loading')} className="h-dvh" />;
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* Desktop sidebar */}
      <aside
        className={clsx(
          'hidden shrink-0 transition-[width] duration-200 motion-reduce:transition-none lg:block',
          collapsed ? 'w-[4.5rem]' : 'w-64',
        )}
      >
        <Sidebar id="erp-sidebar" collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
      </aside>

      {/* Mobile drawer */}
      <div
        className={clsx('fixed inset-0 z-40 lg:hidden', drawerOpen ? 'visible' : 'invisible')}
        inert={!drawerOpen}
      >
        <div
          aria-hidden
          className={clsx(
            'absolute inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity duration-200 motion-reduce:transition-none',
            drawerOpen ? 'opacity-100' : 'opacity-0',
          )}
          onClick={closeDrawer}
        />
        <div
          id="erp-drawer"
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label={tc('appName')}
          className={clsx(
            'absolute inset-y-0 start-0 w-72 max-w-[85vw] shadow-2xl transition-transform duration-200 motion-reduce:transition-none',
            drawerOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full',
          )}
        >
          <Sidebar
            id="erp-drawer-nav"
            onClose={closeDrawer}
            onNavigate={closeDrawer}
            closeButtonRef={closeRef}
          />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col" inert={drawerOpen}>
        <Topbar
          onMenu={() => setDrawerOpen(true)}
          menuOpen={drawerOpen}
          menuButtonRef={menuButtonRef}
        />
        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
