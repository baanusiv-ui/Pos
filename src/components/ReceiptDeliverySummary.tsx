// Delivery labels follow the MIT WACRM-derived server status contract.
// Copyright (c) 2026 Arnas Donauskas; see third_party/wacrm/LICENSE.
import React,{useEffect,useState,useRef} from 'react';
import {useBusinessOS} from '../store/BusinessOSContext';
import {useLiveBackend} from '../lib/liveBackendContext';
import {callCandidateOwnerAdmin} from '../lib/posApiClient';
const labels={queued:'Queued',claimed_review:'Claimed — review needed',accepted:'Provider accepted (not delivered)',sent:'Sent',delivered:'Delivered',read:'Read',failed:'Delivery failed',rejected:'Provider rejected',suppressed:'Suppressed',review:'Unknown — review needed'} as const;
export type Summary={source:'POS_RECEIPT_LEDGER';dispatchEnabled:boolean;total:number;counts:Record<keyof typeof labels,number>;orphaned:number;reviewRequired:boolean};
export function validateReceiptSummary(value:unknown):value is Summary{
 if(!value||typeof value!=='object')return false;
 const v=value as Summary;
 const count=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
 return v.source==='POS_RECEIPT_LEDGER'&&typeof v.dispatchEnabled==='boolean'&&count(v.total)&&count(v.orphaned)&&typeof v.reviewRequired==='boolean'&&
  !!v.counts&&Object.keys(labels).every(k=>count(v.counts[k as keyof typeof labels]))&&
  Object.keys(labels).reduce((sum,k)=>sum+v.counts[k as keyof typeof labels],0)===v.total&&
  (!(v.orphaned>0||v.counts.claimed_review>0||v.counts.review>0)||v.reviewRequired);
}
/** The normal owner session and outlet scope must both remain current. */
export function ReceiptDeliverySummary({request=callCandidateOwnerAdmin<Summary>}:{request?:typeof callCandidateOwnerAdmin<Summary>}={}){
 const live=useLiveBackend();
 const {sessionUser}=useBusinessOS();
 if(!live||live.role!=='OWNER'||live.previewReadOnly||!live.ownerTools||live.authenticationMethod!=='google_session'||live.sessionExpired||!sessionUser||sessionUser.role!=='OWNER'||!sessionUser.uid||!sessionUser.branchId)return null;
 return <ScopedReceiptDeliverySummary key={JSON.stringify([sessionUser.uid,sessionUser.branchId])} token={live.token} release={live.capabilities?.metaReceiptsEnabled} request={request}/>;
}
function ScopedReceiptDeliverySummary({token,release,request}:{token:()=>Promise<string|null>;release?:boolean;request:typeof callCandidateOwnerAdmin<Summary>}){
 const [data,setData]=useState<Summary|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const inFlight=useRef<AbortController|null>(null);
 useEffect(()=>()=>{inFlight.current?.abort();inFlight.current=null;},[]);
 async function refresh(){
  if(inFlight.current)return;
  const controller=new AbortController();inFlight.current=controller;const {signal}=controller;
  setBusy(true);setError('');setData(null);
  try{
   const value=await token();if(signal.aborted)return;if(!value)throw Error('Owner sign-in required');
   const res=await request(value,'receiptDeliverySummary',undefined,signal);
   if(signal.aborted)return;
   if(res.status!==200||!res.body.ok||!validateReceiptSummary(res.body.result))throw Error('Receipt ledger unavailable');
   setData(res.body.result);
  }catch{if(!signal.aborted)setError('Receipt delivery history not verified. No message was sent.');}
  finally{if(!signal.aborted){setBusy(false);inFlight.current=null;}}
 }
 return <section className="rounded-xl border border-[#E6DDD0] bg-white dark:bg-[#1D1716] p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">POS receipt delivery history</h3><button disabled={busy} className="border rounded px-3 py-2 text-xs" onClick={()=>void refresh()}>{busy?'Checking…':'Check receipt history'}</button></div>
  <p className="text-xs">Read-only. POS records receipts; PBOS owns conversations, campaigns and customer communications. Cash collection does not request a phone number or send a message.</p>
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
  {data&&<><p className="text-sm font-semibold">{data.dispatchEnabled&&release===true?'Receipt release enabled':data.dispatchEnabled===false&&release!==true?'Receipt dispatch on hold':'Receipt release not verified — keep on hold'} · {data.total} receipt intents</p>
   <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">{Object.entries(labels).map(([key,label])=><div key={key} className="flex justify-between border rounded p-2"><dt>{label}</dt><dd className="font-mono-tabular">{data.counts[key as keyof typeof labels]}</dd></div>)}</dl>
   {(data.dispatchEnabled!==release)&&<p role="status" className="text-xs text-amber-800">Release configuration differs or is unavailable. Refresh server readiness; do not send.</p>}
   {data.reviewRequired&&<p role="status" className="text-xs text-amber-800">Review unresolved/uncorrelated evidence ({data.orphaned} unmatched). Never resend an uncertain receipt automatically.</p>}</>}
 </section>;
}
