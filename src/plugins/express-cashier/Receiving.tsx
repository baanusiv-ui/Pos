import {StockBalances} from './StockBalances';
import {InventoryImport} from './InventoryImport';
import {Purchasing} from './Purchasing';
import React,{useEffect,useState} from 'react';
import type {PurchaseOrder} from '../../types/domain';
import {formatINR} from '../../utils/formatters';
import {Dialog} from './dialogs';
import {useBusinessOS} from './candidateContext';

export type Stock={commercialFinance?:import('../../services/unifiedCashFlow').CommercialFinance;purchaseFinance?:import('../../services/purchaseFinanceModel').PurchaseFinanceRow[];receipts?:{id:string;date:string;invoice:string;supplier:string;total:number;lines:number}[];revision:number;pending:PurchaseOrder[];suppliers:{id:string;name:string}[];orders:PurchaseOrder[];stock:{id:string;name:string;unit:string;quantity:number}[]};

export function PurchaseHistoryItem({r,reload}:{r:{id:string;date:string;invoice:string;supplier:string;total:number;lines:number};reload:()=>unknown}){
 const os=useBusinessOS();
 const [amending,setAmending]=useState(false);
 const [correctedTotal,setCorrectedTotal]=useState('');
 const [reason,setReason]=useState('');
 const [preview,setPreview]=useState<import('../../lib/posApiClient').PurchaseAmendmentPreviewResult|null>(null);
 const [busy,setBusy]=useState(false);
 const [msg,setMsg]=useState('');
 const [isError,setIsError]=useState(false);
 const canAmend=
  os.sessionUser.role==='OWNER'&&
  !os.previewReadOnly&&
  os.ownerTools===true&&
  os.capabilities?.purchaseAmendmentEnabled===true&&
  Boolean(os.purchaseAmendmentPreview&&os.purchaseAmendmentSave);

 function reset(){
  setAmending(false);
  setCorrectedTotal('');
  setReason('');
  setPreview(null);
  setMsg('');
  setIsError(false);
 }

 async function requestPreview(e:React.FormEvent){
  e.preventDefault();
  if(!canAmend||!os.purchaseAmendmentPreview||busy)return;
  const correctedPaise=Math.round(Number(correctedTotal)*100);
  const trimmedReason=reason.trim();
  if(!Number.isSafeInteger(correctedPaise)||correctedPaise<=0||correctedPaise>=r.total){
   setIsError(true);
   setMsg('Corrected total must be greater than ₹0.00 and strictly lower than the original invoice amount.');
   return;
  }
  if(trimmedReason.length<3||trimmedReason.length>500){
   setIsError(true);
   setMsg('Enter a correction reason between 3 and 500 characters.');
   return;
  }
  setBusy(true);setPreview(null);setMsg('');setIsError(false);
  try{
   const result=await os.purchaseAmendmentPreview({
    receiptId:r.id,
    expectedTotalPaise:r.total,
    correctedTotalPaise:correctedPaise,
    reason:trimmedReason,
   });
   setPreview(result);
   setIsError(false);
   setMsg(result.message);
  }catch(err){
   setIsError(true);
   setMsg(err instanceof Error?err.message:'Purchase amendment preview unavailable.');
  }finally{
   setBusy(false);
  }
 }

 async function confirmSave(){
  if(!canAmend||!os.purchaseAmendmentSave||!preview?.canPost||!preview.token||busy)return;
  const correctedPaise=Math.round(Number(correctedTotal)*100);
  const trimmedReason=reason.trim();
  if(!/^[a-f0-9]{64}$/.test(preview.token)){
   setIsError(true);
   setMsg('Missing valid server preview confirmation token.');
   return;
  }
  setBusy(true);setMsg('');setIsError(false);
  try{
   const saved=await os.purchaseAmendmentSave({
    receiptId:r.id,
    expectedTotalPaise:r.total,
    correctedTotalPaise:correctedPaise,
    reason:trimmedReason,
    token:preview.token,
   });
   if(saved.status!=='saved'||saved.receiptId!==r.id){
    throw Error('Amendment save was not confirmed by the server. Reload Purchase history before retrying.');
   }
   setPreview(null);
   setAmending(false);
   setCorrectedTotal('');
   setReason('');
   setIsError(false);
   setMsg('Purchase amendment saved by backend.');
   await reload();
  }catch(err){
   setIsError(true);
   setMsg(err instanceof Error?err.message:'Amendment save rejected. Reload Purchase history before retrying.');
  }finally{
   setBusy(false);
  }
 }

 const amendBlockedReason=os.sessionUser.role!=='OWNER'
  ?'Owner access required'
  :os.previewReadOnly
   ?'Read-only preview session'
   :!os.capabilities?.purchaseAmendmentEnabled
    ?'Purchase amendments disabled by server'
    :!os.ownerTools
     ?'Verified Google owner tools required'
     :'';

 return <div className="border rounded p-2 my-1 text-xs space-y-1">
  <div className="flex justify-between items-center gap-2">
   <span>{r.date} · {r.supplier} · {r.invoice} · {r.lines} lots · ₹{(r.total/100).toFixed(2)}</span>
   {os.sessionUser.role==='OWNER'&&(
    <button
     type="button"
     disabled={!canAmend||busy}
     title={amendBlockedReason||'Review and amend invoice total'}
     className="border rounded px-2 py-1 bg-[#6B1D2F] text-white disabled:opacity-50"
     onClick={()=>{
      if(amending)reset();
      else{setAmending(true);setMsg('');setIsError(false);setPreview(null);}
     }}>
     {amending?'Close':'Amend'}
    </button>
   )}
  </div>
  {!canAmend&&os.sessionUser.role==='OWNER'&&amendBlockedReason&&(
   <p className="text-neutral-600">{amendBlockedReason}</p>
  )}
  {amending&&canAmend&&(
   <form onSubmit={requestPreview} className="space-y-2 mt-2 p-2 border rounded">
    <p className="font-semibold">Purchase Price Amendment (Server Review)</p>
    <p>Original amount: ₹{(r.total/100).toFixed(2)} · Only lower verified invoice totals are supported.</p>
    <label className="block">Corrected total amount (₹)
     <input
      type="number"
      min="0.01"
      max={((r.total-1)/100).toFixed(2)}
      step="0.01"
      value={correctedTotal}
      disabled={busy}
      onChange={e=>{setCorrectedTotal(e.target.value);setPreview(null);}}
      required
      className="w-full border p-1 rounded"
     />
    </label>
    <label className="block">Correction reason
     <input
      type="text"
      minLength={3}
      maxLength={500}
      value={reason}
      disabled={busy}
      onChange={e=>{setReason(e.target.value);setPreview(null);}}
      placeholder="Detailed reason for price correction (3–500 characters)"
      required
      className="w-full border p-1 rounded"
     />
    </label>
    <div className="flex flex-wrap gap-2">
     <button type="submit" disabled={busy||!os.isOnline} className="bg-[#6B1D2F] text-white px-3 py-1 rounded disabled:opacity-50">
      {busy?'Reviewing…':'Preview correction'}
     </button>
     {preview?.canPost&&preview.token&&(
      <button type="button" disabled={busy||!os.isOnline} onClick={()=>void confirmSave()} className="bg-emerald-800 text-white px-3 py-1 rounded disabled:opacity-50">
       {busy?'Saving…':'Confirm & save correction'}
      </button>
     )}
     <button type="button" disabled={busy} className="px-3 py-1 border rounded" onClick={reset}>Cancel</button>
    </div>
    {preview&&(
     <div className="border rounded p-2 space-y-1">
      <p><strong>Status:</strong> {preview.status}{preview.payment?` · Payment: ${preview.payment}`:''}</p>
      {preview.originalQty!==undefined&&(
       <p>Qty: {preview.originalQty} {preview.unit??''} · Remaining: {preview.remainingQty??0} · Consumed: {preview.consumedQty??0}</p>
      )}
      {preview.totalAdjustmentPaise!==undefined&&(
       <p>
        Adjustment: {formatINR(preview.totalAdjustmentPaise)}
        {preview.inventoryReductionPaise!==undefined?` · Inventory: ${formatINR(preview.inventoryReductionPaise)}`:''}
        {preview.consumedCostReductionPaise!==undefined?` · COGS: ${formatINR(preview.consumedCostReductionPaise)}`:''}
       </p>
      )}
      {!preview.canPost&&<p>Save is locked by server review. No change has been made.</p>}
     </div>
    )}
   </form>
  )}
  {msg&&<p role={isError?'alert':'status'} className={isError?'text-red-700':'text-emerald-800'}>{msg}</p>}
 </div>;
}

