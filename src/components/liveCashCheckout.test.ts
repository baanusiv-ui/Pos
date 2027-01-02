import {describe,expect,it,vi} from 'vitest';
import {cashPendingKey,checkRegisterReadiness,formatRegisterError,isTransientRegisterStatus,makeCashOrder,verifiedCashReceipt,verifiedReconciledCash,withCashLock} from './liveCashCheckout';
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
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',branchId:'branch_valayapatty',paymentStatus:'PAID',taxPaise:0,totalPaise:3400,billNumber:'PNG-20261231-tx1'}},scope.branchId)).toBe(true);
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',branchId:'branch_other',paymentStatus:'PAID',taxPaise:0,totalPaise:3400,billNumber:'PNG-20261231-tx1'}},scope.branchId)).toBe(false);
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',branchId:'branch_valayapatty',paymentStatus:'REFUNDED',taxPaise:0,totalPaise:3400,billNumber:'PNG-20261231-tx1'}},scope.branchId)).toBe(false);
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',taxPaise:0,totalPaise:1700,billNumber:'PNG'}})).toBe(false);
  expect(verifiedCashReceipt(order,{sale:{id:'tx1',shiftId:'shift',taxPaise:0,totalPaise:3400,billNumber:'undefined'}})).toBe(false);
 });
 it('verifies reconciled cash receipts strictly before clearing pending state',()=>{
  const cashState={...state,products:[{...p,pricePaise:15000}]};
  const order150=makeCashOrder(cashState,scope,[{product:cashState.products[0],qty:1,unitPricePaise:15000}],'DINE_IN','tx150');
  expect(order150.payments[0].amountPaise).toBe(15000);
  // Minimal backend ack
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'PNG-20261231-tx150'},scope.branchId)).toBe('PNG-20261231-tx150');
  // Full backend ack
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'PNG-20261231-tx150',branchId:scope.branchId,shiftId:scope.shiftId,totalPaise:15000,paymentStatus:'PAID'},scope.branchId)).toBe('PNG-20261231-tx150');
  // Reject unacknowledged, mismatched ID, outlet, shift, amount, status or malformed bill number
  expect(verifiedReconciledCash(order150,{status:'UNACKNOWLEDGED'},scope.branchId)).toBeUndefined();
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'other',billNumber:'PNG-1'},scope.branchId)).toBeUndefined();
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'PNG-1',branchId:'other'},scope.branchId)).toBeUndefined();
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'PNG-1',shiftId:'other'},scope.branchId)).toBeUndefined();
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'PNG-1',totalPaise:100},scope.branchId)).toBeUndefined();
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'PNG-1',paymentStatus:'REFUNDED'},scope.branchId)).toBeUndefined();
  expect(verifiedReconciledCash(order150,{status:'ACKNOWLEDGED',saleId:'tx150',billNumber:'undefined'},scope.branchId)).toBeUndefined();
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

describe('register readiness and actionable errors',()=>{
 it('formats actionable errors with exact HTTP status and backend code',()=>{
  expect(formatRegisterError(401)).toContain('HTTP 401');
  expect(formatRegisterError(403,'REGISTER_ACCESS')).toContain('REGISTER_ACCESS');
  expect(formatRegisterError(409,'REGISTER_POLICY')).toContain('GST');
  expect(formatRegisterError(409,'REGISTER_STOCK')).toContain('Inventory');
  expect(formatRegisterError(409,'REGISTER_SHIFT')).toContain('Active shift');
  expect(formatRegisterError(503)).toContain('waking up');
  expect(isTransientRegisterStatus(502)).toBe(true);
  expect(isTransientRegisterStatus(503)).toBe(true);
  expect(isTransientRegisterStatus(409)).toBe(false);
  expect(isTransientRegisterStatus(403)).toBe(false);
 });
 it('retries transient 503 wake-up errors and fails closed on 409 without retrying',async()=>{
  const wake=vi.fn().mockResolvedValue(undefined);
  const delay=vi.fn().mockResolvedValue(undefined);
  const fetchState=vi.fn()
   .mockResolvedValueOnce(Response.json({ok:false},{status:503}))
   .mockResolvedValueOnce(Response.json({ok:true,result:{revision:'rev-1'}}));
  const ok=await checkRegisterReadiness(fetchState,{wake,delay,maxAttempts:3});
  expect(ok.ready).toBe(true);
  expect(wake).toHaveBeenCalledTimes(1);
  expect(fetchState).toHaveBeenCalledTimes(2);
  expect(delay).toHaveBeenCalledTimes(1);

  const policyFail=vi.fn().mockResolvedValue(Response.json({ok:false,code:'REGISTER_POLICY'},{status:409}));
  const denied=await checkRegisterReadiness(policyFail,{delay,maxAttempts:3});
  expect(denied.ready).toBe(false);
  if(!denied.ready){
   expect(denied.status).toBe(409);
   expect(denied.code).toBe('REGISTER_POLICY');
   expect(denied.message).toContain('HTTP 409 · REGISTER_POLICY');
  }
  expect(policyFail).toHaveBeenCalledTimes(1);
 });
});
