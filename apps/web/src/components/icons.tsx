import {
  ArrowLeftRight,
  Banknote,
  Boxes,
  Building2,
  CalendarClock,
  ChartColumn,
  ClipboardList,
  FileStack,
  FileText,
  FolderTree,
  Gauge,
  History,
  KeyRound,
  LayoutDashboard,
  Layers,
  type LucideIcon,
  Package,
  PackageCheck,
  PackagePlus,
  Receipt,
  ReceiptText,
  Ruler,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Truck,
  Undo2,
  UserCog,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type { ErpModuleKey } from '@erp/shared';

/** Icon per navigation item key (see packages/shared/src/navigation.ts). */
export const ITEM_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  reports: ChartColumn,
  products: Package,
  categories: FolderTree,
  units: Ruler,
  stock: Layers,
  'stock-ledger': ScrollText,
  adjustments: SlidersHorizontal,
  transfers: ArrowLeftRight,
  warehouses: Warehouse,
  suppliers: Building2,
  'purchase-orders': ClipboardList,
  'suggested-orders': PackagePlus,
  receipts: PackageCheck,
  customers: Users,
  quotations: FileText,
  'sales-orders': ShoppingCart,
  deliveries: Truck,
  returns: Undo2,
  invoices: Receipt,
  bills: ReceiptText,
  payments: Wallet,
  statements: FileStack,
  aging: CalendarClock,
  users: UserCog,
  roles: KeyRound,
  settings: Settings,
  audit: History,
};

/** Item icons that point in a direction and must be mirrored in RTL. */
export const DIRECTIONAL_ITEM_ICONS = new Set(['returns']);

export const MODULE_ICONS: Record<ErpModuleKey, LucideIcon> = {
  dashboard: Gauge,
  inventory: Boxes,
  purchasing: ShoppingBag,
  sales: Store,
  invoicing: Banknote,
  admin: ShieldCheck,
};

export interface ModuleColor {
  /** Solid accent (bars, dots). */
  bg: string;
  /** Accent at 10 % (tiles on white). */
  soft: string;
  /** Accent at 15 % (tiles on the dark sidebar). */
  softDark: string;
  border: string;
  /** Accessible text colour on white (≥ 4.5:1). Alias of `strong`. */
  text: string;
  strong: string;
  /** Text / icon colour on slate-900 (≥ 6:1). */
  dark: string;
  /** Active item accent bar in the sidebar. */
  bar: string;
}

/**
 * Tailwind classes per module (colours from globals.css). Written out in full:
 * Tailwind only generates classes it can read literally.
 */
export const MODULE_COLORS: Record<ErpModuleKey, ModuleColor> = {
  dashboard: {
    bg: 'bg-mod-dashboard',
    soft: 'bg-mod-dashboard/10',
    softDark: 'bg-mod-dashboard/15',
    border: 'border-mod-dashboard',
    text: 'text-mod-dashboard-strong',
    strong: 'text-mod-dashboard-strong',
    dark: 'text-mod-dashboard-dark',
    bar: 'before:bg-mod-dashboard-dark',
  },
  inventory: {
    bg: 'bg-mod-inventory',
    soft: 'bg-mod-inventory/10',
    softDark: 'bg-mod-inventory/15',
    border: 'border-mod-inventory',
    text: 'text-mod-inventory-strong',
    strong: 'text-mod-inventory-strong',
    dark: 'text-mod-inventory-dark',
    bar: 'before:bg-mod-inventory-dark',
  },
  purchasing: {
    bg: 'bg-mod-purchasing',
    soft: 'bg-mod-purchasing/10',
    softDark: 'bg-mod-purchasing/15',
    border: 'border-mod-purchasing',
    text: 'text-mod-purchasing-strong',
    strong: 'text-mod-purchasing-strong',
    dark: 'text-mod-purchasing-dark',
    bar: 'before:bg-mod-purchasing-dark',
  },
  sales: {
    bg: 'bg-mod-sales',
    soft: 'bg-mod-sales/10',
    softDark: 'bg-mod-sales/15',
    border: 'border-mod-sales',
    text: 'text-mod-sales-strong',
    strong: 'text-mod-sales-strong',
    dark: 'text-mod-sales-dark',
    bar: 'before:bg-mod-sales-dark',
  },
  invoicing: {
    bg: 'bg-mod-invoicing',
    soft: 'bg-mod-invoicing/10',
    softDark: 'bg-mod-invoicing/15',
    border: 'border-mod-invoicing',
    text: 'text-mod-invoicing-strong',
    strong: 'text-mod-invoicing-strong',
    dark: 'text-mod-invoicing-dark',
    bar: 'before:bg-mod-invoicing-dark',
  },
  admin: {
    bg: 'bg-mod-admin',
    soft: 'bg-mod-admin/10',
    softDark: 'bg-mod-admin/15',
    border: 'border-mod-admin',
    text: 'text-mod-admin-strong',
    strong: 'text-mod-admin-strong',
    dark: 'text-mod-admin-dark',
    bar: 'before:bg-mod-admin-dark',
  },
};
