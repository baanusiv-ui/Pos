import React from 'react';
import {createRoot} from 'react-dom/client';
import App from '../../src/App';
import {BusinessOSProvider} from '../../src/store/BusinessOSContext';
import {LiveBackendContext, type LiveBackendState} from '../../src/lib/liveBackendContext';
import {LiveShiftOpening} from '../../src/components/LiveShiftOpening';
import {ReceiptDeliverySummary,type Summary} from '../../src/components/ReceiptDeliverySummary';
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

export function mount(mode:'dashboard'|'purchase'|'shift'|'shift-preview'|'receipt'){
  document.body.innerHTML='<div id="root"></div>';
  const root=createRoot(document.getElementById('root')!);
  if(mode==='receipt'){
    const calls:string[]=[];(window as any).receiptCalls=calls;
    const caps={googleOnly:true,cashRelease:true,purchaseAmendmentEnabled:false,websiteMenuSyncEnabled:true,metaReceiptsEnabled:false,pbosExchangeEnabled:false};
    const evidence:Summary={source:'POS_RECEIPT_LEDGER',dispatchEnabled:false,total:2,counts:{queued:0,claimed_review:1,accepted:1,sent:0,delivered:0,read:0,failed:0,rejected:0,suppressed:0,review:0},orphaned:0,reviewRequired:true};
    const request:typeof import('../../src/lib/posApiClient').callCandidateOwnerAdmin<Summary>=async(_token,op,input,signal)=>{
      calls.push(op);if(op!=='receiptDeliverySummary'||input!==undefined)throw Error('Fixture forbids receipt writes');
      if(calls.length===1)return {status:200,body:{ok:true,result:evidence}};
      if(calls.length===2)return {status:200,body:{ok:true,result:{...evidence,dispatchEnabled:true}}};
      if(calls.length===3)return {status:200,body:{ok:true,result:{...evidence,reviewRequired:false}}};
      await new Promise(resolve=>setTimeout(resolve,400));
      (window as any).receiptAborted=signal?.aborted;
      return {status:200,body:{ok:true,result:evidence}};
    };
    function ReceiptFixture(){
      const [preview,setPreview]=React.useState(false);
      const [expired,setExpired]=React.useState(false);
      const live={...emptyLive,capabilities:caps,previewReadOnly:preview,sessionExpired:expired,token:async()=>'synthetic-token'} as LiveBackendState;
      return <BusinessOSProvider externalSession={owner}><LiveBackendContext.Provider value={live}><button onClick={()=>setPreview(v=>!v)}>Toggle preview</button><button onClick={()=>setExpired(v=>!v)}>Toggle expiry</button><ReceiptDeliverySummary request={request}/></LiveBackendContext.Provider></BusinessOSProvider>;
    }
    root.render(<ReceiptFixture/>);
  }else if(mode==='shift'||mode==='shift-preview'){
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
