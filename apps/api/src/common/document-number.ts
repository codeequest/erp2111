import { DocumentType, Prisma } from '@prisma/client';
import { formatDocumentNumber } from '@erp/shared';

/**
 * Next number for a business document, e.g. "ADJ-2026-00001".
 * Prefer SequenceService.next(); this function is what it calls.
 *
 * Must be called inside the transaction that creates the document: the UPDATE
 * locks the sequence row until commit, so two users never get the same number,
 * and a rolled-back document gives its number back (no gaps).
 *
 * The seed creates one sequence per document type for the current year. On the
 * first document of a new year the row is created, reusing last year's prefix
 * and padding.
 */
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  docType: DocumentType,
  date = new Date(),
): Promise<string> {
  const year = date.getFullYear();

  const existing = await tx.documentSequence.findUnique({
    where: { docType_year: { docType, year } },
    select: { id: true },
  });
  if (!existing) await ensureYearSequences(tx, [docType], year);

  // Atomic increment: Postgres locks the row; a concurrent caller waits for our
  // commit and then reads the incremented value.
  const seq = await tx.documentSequence.update({
    where: { docType_year: { docType, year } },
    data: { nextNumber: { increment: 1 } },
    select: { prefix: true, padding: true, nextNumber: true },
  });
  return formatDocumentNumber(seq.prefix, year, seq.nextNumber - 1, seq.padding);
}

/**
 * Creates the sequences of `year` that do not exist yet, reusing each type's
 * most recent prefix and padding. Safe if two users race:
 * createMany + skipDuplicates = INSERT … ON CONFLICT DO NOTHING.
 */
export async function ensureYearSequences(
  tx: Pick<Prisma.TransactionClient, 'documentSequence'>,
  docTypes: DocumentType[],
  year: number,
): Promise<void> {
  const data: Prisma.DocumentSequenceCreateManyInput[] = [];
  for (const docType of docTypes) {
    const previous = await tx.documentSequence.findFirst({
      where: { docType },
      orderBy: { year: 'desc' },
      select: { prefix: true, padding: true },
    });
    data.push({
      docType,
      year,
      prefix: previous?.prefix ?? docType,
      padding: previous?.padding ?? 5,
    });
  }
  if (data.length) await tx.documentSequence.createMany({ data, skipDuplicates: true });
}
