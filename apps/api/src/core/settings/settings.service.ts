import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CompanySettings } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  LOGO_MAX_BYTES,
  type CompanySettingsDto,
  type TaxRateRow,
  type TaxRateSettingRow,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { sniffImageType, type UploadedFileData } from '../../common/uploads';
import { AuditService } from '../audit/audit.service';
import { CreateTaxRateDto, UpdateTaxRateDto } from './dto/tax-rate.dto';
import { UpdateCompanyDto } from './dto/settings.dto';

/** Where the company logo is stored. Override the root with UPLOAD_DIR. */
export function logoDir() {
  return join(process.env.UPLOAD_DIR ?? join(process.cwd(), 'uploads'), 'company');
}

/** Stored logo names are random: <uuid>.<ext>. Anything else is rejected. */
export const LOGO_FILE_PATTERN = /^[0-9a-f-]{36}\.(jpg|png)$/;
const LOGO_URL_PREFIX = '/api/v1/settings/logo/';

/** Company settings and tax rates. Every change is written to the audit log. */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── Company ────────────────────────────────────────────────────────────────

  async getCompany(): Promise<CompanySettingsDto> {
    return toCompanyDto(await this.companyRecord());
  }

  /** The single settings row; created with defaults if the seed was never run. */
  async companyRecord(): Promise<CompanySettings> {
    return this.prisma.companySettings.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1, name: 'My Company' },
    });
  }

  /** Absolute path of the logo file, or null (used by the PDF template). */
  logoFilePath(company: Pick<CompanySettings, 'logoUrl'>): string | null {
    const file = logoFileName(company.logoUrl);
    return file ? join(logoDir(), file) : null;
  }

  async updateCompany(dto: UpdateCompanyDto, user: RequestUser): Promise<CompanySettingsDto> {
    const existing = await this.companyRecord();
    if (dto.defaultTaxRateId) await this.assertUsableTaxRate(dto.defaultTaxRateId);

    const updated = await this.prisma.$transaction(async (tx) => {
      const c = await tx.companySettings.update({
        where: { id: 1 },
        data: {
          name: dto.name,
          legalName: dto.legalName,
          taxId: dto.taxId,
          address: dto.address,
          phone: dto.phone,
          email: dto.email,
          currency: dto.currency,
          defaultTaxRateId: dto.defaultTaxRateId,
        },
      });
      await this.audit.log(
        user,
        'CompanySettings',
        'update',
        companySnapshot(existing),
        companySnapshot(c),
        {
          entityId: '1',
          tx,
        },
      );
      return c;
    });
    return toCompanyDto(updated);
  }

  async setLogo(
    file: UploadedFileData | undefined,
    user: RequestUser,
  ): Promise<CompanySettingsDto> {
    if (!file) throw new BadRequestException('Attach an image in the "file" field');
    if (file.size > LOGO_MAX_BYTES)
      throw new BadRequestException('The logo must be 1 MB or smaller');
    const ext = sniffImageType(file.buffer);
    // PDFKit only embeds PNG and JPEG, and the logo goes on every PDF.
    if (ext !== 'png' && ext !== 'jpg') {
      throw new BadRequestException('The logo must be a PNG or JPEG image');
    }

    const existing = await this.companyRecord();
    const dir = logoDir();
    await mkdir(dir, { recursive: true });
    const name = `${randomUUID()}.${ext}`;
    await writeFile(join(dir, name), file.buffer);

    let updated: CompanySettings;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const c = await tx.companySettings.update({
          where: { id: 1 },
          data: { logoUrl: LOGO_URL_PREFIX + name },
        });
        await this.audit.log(
          user,
          'CompanySettings',
          'update',
          { logo: existing.logoUrl ? 'logo' : null },
          { logo: 'new logo' },
          { entityId: '1', tx },
        );
        return c;
      });
    } catch (e) {
      await unlink(join(dir, name)).catch(() => undefined);
      throw e;
    }
    await this.deleteLogoFile(existing.logoUrl);
    return toCompanyDto(updated);
  }

  async removeLogo(user: RequestUser): Promise<CompanySettingsDto> {
    const existing = await this.companyRecord();
    if (!existing.logoUrl) return toCompanyDto(existing);
    const updated = await this.prisma.$transaction(async (tx) => {
      const c = await tx.companySettings.update({ where: { id: 1 }, data: { logoUrl: null } });
      await this.audit.log(
        user,
        'CompanySettings',
        'update',
        { logo: 'logo' },
        { logo: null },
        {
          entityId: '1',
          tx,
        },
      );
      return c;
    });
    await this.deleteLogoFile(existing.logoUrl);
    return toCompanyDto(updated);
  }

  private async deleteLogoFile(logoUrl: string | null) {
    const file = logoFileName(logoUrl);
    if (file) await unlink(join(logoDir(), file)).catch(() => undefined);
  }

  // ── Tax rates ──────────────────────────────────────────────────────────────

  async listTaxRates(): Promise<TaxRateSettingRow[]> {
    const [rows, company] = await Promise.all([
      this.prisma.taxRate.findMany({
        orderBy: [{ rate: 'asc' }, { name: 'asc' }],
        include: { _count: { select: { products: true } } },
      }),
      this.companyRecord(),
    ]);
    return rows.map((t) => ({
      ...toRow(t),
      isDefault: t.id === company.defaultTaxRateId,
      productCount: t._count.products,
    }));
  }

  async createTaxRate(dto: CreateTaxRateDto, user: RequestUser): Promise<TaxRateRow> {
    await this.assertNameFree(dto.name);
    const created = await this.prisma.$transaction(async (tx) => {
      const t = await tx.taxRate.create({ data: { name: dto.name, rate: dto.rate } });
      await this.audit.log(user, 'TaxRate', 'create', null, snapshot(t), { entityId: t.id, tx });
      return t;
    });
    return toRow(created);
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
      const company = await this.companyRecord();
      if (company.defaultTaxRateId === id) {
        throw new ConflictException(
          'This is the default tax rate. Choose another default before deactivating it.',
        );
      }
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const t = await tx.taxRate.update({
        where: { id },
        data: { name: dto.name, rate: dto.rate, isActive: dto.isActive },
      });
      await this.audit.log(user, 'TaxRate', 'update', snapshot(existing), snapshot(t), {
        entityId: id,
        tx,
      });
      return t;
    });
    return toRow(updated);
  }

  private async assertUsableTaxRate(id: string) {
    const t = await this.prisma.taxRate.findUnique({ where: { id } });
    if (!t) throw new BadRequestException('Tax rate not found');
    if (!t.isActive) throw new BadRequestException(`The tax rate "${t.name}" is inactive`);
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
}

