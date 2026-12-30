import React from 'react';
import {createRoot} from 'react-dom/client';
import App from '../../src/App';
import {BusinessOSProvider} from '../../src/store/BusinessOSContext';
import {LiveBackendContext, type LiveBackendState} from '../../src/lib/liveBackendContext';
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

export function mount(mode:'dashboard'|'purchase'){
  document.body.innerHTML='<div id="root"></div>';
  const root=createRoot(document.getElementById('root')!);
  if(mode==='dashboard'){
    root.render(<LiveBackendContext.Provider value={emptyLive as LiveBackendState}><BusinessOSProvider externalSession={owner}><App/></BusinessOSProvider></LiveBackendContext.Provider>);
  }else{
    root.render(<main className="p-3"><InventoryImport purchaseOnly refresh={()=>{}} run={async(input?:unknown)=>{
      if(input!==undefined)throw Error('Fixture does not permit purchase posting');
      return {master:[{id:'ing_milk',name:'Milk',storageUnit:'ml',active:true}],vendors:[],lots:[],history:[],draftKey:'synthetic-ui-port'};
    }}/></main>);
  }
}
