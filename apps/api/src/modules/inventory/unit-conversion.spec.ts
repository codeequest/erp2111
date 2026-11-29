import { conversionRuleError, convert } from './unit-conversion';

const BOX = 'box';
const PCS = 'pcs';
const CTN = 'ctn';
const KG = 'kg';
const rules = [
  { id: 'c1', fromUnitId: BOX, toUnitId: PCS, factor: '12' },
  { id: 'c2', fromUnitId: CTN, toUnitId: BOX, factor: '4' },
  { id: 'c3', fromUnitId: KG, toUnitId: PCS, factor: '3' },
];

describe('convert', () => {
  it('uses the direct conversion (1 BOX = 12 PCS)', () => {
    const r = convert('2.5', BOX, PCS, rules)!;
    expect(r.via).toBe('direct');
    expect(r.result.toString()).toBe('30');
  });

  it('uses the inverse conversion (24 PCS = 2 BOX)', () => {
    const r = convert('24', PCS, BOX, rules)!;
    expect(r.via).toBe('inverse');
    expect(r.result.toString()).toBe('2');
  });

  it('rounds inverse results to 6 decimals without float errors', () => {
    expect(convert('1', PCS, KG, rules)!.result.toString()).toBe('0.333333');
    expect(convert('0.1', BOX, PCS, [{ fromUnitId: BOX, toUnitId: PCS, factor: '3' }])!.result.toString()).toBe('0.3');
  });

  it('returns the quantity unchanged for the same unit', () => {
    expect(convert('7', PCS, PCS, [])).toMatchObject({ via: 'identity' });
    expect(convert('7', PCS, PCS, [])!.result.toString()).toBe('7');
  });

  it('returns null when no direct or inverse conversion exists (no chaining)', () => {
    expect(convert('1', CTN, PCS, rules)).toBeNull();
  });
});

describe('conversionRuleError', () => {
  it('requires a factor greater than 0', () => {
    expect(conversionRuleError({ fromUnitId: BOX, toUnitId: KG, factor: '0' }, rules)).toBe('factor');
    expect(conversionRuleError({ fromUnitId: BOX, toUnitId: KG, factor: '-1' }, rules)).toBe('factor');
    expect(conversionRuleError({ fromUnitId: BOX, toUnitId: KG, factor: 'abc' }, rules)).toBe('factor');
  });

  it('refuses a unit converted to itself', () => {
    expect(conversionRuleError({ fromUnitId: BOX, toUnitId: BOX, factor: '1' }, rules)).toBe('same-unit');
  });

  it('refuses a duplicate and an inverse duplicate', () => {
    expect(conversionRuleError({ fromUnitId: BOX, toUnitId: PCS, factor: '10' }, rules)).toBe('duplicate');
    expect(conversionRuleError({ fromUnitId: PCS, toUnitId: BOX, factor: '0.5' }, rules)).toBe(
      'inverse-duplicate',
    );
  });

  it('accepts a new pair, and editing a conversion does not clash with itself', () => {
    expect(conversionRuleError({ fromUnitId: CTN, toUnitId: PCS, factor: '48' }, rules)).toBeNull();
    expect(
      conversionRuleError({ fromUnitId: BOX, toUnitId: PCS, factor: '10' }, rules, 'c1'),
    ).toBeNull();
    // Turning c1 around is fine too (it is the only conversion of that pair).
    expect(
      conversionRuleError({ fromUnitId: PCS, toUnitId: BOX, factor: '0.5' }, rules, 'c1'),
    ).toBeNull();
  });
});
