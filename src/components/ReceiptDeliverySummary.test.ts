import {describe,it,expect} from 'vitest';
import {validateReceiptSummary} from './ReceiptDeliverySummary';
const counts={queued:1,claimed_review:0,accepted:1,sent:0,delivered:0,read:0,failed:0,rejected:0,suppressed:0,review:0};
describe('WACRM-adapted read-only receipt summary contract',()=>{
 it('accepts only real bounded coherent evidence and distinguishes holds',()=>{
  const data={source:'POS_RECEIPT_LEDGER',dispatchEnabled:false,total:2,counts,orphaned:0,reviewRequired:false};
  expect(validateReceiptSummary(data)).toBe(true);
  expect(validateReceiptSummary({...data,total:0})).toBe(false);
  expect(validateReceiptSummary({...data,counts:{...counts,read:-1}})).toBe(false);
  expect(validateReceiptSummary({...data,source:'MOCK'})).toBe(false);
  expect(validateReceiptSummary({...data,orphaned:1})).toBe(false);
  expect(validateReceiptSummary({...data,orphaned:1,reviewRequired:true})).toBe(true);
  expect(validateReceiptSummary({...data,counts:{...counts,accepted:0,claimed_review:1}})).toBe(false);
  expect(validateReceiptSummary({...data,counts:{...counts,accepted:0,claimed_review:1},reviewRequired:true})).toBe(true);
 });
});
