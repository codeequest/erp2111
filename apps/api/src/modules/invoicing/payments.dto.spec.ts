import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AgingQueryDto, CreatePaymentDto, ListPaymentsQueryDto, StatementQueryDto } from './payments.dto';

const C1 = '3f2b6c1e-8a4d-4c2e-9b7a-1d5e6f7a8b9c';

function errorsOf<T extends object>(cls: new () => T, plain: object): string[] {
  return validateSync(plainToInstance(cls, plain) as object).map((e) => e.property);
}

describe('payment DTO dates (real calendar days only)', () => {
  const payment = { direction: 'IN', partnerId: C1, method: 'CASH', amount: '10' };

  it('accepts real days, including 29 February of a leap year', () => {
    expect(errorsOf(CreatePaymentDto, { ...payment, paidAt: '2026-11-24' })).toEqual([]);
    expect(errorsOf(CreatePaymentDto, { ...payment, paidAt: '2028-02-29' })).toEqual([]);
  });

  it.each(['2026-13-45', '2026-02-30', '2026-02-29', '2026-04-31', '2026-00-10', '2026-99-99', '26-01-01', '2026-1-1'])(
    'refuses paidAt %s',
    (paidAt) => {
      expect(errorsOf(CreatePaymentDto, { ...payment, paidAt })).toEqual(['paidAt']);
    },
  );

  it('refuses invalid dates on list, statement and aging queries', () => {
    expect(errorsOf(ListPaymentsQueryDto, { dateFrom: '2026-99-99' })).toEqual(['dateFrom']);
    expect(errorsOf(ListPaymentsQueryDto, { dateTo: '2026-02-30' })).toEqual(['dateTo']);
    expect(errorsOf(StatementQueryDto, { partnerType: 'customer', partnerId: C1, dateFrom: '2026-99-99' })).toEqual(['dateFrom']);
    expect(errorsOf(AgingQueryDto, { partnerType: 'customer', asOf: '2026-13-40' })).toEqual(['asOf']);
    expect(errorsOf(AgingQueryDto, { partnerType: 'customer', asOf: '2026-12-31' })).toEqual([]);
  });

  it('gives a readable message', () => {
    const [e] = validateSync(plainToInstance(AgingQueryDto, { partnerType: 'customer', asOf: '2026-13-40' }));
    expect(Object.values(e.constraints ?? {})).toEqual(['asOf must be a valid date YYYY-MM-DD']);
  });
});

describe('payment DTO methods (cash on site or bank transfer only)', () => {
  const payment = { direction: 'IN', partnerId: C1, amount: '10' };

  it.each(['CASH', 'BANK_TRANSFER'])('accepts %s', (method) => {
    expect(errorsOf(CreatePaymentDto, { ...payment, method })).toEqual([]);
  });

  it.each(['CHEQUE', 'CARD', 'OTHER', 'BITCOIN'])('refuses %s on creation', (method) => {
    expect(errorsOf(CreatePaymentDto, { ...payment, method })).toEqual(['method']);
  });

  it('still filters older records by any stored method', () => {
    expect(errorsOf(ListPaymentsQueryDto, { method: 'CHEQUE' })).toEqual([]);
  });
});
