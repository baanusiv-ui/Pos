import {describe,expect,it,vi} from 'vitest';
vi.mock('../../lib/posApiClient',()=>({callCandidateOwnerAdmin:vi.fn(),callCandidateCashier:vi.fn()}));
import {callCandidateCashier} from '../../lib/posApiClient';
import {googlePurchaseRequest} from './OwnerAdmin';
import {registerOwnerIngredient} from './OwnerInventoryRegistration';

describe('owner inventory administration independent of cash billing',()=>{
 it('uses the existing signed purchase endpoint without a cash billing flag',async()=>{
  vi.mocked(callCandidateCashier).mockResolvedValueOnce(Response.json({ok:true,result:{token:'a'.repeat(64)}}));
  const input={draft:{ingredients:[],purchases:[['fixture']]}};
  expect(await googlePurchaseRequest(async()=> 'fixture-token',input)).toEqual({token:'a'.repeat(64)});
  expect(callCandidateCashier).toHaveBeenCalledWith('fixture-token',{op:'inventoryImport',input});
 });
 it('does not retry on a rejected purchase',async()=>{
  vi.mocked(callCandidateCashier).mockClear().mockResolvedValueOnce(Response.json({ok:false,code:'PREVIEW_READ_ONLY'},{status:403}));
  await expect(googlePurchaseRequest(async()=> 'fixture-token',{})).rejects.toThrow('PREVIEW_READ_ONLY');
  expect(callCandidateCashier).toHaveBeenCalledTimes(1);
 });
 it('only saves the server-reviewed ingredient once',async()=>{
  const item={id:'ing_fixture',name:'Fixture'};
  const command=vi.fn().mockResolvedValueOnce({status:'review',items:[item],added:[item],token:'signed'}).mockResolvedValueOnce({status:'saved',count:1});
  await registerOwnerIngredient(command,item);
  expect(command.mock.calls).toEqual([['reviewIngredientRegistration',{items:[item]}],['saveIngredientRegistration',{items:[item],token:'signed'}]]);
 });
 it('does not save if the server has not enabled ingredient registration',async()=>{
  const command=vi.fn().mockResolvedValueOnce({status:'not_configured'});
  await expect(registerOwnerIngredient(command,{})).rejects.toThrow('unavailable');
  expect(command).toHaveBeenCalledTimes(1);
 });
});
