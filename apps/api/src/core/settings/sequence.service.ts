import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentSequence, DocumentType, Prisma } from '@prisma/client';
import {
  DOCUMENT_TYPES,
  DOCUMENT_TYPE_LABELS,
  formatDocumentNumber,
  type DocumentSequenceRow,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { ensureYearSequences, nextDocumentNumber } from '../../common/document-number';
import { AuditService } from '../audit/audit.service';
import { UpdateSequenceDto } from './dto/settings.dto';

/**
 * Document numbering. SettingsModule is global, so any module can inject it:
 *
 *   await this.prisma.$transaction(async (tx) => {
 *     const number = await this.sequences.next('CUSTOMER_INVOICE', tx);
 *     await tx.invoice.create({ data: { number, ... } });
 *   });
 */
@Injectable()
export class SequenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Reserves the next number of `type`, e.g. INV-2026-00042. Safe under
   * concurrency: the sequence row stays locked until `tx` commits, so parallel
   * callers queue up and never get the same number. If `tx` rolls back, the
   * number is given back, so numbering stays gap-free.
   */
  next(type: DocumentType, tx: Prisma.TransactionClient, date = new Date()): Promise<string> {
    return nextDocumentNumber(tx, type, date);
  }

  /** This year's sequence of every document type (missing ones are created). */
  async list(year = new Date().getFullYear()): Promise<DocumentSequenceRow[]> {
    await ensureYearSequences(this.prisma, [...DOCUMENT_TYPES] as DocumentType[], year);
    const rows = await this.prisma.documentSequence.findMany({ where: { year } });
    const order = new Map<string, number>(DOCUMENT_TYPES.map((t, i) => [t, i]));
    return rows.sort((a, b) => order.get(a.docType)! - order.get(b.docType)!).map(toRow);
  }

  /**
   * Changes the prefix and/or padding. Numbers already issued keep their old
   * format; the counter itself is never edited (that would allow duplicates).
   */
  async update(
    id: string,
    dto: UpdateSequenceDto,
    user: RequestUser,
  ): Promise<DocumentSequenceRow> {
    const existing = await this.prisma.documentSequence.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Numbering sequence not found');

    const prefix = dto.prefix ?? existing.prefix;
    if (prefix.toUpperCase() !== existing.prefix.toUpperCase()) {
      // Two types with the same prefix would both issue e.g. DOC-2026-00001.
      const clash = await this.prisma.documentSequence.findFirst({
        where: {
          year: existing.year,
          docType: { not: existing.docType },
          prefix: { equals: prefix, mode: 'insensitive' },
        },
      });
      if (clash) {
        throw new ConflictException(
          `The prefix "${clash.prefix}" is already used by ${DOCUMENT_TYPE_LABELS[clash.docType]}`,
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const s = await tx.documentSequence.update({
        where: { id },
        data: { prefix, padding: dto.padding },
      });
      await this.audit.log(
        user,
        'DocumentSequence',
        'update',
        { prefix: existing.prefix, padding: existing.padding },
        { prefix: s.prefix, padding: s.padding },
        { entityId: id, tx },
      );
      return s;
    });
    return toRow(updated);
  }
}

function toRow(s: DocumentSequence): DocumentSequenceRow {
  return {
    id: s.id,
    docType: s.docType,
    label: DOCUMENT_TYPE_LABELS[s.docType],
    year: s.year,
    prefix: s.prefix,
    padding: s.padding,
    nextNumber: s.nextNumber,
    preview: formatDocumentNumber(s.prefix, s.year, s.nextNumber, s.padding),
  };
}
