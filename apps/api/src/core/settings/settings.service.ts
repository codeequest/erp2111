import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CompanySettings, DocumentSequence, Prisma, TaxRate } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  formatSequenceNumber,
  type SettingsCompany,
  type SettingsSequenceRow,
  type TaxRateRow,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { AuditService } from '../audit/audit.service';
import { SequenceService } from '../services/sequence.service';
import { PdfService } from '../services/pdf.service';
import { companyLogoDir, companyLogoUrl } from '../services/company-files';
import {
  MAX_IMAGE_BYTES,
  sniffImageType,
  UploadedFileData,
} from '../../modules/inventory/product-bulk.service';
import { CreateTaxRateDto, UpdateTaxRateDto } from './dto/tax-rate.dto';
import { UpdateCompanyDto } from './dto/company.dto';
import { UpdateSequenceDto } from './dto/sequence.dto';
import { buildPreviewSpec } from './pdf-preview';

const COMPANY_ID = 1;
type CompanyWithRate = CompanySettings & { defaultTaxRate: TaxRate | null };

/** Company settings, tax rates, numbering sequences. Every change writes an AuditLog row. */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: SequenceService,
    private readonly pdf: PdfService,
  ) {}

  // ── Company ────────────────────────────────────────────────────────────────

  async getCompany(): Promise<SettingsCompany> {
    return toCompany(await this.loadCompany());
  }

  async updateCompany(dto: UpdateCompanyDto, user: RequestUser): Promise<SettingsCompany> {
    const existing = await this.loadCompany();
    if (dto.defaultTaxRateId) await this.assertActiveTaxRate(dto.defaultTaxRateId);
    const data: Prisma.CompanySettingsUncheckedUpdateInput = {};
    for (const key of [
      'name',
      'legalName',
      'address',
      'phone',
      'email',
      'taxId',
      'currency',
      'defaultTaxRateId',
      'allowNegativeStock',
    ] as const) {
      if (dto[key] !== undefined) (data as Record<string, unknown>)[key] = dto[key];
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const c = await tx.companySettings.update({
        where: { id: COMPANY_ID },
        data,
        include: { defaultTaxRate: true },
      });
      await this.auditChange(tx, user, existing, c);
      return c;
    });
    return toCompany(updated);
  }

  async setLogo(file: UploadedFileData | undefined, user: RequestUser): Promise<SettingsCompany> {
    if (!file) throw new BadRequestException('Attach an image in the "file" field');
    if (file.size > MAX_IMAGE_BYTES) throw new BadRequestException('The logo must be 2 MB or smaller');
    const ext = sniffImageType(file.buffer);
    if (ext !== 'png' && ext !== 'jpg') {
      throw new BadRequestException('Only PNG or JPEG images are accepted for the logo');
    }
    const existing = await this.loadCompany();
    const dir = companyLogoDir();
    await mkdir(dir, { recursive: true });
    const name = `${randomUUID()}.${ext}`;
    await writeFile(join(dir, name), file.buffer);
    let updated: CompanyWithRate;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const c = await tx.companySettings.update({
          where: { id: COMPANY_ID },
          data: { logoUrl: name },
          include: { defaultTaxRate: true },
        });
        await this.auditChange(tx, user, existing, c);
        return c;
      });
    } catch (e) {
      await unlink(join(dir, name)).catch(() => undefined);
      throw e;
    }
    if (existing.logoUrl) await unlink(join(dir, existing.logoUrl)).catch(() => undefined);
    return toCompany(updated);
  }

  async removeLogo(user: RequestUser): Promise<SettingsCompany> {
    const existing = await this.loadCompany();
    if (!existing.logoUrl) return toCompany(existing);
    const updated = await this.prisma.$transaction(async (tx) => {
      const c = await tx.companySettings.update({
        where: { id: COMPANY_ID },
        data: { logoUrl: null },
        include: { defaultTaxRate: true },
      });
      await this.auditChange(tx, user, existing, c);
      return c;
    });
    await unlink(join(companyLogoDir(), existing.logoUrl)).catch(() => undefined);
    return toCompany(updated);
  }

  /** The singleton row; created with defaults if the seed was not run. */
  private async loadCompany(): Promise<CompanyWithRate> {
    return this.prisma.companySettings.upsert({
      where: { id: COMPANY_ID },
      update: {},
      create: { id: COMPANY_ID, name: 'My Company' },
      include: { defaultTaxRate: true },
    });
  }

  private async auditChange(
    tx: Prisma.TransactionClient,
    user: RequestUser,
    before: CompanyWithRate,
    after: CompanyWithRate,
  ) {
    const diff = diffSnapshots(companySnapshot(before), companySnapshot(after));
    if (diff) {
      await this.auditService.log(user, 'CompanySettings', 'update', diff.before, diff.after, {
        entityId: String(COMPANY_ID),
        tx,
      });
    }
  }

  // ── Tax rates ──────────────────────────────────────────────────────────────

  async listTaxRates(): Promise<TaxRateRow[]> {
    const rows = await this.prisma.taxRate.findMany({
      orderBy: [{ rate: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toTaxRow);
  }

  async createTaxRate(dto: CreateTaxRateDto, user: RequestUser): Promise<TaxRateRow> {
    await this.assertNameFree(dto.name);
    const created = await this.prisma.$transaction(async (tx) => {
      const t = await tx.taxRate.create({ data: { name: dto.name, rate: dto.rate } });
      await this.auditService.log(user, 'TaxRate', 'create', null, taxSnapshot(t), {
        entityId: t.id,
        tx,
      });
      return t;
    });
    return toTaxRow(created);
  }

  /**
   * Changing a rate affects only documents created afterwards: invoice lines
   * store the rate they were issued with.
   */
  async updateTaxRate(id: string, dto: UpdateTaxRateDto, user: RequestUser): Promise<TaxRateRow> {
    const existing = await this.prisma.taxRate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Tax rate not found');
    if (dto.name && dto.name.toLowerCase() !== existing.name.toLowerCase()) {
      await this.assertNameFree(dto.name, id);
    }
    if (dto.isActive === false && existing.isActive) {
      const company = await this.loadCompany();
      if (company.defaultTaxRateId === id) {
        throw new ConflictException('This is the default tax rate: choose another default first');
      }
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const t = await tx.taxRate.update({
        where: { id },
        data: { name: dto.name, rate: dto.rate, isActive: dto.isActive },
      });
      const diff = diffSnapshots(taxSnapshot(existing), taxSnapshot(t));
      if (diff) {
        await this.auditService.log(user, 'TaxRate', 'update', diff.before, diff.after, {
          entityId: id,
          tx,
        });
      }
      return t;
    });
    return toTaxRow(updated);
  }

  async setDefaultTaxRate(id: string, user: RequestUser): Promise<SettingsCompany> {
    await this.assertActiveTaxRate(id);
    const existing = await this.loadCompany();
    if (existing.defaultTaxRateId === id) return toCompany(existing);
    const updated = await this.prisma.$transaction(async (tx) => {
      const c = await tx.companySettings.update({
        where: { id: COMPANY_ID },
        data: { defaultTaxRateId: id },
        include: { defaultTaxRate: true },
      });
      await this.auditChange(tx, user, existing, c);
      return c;
    });
    return toCompany(updated);
  }

  private async assertActiveTaxRate(id: string) {
    const t = await this.prisma.taxRate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Tax rate not found');
    if (!t.isActive) throw new BadRequestException('An inactive tax rate cannot be the default');
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const clash = await this.prisma.taxRate.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (clash) throw new ConflictException(`A tax rate named "${clash.name}" already exists`);
  }

  // ── Numbering sequences ────────────────────────────────────────────────────

  async listSequences(year = new Date().getFullYear()): Promise<SettingsSequenceRow[]> {
    await this.sequences.ensureYear(year);
    const rows = await this.prisma.documentSequence.findMany({
      where: { year },
      orderBy: { docType: 'asc' },
    });
    return rows.map(toSequenceRow);
  }

  async updateSequence(
    id: string,
    dto: UpdateSequenceDto,
    user: RequestUser,
  ): Promise<SettingsSequenceRow> {
    const updated = await this.prisma.$transaction(async (tx) => {
      // Lock the row so a document being numbered right now uses either the old or the new format.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM document_sequences WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Sequence not found');
      const existing = await tx.documentSequence.findUniqueOrThrow({ where: { id } });
      const s = await tx.documentSequence.update({
        where: { id },
        data: { prefix: dto.prefix, padding: dto.padding, includeYear: dto.includeYear },
      });
      const diff = diffSnapshots(sequenceSnapshot(existing), sequenceSnapshot(s));
      if (diff) {
        await this.auditService.log(user, 'DocumentSequence', 'update', diff.before, diff.after, {
          entityId: id,
          tx,
        });
      }
      return s;
    });
    return toSequenceRow(updated);
  }

  // ── PDF ────────────────────────────────────────────────────────────────────

  async pdfPreview(): Promise<Buffer> {
    const company = await this.loadCompany();
    return this.pdf.businessDocument(buildPreviewSpec(company.currency));
  }
}

// ── Mapping helpers ──────────────────────────────────────────────────────────

function toCompany(c: CompanyWithRate): SettingsCompany {
  return {
    name: c.name,
    legalName: c.legalName,
    logoUrl: companyLogoUrl(c.logoUrl),
    address: c.address,
    phone: c.phone,
    email: c.email,
    taxId: c.taxId,
    currency: c.currency,
    defaultTaxRateId: c.defaultTaxRateId,
    defaultTaxRate: c.defaultTaxRate
      ? { id: c.defaultTaxRate.id, name: c.defaultTaxRate.name, rate: c.defaultTaxRate.rate.toString() }
      : null,
    allowNegativeStock: c.allowNegativeStock,
    updatedAt: c.updatedAt.toISOString(),
  };
}

type Snap = Record<string, string | number | boolean | null>;

function companySnapshot(c: CompanySettings): Snap {
  return {
    name: c.name,
    legalName: c.legalName,
    logo: c.logoUrl,
    address: c.address,
    phone: c.phone,
    email: c.email,
    taxId: c.taxId,
    currency: c.currency,
    defaultTaxRateId: c.defaultTaxRateId,
    allowNegativeStock: c.allowNegativeStock,
  };
}

function taxSnapshot(t: TaxRate): Snap {
  return { name: t.name, rate: t.rate.toString(), isActive: t.isActive };
}

function sequenceSnapshot(s: DocumentSequence): Snap {
  return {
    docType: s.docType,
    year: s.year,
    prefix: s.prefix,
    padding: s.padding,
    includeYear: s.includeYear,
  };
}

/** Only the changed keys, or null when nothing changed. Exported for tests. */
export function diffSnapshots(before: Snap, after: Snap): { before: Snap; after: Snap } | null {
  const b: Snap = {};
  const a: Snap = {};
  for (const key of Object.keys({ ...before, ...after })) {
    if (before[key] !== after[key]) {
      b[key] = before[key] ?? null;
      a[key] = after[key] ?? null;
    }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

function toTaxRow(t: TaxRate): TaxRateRow {
  return { id: t.id, name: t.name, rate: t.rate.toString(), isActive: t.isActive };
}

function toSequenceRow(s: DocumentSequence): SettingsSequenceRow {
  return {
    id: s.id,
    docType: s.docType,
    year: s.year,
    prefix: s.prefix,
    nextNumber: s.nextNumber,
    padding: s.padding,
    includeYear: s.includeYear,
    preview: formatSequenceNumber(s.prefix, s.year, s.nextNumber, s.padding, s.includeYear),
  };
}
