import {describe,expect,it,vi} from 'vitest';
import {cashPendingKey,makeCashOrder,verifiedCashReceipt,withCashLock} from './liveCashCheckout';
import type {Product} from '../types/domain';
const p={id:'hot_ginger',name:'Ginger Tea',available:true,pricePaise:1700,taxRatePercent:0,taxInclusive:true,inventoryTracking:'FIFO',recipeId:'bom_hot_ginger_v1'} as Product;
const scope={uid:'owner',branchId:'branch_valayapatty',shiftId:'shift'};
const state={sessionUser:scope,activeShift:{id:'shift'},revision:'revision',products:[p]};
const line={product:p,qty:2,unitPricePaise:1700};
describe('authoritative live cash checkout',()=>{
 it('builds the exact backend contract with stable transaction ID, line qty and current quote',()=>{
  const order=makeCashOrder(state,scope,[line],'DINE_IN','tx1');
  expect(order).toMatchObject({txId:'tx1',shiftId:'shift',discountPercent:0,lines:[{productId:p.id,qty:2,modifierIds:[]}],payments:[{method:'CASH',amountPaise:3400}]});
  expect(order.expectedQuoteFingerprint).toContain('revision');
  expect(order.receiptContact).toBeUndefined();
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',taxPaise:0,totalPaise:3400,billNumber:'PNG'}})).toBe(true);
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',taxPaise:0,totalPaise:1700,billNumber:'PNG'}})).toBe(false);
 });
 it('fails closed for changed price or scope, unavailable product and invalid quantity',()=>{
  expect(()=>makeCashOrder(state,scope,[{...line,unitPricePaise:2000}],'DINE_IN','tx1')).toThrow('changed');
  expect(()=>makeCashOrder({...state,activeShift:{id:'another'}},scope,[line],'DINE_IN','tx1')).toThrow('changed');
  expect(()=>makeCashOrder({...state,products:[{...p,available:false}]},scope,[line],'DINE_IN','tx1')).toThrow('changed');
  expect(()=>makeCashOrder(state,scope,[{...line,qty:0}],'DINE_IN','tx1')).toThrow();
 });
 it('shares the existing register pending order key',()=>expect(cashPendingKey('owner','branch_valayapatty')).toBe('express_pending_cash:owner:branch_valayapatty'));
});

describe('cross-tab cash submission lock',()=>{
 it('does not post if another tab owns the pending-order lock',async()=>{
  const action=vi.fn();
  vi.stubGlobal('navigator',{locks:{request:vi.fn(async(_key,_options,callback)=>callback(null))}});
  try{await expect(withCashLock('scope',action)).rejects.toThrow('Another POS tab');expect(action).not.toHaveBeenCalled();}
  finally{vi.unstubAllGlobals();}
 });
 it('runs one action while holding the scoped lock',async()=>{
  const action=vi.fn().mockResolvedValue('ok');
  vi.stubGlobal('navigator',{locks:{request:vi.fn(async(_key,_options,callback)=>callback({name:'scope'}))}});
  try{expect(await withCashLock('scope',action)).toBe('ok');expect(action).toHaveBeenCalledTimes(1);}
  finally{vi.unstubAllGlobals();}
 });
});
