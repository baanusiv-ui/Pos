import {describe,it,expect} from 'vitest';
import {openingPaise,makeOpeningRequest,readOpeningRequest,validateOpeningState} from './shiftOpeningModel';
const id='11111111-1111-4111-8111-111111111111';
describe('explicit live shift opening',()=>{
 it('requires an explicitly entered nonnegative rupee amount and exact paise',()=>{
  expect(openingPaise('0')).toBe(0);
  expect(openingPaise('1.01')).toBe(101);
  expect(openingPaise('1000.50')).toBe(100050);
  for(const v of ['','-1','NaN','1.001','1e3','1000000.01'])expect(()=>openingPaise(v)).toThrow();
 });
 it('requires first opening zero and preserves an exact reusable request ID',()=>{
  expect(()=>makeOpeningRequest('1000','0',true,id)).toThrow(/first shift/);
  const request=makeOpeningRequest('0','0',true,id);
  expect(readOpeningRequest(JSON.stringify(request))).toEqual({cash:0,petty:0,requestId:id});
  expect(()=>readOpeningRequest('{"cash":1,"petty":0}')).toThrow();
  expect(()=>readOpeningRequest(JSON.stringify({...request,cash:-1}))).toThrow();
 });
 it('checks owner/outlet scope and server readiness before offering opening',()=>{
  const state={sessionUser:{uid:'owner',branchId:'branch'},firstShiftZero:false,branches:[{id:'branch'}]};
  expect(validateOpeningState(state,{uid:'owner',branchId:'branch'})).toEqual(state);
  expect(()=>validateOpeningState(state,{uid:'other',branchId:'branch'})).toThrow();
  expect(()=>validateOpeningState({...state,commercialOpeningAt:'2027-01-01'},{uid:'owner',branchId:'branch'})).toThrow();
  expect(()=>validateOpeningState({...state,firstShiftZero:undefined},{uid:'owner',branchId:'branch'})).toThrow();
 });
});
