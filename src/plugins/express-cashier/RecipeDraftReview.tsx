import React,{useEffect,useState} from 'react';

type Row=string[];
type Snapshot={status:string;checkedAt?:string;revision?:string;counts?:Record<string,number>;tabs?:Record<string,Row[]>;warnings?:{id:string;code:string}[]};
const columns:Record<string,string[]>={
 Products:['ID','Name','Tamil','Category','Price INR','Action','Status','Reference','Error'],
 Ingredients:['ID','Name','Unit','Category','Reorder level','Action','Status','Reference','Error'],
 Recipes:['Product ID','Version','Ingredient ID','Quantity','Unit','Yield','Action','Status','Reference','Error'],
 'Kitchen SOP':['ID','Stage','Recipe','Method','QC','Allergens'],
 'Premix BOM':['Batch','Ingredient ID','Ingredient','Unit','Quantity','Status']
};
const messages:Record<string,string>={
 disabled:'Automatic recipe sync is disabled.',
 not_configured:'Google Sheets reader credentials are not configured.',
 not_started:'Waiting for first valid snapshot.',
 invalid_snapshot:'Workbook validation failed. Correct the source before review.',
 unavailable:'Google Sheets or owner access unavailable.'
};

export function RecipeDraftReview({load,readOnly=true}:{load:()=>Promise<Snapshot>;readOnly?:boolean}){
 const [data,setData]=useState<Snapshot>({status:'not_started'});
 const [tab,setTab]=useState('Products'),[search,setSearch]=useState(''),[tick,reload]=useState(0);
 useEffect(()=>{
  let active=true;let timeout:ReturnType<typeof setTimeout>;
  const refresh=async()=>{
   try{const next=await load();if(active)setData(next);}
   catch{if(active)setData({status:'unavailable'});}
   finally{if(active)timeout=setTimeout(refresh,60000);}
  };
  void refresh();
  return()=>{active=false;clearTimeout(timeout)};
 },[load,tick]);
 const rows=(data.status==='ok'?data.tabs?.[tab]??[]:[]).filter(row=>row.some(value=>String(value).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));
 return <section aria-label="Recipe draft review">
  <h3>Google Sheet recipe drafts</h3>
  {!readOnly&&<SopDraft/>}
  <p>Read-only preview. Nothing here posts a product, approves a price, or adjusts inventory.</p>
  <button type="button" onClick={()=>reload(x=>x+1)}>Refresh preview</button>
  <p role="status">{data.status==='ok'?'Validated draft snapshot':messages[data.status]??'Snapshot unavailable'}{data.checkedAt?' · '+new Date(data.checkedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):''}</p>
  {data.status==='ok'&&<>
   <p>Revision: {data.revision?.slice(0,12)}</p>
   <div className="ops-grid">{Object.entries(data.counts??{}).map(([key,value])=><article key={key}>{key}<h3>{value}</h3></article>)}</div>
   <details><summary>Review warnings ({data.warnings?.length??0})</summary>{data.warnings?.map((w,i)=><p key={i}>{w.id} · {w.code}</p>)}</details>
   <nav aria-label="Draft sections" style={{display:'flex',flexWrap:'wrap',gap:8}}>{Object.keys(columns).map(name=><button type="button" key={name} aria-pressed={tab===name} onClick={()=>{setTab(name);setSearch('')}}>{name}</button>)}</nav>
   <label>Search drafts <input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <p>{rows.length} matching rows</p>
   <div style={{overflowX:'auto',maxHeight:'65vh'}}><table style={{width:'100%',textAlign:'left',borderCollapse:'collapse'}}><thead><tr>{columns[tab].map((h,i)=><th key={i} scope="col" style={{padding:8}}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{columns[tab].map((_,j)=><td key={j} style={{padding:8,verticalAlign:'top',minWidth:90,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{row[j]??''}</td>)}</tr>)}</tbody></table></div>
   <p>Before publishing: match existing POS ingredient IDs, validate serving yields and FIFO purchase rates, approve the final recipe and selling price.</p>
  </>}
 </section>;
}

function SopDraft(){
 const [draft,setDraft]=useState({id:'',stage:'',recipe:'',size:'',unit:'ml',method:'',time:'',qc:'',allergens:''});
 const [message,setMessage]=useState('');
 const field=(key:keyof typeof draft,value:string)=>setDraft(d=>({...d,[key]:value}));
 const cell=(s:string)=>{const clean=s.trim().replace(/[\t\r\n]+/g,' ');return /^[=+@-]/.test(clean)?"'"+clean:clean;};
 return <details><summary>Prepare kitchen SOP draft</summary>
 <p>Prepare a review row for the existing Kitchen SOP sheet. This does not publish, store or approve a recipe. No draft is retained after leaving this page.</p>
 <form onSubmit={async e=>{e.preventDefault();setMessage('');
  const row=[draft.id,draft.stage,draft.recipe+' · '+draft.size+' '+draft.unit,draft.method+(draft.time?' · Preparation time: '+draft.time:''),draft.qc,draft.allergens].map(cell).join('\t');
  try{await navigator.clipboard.writeText(row);setMessage('Draft row copied. Paste into the Kitchen SOP tab of your authorized recipe master for review.');}
  catch{setMessage('Clipboard unavailable. No data was saved.');}
 }}>
 <label>Product / SOP ID<input required value={draft.id} onChange={e=>field('id',e.target.value)}/></label>
 <label>Stage<input required value={draft.stage} onChange={e=>field('stage',e.target.value)} placeholder="Preparation / serving"/></label>
 <label>Recipe name<input required value={draft.recipe} onChange={e=>field('recipe',e.target.value)}/></label>
 <label>Serving size<input required type="number" min="0.01" step="0.01" value={draft.size} onChange={e=>field('size',e.target.value)}/></label>
 <label>Unit<select value={draft.unit} onChange={e=>field('unit',e.target.value)}>{['ml','g','portion','nos'].map(u=><option key={u}>{u}</option>)}</select></label>
 <label>Preparation method<textarea required value={draft.method} onChange={e=>field('method',e.target.value)}/></label>
 <label>Preparation time<input value={draft.time} onChange={e=>field('time',e.target.value)} placeholder="e.g. 3 minutes"/></label>
 <label>Quality checks<textarea required value={draft.qc} onChange={e=>field('qc',e.target.value)}/></label>
 <label>Allergens<textarea required value={draft.allergens} onChange={e=>field('allergens',e.target.value)} placeholder="List known allergens or mark not verified"/></label>
 <button>Copy SOP draft row</button></form><p role="status">{message}</p></details>;
}
