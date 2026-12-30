import React,{useEffect,useRef,useState} from 'react';
import {callCandidateCashier} from '../lib/posApiClient';
import {useLiveBackend} from '../lib/liveBackendContext';
import {useBusinessOS} from '../store/BusinessOSContext';
import {formatINR} from '../utils/formatters';
import {cashPendingKey} from './liveCashCheckout';
import {openingKey,makeOpeningRequest,readOpeningRequest,validateOpeningState,type OpeningState,type ShiftOpeningRequest} from './shiftOpeningModel';

const definitiveRejections=new Set(['FIRST_SHIFT_ZERO','INVALID_OPENING','REGISTER_ACCESS','COMMERCIAL_HOLD','DESKTOP_AUTHORITY','OPENING_SCHEDULED','REGISTER_POLICY','REGISTER_STOCK']);
const messages:Record<string,string>={
  FIRST_SHIFT_ZERO:'The first shift must open at zero.',
  INVALID_OPENING:'Check both counted amounts.',
  REGISTER_ACCESS:'This session cannot open a shift. Sign in again.',
  COMMERCIAL_HOLD:'Commercial cash opening is held by the server.',
  DESKTOP_AUTHORITY:'The desktop register is authoritative. Open the shift there.',
  OPENING_SCHEDULED:'Commercial opening is not yet available.',
  REGISTER_POLICY:'The register policy has not been verified.',
  REGISTER_STOCK:'Stock reconciliation is required before opening.',
  SHIFT_STALE:'The original opening request is stale. Review shift history before proceeding.',
  REGISTER_SHIFT:'Shift history requires review.',
  SHIFT_EXISTS:'A shift may already be open. Recheck the register.',
};
type Request=typeof callCandidateCashier;
export function LiveShiftOpening({request=callCandidateCashier}:{request?:Request}){
  const live=useLiveBackend();
  const {sessionUser,language}=useBusinessOS();
  const ta=language==='ta';
  const [cash,setCash]=useState(''),[petty,setPetty]=useState(''),[counted,setCounted]=useState(false);
  const [ready,setReady]=useState<OpeningState|null>(null);
  const [pending,setPending]=useState<ShiftOpeningRequest|null>(null);
  const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const inflight=useRef(false);
  const allowed=!!live&&!!sessionUser&&['OWNER','BRANCH_MANAGER','CASHIER'].includes(live.role)&&live.canMutate&&!live.previewReadOnly;
  const scope=sessionUser?{uid:sessionUser.uid,branchId:sessionUser.branchId}:null;
  const key=scope?openingKey(scope.uid,scope.branchId):'';
  // A confirmed authoritative workspace may arrive after a lost opening response,
  // even when the opening form is no longer visible. Clear only its matching ID.
  useEffect(()=>{
    if(!key||live?.workspace.status!=='ready'||!live.workspace.data?.active?.id)return;
    try{
      const raw=localStorage.getItem(key);
      if(raw&&readOpeningRequest(raw).requestId===live.workspace.data.active.id)localStorage.removeItem(key);
    }catch{/* Invalid/unavailable storage must not be silently overwritten. */}
  },[key,live?.workspace.status,live?.workspace.data?.active?.id]);
  if(!live||!scope||!allowed||live.workspace.status!=='ready'||!live.workspace.data||live.workspace.data.active?.id)return null;
  const backend=live;
  const identity=scope;
  async function state(token:string){
    const res=await request(token,{op:'state'});
    const body=await res.json().catch(()=>null);
    if(!res.ok||body?.ok!==true)throw Error(messages[body?.code]??'Unable to verify the register. Refresh or sign in again.');
    return validateOpeningState(body.result,identity);
  }
  async function serialized(work:(token:string)=>Promise<void>){
    if(inflight.current)return;
    inflight.current=true;setBusy(true);setNotice('');
    try{
      if(!navigator.locks)throw Error('Use a supported POS browser to open a shift safely.');
      await navigator.locks.request(key,{ifAvailable:true},async lock=>{
        if(!lock)throw Error('Another POS tab is processing a shift. Check it first.');
        if(localStorage.getItem(cashPendingKey(identity.uid,identity.branchId)))throw Error('An original cash bill is pending. Reconcile that bill before opening a new shift.');
        const token=await backend.token();
        if(!token)throw Error('Session expired. Sign in again.');
        await work(token);
      });
    }catch(e){setNotice(e instanceof Error?e.message:'Opening result unverified. Check register before retrying.');}
    finally{inflight.current=false;setBusy(false);}
  }
  function saved(){
    const raw=localStorage.getItem(key);
    return raw===null?null:readOpeningRequest(raw);
  }
  async function reconcile(token:string,original:ShiftOpeningRequest|null){
    const fresh=await state(token);
    if(fresh.activeShift){
      if(original&&fresh.activeShift.id===original.requestId){
        localStorage.removeItem(key);setPending(null);setNotice('Original shift confirmed.');
      }else if(original){setPending(original);setNotice('A different shift is active. Do not retry the original opening. Review shift history.');}
      else setNotice('A shift is already open. Refreshing register.');
      setReady(null);await backend.refresh();return false;
    }
    setReady(fresh);setPending(original);
    if(original)setNotice('No active shift was found. Retry only the original counted amounts and request ID.');
    return true;
  }
  function check(){
    void serialized(async token=>{setReady(null);setCounted(false);await reconcile(token,saved());});
  }
  function start(retry:boolean){
    void serialized(async token=>{
      const original=saved();
      if((retry&&!original)||(!retry&&original)){await reconcile(token,original);return;}
      const fresh=await state(token);
      if(fresh.activeShift){await reconcile(token,original);return;}
      if(!retry&&(!counted||!ready))throw Error('Check register readiness and confirm the actual counted cash first.');
      const input=original??makeOpeningRequest(cash,petty,Boolean(fresh.firstShiftZero),crypto.randomUUID());
      if(fresh.firstShiftZero&&(input.cash!==0||input.petty!==0))throw Error(messages.FIRST_SHIFT_ZERO);
      const raw=JSON.stringify(input);
      localStorage.setItem(key,raw); // durable original request before any posting
      setPending(input);setReady(null);
      let body:any;
      try{
        const res=await request(token,{op:'open',input});
        body=await res.json().catch(()=>null);
        if(!res.ok&&definitiveRejections.has(body?.code)){
          if(localStorage.getItem(key)===raw)localStorage.removeItem(key);
          setPending(null);setCounted(false);
          throw new Error(messages[body.code]??'Opening rejected by the server.');
        }
        if(!res.ok||body?.ok!==true||body.result?.id!==input.requestId)throw Error('Opening not confirmed.');
      }catch(e){
        // No second posting here. Uncertain outcomes retain the exact original request.
        if(localStorage.getItem(key)===raw){setNotice('Opening outcome unverified. Check the original request before retrying.');return;}
        throw e;
      }
      try{await reconcile(token,input);}catch{setNotice('Opening acknowledged; register confirmation pending. Check the original request.');}
    });
  }
  return <section aria-label="Shift opening" className="rounded-xl border border-amber-300 bg-white dark:bg-[#1D1716] dark:border-amber-800 p-4 space-y-3">
    <h2 className="font-semibold text-base">{ta?'ஷிஃப்ட் தொடங்கவும்':'Start shift'}</h2>
    <p className="text-sm">{ta?'காசுப்பெட்டியில் எண்ணிய பணத்தைப் பதிவிடவும். தானாக ஷிஃப்ட் திறக்கப்படாது.':'Count the cash in the drawer and petty cash separately. This records opening balances, not a new capital investment. A shift is never opened automatically.'}</p>
    <button type="button" disabled={busy} onClick={check} className="min-h-[44px] px-4 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] font-semibold">{busy?'Checking…':'Check register readiness'}</button>
    {notice&&<p role="status" className="text-sm text-amber-800 dark:text-amber-300">{notice}</p>}
    {ready&&pending&&<div className="space-y-2">
      <p>Original pending opening: cash {formatINR(pending.cash)}, petty {formatINR(pending.petty)}.</p>
      <button type="button" className="min-h-[44px] px-4 rounded-lg bg-[#6B1D2F] text-white font-semibold" disabled={busy} onClick={()=>start(true)}>Retry original opening</button>
    </div>}
    {ready&&!pending&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();start(false)}}>
      {ready.firstShiftZero&&<p role="status">The first shift must open at zero. Confirm the drawer and petty cash are both zero.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">Opening cash (₹)<input required inputMode="decimal" value={cash} disabled={busy} onChange={e=>{setCash(e.target.value);setCounted(false)}} className="min-h-[44px] rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-transparent px-3"/></label>
        <label className="flex flex-col gap-1 text-sm font-medium">Opening petty cash (₹)<input required inputMode="decimal" value={petty} disabled={busy} onChange={e=>{setPetty(e.target.value);setCounted(false)}} className="min-h-[44px] rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-transparent px-3"/></label>
      </div>
      <label className="flex gap-2 items-center min-h-[44px] text-sm"><input type="checkbox" checked={counted} disabled={busy} onChange={e=>setCounted(e.target.checked)}/>I counted both actual amounts.</label>
      <button type="submit" disabled={busy||!counted||!cash.trim()||!petty.trim()} className="min-h-[44px] px-4 rounded-lg bg-[#6B1D2F] text-white font-semibold disabled:opacity-40">Confirm start shift</button>
    </form>}
  </section>
}
