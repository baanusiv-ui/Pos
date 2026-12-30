import {PremixFifoReview} from './PremixFifoReview';
import {BomVersionReview} from './BomVersionReview';
import {RecipeDraftReview} from './RecipeDraftReview';
import React,{useState,useCallback,useEffect} from 'react';
import {OpeningCatalogue} from './OpeningCatalogue';
import {InventoryImport} from './InventoryImport';
import {OwnerInventoryRegistration} from './OwnerInventoryRegistration';
import {OwnerFinance} from '../finance/OwnerFinance';
import {MenuDisplaySettings} from './MenuDisplaySettings';
import {OutletStaff} from './OutletStaff';
import type {Stock} from './Receiving';
import type {Product} from '../../types/domain';
import type {MenuDisplay} from '../../services/menuDisplay';

import {callCandidateOwnerAdmin, callCandidateCashier, type ApiEnvelope, type ServerCapabilities} from '../../lib/posApiClient';

type Token=()=>Promise<string|null>;
export async function adminRequest<T = any>(token:Token,op:string,input?:unknown):Promise<T>{
 const t=await token();
 if(!t)throw Error('Session expired');
 const {status,body:v}=await callCandidateOwnerAdmin<T>(t,op,input);
 if(status<200||status>=300||!v.ok){
  const messages:Record<string,string>={
   PREVIEW_READ_ONLY:'This preview session is read-only. Open https://pos.96degree.co.in to make changes.',
   FORBIDDEN:'Owner authorization denied for this action.',
   NOT_FOUND:'Requested backend endpoint was not found.',
   INVALID_JSON:'Request payload could not be parsed by the server.',
   PAYLOAD_TOO_LARGE:'Request payload exceeded the server limit.',
   INTERNAL_ERROR:'Backend error while processing this action. Reload and check status before retrying.',
   GOOGLE_REVERIFY_REQUIRED:'Google verification expired. Sign out and sign in with Google again, then retry.',
   INGREDIENT_REVIEW_EXPIRED:'Inventory changed or the review expired. Retry the save to re-check current inventory.',
   INGREDIENT_ALREADY_EXISTS:'One or more selected ingredients already exist or failed registration validation.'
  };
  throw Object.assign(Error(messages[v.code??'']??'Owner action unavailable'),{code:v.code});
 }
 return v.result as T;
}

