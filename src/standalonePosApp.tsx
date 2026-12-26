import {OwnerAdmin,adminRequest} from './plugins/express-cashier/OwnerAdmin';
import {createGoogleOwnerBrowser,googleReason} from '../supabase-runtime/google-owner-browser.mjs';
import {showOwnerPreview,showVerifiedOwnerAdministration} from './ownerPreview';
import {OpeningRegister} from './plugins/express-cashier/OpeningRegister';
import {OwnerHome} from './plugins/finance/OwnerHome';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createCandidateBrowserClient} from '../supabase-runtime/browser.mjs';
import {beginGoogleSignIn,completeGoogleCallback} from '../supabase-runtime/google-login.mjs';
import {
 API_BASE_URL,
 APPROVED_POS_ORIGINS,
 BackendConnectionError,
 CONFIGURED_VITE_API_BASE_URL,
 apiUrl,
 currentOrigin,
 describeApiTarget,
 describeGoogleOwnerError,
 describeSessionHttpError,
 fetchCandidateConfig,
 type ConnectionFailure,
 type ServerCapabilities,
} from './lib/apiBase';
import brandLogo from './assets/images/paanagam_brand_logo_1795600408911.jpg';
import type {Language} from './types/domain';
import './supabase-candidate.css';

type Client=ReturnType<typeof createCandidateBrowserClient>;
type Access={ownerEnrollment?:boolean;enroll?:boolean;pending?:boolean;expressEnabled?:boolean;previewReadOnly?:boolean;ok:boolean;role?:string;aal?:string};
const verifiedError='Authentication or verification failed. Check your credentials or contact the administrator.';
class MfaFailure extends Error {}
const expired='Session expired. Please sign in again.';
type Factor={id:string;status:string;factor_type?:string};
type SessionResult={session:{access_token:string;expires_at?:number}|null};
type AuthResponse<T>={data:T|null;error?:unknown};

async function checked<T>(request:()=>Promise<AuthResponse<T>>,message:string):Promise<AuthResponse<T>>{
 try{
  const result=await request();
  if(result.error)throw result.error;
  return result;
 }catch(error){
  const failure=error as {status?:number;code?:string};
  throw new MfaFailure(failure?.status===401||['session_not_found','refresh_token_not_found','session_expired'].includes(failure?.code??'')?expired:message);
 }
}

const dailyOwnerKey='paanagam-pos-google-owner-v1';
const dailyOwnerDateKey='paanagam-pos-google-owner-date-v1';
const productionDailyLogin=()=>location.origin==='https://pos.96degree.co.in';
const istDay=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
function dailyOwnerStorage(){
 const storage=localStorage;
 if(storage.getItem(dailyOwnerDateKey)!==istDay()){
  for(const key of Object.keys(storage))if(key===dailyOwnerKey||key.startsWith(dailyOwnerKey+'-'))storage.removeItem(key);
  storage.removeItem(dailyOwnerDateKey);
 }
 return storage;
}

const rememberKey='paanagam-pos-private-browser-v1';
function privateBrowserStorage(ownerPreview:boolean){
 try{
  if(ownerPreview&&localStorage.getItem(rememberKey)==='yes')return localStorage;
 }catch{/* storage blocked: keep tab-only behavior */}
 return sessionStorage;
}
function changePrivateBrowser(remember:boolean){
 try{
  if(remember)localStorage.setItem(rememberKey,'yes');
  else localStorage.removeItem(rememberKey);
  location.reload();
 }catch{throw new MfaFailure('Browser storage is unavailable. Use normal sign-in.');}
}

function BrandBar({language,setLanguage,subtitle}:{language:Language;setLanguage:(l:Language)=>void;subtitle:string}){
 const ta=language==='ta';
 return <div className="auth-brand">
  <div className="auth-brand-id">
   <img src={brandLogo} alt="Paanagam Café" width={40} height={40} className="auth-logo"/>
   <div>
    <h1 className="auth-title">{ta?'பானகம் POS':'Paanagam POS'}</h1>
    <p className="auth-sub">{subtitle}</p>
   </div>
  </div>
  <button type="button" className="auth-lang" onClick={()=>setLanguage(ta?'en':'ta')}>{ta?'English':'தமிழ்'}</button>
 </div>;
}

