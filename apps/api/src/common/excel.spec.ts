import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { cellToString, isXlsx, normaliseHeader, readSheet, sendXlsx, writeWorkbook } from './excel';

describe('normaliseHeader', () => {
  it('ignores case, accents, spaces and punctuation', () => {
    expect(normaliseHeader(' Sale price ')).toBe('sale_price');
    expect(normaliseHeader('SALE_PRICE')).toBe('sale_price');
    expect(normaliseHeader('Prix de vente (€)')).toBe('prix_de_vente');
    expect(normaliseHeader('Catégorie')).toBe('categorie');
    expect(normaliseHeader('سعر البيع')).toBe('سعر_البيع');
  });
});

describe('cellToString', () => {
  it('turns every kind of cell into text', () => {
    expect(cellToString(null)).toBe('');
    expect(cellToString('  a ')).toBe('a');
    expect(cellToString(0.1 + 0.2)).toBe('0.3');
    expect(cellToString(6191234567890)).toBe('6191234567890');
    expect(cellToString(1e-7)).toBe('0.0000001');
    expect(cellToString(true)).toBe('true');
    expect(cellToString(new Date(Date.UTC(2026, 0, 31)))).toBe('2026-01-31');
    expect(cellToString(new Date(Date.UTC(2026, 0, 31, 8, 30)))).toBe('2026-01-31T08:30:00.000Z');
    expect(cellToString({ formula: 'A1*2', result: 13.750000000000002 })).toBe('13.75');
    expect(cellToString({ sharedFormula: 'A1', result: 'x' })).toBe('x');
    expect(cellToString({ formula: 'A1' })).toBe('');
    expect(cellToString({ richText: [{ text: 'Olive ' }, { text: 'oil' }] })).toBe('Olive oil');
    expect(cellToString({ text: 'site', hyperlink: 'https://example.com' })).toBe('site');
    expect(cellToString({ error: '#DIV/0!' })).toBe('#DIV/0!');
  });
});

describe('writeWorkbook / readSheet round trip', () => {
  it('reads back what it wrote, by normalised header', async () => {
    const buffer = await writeWorkbook([
      {
        name: 'Products',
        columns: [
          { header: 'SKU', key: 'sku' },
          { header: 'Sale price', key: 'price', numFmt: '0.00' },
          { header: 'Active', key: 'active' },
          { header: 'Created', key: 'created', numFmt: 'yyyy-mm-dd' },
          { header: 'Note', key: 'note' },
        ],
        rows: [
          {
            sku: 'A-1',
            price: new Prisma.Decimal('12.5'),
            active: true,
            created: new Date(Date.UTC(2026, 10, 23)),
            note: '=1+1',
          },
          { sku: 'B-2', price: 3, active: false, created: null, note: null },
        ],
      },
      { name: 'Lists: units/taxes', columns: [{ header: 'Unit', key: 'u' }], rows: [{ u: 'PCS' }] },
    ]);
    expect(isXlsx(buffer)).toBe(true);

    const { headers, rows } = await readSheet(buffer);
    expect(headers).toEqual(['sku', 'sale_price', 'active', 'created', 'note']);
    expect(rows).toEqual([
      {
        line: 2,
        values: {
          sku: 'A-1',
          sale_price: '12.5',
          active: 'true',
          created: '2026-11-23',
          note: '=1+1',
        },
      },
      { line: 3, values: { sku: 'B-2', sale_price: '3', active: 'false', created: '', note: '' } },
    ]);

    // The text "=1+1" is stored as text, not as a formula.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    expect(wb.worksheets[0].getCell('E2').value).toBe('=1+1');
    // Sheet names are made Excel-safe.
    expect(wb.worksheets[1].name).toBe('Lists  units taxes');

    const second = await readSheet(buffer, { sheet: 2 });
    expect(second.rows).toEqual([{ line: 2, values: { unit: 'PCS' } }]);
  });

  it('reads formulas, skips empty rows, keeps Excel line numbers and renames repeated headers', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.addRow(['Qty', 'Price', 'Total', 'Qty', '']);
    ws.addRow([2, 1.1, { formula: 'A2*B2', result: 2.2 }, 9]);
    ws.addRow([]);
    ws.addRow([null, null, null, null]);
    ws.addRow([5, 'x']);
    const buffer = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);

    const { headers, rows } = await readSheet(buffer, { sheet: 'Data' });
    expect(headers).toEqual(['qty', 'price', 'total', 'qty_2']);
    expect(rows).toEqual([
      { line: 2, values: { qty: '2', price: '1.1', total: '2.2', qty_2: '9' } },
      { line: 5, values: { qty: '5', price: 'x', total: '', qty_2: '' } },
    ]);
  });

  it('rejects files that are not a workbook, missing sheets and too many rows', async () => {
    await expect(readSheet(Buffer.from('sku,name\nA,B'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const buffer = await writeWorkbook([
      { name: 'S', columns: [{ header: 'A', key: 'a' }], rows: [{ a: 1 }, { a: 2 }, { a: 3 }] },
    ]);
    await expect(readSheet(buffer, { sheet: 'Nope' })).rejects.toThrow('no sheet "Nope"');
    await expect(readSheet(buffer, { maxRows: 2 })).rejects.toThrow('At most 2 rows');
    await expect(readSheet(buffer, { maxRows: 3 })).resolves.toMatchObject({ headers: ['a'] });
  });
});

describe('sendXlsx', () => {
  it('sets download headers with a safe file name', () => {
    const headers: Record<string, string> = {};
    let body: Buffer | undefined;
    const res = {
      setHeader: (k: string, v: string) => (headers[k] = v),
      end: (b: Buffer) => (body = b),
    };
    const buf = Buffer.from('x');
    sendXlsx(res as never, 'produits "été"', buf);
    expect(headers['Content-Type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(headers['Content-Disposition']).toBe(
      'attachment; filename="produits __t__.xlsx"; filename*=UTF-8\'\'produits%20%22%C3%A9t%C3%A9%22.xlsx',
    );
    expect(body).toBe(buf);
  });
});
