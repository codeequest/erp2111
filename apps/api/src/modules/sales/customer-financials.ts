import { Prisma } from '@prisma/client';

export interface CustomerFinancials {
  /** Open invoices − open credit notes − unallocated payments */
  balance: Prisma.Decimal;
  /** Confirmed / delivered orders that have no posted invoice yet */
  openOrders: Prisma.Decimal;
}

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;
const ZERO = new Prisma.Decimal(0);

/**
 * Balance and open-order value of several customers in three queries.
 * Pass the transaction client to read inside a confirmation (after locking the
 * customer row) so two confirmations for one customer cannot both pass.
 *
 * `excludeOrderId` leaves one order out of the open orders (the one being
 * confirmed, which is counted separately).
 */
export async function customerFinancials(
  db: Db,
  customerIds: string[],
  excludeOrderId?: string,
): Promise<Map<string, CustomerFinancials>> {
  const result = new Map<string, CustomerFinancials>(
    customerIds.map((id) => [id, { balance: ZERO, openOrders: ZERO }]),
  );
  if (!customerIds.length) return result;

  const [invoices, payments, orders] = await Promise.all([
    db.$queryRaw<{ customer_id: string; amount: Prisma.Decimal }[]>`
      SELECT customer_id,
             SUM(CASE WHEN type = 'CUSTOMER_INVOICE' THEN total - amount_paid
                      ELSE -(total - amount_paid) END) AS amount
      FROM invoices
      WHERE customer_id = ANY(${customerIds}::uuid[])
        AND type IN ('CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE')
        AND status IN ('POSTED', 'PARTIALLY_PAID')
      GROUP BY customer_id`,
    db.$queryRaw<{ customer_id: string; amount: Prisma.Decimal }[]>`
      SELECT p.customer_id, SUM(p.amount - COALESCE(a.allocated, 0)) AS amount
      FROM payments p
      LEFT JOIN (
        SELECT payment_id, SUM(amount) AS allocated FROM payment_allocations GROUP BY payment_id
      ) a ON a.payment_id = p.id
      WHERE p.direction = 'IN' AND p.customer_id = ANY(${customerIds}::uuid[])
      GROUP BY p.customer_id`,
    db.$queryRaw<{ customer_id: string; amount: Prisma.Decimal }[]>`
      SELECT so.customer_id, SUM(so.total) AS amount
      FROM sales_orders so
      WHERE so.customer_id = ANY(${customerIds}::uuid[])
        AND so.status IN ('CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED')
        AND so.id <> COALESCE(${excludeOrderId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND NOT EXISTS (
          SELECT 1 FROM invoices i
          WHERE i.sales_order_id = so.id
            AND i.type = 'CUSTOMER_INVOICE'
            AND i.status NOT IN ('DRAFT', 'CANCELLED')
        )
      GROUP BY so.customer_id`,
  ]);

  for (const r of invoices) {
    const f = result.get(r.customer_id)!;
    f.balance = f.balance.add(r.amount);
  }
  for (const r of payments) {
    const f = result.get(r.customer_id)!;
    f.balance = f.balance.sub(r.amount);
  }
  for (const r of orders) result.get(r.customer_id)!.openOrders = new Prisma.Decimal(r.amount);
  return result;
}

/** limit − balance − openOrders, or null when there is no limit. */
export function availableCredit(
  limit: Prisma.Decimal | null,
  f: CustomerFinancials,
): Prisma.Decimal | null {
  return limit === null ? null : limit.sub(f.balance).sub(f.openOrders);
}