function CandidateAuth({client,googlePreview,ownerPreview,remembered,capabilities}:{client:Client;googlePreview:boolean;ownerPreview:boolean;remembered:boolean;capabilities?:ServerCapabilities}){
 const verifying=useRef(false);
 const generation=useRef(0);
 const [language,setLanguage]=useState<Language>('en');
 const ta=language==='ta';
 const [signed,setSigned]=useState(false),[revision,setRevision]=useState(0),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState('Checking session…'),[busy,setBusy]=useState(false),[access,setAccess]=useState<Access|null>(null),[factor,setFactor]=useState(''),[code,setCode]=useState('');
 const [qr,setQr]=useState('');
 const [ready,setReady]=useState(false);
 const [needsPassword,requirePassword]=useState(false);
 const [invite,setInvite]=useState(''),[newPassword,change]=useState(''),[secret,setSecret]=useState('');
 const token=useCallback(async()=>{const r=await client.auth.getSession();return r.error?null:r.data.session?.access_token??null;},[client]);

 useEffect(()=>{
  let active=true;
  const {data:{subscription}}=client.auth.onAuthStateChange((event:string,session:unknown)=>{if(active){if(event==='SIGNED_OUT'||!session){generation.current++;requirePassword(false);setSecret('');setQr('');setAccess(null);setCode('');setFactor('');setSigned(false);}else{setSigned(true);if(!verifying.current&&(event==='SIGNED_IN'||event==='MFA_CHALLENGE_VERIFIED'))setRevision(x=>x+1);}}});
  void(async()=>{
   try{
    await completeGoogleCallback(client,location,history,'',googlePreview);
    const r=await client.auth.getSession();if(r.error)throw r.error;if(active){setSigned(Boolean(r.data.session));setMessage('');}
   }catch{if(active)setMessage(verifiedError);}finally{if(active)setReady(true);}
  })();
  return()=>{active=false;subscription.unsubscribe();};
 },[client,googlePreview]);

 useEffect(()=>{
  let alive=true;setAccess(null);if(!signed)return;
  const initial=generation.current;
  void(async()=>{
   try{
    const t=await token();if(!t){if(alive)setMessage(expired);return;}
    const r=await fetch(apiUrl('/api/candidate/session'),{cache:'no-store',credentials:'include',headers:{Authorization:'Bearer '+t}});
    const ct=r.headers.get('content-type')||'';
    const v=(ct.includes('application/json')?await r.json():{}) as Access;
    if(alive&&initial===generation.current&&!verifying.current){
     if(r.ok&&v.ok&&(!ownerPreview||(v.role==='OWNER'&&v.aal==='aal2'))){setAccess(v);setMessage('');}
     else{
      setAccess({ok:false,ownerEnrollment:r.status===403&&v.ok===false&&v.ownerEnrollment===true,enroll:v.enroll,pending:v.pending});
      if(!v.ownerEnrollment&&!v.pending&&!r.ok)setMessage(describeSessionHttpError(r.status,ta));
     }
    }
   }catch{
    if(alive&&initial===generation.current){
     setAccess({ok:false});
     setMessage(ta?'அமர்வு சரிபார்ப்பு சேவையைத் தொடர்புகொள்ள முடியவில்லை (CORS/Network).':'Could not reach /api/candidate/session (network or CORS error).');
    }
   }
  })();
  return()=>{alive=false;};
 },[signed,revision,token,ownerPreview]);

 const action=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();}catch(error){setMessage(error instanceof MfaFailure?error.message:verifiedError);}finally{setBusy(false);}};
 const login=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{const r=await client.auth.signInWithPassword({email:email.trim(),password});setPassword('');if(r.error)throw r.error;});};
 const googleLogin=()=>void action(async()=>{
  if(!googlePreview)throw Error('Google login unavailable');
  const redirectPath=window.location.pathname==='/'?'/':'/supabase-candidate.html';
  await beginGoogleSignIn(client,window.location.origin,redirectPath);
 });
 const accept=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{
  const response=await fetch('https://dmazzhiyljwxwthkzsuv.supabase.co/functions/v1/pos-staff-claim',{
   method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:invite.trim()})});
  setInvite('');
  const result=await response.json();
  if(!response.ok)throw Error();
  if(result.existing){change('');setMessage('Invitation claimed. Sign in with your existing account.');return;}
  if(!result.hash)throw Error();
  const verified=await client.auth.verifyOtp({type:'invite',token_hash:result.hash});
  if(verified.error)throw verified.error;
  requirePassword(true);
  setMessage('Choose a new password to finish setup.');
 });};
 const savePassword=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{
  const update=await client.auth.updateUser({password:newPassword});
  change('');
  if(update.error){setMessage('Password setup failed. Keep this tab open and retry password setup.');return;}
  requirePassword(false);setMessage('Password set. Owners and managers must now set up an authenticator; cashiers and inventory staff wait for owner activation.');
 });};
 const beginMfa=()=>void action(async()=>{
  const attempt=generation.current;
  const session=await checked<SessionResult>(()=>client.auth.getSession(),'Unable to check your session. Try again.');
  const current=session.data?.session;
  if(!current?.access_token||(current.expires_at!=null&&current.expires_at*1000<=Date.now()))throw new MfaFailure(expired);
  const r=await checked<{totp?:Factor[];all?:Factor[]}>(()=>client.auth.mfa.listFactors(),'Could not load authenticators. Check your connection and retry.');
  if(attempt!==generation.current)throw new MfaFailure(expired);
  const {totp,all}=r.data??{};
  if(!Array.isArray(totp)&&!Array.isArray(all))throw new MfaFailure('Invalid authenticator response. Try again.');
  const ids=new Set<string>();
  for(const f of Array.isArray(totp)?totp:[]){
   if(f?.status==='verified'&&(f.factor_type===undefined||f.factor_type==='totp')&&typeof f.id==='string'&&f.id.trim())ids.add(f.id);
  }
  for(const f of Array.isArray(all)?all:[]){
   if(f?.status==='verified'&&f.factor_type==='totp'&&typeof f.id==='string'&&f.id.trim())ids.add(f.id);
  }
  const [verified]=ids;
  if(verified){setFactor(verified);return;}
  const setup=access?.ownerEnrollment===true;
  if((setup||(!ownerPreview&&access?.enroll))&&Array.isArray(totp)&&Array.isArray(all)){
   if(setup){
    const response=await fetch(apiUrl('/api/candidate/session'),{cache:'no-store',credentials:'include',headers:{Authorization:'Bearer '+current.access_token}});
    if(response.status===401)throw new MfaFailure(expired);
    const permission=await response.json() as Access;
    if(response.status!==403||permission.ok!==false||permission.ownerEnrollment!==true)
     throw new MfaFailure('Authenticator setup is no longer authorized. Sign in again.');
    if(attempt!==generation.current||await token()!==current.access_token)throw new MfaFailure(expired);
   }
   const enrollment=await checked<{id:string;totp:{secret:string;qr_code:string}}>(
    ()=>client.auth.mfa.enroll({factorType:'totp',issuer:'Paanagam POS',friendlyName:'POS '+crypto.randomUUID()}),
    'Authenticator setup failed. Retry or contact the administrator.');
   if(attempt!==generation.current)throw new MfaFailure(expired);
   const details=enrollment.data?.totp;
   if(!enrollment.data?.id||!details?.secret)throw new MfaFailure('Authenticator setup failed. Try again.');
   if(details.qr_code?.startsWith('data:image/svg+xml;utf-8,')){
    const svg=details.qr_code.slice('data:image/svg+xml;utf-8,'.length);
    setQr('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg));
   }
   setSecret(details.secret);setFactor(enrollment.data.id);return;
  }
  throw new MfaFailure('No verified TOTP authenticator found. Check the signed-in account or contact the administrator.');
 });
 const verifyMfa=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{
  if(!factor||!/^\d{6}$/.test(code))throw new MfaFailure('Enter a six-digit code.');
  const attempt=++generation.current;
  verifying.current=true;
  setCode('');
  try{
   await checked(()=>client.auth.mfa.challengeAndVerify({factorId:factor,code}),'Authenticator verification failed. Check the code and retry.');
   setSecret('');setQr('');
   const refreshed=await checked<SessionResult>(()=>client.auth.refreshSession(),'Session refresh failed. Sign in again.');
   const t=refreshed.data?.session?.access_token;
   if(!t||attempt!==generation.current)throw new MfaFailure(expired);
   const level=await checked<{currentLevel:string|null}>(()=>client.auth.mfa.getAuthenticatorAssuranceLevel(t),'Unable to confirm MFA assurance. Sign in again.');
   if(level.data?.currentLevel!=='aal2')throw new MfaFailure('AAL2 verification incomplete. Sign in again.');
   let res:Response,v:Access;
   try{
    res=await fetch(apiUrl('/api/candidate/session'),{cache:'no-store',credentials:'include',headers:{Authorization:'Bearer '+t}});
    v=await res.json();
   }catch{throw new MfaFailure('Outlet authorization service unavailable. Retry sign-in.');}
   if(attempt!==generation.current||res.status===401)throw new MfaFailure(expired);
   if(res.status>=500)throw new MfaFailure('Outlet authorization service unavailable. Retry sign-in.');
   if(!ownerPreview&&v.pending){setAccess({ok:false,pending:true});setFactor('');return;}
   if(!res.ok||!v.ok||v.aal!=='aal2'||(ownerPreview&&v.role!=='OWNER'))throw new MfaFailure('Access denied for this outlet. Check your account with the administrator.');
   setFactor('');setAccess(v);
  }finally{verifying.current=false;}
 });};
 const signout=()=>void action(async()=>{setAccess(null);setCode('');setFactor('');setSecret('');setQr('');const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;setSigned(false);setAccess(null);setFactor('');});

 if(needsPassword&&signed)return <main className="auth" lang={language}>
  <BrandBar language={language} setLanguage={setLanguage} subtitle={ta?'பணியாளர் கடவுச்சொல்':'Set staff password'}/>
  <form onSubmit={savePassword}><label>{ta?'புதிய கடவுச்சொல் (குறைந்தது 12 எழுத்துகள்)':'New password (at least 12 characters)'}<input type="password" minLength={12} maxLength={72} autoComplete="new-password" required value={newPassword} onChange={e=>change(e.target.value)}/></label>
  <button disabled={busy}>{ta?'சேமி':'Save password'}</button></form><p role="status">{message}</p></main>;
 if(access?.ok&&access.role==='OWNER'&&access.aal==='aal2')return <OwnerHome token={token} logout={signout} expressEnabled={access.expressEnabled===true} previewReadOnly={access.previewReadOnly===true} capabilities={capabilities}/>;
 if(access?.ok&&access.expressEnabled&&access.role==='BRANCH_MANAGER'&&access.aal==='aal2')return <OwnerHome manager token={token} logout={signout} expressEnabled previewReadOnly={access.previewReadOnly===true} capabilities={capabilities}/>;
 if(access?.ok&&access.expressEnabled)return <OpeningRegister token={token} logout={signout} previewReadOnly={access.previewReadOnly===true} capabilities={capabilities}/>;

 return <main className="auth" lang={language}>
  <BrandBar language={language} setLanguage={setLanguage} subtitle={ta?'வலையப்பட்டி · பானகம் கஃபே':'Valayapatty · Paanagam Café'}/>
  <p className="notice">{ownerPreview?(ta?'உரிமையாளர் கணக்கு · சரிபார்க்கப்பட்ட கொள்முதல் மற்றும் நிர்வாகம்.':'Verified owner access for purchases and administration.'):(ta?'உறுதிப்படுத்தப்பட்ட பதிவுகள் உண்மையான கணக்குகளை மாற்றும்.':'Confirmed entries update authoritative records.')}</p>
  {!signed?<>{ownerPreview&&ready&&<label><input type="checkbox" checked={remembered} disabled={busy} onChange={e=>{const selected=e.target.checked;void action(async()=>changePrivateBrowser(selected));}}/> {ta?'இந்த தனிப்பட்ட உலாவியில் உள்நுழைந்திரு':'Keep me signed in on this private browser'}</label>}
  {googlePreview&&<><button type="button" disabled={busy} onClick={googleLogin}>{ta?'Google மூலம் தொடரவும்':'Continue with Google'}</button><p className="notice">{ta?'அங்கீகரிக்கப்பட்ட POS கணக்கைப் பயன்படுத்தவும்.':'Use your approved POS account. Existing server-side verification remains enforced.'}</p></>}
  <form onSubmit={login}><label>{ta?'மின்னஞ்சல்':'Email'}<input required autoComplete="username" type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>{ta?'கடவுச்சொல்':'Password'}<input required autoComplete="current-password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button disabled={busy}>{ta?'உள்நுழை':'Sign in'}</button></form>
  <details><summary>{ta?'அழைப்பை ஏற்கவும்':'Accept invitation'}</summary>
  <form onSubmit={accept}><label>{ta?'தனிப்பட்ட அழைப்பு குறியீடு':'Private invitation code'}<input autoComplete="off" required pattern="[a-f0-9]{64}" value={invite} onChange={e=>setInvite(e.target.value)}/></label>
  <p className="notice">{ta?'ஏற்கனவே உள்ள கணக்குகள் தற்போதைய கடவுச்சொல்லை வைத்திருக்கும்.':'Existing accounts keep their current password.'}</p><button disabled={busy}>{ta?'அழைப்பை ஏற்றுக்கொள்':'Accept invitation'}</button></form></details></>:
  <><button disabled={busy} onClick={signout}>{ta?'வெளியேறு':'Sign out'}</button>
   {!access?.pending&&<button disabled={busy||!!factor} onClick={beginMfa}>{access?.ownerEnrollment?(ta?'அங்கீகாரி அமைக்கவும்':'Set up authenticator'):access?.enroll?(ta?'அங்கீகாரி அமை / சரிபார்':'Set up or verify authenticator'):(ta?'அங்கீகாரி சரிபார்':'Verify existing authenticator')}</button>}
  {qr&&<img src={qr} alt="Scan this QR code with your authenticator app" width={220} height={220}/>}
  {secret&&<p>{ta?'இந்தத் தனியுரிமை குறியீட்டை அங்கீகாரி செயலியில் உள்ளிடவும்: ':'Enter this private setup key in your authenticator app. '}<code>{secret}</code></p>}
  {factor&&<form onSubmit={verifyMfa}><label>{ta?'ஆறு இலக்க குறியீடு':'Six-digit authenticator code'}<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/></label><button disabled={busy}>{ta?'MFA சரிபார்':'Verify MFA'}</button></form>}
  {access?.ok?<p>{ta?'சரிபார்க்கப்பட்ட அணுகல்':'Verified POS membership'}: {access.role} · {access.aal}</p>:<p>{access?.pending?(ta?'அமைப்பு முடிந்தது. உரிமையாளர் செயல்படுத்திய பின் மீண்டும் உள்நுழையவும்.':'Setup complete. Sign out and sign in again after the owner activates your access.'):(ta?'உரிமையாளர்கள் மற்றும் மேலாளர்கள் அங்கீகாரியைச் சரிபார்க்க வேண்டும்.':'Owners and managers must verify their authenticator to continue.')}</p>}
  </>}
  <p role="status">{message}</p>
 </main>;
}