/** The file name inside a stored logo URL, or null if it is not one of ours. */
export function logoFileName(logoUrl: string | null): string | null {
  if (!logoUrl?.startsWith(LOGO_URL_PREFIX)) return null;
  const file = basename(logoUrl);
  return LOGO_FILE_PATTERN.test(file) ? file : null;
}

function toCompanyDto(c: CompanySettings): CompanySettingsDto {
  return {
    name: c.name,
    legalName: c.legalName,
    taxId: c.taxId,
    address: c.address,
    phone: c.phone,
    email: c.email,
    logoUrl: c.logoUrl,
    currency: c.currency,
    defaultTaxRateId: c.defaultTaxRateId,
    allowNegativeStock: c.allowNegativeStock,
    updatedAt: c.updatedAt.toISOString(),
  };
}

function companySnapshot(c: CompanySettings) {
  return {
    name: c.name,
    legalName: c.legalName,
    taxId: c.taxId,
    address: c.address,
    phone: c.phone,
    email: c.email,
    currency: c.currency,
    defaultTaxRateId: c.defaultTaxRateId,
  };
}

type TaxRateRecord = { id: string; name: string; rate: { toString(): string }; isActive: boolean };

function toRow(t: TaxRateRecord): TaxRateRow {
  return { id: t.id, name: t.name, rate: t.rate.toString(), isActive: t.isActive };
}

function snapshot(t: TaxRateRecord) {
  return { name: t.name, rate: t.rate.toString(), isActive: t.isActive };
}
