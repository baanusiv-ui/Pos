import { describe, expect, it } from 'vitest';
import { purchaseDraftDisplay } from './purchaseDraftDisplay';
const line = (quantity: string, rate: string, date='2026-12-30', invoice='A') =>
  [invoice,date,'Supplier','','ing_milk','Milk',quantity,'l',rate,'','CASH',''];
describe('purchase draft display only',()=>{
  it('calculates exact paise by supplier, date and invoice without joining separate dates',()=>{
    const result=purchaseDraftDisplay([line('1.5','65'),line('2','12.34'),line('1','1','2026-12-29')]);
    expect(result.totalPaise).toBe(12318);
    expect(result.groups.size).toBe(2);
    expect(result.incomplete).toBe(0);
  });
  it('reports incomplete/invalid amounts rather than pretending they are zero',()=>{
    const result=purchaseDraftDisplay([line('','65'),line('1','abc'),line('-1','65'),line('1','0'),line('1','65')]);
    expect(result.totalPaise).toBe(6500);
    expect(result.incomplete).toBe(4);
    expect(result.overflow).toBe(false);
  });
  it('rejects unsafe aggregate money totals',()=>{
    const result=purchaseDraftDisplay([line('1','50000000000000'),line('1','50000000000000')]);
    expect(result.overflow).toBe(true);
  });
});
