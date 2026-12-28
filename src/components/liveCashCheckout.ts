import type {Product} from '../types/domain';
import type {CheckoutInput} from '../engines/sharedCheckoutEngine';
import {checkoutQuoteFingerprint} from '../engines/checkoutQuote';

export type CashOrderState={activeShift?:{id:string};sessionUser?:{uid:string;branchId:string};products:Product[];revision:string};
export type CashCartLine={product:{id:string};qty:number;unitPricePaise:number};

/** The server's current billable catalogue, shift and policy are authoritative. */
export function makeCashOrder(state:CashOrderState,scope:{uid:string;branchId:string;shiftId:string},cart:CashCartLine[],orderType:CheckoutInput['orderType'],txId:string):CheckoutInput {
 if(state.activeShift?.id!==scope.shiftId||state.sessionUser?.uid!==scope.uid||state.sessionUser?.branchId!==scope.branchId||!state.revision)
  throw Error('Register or shift changed. Refresh before collecting cash.');
 if(!cart.length||cart.length>50||new Set(cart.map(l=>l.product.id)).size!==cart.length)throw Error('Invalid cart.');
 for(const line of cart){
  const product=state.products.find(p=>p.id===line.product.id);
  if(!product?.available||product.pricePaise!==line.unitPricePaise||product.taxRatePercent!==0||!Number.isSafeInteger(line.qty)||line.qty<=0)
   throw Error('Price or product availability changed. Refresh and review the cart before collecting.');
 }
 const total=cart.reduce((n,l)=>n+l.qty*l.unitPricePaise,0);
 if(!Number.isSafeInteger(total)||total<=0)throw Error('Invalid cash amount.');
 const order:CheckoutInput={txId,shiftId:scope.shiftId,orderType,discountPercent:0,lines:cart.map(l=>({productId:l.product.id,qty:l.qty,modifierIds:[]})),payments:[{method:'CASH',amountPaise:total}]};
 return {...order,expectedQuoteFingerprint:checkoutQuoteFingerprint(order,state.products,state.revision)};
}

export function cashPendingKey(uid:string,branchId:string){return 'express_pending_cash:'+uid+':'+branchId;}
export function verifiedCashReceipt(order:CheckoutInput,result:any){
 return result?.sale?.id===order.txId&&result.sale.shiftId===order.shiftId&&result.sale.taxPaise===0&&typeof result.sale.billNumber==='string'&&result.sale.billNumber.length>0&&result.sale.totalPaise===order.payments[0]?.amountPaise;
}

/** Across tabs only one cash submission/reconciliation may own the pending key. */
export async function withCashLock<T>(key:string,action:()=>Promise<T>):Promise<T>{
 if(!navigator.locks)throw Error('This browser cannot safely lock a cash bill. Use the approved POS browser.');
 return navigator.locks.request(key,{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Another POS tab is processing a cash bill.');
  return action();
 });
}
