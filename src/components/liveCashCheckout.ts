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
function validBillNumber(value:unknown):value is string{
 return typeof value==='string'&&value.length<=300&&value.trim()===value&&value.length>0&&!/^(undefined|null|nan)$/i.test(value)&&!/[\x00-\x1f\x7f]/.test(value);
}

export function verifiedCashReceipt(order:CheckoutInput,result:any,branchId?:string){
 const sale=result?.sale;
 return sale?.id===order.txId
  &&sale.shiftId===order.shiftId
  &&sale.taxPaise===0
  &&validBillNumber(sale.billNumber)
  &&sale.totalPaise===order.payments[0]?.amountPaise
  &&(branchId===undefined||sale.branchId===undefined||sale.branchId===branchId)
  &&(sale.paymentStatus===undefined||sale.paymentStatus==='PAID');
}

export function verifiedReconciledCash(order:CheckoutInput,result:any,branchId?:string):string|undefined{
 if(result?.status!=='ACKNOWLEDGED'||result.saleId!==order.txId||!validBillNumber(result.billNumber))return undefined;
 if(branchId!==undefined&&result.branchId!==undefined&&result.branchId!==branchId)return undefined;
 if(result.shiftId!==undefined&&result.shiftId!==order.shiftId)return undefined;
 if(result.totalPaise!==undefined&&result.totalPaise!==order.payments[0]?.amountPaise)return undefined;
 if(result.paymentStatus!==undefined&&result.paymentStatus!=='PAID')return undefined;
 return result.billNumber;
}

/** Across tabs only one cash submission/reconciliation may own the pending key. */
export async function withCashLock<T>(key:string,action:()=>Promise<T>):Promise<T>{
 if(!navigator.locks)throw Error('This browser cannot safely lock a cash bill. Use the approved POS browser.');
 return navigator.locks.request(key,{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Another POS tab is processing a cash bill.');
  return action();
 });
}

export function isTransientRegisterStatus(status:number){
 return status===0||status===429||status===502||status===503||status===504;
}

const registerErrorMessages:Record<string,string>={
 REGISTER_ACCESS:'Register access denied. Verify your Google role and outlet assignment.',
 REGISTER_MEMBERSHIP:'Outlet membership is inactive or does not match this branch.',
 REGISTER_SHIFT:'Active shift requires review or belongs to another account.',
 REGISTER_POLICY:'Register GST or opening policy requires owner review.',
 REGISTER_STOCK:'Inventory reconciliation check failed. Owner review required.',
 REGISTER_PERMISSION:'Database permission denied for register state.',
 REGISTER_LOAD:'Register data could not be loaded.',
 COMMERCIAL_HOLD:'Web commercial billing is currently on hold by the server.',
 DESKTOP_AUTHORITY:'Desktop register is authoritative. Use the desktop register.',
 OPENING_SCHEDULED:'Commercial opening time has not been reached yet.',
};

export function formatRegisterError(status:number,code?:string):string{
 const tag=code?`HTTP ${status} · ${code}`:`HTTP ${status}`;
 if(status===401)return `Session expired (${tag}). Sign out and continue with Google again. No payment was posted.`;
 if(code&&registerErrorMessages[code])return `${registerErrorMessages[code]} (${tag}) No payment was posted.`;
 if(status===403)return `Register access denied (${tag}). Verify your Google session and outlet assignment. No payment was posted.`;
 if(isTransientRegisterStatus(status))return `Register service is waking up or temporarily unavailable (${tag}). Retry shortly. No payment was posted.`;
 return `Register not ready (${tag}). No payment was posted.`;
}

export type RegisterStateCheck=
 | {ready:true;result:any}
 | {ready:false;status:number;code?:string;message:string};

/** Bounded wake-up & state readiness probe; never bypasses auth or non-transient rejections. */
export async function checkRegisterReadiness(
 fetchState:()=>Promise<Response>,
 options:{maxAttempts?:number;wake?:()=>Promise<unknown>;delay?:(ms:number)=>Promise<void>}={},
):Promise<RegisterStateCheck>{
 const maxAttempts=Math.max(1,options.maxAttempts??3);
 const delay=options.delay??(ms=>new Promise(resolve=>setTimeout(resolve,ms)));
 if(options.wake){
  try{await options.wake();}catch{/* Proceed to direct state probe and report exact failure. */}
 }
 let lastStatus=0;
 let lastCode:string|undefined;
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  try{
   const res=await fetchState();
   const body=await res.json().catch(()=>null);
   if(res.ok&&body?.ok===true)return {ready:true,result:body.result};
   lastStatus=res.status;
   lastCode=typeof body?.code==='string'?body.code:undefined;
   if(!isTransientRegisterStatus(res.status)||attempt===maxAttempts){
    return {ready:false,status:lastStatus,code:lastCode,message:formatRegisterError(lastStatus,lastCode)};
   }
  }catch{
   lastStatus=0;
   lastCode=undefined;
   if(attempt===maxAttempts){
    return {ready:false,status:0,message:formatRegisterError(0,'NETWORK_ERROR')};
   }
  }
  await delay(1000*attempt);
 }
 return {ready:false,status:lastStatus,code:lastCode,message:formatRegisterError(lastStatus,lastCode)};
}
