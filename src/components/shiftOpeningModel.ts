export type ShiftOpeningRequest = {cash:number; petty:number; requestId:string};
export type OpeningState = {
  sessionUser?:{uid:string;branchId:string};
  activeShift?:{id:string}|null;
  firstShiftZero?:boolean;
  commercialOpeningAt?:string;
  branches?:{id:string;pettyCashFloatPaise?:number}[];
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const openingKey=(uid:string,branchId:string)=>'express_pending_shift:'+uid+':'+branchId;
export function openingPaise(value:string):number {
  const text=value.trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(text))throw Error('Enter each counted amount in rupees, with up to two decimal places.');
  const [whole,decimal='']=text.split('.');
  const paise=Number(whole)*100+Number(decimal.padEnd(2,'0'));
  if(!Number.isSafeInteger(paise)||paise<0||paise>100000000)throw Error('Opening amount is outside the permitted range.');
  return paise;
}
export function validateOpeningState(state:OpeningState,scope:{uid:string;branchId:string}){
  if(state?.sessionUser?.uid!==scope.uid||state.sessionUser.branchId!==scope.branchId||typeof state.firstShiftZero!=='boolean'||
    !Array.isArray(state.branches)||!state.branches.some(b=>b.id===scope.branchId))
    throw Error('Register identity or opening readiness could not be verified. Sign in again or refresh.');
  if(state.activeShift!=null&&(typeof state.activeShift.id!=='string'||!state.activeShift.id))throw Error('Register status is unavailable.');
  if(state.commercialOpeningAt)throw Error('Commercial opening is not yet available.');
  return state;
}
export function makeOpeningRequest(cash:string,petty:string,firstShiftZero:boolean,requestId:string):ShiftOpeningRequest {
  const result={cash:openingPaise(cash),petty:openingPaise(petty),requestId};
  if(!uuid.test(requestId))throw Error('Invalid request identity.');
  if(firstShiftZero&&(result.cash!==0||result.petty!==0))throw Error('The first shift must open at zero. Do not record an opening amount here.');
  return result;
}
export function readOpeningRequest(raw:string):ShiftOpeningRequest {
  let v:any;
  try{v=JSON.parse(raw)}catch{throw Error('Saved opening request could not be verified. Do not submit a new shift.');}
  if(!v||Object.keys(v).sort().join(',')!=='cash,petty,requestId'||!uuid.test(v.requestId)||
     ![v.cash,v.petty].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000))
     throw Error('Saved opening request could not be verified. Do not submit a new shift.');
  return v;
}
