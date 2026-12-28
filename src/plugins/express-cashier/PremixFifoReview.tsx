import {BomVersionReview} from './BomVersionReview';
import React,{useState} from 'react';
type Preview={status:string;outputName?:string;batchCostPaise?:number|null;costPerUnitPaise?:number|null;issues?:string[];lines?:{sourceId:string;name:string;quantity:number;unit:string;masterId:string|null;costPaise:number|null;shortfall:number|null;storageUnit:string|null}[]};
function Entry({command,configs}:{configs:Config[];command:(op:string,input?:unknown)=>Promise<any>}){
 const [source,choose]=useState('');
 const version=configs.find(c=>c.outputId+' / '+c.version===source);
 const [unit,setUnit]=useState('g');
 const [expiry,setExpiry]=useState(''),[acceptance,setAcceptance]=useState<{status:string;issues?:string[];rawCostPaise?:number;wasteCostPaise?:number;outputValuePaise?:number;unitCostPaise?:number;expiresAt?:string}>();
 const [batch,setBatch]=useState(''),[yieldText,setYield]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<Preview>(),[error,setError]=useState('');
 const review=async(e:React.FormEvent)=>{e.preventDefault();if(busy)return;setBusy(true);setResult(undefined);setAcceptance(undefined);setError('');
  try{
   if(version){
    const preview=await command('savedPremixPreview',{outputId:version.outputId,version:version.version,yieldUnit:version.unit,actualYieldQty:Number(yieldText)});
    if(preview?.status!=='preview')throw Error('Saved recipe FIFO preview is disabled.');
    setResult(preview);return;
   }
   const s=await command('recipeDraftSnapshot');
   if(s?.status!=='ok')throw Error('Validated workbook snapshot unavailable.');
   const r=await command('premixFifoPreview',{batchId:batch.trim(),actualYieldQty:Number(yieldText),yieldUnit:unit,revision:s.revision});
   if(r?.status!=='preview')throw Error('Premix FIFO preview is not enabled.');
   setResult(r);
   if(expiry&&r.issues?.length===0){const v=await command('premixProductionAcceptance',{batchId:batch.trim(),actualYieldQty:Number(yieldText),yieldUnit:unit,revision:s.revision,expiryDate:expiry});setAcceptance(v);}
  }catch(e){setError(e instanceof Error?e.message:'Preview unavailable.');}finally{setBusy(false);}
 };
 const rupees=(v:number|null|undefined,precision=2)=>typeof v==='number'?'₹'+(v/100).toFixed(precision):'Pending';
 return <section aria-label="Semi-finished FIFO costing"><h3>Production Entry · FIFO Costing</h3><p>Read-only FIFO/FEFO estimate using eligible POS lots and measured usable output. Does not post production or alter stock.</p>
 <form className="flex flex-wrap items-end gap-3 [&_input]:border [&_input]:p-2 [&_select]:border [&_select]:p-2 [&_button]:rounded-lg [&_button]:bg-amber-900 [&_button]:text-white [&_button]:p-2" onSubmit={review}><label>Recipe source <select disabled={busy} value={source} onChange={e=>{choose(e.target.value);setUnit(configs.find(c=>c.outputId+' / '+c.version===e.target.value)?.unit??'g');setYield('');setResult(undefined);setAcceptance(undefined)}}><option value="">Workbook batch</option>{configs.map(c=><option key={c.outputId+' / '+c.version}>{c.outputId+' / '+c.version}</option>)}</select></label>{!version&&<label>Batch SKU <input required maxLength={100} value={batch} disabled={busy} onChange={e=>{setBatch(e.target.value);setResult(undefined);setAcceptance(undefined)}}/></label>}<label>Output unit <select value={unit} disabled={busy||!!version} onChange={e=>{setUnit(e.target.value);setResult(undefined);setAcceptance(undefined)}}>{units.map(u=><option key={u}>{u}</option>)}</select></label><label>Measured usable output <input required type="number" min="0.000001" step="0.000001" value={yieldText} disabled={busy} onChange={e=>{setYield(e.target.value);setResult(undefined);setAcceptance(undefined)}}/></label>{!version&&<label>Validated expiry (optional for production rehearsal) <input type="date" value={expiry} disabled={busy} onChange={e=>{setExpiry(e.target.value);setAcceptance(undefined)}}/></label>}<button disabled={busy}>Preview FIFO cost</button></form>
 <p role="status">{error}</p>{result&&<><h4>{result.outputName}</h4><p>Estimated batch cost: {rupees(result.batchCostPaise)} · Cost per {unit} {rupees(result.costPerUnitPaise,4)}</p>
 {result.issues?.map((x,i)=><p key={i}>{x}</p>)}<ul>{result.lines?.map(l=><li key={l.sourceId}>{l.name} · {l.quantity} {l.unit} · {l.masterId??'Unmatched'} · {rupees(l.costPaise)}{l.shortfall?' · Shortfall '+l.shortfall+' '+l.storageUnit:''}</li>)}</ul><p>Recheck stock and approval in a production transaction before posting.</p>{acceptance&&<section><h4>Approved production rehearsal: {acceptance.status}</h4>{acceptance.issues?.map((x,i)=><p key={i}>{x}</p>)}{acceptance.status==='rehearsed'&&<p>Raw cost {rupees(acceptance.rawCostPaise)} · Waste expense {rupees(acceptance.wasteCostPaise)} · Output stock value {rupees(acceptance.outputValuePaise)} · Ledger cost per {unit} {rupees(acceptance.unitCostPaise,4)}{acceptance.expiresAt&&<> · Expiry {expiryLabel({expiry,expiresAt:acceptance.expiresAt})}</>}</p>}<p>Diagnostic only; production posting is not enabled.</p></section>}</>}
 </section>;
}

