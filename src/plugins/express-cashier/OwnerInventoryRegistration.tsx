import React, {useRef, useState} from 'react';

type Command = (op:string,input?:unknown)=>Promise<any>;
const units = ['g','kg','ml','l','nos'] as const;

export async function registerOwnerIngredient(command:Command, item:Record<string,unknown>){
 const review=await command('reviewIngredientRegistration',{items:[item]});
 if(review?.status!=='review'||!Array.isArray(review.items)||review.items.length!==1||
    !Array.isArray(review.added)||review.added.length!==1||typeof review.token!=='string')
  throw Error('Ingredient registration is unavailable. No stock has been changed.');
 const result=await command('saveIngredientRegistration',{items:review.items,token:review.token});
 if(result?.status!=='saved'||result.count!==1)throw Error('Save unconfirmed. Check ingredient records before retrying.');
 return result;
}

export function OwnerInventoryRegistration({command,onSaved}:{command:Command;onSaved:()=>void}){
 const [name,setName]=useState(''),[unit,setUnit]=useState('g'),[category,setCategory]=useState('Raw materials');
 const [perishable,setPerishable]=useState(false),[life,setLife]=useState(''),[reorder,setReorder]=useState('0');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const running=useRef(false),id=useRef('ing_'+crypto.randomUUID().replace(/-/g,''));
 async function save(e:React.FormEvent){
  e.preventDefault();if(running.current)return;
  const clean=name.trim(),reorderLevel=Number(reorder),shelfLifeDays=perishable?Number(life):null;
  if(!clean||!Number.isFinite(reorderLevel)||reorderLevel<0||reorderLevel>1e8||
     (unit==='nos'&&!Number.isInteger(reorderLevel))||
     (perishable&&(!Number.isSafeInteger(shelfLifeDays)||shelfLifeDays!<1||shelfLifeDays!>3650))){
   setMessage('Check the name, reorder quantity and shelf life.');return;
  }
  running.current=true;setBusy(true);setMessage('');
  try{
   await registerOwnerIngredient(command,{id:id.current,name:clean,unit,category,reorderLevel,perishable,shelfLifeDays});
   id.current='ing_'+crypto.randomUUID().replace(/-/g,'');setName('');setMessage('Ingredient saved at zero stock. Use Purchases to record received stock.');onSaved();
  }catch(error){setMessage(error instanceof Error?error.message:'Save unconfirmed. Refresh ingredients before retrying.');}
  finally{running.current=false;setBusy(false);}
 }
 return <section><h3>Add ingredient</h3><p>New ingredients start at zero stock. Record purchase quantities and costs in Purchases.</p>
 <form onSubmit={save}><fieldset disabled={busy}>
 <label>Ingredient name <input value={name} onChange={e=>setName(e.target.value)} required maxLength={120}/></label>
 <label>Category <select value={category} onChange={e=>{setCategory(e.target.value);if(e.target.value==='Packaging'){setUnit('nos');setPerishable(false);}}}><option>Raw materials</option><option>Packaging</option></select></label>
 <label>Storage unit <select value={unit} disabled={category==='Packaging'} onChange={e=>setUnit(e.target.value)}>{units.map(u=><option key={u}>{u}</option>)}</select></label>
 <label>Reorder quantity <input type="number" inputMode={unit==='nos'?'numeric':'decimal'} min="0" max="100000000" step={unit==='nos'?1:0.000001} value={reorder} onChange={e=>setReorder(e.target.value)} required/></label>
 <label><input type="checkbox" checked={perishable} disabled={category==='Packaging'} onChange={e=>setPerishable(e.target.checked)}/> Perishable</label>
 {perishable&&<label>Shelf life (days) <input type="number" inputMode="numeric" min="1" max="3650" value={life} onChange={e=>setLife(e.target.value)} required/></label>}
 <button type="submit">{busy?'Saving…':'Save ingredient'}</button>
 </fieldset></form><p role="status">{message}</p></section>;
}
