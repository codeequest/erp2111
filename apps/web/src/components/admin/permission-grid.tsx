'use client';

import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import type { AdminPermissionGroup, PermissionCode } from '@erp/shared';
import { useT } from '@/i18n/provider';
import { MODULE_COLORS, MODULE_ICONS } from '@/components/icons';
import { permissionKey } from './shared';

export interface PermissionGridColumn {
  id: string;
  name: string;
  /** Admin role: every box ticked and locked. */
  isFullAccess: boolean;
}

const BOX =
  'size-4 cursor-pointer rounded border-slate-300 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60';

function TriCheckbox({
  checked,
  indeterminate,
  ...props
}: React.ComponentProps<'input'> & { indeterminate: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return <input ref={ref} type="checkbox" checked={checked} className={BOX} {...props} />;
}

/**
 * Role × permission grid, grouped by module. One column per role; the module row
 * ticks / unticks every permission of the module for that role.
 */
export function PermissionGrid({
  groups,
  columns,
  value,
  onChange,
  dirty,
  caption,
}: {
  groups: AdminPermissionGroup[];
  columns: PermissionGridColumn[];
  value: Record<string, Set<PermissionCode>>;
  onChange: (roleId: string, next: Set<PermissionCode>) => void;
  /** Role ids with unsaved changes (highlighted). */
  dirty?: Set<string>;
  caption?: string;
}) {
  const t = useT('admin');
  const tn = useT('nav');
  const single = columns.length === 1;

  function setMany(roleId: string, codes: PermissionCode[], on: boolean) {
    const next = new Set(value[roleId]);
    for (const c of codes) {
      if (on) next.add(c);
      else next.delete(c);
    }
    onChange(roleId, next);
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky start-0 top-0 z-20 h-10 min-w-64 border-b border-slate-200 bg-slate-50 px-4 text-start text-xs font-semibold tracking-wide text-slate-600 uppercase rtl:tracking-normal rtl:normal-case"
            >
              {t('grid.permission')}
            </th>
            {columns.map((col) => (
              <th
                key={col.id}
                scope="col"
                className={clsx(
                  'sticky top-0 z-10 h-10 border-b border-slate-200 px-3 text-center text-xs font-semibold text-slate-700',
                  single ? 'w-40' : 'min-w-28',
                  dirty?.has(col.id) ? 'bg-amber-50' : 'bg-slate-50',
                )}
              >
                {single ? t('grid.wholeModule') : col.name}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => {
          const codes = group.permissions.map((p) => p.code);
          const color = MODULE_COLORS[group.module];
          const Icon = MODULE_ICONS[group.module];
          const moduleLabel = tn.raw(`modules.${group.module}.label`, undefined, group.module);
          return (
            <tbody key={group.module}>
              <tr>
                <th
                  scope="rowgroup"
                  className="sticky start-0 z-10 border-t border-slate-200 bg-slate-100 px-4 py-2 text-start"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={clsx('grid size-6 place-items-center rounded-md', color.soft, color.strong)}
                    >
                      <Icon aria-hidden className="size-3.5" />
                    </span>
                    <span className="font-semibold text-slate-900">{moduleLabel}</span>
                  </span>
                </th>
                {columns.map((col) => {
                  const set = value[col.id] ?? new Set();
                  const count = codes.filter((c) => set.has(c)).length;
                  return (
                    <td
                      key={col.id}
                      className={clsx(
                        'border-t border-slate-200 px-3 py-2 text-center',
                        dirty?.has(col.id) ? 'bg-amber-50' : 'bg-slate-100',
                      )}
                    >
                      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 pointer-fine:min-h-8">
                        <TriCheckbox
                          checked={count === codes.length}
                          indeterminate={count > 0 && count < codes.length}
                          disabled={col.isFullAccess}
                          onChange={(e) => setMany(col.id, codes, e.target.checked)}
                          aria-label={t('grid.selectModule', { module: moduleLabel, role: col.name })}
                        />
                        <span className="text-xs text-slate-500 tabular-nums" dir="ltr">
                          {t('grid.selected', { count, total: codes.length })}
                        </span>
                      </label>
                    </td>
                  );
                })}
              </tr>
              {group.permissions.map((p) => {
                const label = t.raw(permissionKey(p.code), undefined, p.description);
                return (
                  <tr key={p.code} className="group">
                    <th
                      scope="row"
                      className="sticky start-0 z-10 border-t border-slate-100 bg-white px-4 py-2 text-start font-normal group-hover:bg-slate-50"
                    >
                      <span className="block text-slate-800">{label}</span>
                      <code dir="ltr" className="text-xs text-slate-500">
                        {p.code}
                      </code>
                    </th>
                    {columns.map((col) => {
                      const set = value[col.id] ?? new Set();
                      return (
                        <td
                          key={col.id}
                          className={clsx(
                            'border-t border-slate-100 px-3 text-center group-hover:bg-slate-50',
                            dirty?.has(col.id) && 'bg-amber-50/40',
                          )}
                        >
                          <label className="inline-flex size-11 cursor-pointer items-center justify-center pointer-fine:size-8">
                            <input
                              type="checkbox"
                              className={BOX}
                              checked={col.isFullAccess || set.has(p.code)}
                              disabled={col.isFullAccess}
                              onChange={(e) => setMany(col.id, [p.code], e.target.checked)}
                              aria-label={`${col.name}: ${label}`}
                            />
                          </label>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