type GoogleId={
 initialize:(opts:{client_id:string;nonce:string;auto_select:false;callback:(r:{credential:string})=>void})=>void;
 renderButton:(target:HTMLElement,opts:Record<string,string>)=>void;
 disableAutoSelect:()=>void;
};
const identity=()=> (window as Window & {google?:{accounts:{id:GoogleId}}}).google?.accounts.id;

function GoogleOwner({client,clientId,capabilities}:{client:Client;clientId:string;capabilities?:ServerCapabilities}){
 const [language,setLanguage]=useState<Language>('en');
 const ta=language==='ta';
 const [reason,setReason]=useState("SESSION_CHECK");
 const target=useRef<HTMLDivElement>(null);
 const [state,setState]=useState<'checking'|'login'|'dashboard'|'admin'|'error'>('checking');
 const [cashEnabled,enableCash]=useState(false);
 const [cashier,showCashier]=useState(false);
 const [ownerTools,enableTools]=useState(false);
 const [previewReadOnly,setPreviewReadOnly]=useState(false);

 useEffect(()=>{
  if(state==='admin'||(state==='dashboard'&&ownerTools))showVerifiedOwnerAdministration(state==='dashboard'&&cashEnabled);
  else showOwnerPreview(false);
  return ()=>showOwnerPreview(false);
 },[state,ownerTools,cashEnabled]);

 const epoch=useRef(0);
 const token=useCallback(async()=>{
  if(productionDailyLogin()&&localStorage.getItem(dailyOwnerDateKey)!==istDay())return null;
  const r=await client.auth.getSession();
  return r.error?null:r.data.session?.access_token??null;
 },[client]);
 const logout=useCallback(async()=>{
  setReason("SESSION_CHECK");
  showCashier(false);
  epoch.current++;
  setState('checking');
  identity()?.disableAutoSelect();
  try{
   const result=await client.auth.signOut({scope:'local'});
   if(productionDailyLogin())localStorage.removeItem(dailyOwnerDateKey);
   setState(result.error?'error':'login');
  }catch{setState('error');}
 },[client]);
 const verify=useCallback(async()=>{
  const attempt=++epoch.current;
  try{
   const t=await token();
   if(attempt!==epoch.current)return;
   if(!t){if(productionDailyLogin()&&localStorage.getItem(dailyOwnerDateKey)!==istDay()){await logout();return;}setState('login');return;}
   const r=await fetch(apiUrl('/api/candidate/session'),{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'include'});
   const a=await r.json();
   if(attempt!==epoch.current)return;
   if(!r.ok||a.ok!==true||a.authenticationMethod!=='google_session'||a.role!=='OWNER'||a.aal!=='aal1'||a.expressEnabled!==true){
    if(r.status===403&&client.auth.mfa){
     const assurance=await client.auth.mfa.getAuthenticatorAssuranceLevel(t);
     if(attempt!==epoch.current)return;
     if(assurance.data?.currentLevel==='aal2'){
      const grant=await adminRequest(token,'session').catch(()=>null);
      if(attempt!==epoch.current)return;
      if(grant?.role==='OWNER'&&grant.aal==='aal2'){setState('admin');return}
     }
    }
    await logout();return;
   }
   const isPreviewReadOnly=a.previewReadOnly===true;
   setPreviewReadOnly(isPreviewReadOnly);
   enableCash(!isPreviewReadOnly&&a.cashRelease===true);
   enableTools(a.ownerTools===true);
   setState('dashboard');
  }catch(err){
   if(attempt===epoch.current){
    setReason(err instanceof TypeError?'NETWORK':'SESSION_CHECK');
    setState('error');
   }
  }
 },[token,logout]);

 useEffect(()=>{
  void verify();
  const {data:{subscription}}=client.auth.onAuthStateChange((event:string)=>{
   if(event==='SIGNED_OUT'){epoch.current++;setState('login');}
   if(event==='TOKEN_REFRESHED')queueMicrotask(()=>void verify());
  });
  return ()=>{epoch.current++;subscription.unsubscribe();};
 },[client,verify]);

 useEffect(()=>{
  if(state!=='dashboard'&&state!=='admin')return;
  const refresh=()=>void verify();
  const timer=setInterval(refresh,60000);
  window.addEventListener('pageshow',refresh);
  window.addEventListener('focus',refresh);
  return ()=>{clearInterval(timer);window.removeEventListener('pageshow',refresh);window.removeEventListener('focus',refresh);};
 },[state,verify]);

 useEffect(()=>{
  if(state!=='login')return;
  let active=true,submitted=false;
  const fail=(code:string)=>{if(active){setReason(code);setState('error');}};
  const timeout=window.setTimeout(()=>fail('GIS_TIMEOUT'),20000);
  const gis=document.createElement('script');
  const start=async()=>{
   try{
    const broker=createGoogleOwnerBrowser({client,apiBaseUrl:API_BASE_URL});
    const {nonce}=await broker.prepare();
    if(!active||!target.current)return;
    const api=identity();
    if(!api)throw Error();
    api.initialize({client_id:clientId,nonce,auto_select:false,callback:async result=>{
     if(!active||submitted)return;
     submitted=true;
     try{await broker.acceptCredential(result?.credential);if(productionDailyLogin())localStorage.setItem(dailyOwnerDateKey,istDay());if(active)await verify();}
     catch(error){fail(googleReason(error,'CALLBACK_INVALID'));}
    }});
    target.current.replaceChildren();
    api.renderButton(target.current,{type:'standard',text:'continue_with',theme:'outline',size:'large'});
    window.clearTimeout(timeout);
   }catch(error){fail(googleReason(error,'GIS_INIT'));}
  };
  if(identity())void start();
  else{
   gis.src='https://accounts.google.com/gsi/client';
   gis.onload=()=>void start();
   gis.onerror=()=>fail('GIS_LOAD');
   document.head.append(gis);
  }
  return ()=>{active=false;window.clearTimeout(timeout);gis.remove();};
 },[state,client,clientId,verify]);

 if(state==='admin')return <OwnerAdmin token={token} logout={logout} previewReadOnly={previewReadOnly} capabilities={capabilities}/>;
 if(state==='dashboard'&&cashEnabled&&!previewReadOnly&&cashier)return <OpeningRegister key="cash" cashOnly token={token} logout={logout} back={()=>showCashier(false)} previewReadOnly={false} capabilities={capabilities}/>;
 if(state==='dashboard')return <OpeningRegister key="dashboard" register={cashEnabled&&!previewReadOnly?()=>showCashier(true):undefined} googleDashboard workspace token={token} logout={logout} ownerTools={ownerTools} previewReadOnly={previewReadOnly} capabilities={capabilities}/>;

 return <main className="auth" lang={language}>
  <BrandBar language={language} setLanguage={setLanguage} subtitle={ta?'வலையப்பட்டி · உரிமையாளர் டாஷ்போர்டு':'Valayapatty · Owner dashboard'}/>
  <p className="notice">{ta?'அங்கீகரிக்கப்பட்ட Google கணக்கைப் பயன்படுத்தி உள்நுழையவும்.':'Sign in with your approved Google account. Server-side authorization applies.'}</p>
  {state==='login'&&<div ref={target} className="auth-google-slot" aria-label="Continue with Google"/>}
  {state==='checking'&&<p role="status">{ta?'அணுகலைச் சரிபார்க்கிறது…':'Checking access…'}</p>}
  {state==='error'&&(()=>{
   const info=describeGoogleOwnerError(reason,ta);
   return <div className="auth-error-box" role="alert">
    <p className="auth-error-title">{ta?'Google உரிமையாளர் உள்நுழைவு பிழை':'Google Owner sign-in error'} ({reason})</p>
    <p className="auth-error-detail">{info.message}</p>
    <dl className="auth-diag">
     <div><dt>{ta?'தற்போதைய முகவரி':'Preview origin'}:</dt><dd>{currentOrigin()}</dd></div>
     <div><dt>{ta?'பின்புற முகவரி':'Backend target'}:</dt><dd>{describeApiTarget()}</dd></div>
     <div><dt>VITE_API_BASE_URL:</dt><dd>{CONFIGURED_VITE_API_BASE_URL}</dd></div>
    </dl>
    {info.showApprovedOrigins&&<div className="auth-links">
     {APPROVED_POS_ORIGINS.map(url=><a key={url} href={url} rel="noopener">{ta?'திற: ':'Open '}{url.replace('https://','')}</a>)}
    </div>}
    <button type="button" onClick={()=>{if(reason==='COOKIE_MISSING'){epoch.current++;setReason('SESSION_CHECK');setState('login');}else void logout();}}>{ta?'மீண்டும் முயற்சி':'Retry'}</button>
   </div>;
  })()}
 </main>;
}

