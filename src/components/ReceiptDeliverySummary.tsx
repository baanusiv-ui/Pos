// Delivery labels follow the MIT WACRM-derived server status contract.
// Copyright (c) 2026 Arnas Donauskas; see third_party/wacrm/LICENSE.
import React,{useState,useRef} from 'react';
import {useLiveBackend} from '../lib/liveBackendContext';
import {callCandidateOwnerAdmin} from '../lib/posApiClient';
const labels={queued:'Queued',claimed_review:'Claimed — review needed',accepted:'Provider accepted (not delivered)',sent:'Sent',delivered:'Delivered',read:'Read',failed:'Delivery failed',rejected:'Provider rejected',suppressed:'Suppressed',review:'Unknown — review needed'} as const;
type Summary={source:'POS_RECEIPT_LEDGER';dispatchEnabled:boolean;total:number;counts:Record<keyof typeof labels,number>;orphaned:number;reviewRequired:boolean};
export function validateReceiptSummary(value:unknown):value is Summary{
 if(!value||typeof value!=='object')return false;
 const v=value as Summary;
 const count=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
 return v.source==='POS_RECEIPT_LEDGER'&&typeof v.dispatchEnabled==='boolean'&&count(v.total)&&count(v.orphaned)&&typeof v.reviewRequired==='boolean'&&
  !!v.counts&&Object.keys(labels).every(k=>count(v.counts[k as keyof typeof labels]))&&
  Object.keys(labels).reduce((sum,k)=>sum+v.counts[k as keyof typeof labels],0)===v.total;
}
export function ReceiptDeliverySummary(){
 const live=useLiveBackend();
 const [data,setData]=useState<Summary|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const inFlight=useRef(false);
 if(!live||live.role!=='OWNER'||live.previewReadOnly||!live.ownerTools||live.authenticationMethod!=='google_session')return null;
 async function refresh(){
  if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
  try{
   const token=await live?.token();if(!token)throw Error('Owner sign-in required');
   const res=await callCandidateOwnerAdmin<Summary>(token,'receiptDeliverySummary');
   if(res.status!==200||!res.body.ok||!validateReceiptSummary(res.body.result))throw Error('Receipt ledger unavailable');
   setData(res.body.result);
  }catch{setData(null);setError('Receipt delivery history not verified. No message was sent.');}
  finally{setBusy(false);inFlight.current=false;}
 }
 return <section className="rounded-xl border border-[#E6DDD0] bg-white dark:bg-[#1D1716] p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">POS receipt delivery history</h3><button disabled={busy} className="border rounded px-3 py-2 text-xs" onClick={()=>void refresh()}>{busy?'Checking…':'Check receipt history'}</button></div>
  <p className="text-xs">Read-only. POS records receipts; PBOS owns conversations, campaigns and customer communications.</p>
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
  {data&&<><p className="text-sm font-semibold">{data.dispatchEnabled?'Receipt release enabled':'Receipt dispatch on hold'} · {data.total} receipt intents</p>
   <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">{Object.entries(labels).map(([key,label])=><div key={key} className="flex justify-between border rounded p-2"><dt>{label}</dt><dd className="font-mono-tabular">{data.counts[key as keyof typeof labels]}</dd></div>)}</dl>
   {data.reviewRequired&&<p role="status" className="text-xs text-amber-800">Review unresolved/uncorrelated evidence ({data.orphaned} unmatched). Never resend an uncertain receipt automatically.</p>}</>}
 </section>;
}
