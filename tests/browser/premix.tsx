import React from 'react';
import {createRoot} from 'react-dom/client';
import {PremixFifoReview} from '../../src/plugins/express-cashier/PremixFifoReview';
export function mount(command:(op:string,input?:unknown)=>Promise<any>){
 createRoot(document.querySelector('main')!).render(<PremixFifoReview command={command}/>);
}