function BootErrorView({failure}:{failure:ConnectionFailure}){
 const [language,setLanguage]=useState<Language>('en');
 const ta=language==='ta';
 return <main className="auth" lang={language}>
  <BrandBar language={language} setLanguage={setLanguage} subtitle={ta?'வலையப்பட்டி · பானகம் கஃபே':'Valayapatty · Paanagam Café'}/>
  <div className="auth-error-box" role="alert">
   <p className="auth-error-title">{ta?failure.titleTa:failure.titleEn} ({failure.code})</p>
   <p className="auth-error-detail">{ta?failure.detailTa:failure.detailEn}</p>
   <dl className="auth-diag">
    <div><dt>{ta?'தற்போதைய முகவரி':'Origin'}:</dt><dd>{failure.origin}</dd></div>
    <div><dt>{ta?'முனைப்புள்ளி':'Endpoint'}:</dt><dd>{failure.endpoint}</dd></div>
    <div><dt>{ta?'பின்புற முகவரி':'Backend target'}:</dt><dd>{failure.target}</dd></div>
    <div><dt>VITE_API_BASE_URL:</dt><dd>{CONFIGURED_VITE_API_BASE_URL}</dd></div>
    {failure.httpStatus!==undefined&&<div><dt>HTTP Status:</dt><dd>{failure.httpStatus}</dd></div>}
   </dl>
   <div className="auth-links">
    {APPROVED_POS_ORIGINS.map(url=><a key={url} href={url} rel="noopener">{ta?'திற: ':'Open '}{url.replace('https://','')}</a>)}
   </div>
  </div>
  <button type="button" onClick={()=>location.reload()}>{ta?'மீண்டும் முயற்சி':'Retry'}</button>
 </main>;
}

