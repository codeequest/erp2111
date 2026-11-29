/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 *
 * T7 — Goods receipts, supplier bills and the three-way match (PO / receipt / bill).
 * All routes under /api/v1, JSON. Errors: Nest's { statusCode, message } —
 * 400 validation (message: string | string[]), 403 missing permission, 404 unknown id,
 * 409 conflict (document not in the right status, duplicate supplier reference),
 * 422 over-receipt (quantity above what is left to receive).
 *
 * Goods receipts — read: purchasing.order.read, create: purchasing.receipt.create
 *   GET  purchasing/receipts?purchaseOrderId=&supplierId=&from=&to=&search=&page=&pageSize=
 *          -> Paginated<GrListItem>  (from / to: YYYY-MM-DD on the receipt date, search: GR or PO number)
 *   GET  purchasing/receipts/:id                    -> GrDetail
 *   POST purchasing/receipts   GrInput              -> GrDetail (201)
 *          PO must be CONFIRMED or PARTIALLY_RECEIVED (409 otherwise). Each line: quantity > 0 and
 *          <= ordered - received of that PO line (422 otherwise), in the PO line unit.
 *          In one transaction: number GR-YYYY-NNNNN, stock IN (RECEIPT) of quantity x unitFactor
 *          base units at unit cost = PO unit price after line discount / unitFactor (before tax),
 *          PO line receivedQty += quantity, PO status -> PARTIALLY_RECEIVED or RECEIVED, audit log.
 *   GET  purchasing/receipts/three-way/:purchaseOrderId -> ThreeWayMatch
 *
 * Supplier bills — read: invoicing.bill.read, write (create, edit, post, cancel): invoicing.bill.write
 *   GET   invoicing/bills?status=&supplierId=&purchaseOrderId=&from=&to=&search=&page=&pageSize=
 *           -> Paginated<BillListItem>  (from / to on issueDate, search: bill number or supplier reference)
 *   GET   invoicing/bills/lookups                  -> BillLookups (active suppliers, tax rates, billable POs)
 *   GET   invoicing/bills/products?search=         -> BillProductOption[] (active products, max 20)
 *   GET   invoicing/bills/from-po/:purchaseOrderId -> BillPoPrefill
 *           proposed lines: quantity = received - already billed (bills not DRAFT / CANCELLED), > 0 only.
 *   GET   invoicing/bills/:id                      -> BillDetail (with threeWay when linked to a PO)
 *   POST  invoicing/bills      BillInput           -> BillDetail (201, status DRAFT, number null)
 *   PATCH invoicing/bills/:id  Partial<BillInput>  -> BillDetail (409 unless DRAFT; lines replace all lines)
 *   POST  invoicing/bills/:id/post                 -> BillDetail  DRAFT -> POSTED, number BILL-YYYY-NNNNN,
 *           immutable from then on (409 on PATCH).
 *   POST  invoicing/bills/:id/cancel               -> BillDetail  DRAFT | POSTED -> CANCELLED, 409 when a
 *           payment is allocated to it (amountPaid > 0).
 *
 * Bill rules: supplier active; dueDate = issueDate + supplier.paymentTermDays (server); totals by the
 * server (computeTotals); taxRate copied from taxRateId (manual lines) or from the PO line;
 * a line with purchaseOrderLineId must belong to the bill's purchaseOrderId and copies its product,
 * unit factor and (by default) its price, discount and tax rate. supplierRef unique per supplier
 * among non-cancelled bills (409).
 */
import type { Paginated, UnitRef } from './products';
import type { PoStatus, PoWarehouseRef, SupplierRef } from './purchasing';

export interface GrProductRef {
  id: string;
  sku: string;
  name: string;
}

export interface GrPoRef {
  id: string;
  number: string;
  status: PoStatus;
}

// ── Goods receipts ───────────────────────────────────────────────────────────

export interface GrListItem {
  id: string;
  number: string;
  purchaseOrder: GrPoRef;
  supplier: SupplierRef;
  warehouse: PoWarehouseRef;
  /** ISO date-time */
  receivedAt: string;
  lineCount: number;
  /** Sum of base quantity x base unit cost (before tax), 2 decimals */
  totalValue: string;
  createdAt: string;
}

export interface GrLine {
  id: string;
  purchaseOrderLineId: string;
  lineNo: number;
  product: GrProductRef;
  /** PO line unit */
  unit: UnitRef;
  baseUnit: UnitRef;
  unitFactor: string;
  /** In the PO line unit */
  quantity: string;
  /** quantity x unitFactor */
  baseQuantity: string;
  /** Cost per base unit (PO price after discount / factor, before tax) */
  unitCost: string;
  /** baseQuantity x unitCost, 2 decimals */
  lineValue: string;
}

export interface GrDetail extends GrListItem {
  notes: string | null;
  createdBy: { id: string; fullName: string };
  lines: GrLine[];
}

export interface GrLineInput {
  purchaseOrderLineId: string;
  /** > 0, up to 4 decimals, in the PO line unit; lines with 0 must be left out */
  quantity: string;
}

/** Body of POST purchasing/receipts */
export interface GrInput {
  purchaseOrderId: string;
  /** Default: the PO warehouse */
  warehouseId?: string;
  /** YYYY-MM-DD, default now; not in the future */
  receivedAt?: string;
  notes?: string | null;
  /** At least one line, each PO line at most once */
  lines: GrLineInput[];
}

