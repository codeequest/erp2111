import { diffSnapshots } from './settings.service';

describe('diffSnapshots', () => {
  it('keeps only changed keys', () => {
    expect(diffSnapshots({ a: 1, b: 'x', c: null }, { a: 1, b: 'y', c: true })).toEqual({
      before: { b: 'x', c: null },
      after: { b: 'y', c: true },
    });
  });

  it('returns null when nothing changed', () => {
    expect(diffSnapshots({ a: 1 }, { a: 1 })).toBeNull();
  });
});