export function mountStandalonePos(){
 const root=createRoot(document.getElementById('root')!);
 const renderBoot=(slow:boolean)=>root.render(
  <main className="auth">
   <div className="auth-brand">
    <div className="auth-brand-id">
     <img src={brandLogo} alt="Paanagam Café" width={40} height={40} className="auth-logo"/>
     <div>
      <h1 className="auth-title">Paanagam POS</h1>
      <p className="auth-sub">பானகம் · Valayapatty</p>
     </div>
    </div>
   </div>
   <p role="status">{slow?'Backend is taking longer than usual (Render service may be waking up)…':'Connecting to Paanagam authentication backend…'}</p>
  </main>
 );
 renderBoot(false);
 void(async()=>{
  try{
   const cfg=await fetchCandidateConfig(()=>renderBoot(true));
   if(cfg.ownerPreview===true)showOwnerPreview(!cfg.googleOwnerClientId);
   if(cfg.googleOwnerClientId){
    if(cfg.ownerPreview!==true||("paanagamTerminal" in window)){
     throw new BackendConnectionError({
      code:'INVALID_CONFIG',
      titleEn:'Unsupported owner preview runtime',
      titleTa:'ஆதரிக்கப்படாத உரிமையாளர் முன்னோட்ட சூழல்',
      detailEn:'Google Owner preview requires ownerPreview=true in /api/candidate/config and a standard browser window.',
      detailTa:'Google உரிமையாளர் உள்நுழைவுக்கு ownerPreview=true மற்றும் சாதாரண உலாவி தேவை.',
      endpoint:apiUrl('/api/candidate/config'),
      target:describeApiTarget(),
      origin:currentOrigin(),
     });
    }
    let client:Client;
    try{
     sessionStorage.setItem('pos-storage-check','1');
     sessionStorage.removeItem('pos-storage-check');
     client=createCandidateBrowserClient(cfg.publishableKey,productionDailyLogin()?dailyOwnerStorage():sessionStorage,true);
    }catch{
     root.render(<main className="auth"><p role="alert">Allow session storage for this site and reload (SESSION_STORAGE).</p></main>);
     return;
    }
    root.render(<GoogleOwner client={client} clientId={cfg.googleOwnerClientId} capabilities={cfg.capabilities}/>);
    return;
   }
   const storage=privateBrowserStorage(cfg.ownerPreview===true);
   const client=createCandidateBrowserClient(cfg.publishableKey,storage);
   root.render(<CandidateAuth ownerPreview={cfg.ownerPreview===true} client={client} googlePreview={cfg.googleLoginPreview===true} remembered={storage!==sessionStorage} capabilities={cfg.capabilities}/>);
  }catch(err){
   const failure:ConnectionFailure=err instanceof BackendConnectionError?err.failure:{
    code:'CORS_OR_NETWORK',
    titleEn:'Backend authentication connection failed',
    titleTa:'பின்புற அங்கீகார இணைப்பு தோல்வியடைந்தது',
    detailEn:err instanceof Error?err.message:'Unknown connection error.',
    detailTa:'தெரியாத இணைப்புப் பிழை.',
    endpoint:apiUrl('/api/candidate/config'),
    target:describeApiTarget(),
    origin:currentOrigin(),
   };
   root.render(<BootErrorView failure={failure}/>);
  }
 })();
}
