import React,{useState} from 'react';
import {callCandidateOwnerAdmin} from '../lib/posApiClient';
type Draft={key:string;recipeLabel:string;plannedQty:number;actualQty:number;unit:'g'|'ml'|'nos';preparedAt:string;expiresAt:string;receivedAt:string;status:'PENDING_OWNER_REVIEW'};
const validDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export function validatedWaBatchDrafts(data:unknown):Draft[]|null{
 if(!data||typeof data!=='object')return null;
 const x=data as {status?:unknown;postingEnabled?:unknown;drafts?:unknown};
 if(x.status!=='ready'||x.postingEnabled!==false||!Array.isArray(x.drafts)||x.drafts.length>50)return null;
 const seen=new Set<string>();
 for(const d of x.drafts){if(!d||typeof d.key!=='string'||!/^wa-batch-[a-f0-9]{32}$/.test(d.key)||seen.has(d.key)||typeof d.recipeLabel!=='string'||d.recipeLabel.length<2||d.recipeLabel.length>80||!['g','ml','nos'].includes(d.unit)||!Number.isFinite(d.plannedQty)||!Number.isFinite(d.actualQty)||d.actualQty<=0||d.actualQty>d.plannedQty||!validDate(d.preparedAt)||!validDate(d.expiresAt)||Date.parse(d.expiresAt)<=Date.parse(d.preparedAt)||!validDate(d.receivedAt)||d.status!=='PENDING_OWNER_REVIEW')return null;seen.add(d.key);}
 return x.drafts as Draft[];
}
export function WaBatchDraftInbox({token,request=callCandidateOwnerAdmin}:{token:()=>Promise<string|null>;request?:typeof callCandidateOwnerAdmin}){
 const [drafts,setDrafts]=useState<Draft[]|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 async function refresh(){if(busy)return;setBusy(true);setMessage('');setDrafts(null);try{const t=await token();if(!t)throw Error('Sign in again.');const {status,body}=await request(t,'waBatchDrafts');if(status<200||status>=300||!body.ok)throw Error('Batch inbox is unavailable.');const rows=validatedWaBatchDrafts(body.result);if(rows===null){const state=(body.result as {status?:string}|undefined)?.status;setMessage(state==='disabled'||state==='not_configured'?'Batch inbox not released yet.':'Batch inbox unavailable.');return;}setDrafts(rows);setMessage(rows.length?rows.length+' pending owner review':'No pending WhatsApp batch drafts.');}catch{setMessage('Batch inbox unavailable. Refresh after confirming owner access.');}finally{setBusy(false);}}
 const ist=(s:string)=>new Date(s).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
 return <section className="rounded-xl border p-4 space-y-3" aria-label="WhatsApp batch drafts"><h2 className="font-semibold">WhatsApp batch production</h2><p>Staff batch messages are drafts. No stock, sales or finance is posted from WhatsApp.</p><button type="button" className="border rounded px-3 py-2" disabled={busy} onClick={()=>void refresh()}>Refresh WhatsApp batches</button><p role="status">{message}</p>{drafts?.map(d=><article className="border rounded p-3" key={d.key}><strong>{d.recipeLabel}</strong><p>Planned {d.plannedQty} {d.unit}; actual {d.actualQty} {d.unit}</p><p>Prepared {ist(d.preparedAt)} · Expiry {ist(d.expiresAt)} IST</p><p className="text-xs">Reference {d.key}</p><p>Pending owner review. Recipe validation and production posting are not released.</p></article>)}</section>;
}
