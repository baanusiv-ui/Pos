import React,{useRef,useState} from 'react';
import {useLiveBackend} from '../lib/liveBackendContext';
import {callCandidateOwnerAdmin} from '../lib/posApiClient';
import {formatINR} from '../utils/formatters';

type Lot={lotId:string;ingredientId:string;name:string;unit:string;quantity:number;lossPaise:number;expiryDate?:string;expiresAt?:string|null};
type Review=Lot&{status:'review';token:string};
type Listing={status:'ready';enabled:boolean;lots:Lot[]};

export function ExpiredWastePanel(){
 const live=useLiveBackend();
 const [listing,setListing]=useState<Listing|null>(null),[review,setReview]=useState<Review|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [uncertain,setUncertain]=useState(false);
 const inflight=useRef(false);
 if(!live||live.role!=='OWNER'||live.previewReadOnly||!live.ownerTools||live.authenticationMethod!=='google_session')return null;
 async function request<T>(op:string,input?:unknown):Promise<T>{
  const token=await live?.token();if(!token)throw Error('Owner sign-in required');
  const response=await callCandidateOwnerAdmin<T>(token,op,input);
  if(response.status!==200||!response.body.ok)throw Error('Owner waste request unavailable');
  return response.body.result as T;
 }
 async function reload(){
  if(inflight.current)return;
  inflight.current=true;setBusy(true);setReview(null);setMessage('');
  try {
   const data=await request<Listing>('expiredWasteLots');
   if(data?.status!=='ready'||!Array.isArray(data.lots))throw Error('Waste data unavailable');
   setListing(data);
   if(!uncertain)setMessage(data.enabled?'':'Waste posting is not enabled on this server yet.');
  }catch{setListing(null);setMessage('Expired lot records could not be loaded. Stock has not changed.');}
  finally{setBusy(false);inflight.current=false;}
 }
 async function preview(lot:Lot){
  if(inflight.current||uncertain||!listing?.enabled)return;
  inflight.current=true;setBusy(true);setMessage('');
  try{
   const data=await request<Review>('reviewExpiredWaste',{lotId:lot.lotId});
   if(data?.status!=='review'||data.lotId!==lot.lotId||data.quantity!==lot.quantity||data.lossPaise!==lot.lossPaise||!data.token)throw Error('Lot changed');
   setReview(data);
  }catch{setReview(null);setMessage('Lot changed or review unavailable. Refresh before continuing.');}
  finally{setBusy(false);inflight.current=false;}
 }
 async function save(){
  if(!review||inflight.current||uncertain||!listing?.enabled)return;
  inflight.current=true;setBusy(true);setMessage('');
  try{
   const result=await request<{status:string;lotId:string;quantity:number;lossPaise:number}>('saveExpiredWaste',{lotId:review.lotId,token:review.token});
   if(result?.status!=='saved'||result.lotId!==review.lotId||result.quantity!==review.quantity||result.lossPaise!==review.lossPaise)throw Error('Waste save unverified');
   const next=await request<Listing>('expiredWasteLots');
   if(next.status!=='ready'||!Array.isArray(next.lots)||next.lots.some(l=>l.lotId===review.lotId))throw Error('Waste save unverified');
   setListing(next);setMessage(`Recorded ${review.quantity} ${review.unit} ${review.name} as wastage (${formatINR(review.lossPaise)}). Other stock is unchanged.`);setReview(null);void live?.refresh();
  }catch{
   setUncertain(true);setReview(null);setMessage('Waste save not verified. Do not repeat it. Check stock movements and ledger before another attempt.');
  }finally{setBusy(false);inflight.current=false;}
 }
 return <section className="rounded-xl border border-[#E6DDD0] bg-white dark:bg-[#1D1716] p-3 space-y-2">
  <div className="flex flex-wrap items-center gap-2 justify-between"><h3 className="font-semibold text-sm">Expired stock disposal</h3><button className="px-3 py-2 rounded border" disabled={busy} onClick={()=>void reload()}>{busy?'Working…':'Load expired lots'}</button></div>
  {message&&<p role="status" className="text-xs">{message}</p>}
  {listing&&listing.lots.length===0&&<p className="text-xs">No recorded expired raw-material lots awaiting disposal.</p>}
  {listing?.lots.map(l=><div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2" key={l.lotId}>
   <div className="text-xs"><strong>{l.name}</strong> · {l.quantity} {l.unit} · {formatINR(l.lossPaise)}<br/>Expiry: {l.expiresAt?new Date(l.expiresAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):l.expiryDate??'Recorded expired'}</div>
   <button className="px-3 py-2 rounded border" disabled={busy||!listing.enabled||uncertain} onClick={()=>void preview(l)}>Review disposal</button>
  </div>)}
  {review&&<div role="alert" className="p-3 rounded bg-amber-50 text-amber-900 text-xs space-y-2">
   <p>Record the physical disposal of the entire expired lot: {review.quantity} {review.unit} {review.name}. Inventory loss: {formatINR(review.lossPaise)}. No cash payment or purchase change.</p>
   <button className="px-3 py-2 rounded bg-[#6B1D2F] text-white" disabled={busy} onClick={()=>void save()}>Confirm waste</button>
   <button className="px-3 py-2 ml-2 rounded border" disabled={busy} onClick={()=>setReview(null)}>Cancel</button>
  </div>}
 </section>;
}
