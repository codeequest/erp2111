import type { CategoryNode } from '@erp/shared';

/**
 * Pure helpers for the category tree screen. The API returns the categories in
 * tree order (parents before their children, siblings sorted), with depth.
 */

export function childrenByParent(nodes: CategoryNode[]): Map<string | null, CategoryNode[]> {
  const map = new Map<string | null, CategoryNode[]>();
  for (const n of nodes) {
    const list = map.get(n.parentId) ?? [];
    list.push(n);
    map.set(n.parentId, list);
  }
  return map;
}

/** The category itself and every category below it. */
export function subtreeIds(nodes: CategoryNode[], id: string): Set<string> {
  const children = childrenByParent(nodes);
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    if (out.has(cur)) continue;
    out.add(cur);
    for (const c of children.get(cur) ?? []) stack.push(c.id);
  }
  return out;
}

/** Parents a category may be moved under: everything except itself and its descendants. */
export function moveTargets(nodes: CategoryNode[], id: string): CategoryNode[] {
  const excluded = subtreeIds(nodes, id);
  return nodes.filter((n) => !excluded.has(n.id));
}

/** Products in the category and all its sub-categories, by category id. */
export function subtreeProductCounts(nodes: CategoryNode[]): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const totals = new Map<string, number>();
  for (const n of nodes) {
    let cur: CategoryNode | undefined = n;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      totals.set(cur.id, (totals.get(cur.id) ?? 0) + n.productCount);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return totals;
}

/**
 * Rows to display: depth-first, children hidden under collapsed nodes.
 * With a query, keeps matching categories and their ancestors, all expanded.
 */
export function visibleRows(
  nodes: CategoryNode[],
  expanded: Set<string>,
  query = '',
): CategoryNode[] {
  const q = query.trim().toLocaleLowerCase();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let keep: Set<string> | null = null;
  if (q) {
    keep = new Set();
    for (const n of nodes) {
      if (!n.name.toLocaleLowerCase().includes(q)) continue;
      let cur: CategoryNode | undefined = n;
      while (cur && !keep.has(cur.id)) {
        keep.add(cur.id);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
    }
  }
  const children = childrenByParent(nodes);
  const out: CategoryNode[] = [];
  const walk = (parentId: string | null) => {
    for (const c of children.get(parentId) ?? []) {
      if (keep && !keep.has(c.id)) continue;
      out.push(c);
      if (keep || expanded.has(c.id)) walk(c.id);
    }
  };
  walk(null);
  // Orphans (parent filtered out by the API, e.g. inactive parent hidden) at the top level.
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (n.parentId && !ids.has(n.parentId) && (!keep || keep.has(n.id))) {
      out.push(n);
      if (keep || expanded.has(n.id)) walk(n.id);
    }
  }
  return out;
}
