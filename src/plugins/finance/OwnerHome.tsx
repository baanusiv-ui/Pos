import React, { useState } from 'react';
import { OpeningRegister } from '../express-cashier/OpeningRegister';
import { OwnerFinance } from './OwnerFinance';
import type { ServerCapabilities } from '../../lib/apiBase';

// Owner setup is independent of commercial shift opening.
export function OwnerHome({ token, logout, expressEnabled, manager=false, previewReadOnly=false, capabilities }: { manager?:boolean; token: () => Promise<string | null>; logout: () => void; expressEnabled: boolean; previewReadOnly?: boolean; capabilities?: ServerCapabilities }) {
  const [view, setView] = useState<'finance' | 'register' | 'dashboard'>(expressEnabled ? 'dashboard' : 'finance');
  const home=()=>setView('dashboard');
  if(view==='finance'&&!manager)return <>
    {expressEnabled&&<button onClick={home}>Back to dashboard</button>}
    <OwnerFinance readOnly={previewReadOnly} token={token} logout={logout} openRegister={expressEnabled?home:undefined}/>
  </>;
  return <OpeningRegister key={view} token={token} logout={logout} workspace={view==='dashboard'}
    previewReadOnly={previewReadOnly} capabilities={capabilities}
    register={!previewReadOnly?()=>setView('register'):undefined} back={view==='register'?home:undefined}
    openExpenses={manager?undefined:()=>setView('finance')}/>;
}