export function Receiving({close,ordersOnly=false}:{close:()=>void;ordersOnly?:boolean}){
 const os=useBusinessOS();
 const [data,load]=useState<Stock>();
 const [error,warn]=useState('');
 const [busy,lock]=useState(false);
 const [view,setView]=useState(ordersOnly?'orders':os.inventoryImport?'inventory':'balances');
 const [poId,pick]=useState('');
 const [key]=useState(()=>crypto.randomUUID());
 const ta=os.language==='ta';
 const title=ordersOnly?(ta?'கொள்முதல் ஆணைகள்':'Purchase orders'):ta?'சரக்கு':'Stock';
 useEffect(()=>{void os.stock?.().then(load).catch(()=>warn('Verified inventory unavailable.'));},[]);
 const po=data?.orders.find(p=>p.id===poId);
 async function receive(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(!po||busy||!os.receive||os.previewReadOnly)return;
  lock(true);warn('');
  try{
   const f=new FormData(e.currentTarget);
   const field=(k:string)=>String(f.get(k)??'').trim();
   const lines=po.items.flatMap((item,i)=>{
    const qty=Number(field('qty'+i));
    if(!qty)return [];
    const expiryDate=field('expires'+i);
    return [{ingredientId:item.ingredientId,qty,batchCode:field('batch'+i),...(expiryDate?{expiryDate}:{}),
     netPaise:Math.round(qty*item.unitCostPaise),cgstPaise:0,sgstPaise:0,igstPaise:0}];
   });
   const receipt={invoiceNumber:field('number'),invoiceDate:field('date'),taxTreatment:'NON_RECOVERABLE',
    invoiceTotalPaise:Math.round(Number(field('total'))*100),lines};
   if(!lines.length||!await os.receive({key,poId,receipt}))throw Error();
   close();
  }catch{warn('Receipt not confirmed. Check the invoice, lot codes, expiry dates and quantities before retrying.');}
  finally{lock(false);}
 }
 return <Dialog label={title} wide>
 <header className="stock-heading"><h2>{title}</h2>
 <button disabled={busy} onClick={close}>{ta?'மூடு':'Close'}</button></header>
 {!ordersOnly&&<nav aria-label={title} className="stock-tabs">
 {[
   ...(os.inventoryImport ? [['inventory',ta?'பொருட்கள் மற்றும் கொள்முதல்':'Ingredients & purchases']] : []),
   ['balances',ta?'கையிருப்பு':'Stock on hand'],
   ['orders',ta?'கொள்முதல் ஆணைகள்':'Purchase orders'],
 ].map(([id,label])=><button key={id} type="button" disabled={busy} aria-pressed={view===id}
   onClick={()=>setView(id)}>{label}</button>)}
 </nav>}
 {error&&<p role="alert">{error}</p>}
 {!ordersOnly&&os.inventoryImport&&<div hidden={view!=='inventory'}>
   <InventoryImport previewOnly={os.previewReadOnly===true} run={os.inventoryImport} refresh={()=>os.stock?.().then(load)}/>
 </div>}
 {data&&view==='balances'&&<StockBalances stock={data.stock} ta={ta}/>}
 {data&&<div hidden={view!=='orders'}>
 {os.purchase&&!os.previewReadOnly&&<Purchasing key={data.revision} data={data} reload={load}/>}
 {os.previewReadOnly&&<p role="status">Read-only preview session. Purchase orders and receipts are disabled.</p>}
 <h3>{ta?'கொள்முதல் வரவு':'Receive an approved purchase order'}</h3>
 {data.receipts&&<details><summary>Purchase history ({data.receipts?.length??0})</summary>
 {data.receipts?.map(r=><PurchaseHistoryItem key={r.id} r={r} reload={()=>os.stock?.().then(load)}/>)}</details>}
 {!data.orders.length?<p>No outstanding approved orders.</p>:<select value={poId} disabled={busy} aria-label="Purchase order" onChange={e=>pick(e.target.value)}>
 <option value="">Select order</option>{data.orders.map(o=><option key={o.id} value={o.id}>{o.poNumber}</option>)}</select>}
 {po&&<form key={po.id} onSubmit={receive}>
 <p>Enter exact invoiced amounts and quantities received.</p>
 <label>Invoice number<input name="number" required maxLength={100}/></label>
 <label>Invoice date<input name="date" type="date" required/></label>
 {po.items.map((item,i)=>{
  const left=Number((item.qty-(item.receivedQty??0)).toFixed(6));
  if(left<=0)return null;
  return <fieldset key={item.ingredientId}><legend>{data.stock.find(s=>s.id===item.ingredientId)?.name} · {formatINR(item.unitCostPaise)} / {item.unit}</legend>
   <label>Quantity received (up to {left})<input name={'qty'+i} type="number" min="0" max={left} step="0.000001"/></label>
   <label>Batch code<input name={'batch'+i} maxLength={100}/></label>
   <label>Expiry date<input name={'expires'+i} type="date"/></label></fieldset>;
 })}
 <label>Invoice total (₹)<input name="total" type="number" required min="0.01" step="0.01"/></label>
 <button className="xc-primary" disabled={busy||!os.isOnline||os.previewReadOnly===true||!os.receive}>Record receipt</button>
 </form>}
 </div>}
 </Dialog>;
}
