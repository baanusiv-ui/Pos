import { expect, it } from 'vitest';
import { entryMatch, parseQuantity } from './billingEntry';

const tea = { sku: 'TEA', barcode: '123' };
const iced = { sku: 'ICEDTEA', barcode: '1234' };
it('prefers a unique exact code within visible results', () => {
  expect(entryMatch([iced, tea], ' tea ')).toBe(tea);
  expect(entryMatch([iced, tea], '123')).toBe(tea);
  expect(entryMatch([iced], 'iced')).toBe(iced);
});
it('ignores empty and ambiguous searches', () => {
  expect(entryMatch([tea], ' ')).toBeUndefined();
  expect(entryMatch([iced, tea], '12')).toBeUndefined();
  expect(entryMatch([tea, tea], '123')).toBeUndefined();
  expect(entryMatch([], '123')).toBeUndefined();
});
it('accepts whole quantities and rejects invalid edits', () => {
  expect(parseQuantity('25')).toBe(25);
  for (const value of ['', '0', '-2', '1.5', '1e2', '10000']) {
    expect(parseQuantity(value)).toBeUndefined();
  }
});