const isDecoction=(name='')=>name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')==='coffee decoction';
const expiryLabel=(row:{expiry:string;expiresAt?:string})=>{
 if(!row.expiresAt)return row.expiry;
 const time=new Date(row.expiresAt);
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(time);
 return row.expiry<day?row.expiry:new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(time)+' IST';
};
const units=['g','kg','ml','l','nos'];
type Master={id:string;name:string;unit:string;classification?:string;active:boolean;version:number;shelfLifeDays?:number};
type Line={ingredientId:string;quantity:number;unit:string};
type Config={outputId:string;unit:string;version:number;batchSizeQty:number;expectedYieldQty:number;shelfLifeDays:number;lines:Line[]};
type Register={enabled:boolean;masters:Master[];drafts:Config[];
 history:{id:string;batch:string;outputId:string;qty:number;unit:string;waste:number;cost:number;expiry:string;expiresAt?:string}[];
 lots:{id:string;outputId:string;qty:number;expiry:string;expiresAt?:string;available:boolean}[]};
const blank=():Line=>({ingredientId:'',quantity:0,unit:'g'});
const tabs=['Register','Add/Edit Recipe','Production Entry','Batch History','Available Stock','FIFO Costing','Expiry and Wastage'];
const field='rounded-lg border border-stone-300 bg-transparent p-2';
const action='rounded-lg bg-[#653721] text-white px-4 py-2 font-semibold disabled:opacity-50';
export function PremixFifoReview({command,readOnly=false}:{command:(op:string,input?:unknown)=>Promise<any>;readOnly?:boolean}){
 const [tab,select]=useState('Register'),[data,setData]=useState<Register>(),[draft,set]=useState<Config>(),[busy,wait]=useState(false),[message,say]=useState('');
 const masters=data?.masters??[],outputs=masters.filter(m=>m.classification==='SEMI_FINISHED');
 const raw=masters.filter(m=>m.active&&(!m.classification||m.classification==='RAW_MATERIAL'));
 const master=(id:string)=>masters.find(m=>m.id===id);
 const latest=(id:string)=>data?.drafts.filter(d=>d.outputId===id).sort((a,b)=>b.version-a.version)[0];
 const edit=(m:Master)=>{
  const d=latest(m.id);
  set({outputId:m.id,unit:m.unit,batchSizeQty:0,expectedYieldQty:0,shelfLifeDays:m.shelfLifeDays??0,lines:[blank()],...d,...(isDecoction(m.name)?{shelfLifeDays:2}:{}),version:Math.max(m.version,d?.version??0)+1});
  select('Add/Edit Recipe');say('');
 };
 async function request(save=false){
  if(busy||save&&(readOnly||!draft||!data?.enabled))return;
  wait(true);say('');
  let saved=false;
  try{
   if(save){
    const r=await command('savePremixConfig',draft);
    if(r?.status!=='saved')throw Error('Recipe save disabled or unconfirmed. Refresh before retrying.');
    saved=true;set(undefined);select('Register');
   }
   const r=await command('premixRegister');
   if(r?.status!=='ok')throw Error('Register unavailable. Check owner access and backend configuration.');
   setData(r);say(saved?'Recipe draft saved. Approval pending. Stock unchanged.':'');
  }catch(e){say((saved?'Draft saved. Refresh failed. ':'')+(e instanceof Error?e.message:'Request failed.'))}
  finally{wait(false)}
 }
 const [newName,setNewName]=useState('');
 const [bomVersion,changeVersion]=useState('');
 const saveCoffee=async()=>{
  if(busy||readOnly)return;
  wait(true);say('');
  try{
   const lines=['coffee decoction','milk','sugar'].map((name,i)=>{
    const matches=masters.filter(m=>m.name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')===name);
    if(matches.length!==1||!(i?raw:outputs).includes(matches[0])||!matches[0].active)throw Error('Verify one active master for '+name);
    return {ingredientId:matches[0].id,quantity:[30,70,5][i],unit:i===2?'g':'ml'};
   });
   const drafts=[{productId:'prod_filter_kaapi',version:Number(bomVersion),yieldPortions:1,lines}];
   const check=await command('reviewBomDrafts',{drafts});
   if(check?.status!=='review')throw Error('BOM review disabled. Check owner configuration.');
   const r=await command('saveBomDrafts',{drafts,requestId:check.requestId,token:check.token});
   if(!['saved','already_saved'].includes(r?.status))throw Error('Save unconfirmed. Read the saved version before retrying.');
   say('Filter Coffee draft saved. Review prod_filter_kaapi below. Selling price unchanged.');
  }catch(e){say(e instanceof Error?e.message:'Verify recipe version and active masters.')}
  finally{wait(false)}
 };
 const register=async(e:React.FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  if(busy||!data||readOnly)return;
  const form=e.currentTarget,values=new FormData(form);
  const id=String(values.get('id')).trim(),name=String(values.get('name')).trim();
  const key=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
  if(!key(name)||masters.some(m=>m.id===id||key(m.name)===key(name))){say('Existing ID or name. Select the existing ingredient or reconcile the register.');return}
  wait(true);say('');
  try{
   const items=[{id,name,unit:values.get('unit'),category:'Premix',perishable:true,shelfLifeDays:Number(values.get('days')),reorderLevel:0}];
   const review=await command('reviewIngredientRegistration',{items});
   if(review?.status!=='review'||!review.token||review.added?.length!==1||review.added[0].active!==false||review.added[0].id!==id||review.added[0].defaultClassification!=='SEMI_FINISHED')throw Error('Inactive master registration unavailable. Check server flags.');
   const result=await command('saveIngredientRegistration',{items,token:review.token});
   if(result?.status!=='saved')throw Error('Registration unconfirmed. Reload the register.');
   form.reset();setNewName('');setData(undefined);say('Inactive output registered. Reload to configure its recipe.');
  }catch(e){say(e instanceof Error?e.message:'Registration failed. Check the register.')}
  finally{wait(false)}
 };
 const coffee=()=>{
  const find=(name:string)=>masters.filter(m=>m.name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')===name);
  const [out,powder,water]=['coffee decoction','coffee powder','water'].map(find);
  if([out,powder,water].some(a=>a.length!==1)||!outputs.includes(out[0])||out[0].unit!=='ml'||!raw.includes(powder[0])||!raw.includes(water[0])){
   say('Reconcile Coffee Decoction (ml), Coffee powder and Water in the ingredient register. Each needs one matching ID.');return;
  }
  edit(out[0]);set(d=>d&&({...d,shelfLifeDays:2,batchSizeQty:800,expectedYieldQty:800,lines:[{ingredientId:powder[0].id,quantity:250,unit:'g'},{ingredientId:water[0].id,quantity:1250,unit:'ml'}]}));
 };
 const patch=(i:number,p:Partial<Line>)=>draft&&set({...draft,lines:draft.lines.map((l,j)=>i===j?{...l,...p}:l)});
 return <section className="rounded-xl border border-stone-300 p-5 space-y-4 text-sm">
  <h2 className="text-lg font-semibold">Semi-finished Products</h2>
  <nav className="flex flex-wrap gap-2">{tabs.map(t=><button key={t} disabled={busy} aria-pressed={tab===t} className={tab===t?action:field} onClick={()=>{select(t);say('')}}>{t}</button>)}</nav>
  <p>Production posting is disabled. {readOnly?'Read-only preview.':'Configuration saves create versioned drafts only.'}</p>
  <p role="status">{message}</p>
  {tab==='Production Entry'||tab==='FIFO Costing'?<Entry command={command} configs={data?.drafts??[]}/>:<>
   <button className={field} disabled={busy} onClick={()=>request()}>{busy?'Working…':data?'Refresh register':'Load register'}</button>
   {data&&<fieldset disabled={busy} className="space-y-3">
    {(tab==='Register'||tab==='Add/Edit Recipe')&&<>
     <button className={action} onClick={coffee}>Prepare Coffee Decoction</button>
     <p>Filter Coffee · prod_filter_kaapi · 100 ml · ₹20<br/>Coffee Decoction 30 ml · Milk 70 ml · Sugar 5 g</p>
     {tab==='Register'&&<form onSubmit={e=>{e.preventDefault();void saveCoffee()}}><label>Filter Coffee BOM version <input className={field} required type="number" min="1" max="1000000" value={bomVersion} onChange={e=>changeVersion(e.target.value)}/></label><button disabled={readOnly} className={action}>Save Filter Coffee draft</button></form>}
     {outputs.map(m=><div key={m.id} className="flex items-center justify-between border-b py-2"><span>{m.name} · {m.unit} · {m.active?'Active':'Inactive'} · {m.id} · Latest draft {latest(m.id)?.version??'—'}</span><button className={field} onClick={()=>edit(m)}>Add/Edit Recipe</button></div>)}
     {!outputs.length&&<p>Register a semi-finished ingredient to begin.</p>}
    </>}
    {tab==='Register'&&!readOnly&&<details><summary>Register inactive output</summary>
     <form onSubmit={register} className="flex flex-wrap gap-2 items-end">
      <label>New ID <input name="id" required pattern="ing_[a-z0-9_]{1,80}" placeholder="ing_…" className={field}/></label>
      <label>Name <input name="name" value={newName} onChange={e=>setNewName(e.target.value)} required maxLength={120} className={field}/></label>
      <label>Storage unit <select name="unit" key={String(isDecoction(newName))} defaultValue={isDecoction(newName)?'ml':'g'} className={field}>{units.map(u=><option key={u}>{u}</option>)}</select></label>
      <label>{isDecoction(newName)?'48 hours from production':'Shelf life (days)'} <input key={String(isDecoction(newName))} name="days" defaultValue={isDecoction(newName)?2:undefined} hidden={isDecoction(newName)} readOnly={isDecoction(newName)} type="number" required min="1" max="3650" className={field}/></label>
      <button className={action}>Register perishable output</button>
     </form><p>Creates an inactive ingredient with zero reorder level. No sale item or stock will be created.</p>
    </details>}
    {tab==='Register'&&<BomVersionReview command={command} readOnly={readOnly}/>}
    {tab==='Add/Edit Recipe'&&draft&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void request(true)}}>
     <h3>{master(draft.outputId)?.name} · Version {draft.version}</h3>
     <div className="flex flex-wrap gap-3">{(['batchSizeQty','expectedYieldQty','shelfLifeDays'] as const).map((k,i)=>i===2&&isDecoction(master(draft.outputId)?.name)?<p key={k}>Shelf life · 48 hours from production</p>:<label key={k}>{['Standard batch ('+draft.unit+')','Expected yield ('+draft.unit+')','Shelf life (days)'][i]} <input className={field} type="number" required min={i===2||draft.unit==='nos'?1:0.000001} step={i===2||draft.unit==='nos'?1:0.000001} value={draft[k]||''} onChange={e=>set({...draft,[k]:Number(e.target.value)})}/></label>)}</div>
     {draft.lines.map((l,i)=><div key={i} className="flex flex-wrap gap-2">
      <select className={field} aria-label="Raw ingredient" required value={l.ingredientId} onChange={e=>patch(i,{ingredientId:e.target.value,unit:master(e.target.value)?.unit??'g'})}><option value="">Select ingredient</option>{raw.map(m=><option key={m.id} value={m.id} disabled={draft.lines.some(x=>x!==l&&x.ingredientId===m.id)}>{m.name}</option>)}</select>
      <input className={field} aria-label="Ingredient quantity" required type="number" min={l.unit==='nos'?1:0.000001} step={l.unit==='nos'?1:0.000001} value={l.quantity||''} onChange={e=>patch(i,{quantity:Number(e.target.value)})}/>
      <select className={field} aria-label="Ingredient unit" value={l.unit} onChange={e=>patch(i,{unit:e.target.value})}>{units.map(u=><option key={u}>{u}</option>)}</select>
      <button type="button" disabled={draft.lines.length===1} onClick={()=>set({...draft,lines:draft.lines.filter((_,j)=>j!==i)})}>Remove</button>
     </div>)}
     <button type="button" className={field} onClick={()=>set({...draft,lines:[...draft.lines,blank()]})}>Add ingredient</button>
     <button className={action} disabled={readOnly||!data.enabled}>Save recipe draft</button>
     {!data.enabled&&<p>Owner configuration is disabled on this server.</p>}
    </form>}
    {(tab==='Batch History'||tab==='Expiry and Wastage')&&<>{!data.history.length&&<p>No production history.</p>}{data.history.map(h=><p key={h.id}>{h.batch} · {master(h.outputId)?.name} · {h.qty} {h.unit} · ₹{(h.cost/100).toFixed(2)} · Waste {h.waste} {h.unit} · Expiry {expiryLabel(h)}</p>)}</>}
    {(tab==='Available Stock'||tab==='Expiry and Wastage')&&<>{!data.lots.length&&<p>No production lots.</p>}{data.lots.map(l=><p key={l.id}>{master(l.outputId)?.name} · {l.id} · {l.qty} {master(l.outputId)?.unit} · {l.available?'Available':'Unavailable'} · Expiry {expiryLabel(l)}</p>)}</>}
   </fieldset>}
  </>}
 </section>;
}