// ── Three-way match ──────────────────────────────────────────────────────────

/**
 * Line status, first match wins:
 *  OVER_BILLED     billed qty > received qty
 *  PRICE_VARIANCE  billed amount differs from billed qty x PO net price (>= 0.01)
 *  TO_RECEIVE      received < ordered
 *  TO_BILL         billed < received
 *  MATCHED         ordered = received = billed, same price
 */
export const THREE_WAY_STATUSES = [
  'OVER_BILLED',
  'PRICE_VARIANCE',
  'TO_RECEIVE',
  'TO_BILL',
  'MATCHED',
] as const;
export type ThreeWayStatus = (typeof THREE_WAY_STATUSES)[number];

export interface ThreeWayLine {
  purchaseOrderLineId: string;
  lineNo: number;
  product: GrProductRef;
  unit: UnitRef;
  /** Quantities in the PO line unit */
  orderedQty: string;
  receivedQty: string;
  /** On bills POSTED, PARTIALLY_PAID or PAID */
  billedQty: string;
  /** On DRAFT bills (not counted in billedQty) */
  draftBilledQty: string;
  /** PO unit price after line discount, before tax */
  poNetPrice: string;
  /** Amounts before tax, 2 decimals */
  orderedAmount: string;
  receivedAmount: string;
  billedAmount: string;
  /** billedQty - receivedQty */
  qtyVariance: string;
  /** billedAmount - billedQty x poNetPrice */
  priceVariance: string;
  status: ThreeWayStatus;
}

export interface ThreeWayMatch {
  purchaseOrder: GrPoRef & { supplier: SupplierRef };
  lines: ThreeWayLine[];
  totals: {
    orderedAmount: string;
    receivedAmount: string;
    billedAmount: string;
    priceVariance: string;
  };
  /** true when any line is OVER_BILLED or PRICE_VARIANCE */
  hasVariance: boolean;
}

// ── Supplier bills ───────────────────────────────────────────────────────────

export const BILL_STATUSES = ['DRAFT', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

export interface BillListItem {
  id: string;
  /** null while DRAFT (assigned when posted) */
  number: string | null;
  status: BillStatus;
  supplier: SupplierRef;
  supplierRef: string | null;
  purchaseOrder: { id: string; number: string } | null;
  /** YYYY-MM-DD */
  issueDate: string;
  dueDate: string | null;
  currency: string;
  total: string;
  amountPaid: string;
  /** total - amountPaid */
  balance: string;
  createdAt: string;
}

export interface BillLine {
  id: string;
  lineNo: number;
  product: GrProductRef | null;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRateId: string | null;
  taxRate: string;
  lineSubtotal: string;
  lineTax: string;
  lineTotal: string;
  unitFactor: string;
  purchaseOrderLineId: string | null;
  /** PO line unit when linked to a PO line */
  unit: UnitRef | null;
}

export interface BillDetail extends BillListItem {
  notes: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  postedAt: string | null;
  createdBy: { id: string; fullName: string };
  updatedAt: string;
  lines: BillLine[];
  /** Three-way match of the linked PO, null without PO */
  threeWay: ThreeWayMatch | null;
  canEdit: boolean;
  canPost: boolean;
  canCancel: boolean;
}

export interface BillLineInput {
  /** Links the line to a line of the bill's PO (product, unit factor copied) */
  purchaseOrderLineId?: string | null;
  productId?: string | null;
  /** Default: the product name; required without product */
  description?: string | null;
  /** > 0, 4 decimals (PO line unit for PO lines) */
  quantity: string;
  /** Default: the PO line price, else the product purchase price */
  unitPrice?: string;
  /** 0–100, default: PO line discount or 0 */
  discountPct?: string;
  /** Default: PO line tax rate, else the product tax rate, else 0 */
  taxRateId?: string | null;
}

/** Body of POST invoicing/bills. PATCH accepts any subset; `lines` replaces every line. */
export interface BillInput {
  supplierId: string;
  /** Must belong to the supplier and be CONFIRMED, PARTIALLY_RECEIVED or RECEIVED */
  purchaseOrderId?: string | null;
  supplierRef?: string | null;
  /** YYYY-MM-DD, default today */
  issueDate?: string;
  notes?: string | null;
  /** At least one line */
  lines: BillLineInput[];
}

export interface BillLookups {
  suppliers: (SupplierRef & { paymentTermDays: number })[];
  taxRates: { id: string; name: string; rate: string; isDefault: boolean }[];
  /** CONFIRMED, PARTIALLY_RECEIVED or RECEIVED, newest first (max 200) */
  purchaseOrders: { id: string; number: string; status: PoStatus; supplierId: string }[];
  currency: string;
}

export interface BillProductOption extends GrProductRef {
  purchasePrice: string;
  taxRateId: string | null;
  taxRate: string;
}

export interface BillPoPrefillLine {
  purchaseOrderLineId: string;
  lineNo: number;
  product: GrProductRef;
  unit: UnitRef;
  unitFactor: string;
  orderedQty: string;
  receivedQty: string;
  billedQty: string;
  /** receivedQty - billedQty (bills not DRAFT / CANCELLED) */
  proposedQty: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
}

export interface BillPoPrefill {
  purchaseOrder: GrPoRef;
  supplier: SupplierRef & { paymentTermDays: number };
  /** Only lines with proposedQty > 0 */
  lines: BillPoPrefillLine[];
}

