import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.POS_BROWSER_TOOL_PATH);
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:4178/tests/browser/index.html');
 await page.evaluate(async()=>{
  const {mount}=await import('/tests/browser/premix.tsx');
  document.head.insertAdjacentHTML('beforeend','<style>body{font:16px system-ui;padding:32px;background:#faf8f4;color:#36221d}button,input,select{padding:10px;margin:6px;border-radius:8px;border:1px solid #ddd;background:white}button[aria-pressed=true]{background:#653721;color:white}fieldset{border:0}</style>');
  window.calls=[];
  const command=async(op,input)=>{
   window.calls.push([op,input]);
   if(op==='savePremixConfig')return {status:'saved'};
   if(op==='recipeDraftSnapshot')return {status:'ok',revision:'a'.repeat(64)};
   if(op==='premixFifoPreview')return {status:'preview',outputName:'Coffee Decoction',batchCostPaise:4000,costPerUnitPaise:5,issues:[]};
   if(op!=='premixRegister')throw Error('Unexpected request');
   return {status:'ok',enabled:true,drafts:[],lots:[],history:[],masters:['Coffee Decoction','Coffee powder','Water'].map((name,i)=>({name,id:'test_'+i,unit:i===1?'g':'ml',active:i!==0,classification:i?'RAW_MATERIAL':'SEMI_FINISHED',version:0,shelfLifeDays:1}))};
  };
  mount(command);
 });
 const click=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:10000});
 await click('Load register');await click('Prepare Coffee Decoction');
 await page.getByText(/Shelf life · 48 hours from production/).waitFor({timeout:10000});
 await page.screenshot({path:'premix-recipe.png',fullPage:true});
 await click('Save recipe draft');
 await page.getByText(/Recipe draft saved/).waitFor({timeout:10000});
 await click('Production Entry');
 await page.getByLabel('Batch SKU').fill('TEST_DECOCTION');
 await page.getByLabel('Output unit').selectOption('ml');
 await page.getByLabel('Measured usable output').fill('800');
 await click('Preview FIFO cost');
 await page.getByText(/Cost per ml/).waitFor({timeout:10000});
 await page.screenshot({path:'premix-entry.png',fullPage:true});
 const calls=await page.evaluate(()=>window.calls);
 assert.deepEqual(calls.map(c=>c[0]),['premixRegister','savePremixConfig','premixRegister','recipeDraftSnapshot','premixFifoPreview']);
 assert.deepEqual(calls[1][1].lines.map(l=>[l.quantity,l.unit]),[[250,'g'],[1250,'ml']]);
 assert.equal(calls[1][1].shelfLifeDays,2);
 assert.equal(calls[4][1].actualYieldQty,800);
}finally{await browser.close()}