// Google-only purchase posting is already authorized by the scoped cashier
// inventoryImport command, independently of billing activation. Do not send it
// through the AAL2-only general inventory administration path or retry writes.
export async function googlePurchaseRequest<T = any>(token:Token,input?:unknown):Promise<T>{
 const t=await token();
 if(!t)throw Error('Session expired');
 const res=await callCandidateCashier(t,{op:'inventoryImport',input});
 const body=await res.json().catch(()=>({ok:false})) as ApiEnvelope<T>;
 if(!res.ok||!body.ok)throw Error(body.code??'Purchase action unavailable');
 return body.result as T;
}
export function OwnerAdmin({token,logout,module,navigate,previewReadOnly=false,capabilities,googleOwner=false}:{googleOwner?:boolean;token:Token;logout:()=>void;module?:string;navigate?:(tab:string)=>void;previewReadOnly?:boolean;capabilities?:ServerCapabilities}){
 const [current,setCurrent]=useState('Catalogue');
 const tab=module??current,select=navigate??setCurrent;
 const [menu,setMenu]=useState<{products:Product[];display:MenuDisplay}>();
 const [menuOpen,setMenuOpen]=useState(false);
 const [supplierQuery,setSupplierQuery]=useState('');
 const [stock,setStock]=useState<Stock>();
 const [note,tell]=useState('');
 const [busy,lock]=useState(false);
 const command=useCallback((op:string,input?:unknown)=>adminRequest(token,op,input),[token]);
 const loadDrafts=useCallback(()=>command('recipeDraftSnapshot'),[command]);
 const finance=useCallback((op:string,input?:unknown)=>op==='stock'?command('stock'):command('finance',{op,input}),[command]);
 useEffect(()=>{
  let active=true;
  setMenuOpen(false);setMenu(undefined);setStock(undefined);tell('');
  if(tab==='Settings'||tab==='Suppliers'){
   void command(tab==='Settings'?'billingMenu':'stock').then(v=>{
    if(active){if(tab==='Settings')setMenu(v);else setStock(v)}
   }).catch(()=>{if(active)tell('Data unavailable. Recheck owner access and try again.')});
  }
  return ()=>{active=false};
 },[tab,command]);
 const filteredSuppliers=stock?.suppliers.filter(s=>s.name.toLowerCase().includes(supplierQuery.trim().toLowerCase()))??[];
 const back=()=>select(module?'Dashboard':'Catalogue');
 if(['Finance','Daily expense','Petty cash','Capital investment'].includes(tab))return <OwnerFinance key={tab} initialEntryType={tab==='Daily expense'?'DAILY':tab==='Petty cash'?'PETTY_CASH':tab==='Capital investment'?'OWNER_CAPITAL':undefined} readOnly={previewReadOnly} admin={finance} token={token} logout={logout} openRegister={back}/>;
 return <div className={module?"owner-editor":"xc-root ops"}>{!module&&<>
  <header><strong>Owner administration · Valayapatty</strong><button onClick={logout}>Sign out</button></header>
  <nav style={{display:'flex',flexWrap:'wrap',gap:8,overflow:'visible'}}>{['Catalogue','Recipe drafts','Inventory','Purchases','Suppliers','Staff','Finance','Settings'].map(t=>
   <button key={t} style={{whiteSpace:'normal',flex:'0 0 auto',padding:'10px 14px'}} disabled={busy} aria-pressed={t===tab} onClick={()=>select(t)}>{t}</button>)}</nav>
  </>}
  <div><h2>{tab}</h2>
   {previewReadOnly&&<p role="status">Read-only preview session — changes are blocked by the backend and must be made at https://pos.96degree.co.in.</p>}
   <p role="status">{note}</p>
   {tab==='Catalogue'&&<OpeningCatalogue admin readOnly={previewReadOnly} command={command} close={back} openInventory={()=>select('Inventory')} openExpenses={()=>select('Finance')}/>}
   {tab==='Recipe drafts'&&<><ManualBomDraft command={command} readOnly={previewReadOnly}/><RecipeCostReview command={command}/><RecipeDraftReview load={loadDrafts} readOnly={previewReadOnly}/><BomVersionReview readOnly={previewReadOnly} command={command}/><PremixFifoReview command={command}/></>}
   {(tab==='Inventory'||tab==='Purchases')&&(previewReadOnly
    ?<p role="status">Inventory import and direct purchases are disabled in read-only preview mode.</p>
    :tab==='Inventory'&&googleOwner?<OwnerInventoryRegistration command={command} onSaved={()=>tell('Refresh inventory to view the new ingredient.')}/>:<InventoryImport key={tab} purchaseOnly={tab==='Purchases'} ingredientOnly={tab==='Inventory'} run={v=>tab==='Purchases'&&googleOwner?googlePurchaseRequest(token,v):command('inventoryImport',v)} refresh={()=>tell('')}/>)}
   {tab==='Staff'&&<OutletStaff admin readOnly={previewReadOnly} command={command}/>}
   {tab==='Suppliers'&&stock&&<><form className="supplier-entry" onSubmit={async e=>{
    e.preventDefault();if(busy||previewReadOnly)return;
    const form=e.currentTarget,values=new FormData(form);
    lock(true);tell('');
    try{
     await command('purchase',{op:'supplier',revision:stock.revision,name:values.get('name'),phone:values.get('phone'),creditDays:Number(values.get('creditDays')),gstin:''});
     form.reset();setSupplierQuery('');setStock(await command('stock'));tell('Supplier saved.');
    }catch{tell('Save unconfirmed. Refresh suppliers before retrying.')}finally{lock(false)}
   }}>
    <label>Supplier name<input name="name" autoComplete="organization" placeholder="Business name" required maxLength={160} disabled={busy||previewReadOnly}/></label>
    <label>Phone<input name="phone" type="tel" autoComplete="tel" placeholder="Optional" disabled={busy||previewReadOnly}/></label>
    <label>Credit days<input name="creditDays" type="number" inputMode="numeric" min={0} max={365} defaultValue={0} required disabled={busy||previewReadOnly}/></label>
    <div className="xc-actions"><button type="submit" disabled={busy||previewReadOnly}>Add supplier</button><button type="reset" disabled={busy||previewReadOnly}>Cancel</button></div>
   </form><section className="supplier-directory">
    <h3>Suppliers ({filteredSuppliers.length})</h3>
    <input type="search" aria-label="Search suppliers" placeholder="Search suppliers" value={supplierQuery} onChange={e=>setSupplierQuery(e.target.value)}/>
    <ul>{filteredSuppliers.map(s=><li key={s.id}>{s.name}</li>)}</ul>
    {!filteredSuppliers.length&&<p role="status">{stock.suppliers.length?"No matching suppliers":"No suppliers yet"}</p>}
   </section></>}
   {tab==='Settings'&&<>
    <button className="billing-menu-launch" type="button" disabled={!menu} onClick={()=>setMenuOpen(true)}>Billing Menu Configuration</button>
    {capabilities&&(
     <div className="ops-grid" style={{marginTop:12}}>
      <p>Purchase amendments: {capabilities.purchaseAmendmentEnabled?'Enabled':'Disabled'}</p>
      <p>Website menu sync: {capabilities.websiteMenuSyncEnabled?'Enabled':'Disabled'}</p>
      <p>WhatsApp receipts: {capabilities.metaReceiptsEnabled?'Enabled':'Disabled'}</p>
      <p>PBOS exchange: {capabilities.pbosExchangeEnabled?'Enabled':'Disabled'}</p>
      <p>Loyalty: Unavailable (no backend endpoint)</p>
      <p>Server backup &amp; recovery: Unavailable (no backend endpoint)</p>
     </div>
    )}
   </>}
   {tab==='Settings'&&menu&&menuOpen&&<MenuDisplaySettings readOnly={previewReadOnly} language="en" products={menu.products} display={menu.display} close={()=>setMenuOpen(false)}
    save={async(expectedVersion,hiddenProductIds,orderedProductIds,layout)=>{
     if(previewReadOnly)return false;
     await command('saveMenuDisplay',{expectedVersion,hiddenProductIds,orderedProductIds,...layout});return true;
    }}/>}
  </div>
 </div>;
}

function ManualBomDraft({command,readOnly}:{command:(op:string,input?:unknown)=>Promise<any>;readOnly:boolean}){
 const [products,setProducts]=useState<{id:string;name:string}[]>([]);
 const [ingredients,setIngredients]=useState<{id:string;name:string;unit:string}[]>([]);
 const [lines,setLines]=useState([{ingredientId:'',quantity:'',unit:'g'}]);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const saving=React.useRef(false);
 useEffect(()=>{let active=true;Promise.all([command('billingMenu'),command('catalogue')]).then(([menu,cat])=>{
  if(active){setProducts(Array.isArray(menu.products)?menu.products:[]);setIngredients(Array.isArray(cat.ingredients)?cat.ingredients:[]);}
 }).catch(()=>{if(active)setMessage('Product or ingredient list unavailable.');});return()=>{active=false};},[command]);
 if(readOnly)return null;
 return <section><h3>New recipe / BOM draft</h3><p>Save a versioned draft only. No inventory, approved recipe or selling price changes.</p>
 <form onSubmit={async e=>{
  e.preventDefault();if(saving.current||readOnly)return;
  const v=new FormData(e.currentTarget);
  const drafts=[{productId:String(v.get('product')),version:Number(v.get('version')),yieldPortions:Number(v.get('yield')),lines:lines.map(l=>({...l,quantity:Number(l.quantity)}))}];
  saving.current=true;setBusy(true);setMessage('');
  try{const review=await command('reviewBomDrafts',{drafts});
   if(review.status!=='review'||!review.token||!review.requestId)throw Error('Review unavailable');
   const result=await command('saveBomDrafts',{drafts,token:review.token,requestId:review.requestId});
   if(!['saved','already_saved'].includes(result.status)||result.count!==1)throw Error('Unconfirmed');
   setMessage('Recipe draft saved. Review and approve the version separately.');
  }catch{setMessage('Draft save not confirmed. Check ingredient units, existing recipe version and owner access before retrying.');}
  finally{saving.current=false;setBusy(false);}
 }}>
 <fieldset disabled={busy}><label>Product<select name="product" required defaultValue=""><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select></label>
 <label>New recipe version<input name="version" type="number" inputMode="numeric" min="1" max="1000000" step="1" required/></label>
 <label>Batch yield (portions)<input name="yield" type="number" inputMode="numeric" min="1" max="100000" step="1" defaultValue="1" required/></label>
 {lines.map((l,i)=><div className="recipe-line" key={i}><label>Ingredient<select required value={l.ingredientId} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,ingredientId:e.target.value}:x))}><option value="">Select ingredient</option>{ingredients.map(x=><option key={x.id} value={x.id}>{x.name} · {x.unit}</option>)}</select></label>
 <label>Quantity<input required type="number" inputMode="decimal" min="0.000001" max="100000000" step="0.000001" value={l.quantity} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,quantity:e.target.value}:x))}/></label>
 <label>Unit<select value={l.unit} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,unit:e.target.value}:x))}>{['g','kg','ml','l','nos'].map(u=><option key={u}>{u}</option>)}</select></label>
 <button type="button" disabled={lines.length===1} onClick={()=>setLines(old=>old.filter((_,j)=>j!==i))}>Remove</button></div>)}
 <button type="button" disabled={lines.length>=500} onClick={()=>setLines(old=>[...old,{ingredientId:'',quantity:'',unit:'g'}])}>Add ingredient</button>
 <button type="submit" disabled={!products.length||!ingredients.length||new Set(lines.map(l=>l.ingredientId)).size!==lines.length}>{busy?'Saving…':'Save recipe draft'}</button></fieldset></form><p role="status">{message}</p></section>;
}

