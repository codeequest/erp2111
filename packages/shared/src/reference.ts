/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 *
 * T4 — Reference data: category tree, units and conversions, warehouses.
 * Category and unit row types (CategoryNode, CategoryInput, UnitRow, UnitInput)
 * stay in products.ts; everything new lives here.
 *
 * Endpoints (all under /api, JSON; errors use Nest's { statusCode, message }):
 *
 * Categories — read: inventory.product.read, write: inventory.product.write
 *   GET    inventory/categories?includeInactive=true   CategoryNode[] in tree order (path, depth, productCount)
 *   POST   inventory/categories                        CategoryInput -> CategoryNode            (201)
 *   PATCH  inventory/categories/:id                    RefCategoryUpdate -> CategoryNode
 *            rename (name), move (parentId; null = top level), isActive.
 *            400 when moved under itself or a descendant, 404 unknown parent,
 *            409 name already used by a sibling (case-insensitive).
 *
 * Units — read: inventory.product.read, write: inventory.product.write
 *   GET    inventory/units                             UnitRow[]
 *   POST   inventory/units                             UnitInput -> UnitRow                     (201, 409 code taken)
 *   PATCH  inventory/units/:id                         { name } -> UnitRow                      (code is immutable)
 *   DELETE inventory/units/:id                         204; 409 when the unit is used anywhere
 *
 * Unit conversions — read: inventory.product.read, write: inventory.product.write
 *   GET    inventory/unit-conversions                  RefUnitConversion[]
 *   POST   inventory/unit-conversions                  RefUnitConversionInput -> RefUnitConversion (201)
 *   PATCH  inventory/unit-conversions/:id              Partial<RefUnitConversionInput> -> RefUnitConversion
 *   DELETE inventory/unit-conversions/:id              204
 *   GET    inventory/unit-conversions/convert?qty=&fromUnitId=&toUnitId=   RefConvertResult
 *            400 factor <= 0, same unit on both sides, unknown unit;
 *            409 duplicate (A->B exists) or inverse duplicate (B->A exists);
 *            convert: 422 when no direct or inverse conversion exists.
 *
 * Warehouses — read: inventory.stock.read, write: inventory.warehouse.manage
 *   GET    inventory/warehouses?includeInactive=true   RefWarehouse[] (default first, then by code)
 *   GET    inventory/warehouses/:id                    RefWarehouse
 *   POST   inventory/warehouses                        RefWarehouseInput -> RefWarehouse        (201, 409 code taken)
 *            the first warehouse created becomes the default automatically.
 *   PATCH  inventory/warehouses/:id                    RefWarehouseUpdate -> RefWarehouse
 *            409 code taken; 409 deactivating the default warehouse;
 *            409 deactivating a warehouse that still holds stock.
 *   POST   inventory/warehouses/:id/set-default        RefWarehouse (the new default)
 *            swaps the default in one transaction; 409 when the warehouse is inactive.
 */

// ── Categories ──────────────────────────────────────────────────────────────

/** PATCH inventory/categories/:id — every field optional. */
export interface RefCategoryUpdate {
  name?: string;
  /** null moves the category to the top level */
  parentId?: string | null;
  isActive?: boolean;
}

// ── Unit conversions ────────────────────────────────────────────────────────

export interface RefUnitBrief {
  id: string;
  code: string;
  name: string;
}

/** 1 fromUnit = factor x toUnit (e.g. 1 BOX = 12 PCS). */
export interface RefUnitConversion {
  id: string;
  fromUnit: RefUnitBrief;
  toUnit: RefUnitBrief;
  /** Decimal as string, > 0, up to 6 decimals */
  factor: string;
}

export interface RefUnitConversionInput {
  fromUnitId: string;
  toUnitId: string;
  /** Decimal as string, > 0, up to 6 decimals */
  factor: string;
}

export interface RefConvertResult {
  qty: string;
  fromUnitId: string;
  toUnitId: string;
  /** Converted quantity, decimal string (6 decimals max) */
  result: string;
  /** How the conversion was found */
  via: 'identity' | 'direct' | 'inverse';
}

// ── Warehouses ──────────────────────────────────────────────────────────────

export interface RefWarehouse {
  id: string;
  code: string;
  name: string;
  address: string | null;
  isActive: boolean;
  isDefault: boolean;
  /** Number of products with a non-zero balance in this warehouse */
  stockedProductCount: number;
  createdAt: string;
}

export interface RefWarehouseInput {
  /** 1–20 letters, digits, - or _; stored in upper case, unique */
  code: string;
  name: string;
  address?: string | null;
  /** true makes it the default (the previous default is cleared) */
  isDefault?: boolean;
}

export interface RefWarehouseUpdate {
  code?: string;
  name?: string;
  /** empty string or null clears it */
  address?: string | null;
  isActive?: boolean;
}
