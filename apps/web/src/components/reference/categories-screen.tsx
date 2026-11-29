'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderPlus,
  FolderTree,
  MoreHorizontal,
  MoveRight,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
} from 'lucide-react';
import type { CategoryInput, CategoryNode, RefCategoryUpdate } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useT } from '@/i18n/provider';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Checkbox, Field, Input, Select } from '@/components/ui/field';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/toast';
import type { ErrorRule } from './api-errors';
import { moveTargets, subtreeProductCounts, visibleRows } from './category-tree';
import { AccessDenied, ListSkeleton, LoadError, useErrorMessage } from './shared';

type Dialog =
  | { kind: 'create'; parent: CategoryNode | null }
  | { kind: 'rename'; node: CategoryNode }
  | { kind: 'move'; node: CategoryNode }
  | null;

const EXPANDED_KEY = 'erp.categories.expanded';

export function CategoriesScreen() {
  const { can } = useAuth();
  const t = useT('reference');
  const tn = useT('nav');
  const f = useFormat();
  const toast = useToast();
  const errorMessage = useErrorMessage();
  const canRead = can('inventory.product.read');
  const canWrite = can('inventory.product.write');

  const [nodes, setNodes] = useState<CategoryNode[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(true);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog>(null);

  const rules: ErrorRule[] = useMemo(
    () => [
      { status: 400, match: /own parent|sub-categor/i, message: t('categories.errors.loop') },
      { status: 404, match: /parent/i, message: t('categories.errors.parentMissing') },
      { status: 409, message: t('categories.errors.duplicate') },
    ],
    [t],
  );

  const load = useCallback(() => {
    setLoadError(null);
    api<CategoryNode[]>('/inventory/categories?includeInactive=true')
      .then(setNodes)
      .catch((e) => setLoadError(errorMessage(e)));
    // errorMessage only depends on the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (canRead) load();
  }, [canRead, load]);

  // Remember which branches are open (per browser).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]') as string[];
      if (Array.isArray(saved)) setExpanded(new Set(saved));
    } catch {
      /* private mode or bad value: start collapsed */
    }
  }, []);
  function updateExpanded(next: Set<string>) {
    setExpanded(next);
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  }

  const shown = useMemo(
    () => (nodes ?? []).filter((n) => showInactive || n.isActive),
    [nodes, showInactive],
  );
  const parentIds = useMemo(() => new Set(shown.map((n) => n.parentId).filter(Boolean)), [shown]);
  const totals = useMemo(() => subtreeProductCounts(shown), [shown]);
  const rows = useMemo(() => visibleRows(shown, expanded, query), [shown, expanded, query]);

  async function patch(node: CategoryNode, body: RefCategoryUpdate, success: string) {
    try {
      await api<CategoryNode>(`/inventory/categories/${node.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      toast.success(success);
      load();
      return null;
    } catch (e) {
      return errorMessage(e, rules);
    }
  }

  async function toggleActive(node: CategoryNode) {
    const err = await patch(
      node,
      { isActive: !node.isActive },
      t(node.isActive ? 'categories.toast.deactivated' : 'categories.toast.activated'),
    );
    if (err) toast.error(err);
  }

  if (!canRead) {
    return <AccessDenied permission="inventory.product.read" page={tn('items.categories.label')} />;
  }

  const activeCount = (nodes ?? []).filter((n) => n.isActive).length;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        title={t('categories.title')}
        subtitle={t('categories.subtitle')}
        breadcrumbs={[{ label: tn('items.categories.label') }]}
        actions={
          canWrite && (
            <Button icon={Plus} onClick={() => setDialog({ kind: 'create', parent: null })}>
              {t('categories.new')}
            </Button>
          )
        }
      />

      {!canWrite && <Alert tone="info">{t('shared.readOnly')}</Alert>}
      {loadError && <LoadError message={loadError} onRetry={load} />}

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center">
          <div className="relative w-full md:max-w-xs">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            />
            <Input
              type="search"
              aria-label={t('categories.searchLabel')}
              placeholder={t('categories.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="ps-9"
            />
          </div>
          <Checkbox
            label={t('shared.showInactive')}
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          <div className="flex flex-wrap gap-2 md:ms-auto">
            <Button
              variant="ghost"
              size="sm"
              icon={ChevronsUpDown}
              onClick={() => updateExpanded(new Set(shown.map((n) => n.id)))}
              disabled={!!query}
            >
              {t('categories.expandAll')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={ChevronsDownUp}
              onClick={() => updateExpanded(new Set())}
              disabled={!!query}
            >
              {t('categories.collapseAll')}
            </Button>
          </div>
        </div>

        {nodes === null && !loadError ? (
          <ListSkeleton />
        ) : nodes && nodes.length === 0 ? (
          <EmptyState
            icon={FolderTree}
            module="inventory"
            title={t('categories.emptyTitle')}
            description={t('categories.emptyBody')}
            action={
              canWrite && (
                <Button icon={Plus} onClick={() => setDialog({ kind: 'create', parent: null })}>
                  {t('categories.new')}
                </Button>
              )
            }
          />
        ) : nodes ? (
          <>
            {rows.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">
                {t('categories.noMatch', { query: query.trim() })}
              </p>
            ) : (
              <ul aria-label={t('categories.treeLabel')} className="divide-y divide-slate-100">
                {rows.map((node) => {
                  const hasChildren = parentIds.has(node.id);
                  const open = !!query || expanded.has(node.id);
                  const total = totals.get(node.id) ?? node.productCount;
                  return (
                    <li
                      key={node.id}
                      className={clsx(
                        'flex min-h-12 items-center gap-2 pe-2 hover:bg-slate-50',
                        !node.isActive && 'bg-slate-50/60',
                      )}
                      style={{ paddingInlineStart: `${0.5 + Math.min(node.depth, 8) * 1.5}rem` }}
                    >
                      {hasChildren ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-expanded={open}
                          aria-label={t(open ? 'categories.collapse' : 'categories.expand', {
                            name: node.name,
                          })}
                          disabled={!!query}
                          onClick={() => {
                            const next = new Set(expanded);
                            if (next.has(node.id)) next.delete(node.id);
                            else next.add(node.id);
                            updateExpanded(next);
                          }}
                        >
                          <ChevronDown
                            aria-hidden
                            className={clsx(
                              'size-4 transition-transform motion-reduce:transition-none',
                              !open && '-rotate-90 rtl:rotate-90',
                            )}
                          />
                        </Button>
                      ) : (
                        <span aria-hidden className="size-11 shrink-0 pointer-fine:size-9" />
                      )}
                      <FolderTree aria-hidden className="size-4 shrink-0 text-mod-inventory-strong" />
                      <div className="min-w-0 flex-1 py-2">
                        <span
                          className={clsx(
                            'block truncate text-sm font-medium',
                            node.isActive ? 'text-slate-900' : 'text-slate-500',
                          )}
                        >
                          {node.name}
                        </span>
                        {hasChildren && (
                          <span className="block text-xs text-slate-500">
                            {t('categories.subtreeTotal', { count: f.number(total) })}
                          </span>
                        )}
                      </div>
                      <span className="hidden shrink-0 text-xs text-slate-600 tabular-nums sm:inline">
                        {t('shared.products', { count: node.productCount })}
                      </span>
                      {!node.isActive && (
                        <StatusBadge status="inactive" label={t('shared.inactive')} />
                      )}
                      {canWrite && (
                        <Menu
                          label={t('shared.rowActions', { name: node.name })}
                          buttonContent={<MoreHorizontal aria-hidden className="size-4" />}
                          buttonClassName="grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 pointer-fine:size-9 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          panelClassName="w-60"
                        >
                          <MenuItem icon={Pencil} onSelect={() => setDialog({ kind: 'rename', node })}>
                            {t('categories.rename')}
                          </MenuItem>
                          <MenuItem
                            icon={FolderPlus}
                            onSelect={() => setDialog({ kind: 'create', parent: node })}
                          >
                            {t('categories.addChild')}
                          </MenuItem>
                          <MenuItem
                            icon={MoveRight}
                            iconClassName="rtl:rotate-180"
                            onSelect={() => setDialog({ kind: 'move', node })}
                          >
                            {t('categories.move')}
                          </MenuItem>
                          <MenuSeparator />
                          <MenuItem
                            icon={node.isActive ? PowerOff : Power}
                            danger={node.isActive}
                            onSelect={() => toggleActive(node)}
                          >
                            {t(node.isActive ? 'shared.deactivate' : 'shared.activate')}
                          </MenuItem>
                        </Menu>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
              {t('categories.summary', { total: nodes.length, active: activeCount })}
            </p>
          </>
        ) : null}
      </Card>

      {dialog?.kind === 'create' && (
        <CategoryFormModal
          nodes={nodes ?? []}
          parent={dialog.parent}
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            try {
              await api<CategoryNode>('/inventory/categories', {
                method: 'POST',
                body: JSON.stringify(input),
              });
              toast.success(t('categories.toast.created'));
              if (input.parentId) updateExpanded(new Set(expanded).add(input.parentId));
              load();
              return null;
            } catch (e) {
              return errorMessage(e, rules);
            }
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <CategoryFormModal
          nodes={nodes ?? []}
          node={dialog.node}
          onClose={() => setDialog(null)}
          onSubmit={(input) => patch(dialog.node, { name: input.name }, t('categories.toast.renamed'))}
        />
      )}
      {dialog?.kind === 'move' && (
        <MoveCategoryModal
          nodes={nodes ?? []}
          node={dialog.node}
          onClose={() => setDialog(null)}
          onSubmit={(parentId) => patch(dialog.node, { parentId }, t('categories.toast.moved'))}
        />
      )}
    </div>
  );
}

/** Indented option label so the tree shape stays visible in a native select. */
function optionLabel(n: CategoryNode) {
  return `${'  '.repeat(n.depth)}${n.depth ? '└ ' : ''}${n.name}`;
}

function CategoryFormModal({
  nodes,
  parent,
  node,
  onClose,
  onSubmit,
}: {
  nodes: CategoryNode[];
  parent?: CategoryNode | null;
  /** Set when renaming. */
  node?: CategoryNode;
  onClose: () => void;
  onSubmit: (input: CategoryInput) => Promise<string | null>;
}) {
  const t = useT('reference');
  const tc = useT('common');
  const [name, setName] = useState(node?.name ?? '');
  const [parentId, setParentId] = useState(parent?.id ?? '');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.trim();
  const nameError = !trimmed
    ? t('categories.form.nameRequired')
    : trimmed.length > 100
      ? t('categories.form.nameTooLong')
      : null;
  const title = node
    ? t('categories.form.renameTitle', { name: node.name })
    : parent
      ? t('categories.form.createChildTitle', { parent: parent.name })
      : t('categories.form.createTitle');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (nameError) return;
    setBusy(true);
    setError(null);
    const err = await onSubmit({ name: trimmed, parentId: parentId || null });
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      loading={busy}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="category-form" loading={busy}>
            {node ? tc('actions.save') : tc('actions.create')}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={t('categories.form.name')} required error={touched ? nameError : undefined}>
          <Input
            autoFocus
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </Field>
        {!node && (
          <Field label={t('categories.form.parent')} hint={t('categories.form.parentHint')}>
            <Select value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">{t('categories.topLevel')}</option>
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {optionLabel(n)}
                  {n.isActive ? '' : ` (${t('shared.inactive')})`}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </form>
    </Modal>
  );
}

function MoveCategoryModal({
  nodes,
  node,
  onClose,
  onSubmit,
}: {
  nodes: CategoryNode[];
  node: CategoryNode;
  onClose: () => void;
  onSubmit: (parentId: string | null) => Promise<string | null>;
}) {
  const t = useT('reference');
  const tc = useT('common');
  const targets = useMemo(() => moveTargets(nodes, node.id), [nodes, node.id]);
  const [parentId, setParentId] = useState(node.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unchanged = (parentId || null) === node.parentId;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (unchanged) return;
    setBusy(true);
    setError(null);
    const err = await onSubmit(parentId || null);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      loading={busy}
      title={t('categories.moveDialog.title', { name: node.name })}
      description={t('categories.moveDialog.description')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="move-form" loading={busy} disabled={unchanged}>
            {t('categories.moveDialog.submit')}
          </Button>
        </>
      }
    >
      <form id="move-form" onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-sm text-slate-600">
          {t('categories.moveDialog.current', { path: node.path })}
        </p>
        <Field
          label={t('categories.moveDialog.newParent')}
          hint={
            unchanged
              ? `${t('categories.moveDialog.unchanged')} ${t('categories.moveDialog.excluded')}`
              : t('categories.moveDialog.excluded')
          }
        >
          <Select autoFocus value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">{t('categories.topLevel')}</option>
            {targets.map((n) => (
              <option key={n.id} value={n.id}>
                {optionLabel(n)}
                {n.isActive ? '' : ` (${t('shared.inactive')})`}
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}
