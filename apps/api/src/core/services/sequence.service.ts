/**
 * SequenceService — gap-free document numbering, injectable everywhere (@Global CoreServicesModule).
 *
 *   next(type: DocumentType, tx: Prisma.TransactionClient, date?: Date): Promise<string>
 *     Returns the next number for `type` in the year of `date` (default: now, server local time),
 *     e.g. "INV-2026-00042" or "INV-00042". MUST be called inside the transaction that creates
 *     the document: the sequence row is locked with SELECT ... FOR UPDATE until that transaction
 *     ends, so concurrent callers wait and get consecutive numbers, and a rollback gives the
 *     number back (no gap).
 *     If the row of that year does not exist it is created from the latest previous year's
 *     prefix / padding / includeYear (or built-in defaults), starting at 1. Concurrent creation
 *     is handled with INSERT ... ON CONFLICT DO NOTHING.
 *
 *   ensureYear(year, db?): creates the missing rows of a year for every document type.
 *
 * Usage:
 *   await this.prisma.$transaction(async (tx) => {
 *     const number = await this.sequences.next('CUSTOMER_INVOICE', tx, invoiceDate);
 *     await tx.invoice.create({ data: { number, ... } });
 *   });
 */
import { Injectable } from '@nestjs/common';
import { DocumentType, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { formatSequenceNumber } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';

export const DEFAULT_SEQUENCE_PREFIXES: Record<DocumentType, string> = {
  PURCHASE_ORDER: 'PO',
  GOODS_RECEIPT: 'GR',
  QUOTATION: 'QUO',
  SALES_ORDER: 'SO',
  DELIVERY: 'DN',
  CUSTOMER_RETURN: 'RET',
  CUSTOMER_INVOICE: 'INV',
  CUSTOMER_CREDIT_NOTE: 'CN',
  SUPPLIER_BILL: 'BILL',
  SUPPLIER_CREDIT_NOTE: 'SCN',
  PAYMENT_IN: 'RCPT',
  PAYMENT_OUT: 'PAY',
  STOCK_ADJUSTMENT: 'ADJ',
  STOCK_TRANSFER: 'TRF',
};

interface LockedRow {
  id: string;
  prefix: string;
  next_number: number;
  padding: number;
  include_year: boolean;
}

interface FormatRow {
  prefix: string;
  padding: number;
  include_year: boolean;
}

type Db = Prisma.TransactionClient | PrismaService;

@Injectable()
export class SequenceService {
  constructor(private readonly prisma: PrismaService) {}

  async next(type: DocumentType, tx: Prisma.TransactionClient, date: Date = new Date()): Promise<string> {
    const year = date.getFullYear();
    let row = await this.lock(tx, type, year);
    if (!row) {
      await this.createYearRow(tx, type, year);
      row = await this.lock(tx, type, year);
      if (!row) throw new Error(`Could not create the ${type} sequence for ${year}`);
    }
    await tx.$executeRaw`UPDATE document_sequences SET next_number = next_number + 1 WHERE id = ${row.id}::uuid`;
    return formatSequenceNumber(row.prefix, year, row.next_number, row.padding, row.include_year);
  }

  /** Creates the missing rows of `year` (one per document type). Idempotent. */
  async ensureYear(year: number, db: Db = this.prisma): Promise<void> {
    for (const type of Object.values(DocumentType)) {
      await this.createYearRow(db, type, year);
    }
  }

  private async lock(tx: Prisma.TransactionClient, type: DocumentType, year: number) {
    const rows = await tx.$queryRaw<LockedRow[]>`
      SELECT id::text AS id, prefix, next_number, padding, include_year
      FROM document_sequences
      WHERE doc_type = ${type}::"DocumentType" AND year = ${year}
      FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** INSERT ... ON CONFLICT DO NOTHING: safe when two transactions create the same year. */
  private async createYearRow(db: Db, type: DocumentType, year: number) {
    const prev = await db.$queryRaw<FormatRow[]>`
      SELECT prefix, padding, include_year
      FROM document_sequences
      WHERE doc_type = ${type}::"DocumentType" AND year < ${year}
      ORDER BY year DESC
      LIMIT 1`;
    const fmt: FormatRow = prev[0] ?? {
      prefix: DEFAULT_SEQUENCE_PREFIXES[type],
      padding: 5,
      include_year: true,
    };
    await db.$executeRaw`
      INSERT INTO document_sequences (id, doc_type, year, prefix, next_number, padding, include_year)
      VALUES (${randomUUID()}::uuid, ${type}::"DocumentType", ${year}, ${fmt.prefix}, 1, ${fmt.padding}, ${fmt.include_year})
      ON CONFLICT (doc_type, year) DO NOTHING`;
  }
}