type CostRow={productId:string;recipeId:string|null;name:string;currentSellingPricePaise:number;ingredientCostPerServingPaise:number|null;suggestedSellingPricePaise:number|null;isFullyCosted:boolean;bomLinked:boolean;validationIssues:string[];uncostedIngredientIds:string[]};
function RecipeCostReview({command}:{command:(op:string,input?:unknown)=>Promise<any>}){
 const [rows,setRows]=useState<CostRow[]>([]),[note,setNote]=useState('Loading authoritative costing…'),[tick,refresh]=useState(0);
 useEffect(()=>{let active=true;setRows([]);setNote('Loading authoritative costing…');
  command('recipeCosting').then(v=>{if(!active)return;if(v.status!=='review_only'||!Array.isArray(v.items))throw Error('Unavailable');setRows(v.items);setNote('FIFO costing as of '+v.asOfDate+' · Owner approval required for price changes.');}).catch(()=>{if(active)setNote('Authoritative costing unavailable. No estimated prices shown.');});return()=>{active=false};
 },[command,tick]);
 const money=(v:number|null)=>v==null?'—':'₹'+(v/100).toFixed(2);
 return <section><h3>Food costing · Ingredient cost × 3</h3><button type="button" onClick={()=>refresh(v=>v+1)}>Refresh costing</button><p role="status">{note}</p>
 <div style={{overflowX:'auto'}}><table><thead><tr><th>Product</th><th>Current price</th><th>Food cost / serving</th><th>Suggested price</th><th>Review</th></tr></thead><tbody>{rows.map(r=><tr key={r.productId+':'+r.recipeId}><td>{r.name}</td><td>{r.currentSellingPricePaise>0?money(r.currentSellingPricePaise):'Disabled'}</td><td>{r.isFullyCosted&&r.bomLinked?money(r.ingredientCostPerServingPaise):'Incomplete'}</td><td>{r.isFullyCosted&&r.bomLinked?money(r.suggestedSellingPricePaise):'Not available'}</td><td>{r.isFullyCosted&&r.bomLinked?'Ready for owner review':(r.validationIssues??[]).join(', ')||'Incomplete BOM'}{r.uncostedIngredientIds?.length>0&&<small> Missing costs: {r.uncostedIngredientIds.join(', ')}</small>}</td></tr>)}</tbody></table></div>
 <p>Suggestions never change the approved selling price. Use the catalogue price editor after review.</p></section>;
}
