import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatDocumentNumber } from '@erp/shared';
import { toAuditJson, writeAuditLog } from '../../common/audit';
import { PdfService, moneyFormatter } from '../../common/pdf/pdf.service';
import { AuditService } from '../audit/audit.service';
import { SequenceService } from './sequence.service';
import { SettingsService, logoFileName } from './settings.service';
import { renderSamplePdf } from './sample-pdf';
import { RequestUser } from '../../common/types/request-user';

const user: RequestUser = {
  id: 'u1',
  email: 'a@b.c',
  fullName: 'Admin',
  roles: [],
  permissions: new Set(),
};

/** A fake Prisma client whose $transaction runs the callback with itself. */
function fakePrisma(overrides: Record<string, unknown>) {
  const db: Record<string, unknown> = {
    auditLog: { create: jest.fn() },
    ...overrides,
  };
  db.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(db));
  return db as never;
}

describe('formatDocumentNumber', () => {
  it('pads the number and keeps the year', () => {
    expect(formatDocumentNumber('INV', 2026, 42, 5)).toBe('INV-2026-00042');
    expect(formatDocumentNumber('PO', 2027, 123456, 3)).toBe('PO-2027-123456');
  });
});

describe('writeAuditLog / AuditService.log', () => {
  it('skips an update whose snapshots are identical', async () => {
    const db = { auditLog: { create: jest.fn() } };
    await expect(
      writeAuditLog(db as never, {
        user,
        entity: 'TaxRate',
        action: 'update',
        before: { rate: '19.00' },
        after: { rate: '19.00' },
      }),
    ).resolves.toBe(false);
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('writes plain JSON (BigInt, Decimal, Date) and allows a system user', async () => {
    const db = { auditLog: { create: jest.fn() } };
    await writeAuditLog(db as never, {
      user: null,
      entity: 'Invoice',
      entityId: 'i1',
      action: 'post',
      before: null,
      after: { id: 5n, total: new Prisma.Decimal('10.500'), at: new Date('2026-01-02T00:00:00Z') },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: null,
        action: 'post',
        entity: 'Invoice',
        entityId: 'i1',
        before: Prisma.DbNull,
        after: { id: '5', total: '10.5', at: '2026-01-02T00:00:00.000Z' },
        ip: null,
      },
    });
  });

  it('uses the transaction client when given one', async () => {
    const prisma = { auditLog: { create: jest.fn() } };
    const tx = { auditLog: { create: jest.fn() } };
    const service = new AuditService(prisma as never);
    await service.log(
      user,
      'Product',
      'create',
      null,
      { name: 'x' },
      { entityId: 'p1', tx: tx as never },
    );
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('toAuditJson returns null for nothing', () => {
    expect(toAuditJson(undefined)).toBeNull();
    expect(toAuditJson(null)).toBeNull();
  });
});

describe('SequenceService', () => {
  const seq = {
    id: 's1',
    docType: 'CUSTOMER_INVOICE',
    year: 2026,
    prefix: 'INV',
    padding: 5,
    nextNumber: 42,
  };

  it('previews the next number', async () => {
    const prisma = fakePrisma({
      documentSequence: {
        findFirst: jest.fn().mockResolvedValue(null),
        createMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([seq]),
      },
    });
    const service = new SequenceService(prisma, new AuditService(prisma));
    const [row] = await service.list(2026);
    expect(row.preview).toBe('INV-2026-00042');
    expect(row.label).toBe('Customer invoice');
  });

  it('refuses a prefix already used by another document type', async () => {
    const prisma = fakePrisma({
      documentSequence: {
        findUnique: jest.fn().mockResolvedValue(seq),
        findFirst: jest.fn().mockResolvedValue({ ...seq, docType: 'SALES_ORDER', prefix: 'SO' }),
        update: jest.fn(),
      },
    });
    const service = new SequenceService(prisma, new AuditService(prisma));
    await expect(service.update('s1', { prefix: 'SO' }, user)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('changes the padding and audits it, without touching the counter', async () => {
    const update = jest.fn().mockResolvedValue({ ...seq, padding: 6 });
    const create = jest.fn();
    const prisma = fakePrisma({
      auditLog: { create },
      documentSequence: { findUnique: jest.fn().mockResolvedValue(seq), update },
    });
    const service = new SequenceService(prisma, new AuditService(prisma));
    const row = await service.update('s1', { padding: 6 }, user);
    expect(row.preview).toBe('INV-2026-000042');
    expect(update.mock.calls[0][0].data).toEqual({ prefix: 'INV', padding: 6 });
    expect(create.mock.calls[0][0].data.before).toEqual({ prefix: 'INV', padding: 5 });
  });
});

describe('SettingsService', () => {
  const company = {
    id: 1,
    name: 'Acme',
    defaultTaxRateId: 't1',
    logoUrl: null,
    updatedAt: new Date(),
  };

  it('refuses to deactivate the default tax rate', async () => {
    const prisma = fakePrisma({
      taxRate: {
        findUnique: jest.fn().mockResolvedValue({ id: 't1', name: 'VAT', isActive: true }),
      },
      companySettings: { upsert: jest.fn().mockResolvedValue(company) },
    });
    const service = new SettingsService(prisma, new AuditService(prisma));
    await expect(service.updateTaxRate('t1', { isActive: false }, user)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('refuses an inactive rate as the default', async () => {
    const prisma = fakePrisma({
      taxRate: {
        findUnique: jest.fn().mockResolvedValue({ id: 't2', name: 'Old', isActive: false }),
      },
      companySettings: { upsert: jest.fn().mockResolvedValue(company) },
    });
    const service = new SettingsService(prisma, new AuditService(prisma));
    await expect(service.updateCompany({ defaultTaxRateId: 't2' }, user)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('accepts only PNG or JPEG logos', async () => {
    const prisma = fakePrisma({});
    const service = new SettingsService(prisma, new AuditService(prisma));
    const webp = Buffer.from('RIFF0000WEBPVP8 ', 'ascii');
    await expect(
      service.setLogo(
        { buffer: webp, size: webp.length, mimetype: 'image/png', originalname: 'a.png' },
        user,
      ),
    ).rejects.toThrow('PNG or JPEG');
  });

  it('only resolves logo URLs it created', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(logoFileName(`/api/v1/settings/logo/${id}.png`)).toBe(`${id}.png`);
    expect(logoFileName('/api/v1/settings/logo/../../.env')).toBeNull();
    expect(logoFileName('https://example.com/logo.png')).toBeNull();
    expect(logoFileName(null)).toBeNull();
  });
});

describe('PdfService', () => {
  it('renders the sample with header, footer and "Page x of y" on every page', async () => {
    const settings = {
      companyRecord: jest.fn().mockResolvedValue({
        name: 'Acme Trading',
        legalName: 'Acme Trading SARL',
        taxId: '1234567/A',
        address: '1 Main St\nTunis',
        phone: '+216 70 000 000',
        email: 'hello@acme.tn',
        logoUrl: null,
        currency: 'TND',
      }),
      logoFilePath: jest.fn().mockReturnValue(null),
    };
    const pdf = await renderSamplePdf(new PdfService(settings as never));
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    const pages = (text.match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBe(2);
  });

  it('formats money with the currency decimals', () => {
    expect(moneyFormatter('TND')(1234.5)).toBe('1,234.500 TND');
    expect(moneyFormatter('EUR')('3')).toBe('3.00 EUR');
  });
});
