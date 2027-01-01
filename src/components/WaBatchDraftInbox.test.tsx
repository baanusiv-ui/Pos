import React from 'react';
import {renderToString} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {WaBatchDraftInbox,validatedWaBatchDrafts} from './WaBatchDraftInbox';
const draft={key:'wa-batch-'+'a'.repeat(32),recipeLabel:'Coffee Decoction',plannedQty:500,actualQty:450,unit:'ml',preparedAt:'2027-01-01T04:30:00Z',expiresAt:'2027-01-03T04:30:00Z',receivedAt:'2027-01-01T04:31:00Z',status:'PENDING_OWNER_REVIEW'};
const ready=(drafts:unknown[])=>({status:'ready',postingEnabled:false,drafts});
describe('WhatsApp production draft owner screen',()=>{
 it('renders a refresh-only inbox with no save or post control',()=>{const html=renderToString(<WaBatchDraftInbox token={async()=>null}/>);expect(html).toContain('Refresh WhatsApp batches');expect(html).toContain('No stock, sales or finance is posted');expect(html).not.toContain('Save batch');});
 it('accepts the server draft shape',()=>expect(validatedWaBatchDrafts(ready([draft]))).toEqual([draft]));
 it('rejects duplicate references, invalid measurements and posting-enabled payloads',()=>{expect(validatedWaBatchDrafts(ready([draft,draft]))).toBeNull();expect(validatedWaBatchDrafts(ready([{...draft,actualQty:900}]))).toBeNull();expect(validatedWaBatchDrafts({...ready([draft]),postingEnabled:true})).toBeNull();});
 it('distinguishes disabled and unavailable from an empty ready inbox',()=>{expect(validatedWaBatchDrafts({status:'disabled',drafts:[]})).toBeNull();expect(validatedWaBatchDrafts(ready([]))).toEqual([]);});
});

it('accepts only the exact draft and balanced FIFO review',async()=>{
 const {validatedWaBatchReview}=await import('./WaBatchDraftInbox');
 const d=validatedWaBatchDrafts(ready([draft]))![0];
 const review={...draft,status:'review_only',postingEnabled:false,recipeId:'recipe',recipeVersion:2,rawCostPaise:1500,wasteCostPaise:150,outputValuePaise:1350,journalDebitPaise:1500,journalCreditPaise:1500,consumed:[{lotId:'lot',ingredientId:'powder',quantity:100,costPaise:1500}]};
 expect(validatedWaBatchReview(review,d)).toMatchObject({recipeVersion:2,rawCostPaise:1500});
 expect(validatedWaBatchReview({...review,actualQty:449},d)).toBeNull();
 expect(validatedWaBatchReview({...review,journalCreditPaise:1499},d)).toBeNull();
 expect(validatedWaBatchReview({...review,postingEnabled:true},d)).toBeNull();
});

it('requires explicit server release plus exact signed review before allowing save',async()=>{
 const {validatedWaBatchReview}=await import('./WaBatchDraftInbox');
 const d=validatedWaBatchDrafts(ready([draft]))![0];
 const r={...draft,status:'review_only',postingEnabled:false,recipeId:'recipe',recipeVersion:2,rawCostPaise:1500,wasteCostPaise:150,outputValuePaise:1350,journalDebitPaise:1500,journalCreditPaise:1500,consumed:[{lotId:'lot',ingredientId:'powder',quantity:100,costPaise:1500}],confirmationAvailable:true,reviewToken:'1798778000:'+'a'.repeat(64),snapshotHash:'b'.repeat(64)};
 expect(validatedWaBatchReview(r,d)?.confirmationAvailable).toBe(true);
 expect(validatedWaBatchReview({...r,reviewToken:'bad'},d)?.confirmationAvailable).toBe(false);
 expect(validatedWaBatchReview({...r,confirmationAvailable:false},d)?.reviewToken).toBeUndefined();
});
