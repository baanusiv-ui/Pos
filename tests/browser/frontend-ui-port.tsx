import React from 'react';
import {createRoot} from 'react-dom/client';
import App from '../../src/App';
import {BusinessOSProvider} from '../../src/store/BusinessOSContext';
import {LiveBackendContext, type LiveBackendState} from '../../src/lib/liveBackendContext';
import {LiveShiftOpening} from '../../src/components/LiveShiftOpening';
import {InventoryImport} from '../../src/plugins/express-cashier/InventoryImport';
import '../../src/index.css';

const idle={status:'idle',data:null,error:null} as const;
const owner={uid:'synthetic-owner',name:'Fixture owner',email:'fixture@example.invalid',role:'OWNER' as const,branchId:'branch_valayapatty'};
const emptyLive = {
  role:'OWNER', aal:'aal1', authenticationMethod:'google_session', ownerTools:true,
  previewReadOnly:false, cashEnabled:false, canMutate:false, loading:false, sessionExpired:false,
  workspace:idle,billingMenu:idle,stock:idle,ownerReview:idle,recipeCosting:idle,staff:idle,
  movements:idle,financeRows:idle,receiptReadiness:idle,financeSummary:null,cashFlow:null,
  lastSyncedAt:null,billingMenuCount:null,stockSummary:null,financeEntryCount:null,error:null,
  token:async()=>null,refresh:async()=>{},logout:async()=>{},
} satisfies Partial<LiveBackendState>;

export function mount(mode:'dashboard'|'purchase'|'shift'|'shift-preview'){
  document.body.innerHTML='<div id="root"></div>';
  const root=createRoot(document.getElementById('root')!);
  if(mode==='shift'||mode==='shift-preview'){
    const calls:any[]=[]; (window as any).shiftCalls=calls;
    let active:string|undefined;
    const live=({...emptyLive,previewReadOnly:mode==='shift-preview',canMutate:mode==='shift',cashEnabled:true,
      workspace:{status:'ready',data:{history:[],version:'fixture',issue:'',held:0,bills:0,refunds:0,revenue:0,cost:0,receiptWorker:false,exchangeWorker:false},error:null},
      token:async()=>'synthetic-token'}) as LiveBackendState;
    root.render(<LiveBackendContext.Provider value={live}><BusinessOSProvider externalSession={owner}><LiveShiftOpening request={async(_token,payload)=>{
      calls.push(payload);
      if(payload.op==='state')return Response.json({ok:true,result:{sessionUser:{uid:owner.uid,branchId:owner.branchId},firstShiftZero:false,branches:[{id:owner.branchId}],activeShift:active?{id:active}:null}});
      if(payload.op!=='open')throw Error('Unexpected request');
      const openings=calls.filter(c=>c.op==='open');
      if(openings.length===1)return Response.json({ok:false},{status:503});
      if(JSON.stringify(openings[0].input)!==JSON.stringify(payload.input))throw Error('Changed pending request');
      active=(payload.input as any).requestId;
      return Response.json({ok:true,result:{id:active}});
    }}/></BusinessOSProvider></LiveBackendContext.Provider>);
  }else if(mode==='dashboard'){
    root.render(<LiveBackendContext.Provider value={emptyLive as LiveBackendState}><BusinessOSProvider externalSession={owner}><App/></BusinessOSProvider></LiveBackendContext.Provider>);
  }else{
    root.render(<main className="p-3"><InventoryImport purchaseOnly refresh={()=>{}} run={async(input?:unknown)=>{
      if(input!==undefined)throw Error('Fixture does not permit purchase posting');
      return {master:[{id:'ing_milk',name:'Milk',storageUnit:'ml',active:true}],vendors:[],lots:[],history:[],draftKey:'synthetic-ui-port'};
    }}/></main>);
  }
}
