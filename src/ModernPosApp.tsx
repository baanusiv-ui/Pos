import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Loader2,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { createCandidateBrowserClient } from '../supabase-runtime/browser.mjs';
import { beginGoogleSignIn, completeGoogleCallback } from '../supabase-runtime/google-login.mjs';
import { createGoogleOwnerBrowser, googleReason } from '../supabase-runtime/google-owner-browser.mjs';
import { showOwnerPreview, showVerifiedOwnerAdministration } from './ownerPreview';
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
import { callCandidateOwnerAdmin, fetchSessionStatus } from './lib/posApiClient';
import { LiveBackendProvider } from './lib/liveBackendContext';
import { BusinessOSProvider } from './store/BusinessOSContext';
import App from './App';
import type { Language, UserRole } from './types/domain';
import brandLogo from './assets/images/paanagam_brand_logo_1795600408911.jpg';
import heroCafe from './assets/images/hero_paanagam_cafe_1795600410583.jpg';
import './index.css';

type Client = ReturnType<typeof createCandidateBrowserClient>;
type Access = {
  ownerEnrollment?: boolean;
  enroll?: boolean;
  pending?: boolean;
  expressEnabled?: boolean;
  previewReadOnly?: boolean;
  ownerTools?: boolean;
  cashRelease?: boolean;
  ok: boolean;
  role?: string;
  aal?: string;
  authenticationMethod?: string;
};

type GoogleId = {
  initialize: (opts: {
    client_id: string;
    nonce: string;
    auto_select: false;
    callback: (r: { credential: string }) => void;
  }) => void;
  renderButton: (target: HTMLElement, opts: Record<string, string>) => void;
  disableAutoSelect: () => void;
};

type Factor = { id: string; status: string; factor_type?: string };
type SessionResult = { session: { access_token: string; expires_at?: number; user?: { id?: string; email?: string; user_metadata?: { full_name?: string; name?: string } } } | null };
type AuthResponse<T> = { data: T | null; error?: unknown };

class MfaFailure extends Error {}
const EXPIRED_MSG = 'Session expired. Please sign in again.';
const VALID_ROLES: ReadonlySet<string> = new Set([
  'SUPER_ADMIN',
  'OWNER',
  'BRANCH_MANAGER',
  'INVENTORY_MANAGER',
  'CASHIER',
  'ACCOUNTANT',
  'KITCHEN_STAFF',
  'AUDITOR',
  'CUSTOMER',
]);

function asUserRole(raw?: string): UserRole {
  if (raw && VALID_ROLES.has(raw)) return raw as UserRole;
  return 'OWNER';
}

function identity() {
  return (window as Window & { google?: { accounts: { id: GoogleId } } }).google?.accounts.id;
}

async function checked<T>(request: () => Promise<AuthResponse<T>>, message: string): Promise<AuthResponse<T>> {
  try {
    const result = await request();
    if (result.error) throw result.error;
    return result;
  } catch (error) {
    const failure = error as { status?: number; code?: string };
    throw new MfaFailure(
      failure?.status === 401 ||
        ['session_not_found', 'refresh_token_not_found', 'session_expired'].includes(failure?.code ?? '')
        ? EXPIRED_MSG
        : message,
    );
  }
}

function privateBrowserStorage(remembered: boolean): Storage {
  if (remembered) {
    try {
      const k = 'pos-private-check';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return localStorage;
    } catch {
      /* fallback to sessionStorage */
    }
  }
  return sessionStorage;
}

function useThemeToggle() {
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );
  const toggle = () => {
    setDark((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next);
      }
      return next;
    });
  };
  return { dark, toggle };
}

const HeritageShell: React.FC<{
  language: Language;
  setLanguage: (lang: Language) => void;
  subtitle: string;
  children: React.ReactNode;
}> = ({ language, setLanguage, subtitle, children }) => {
  const { dark, toggle } = useThemeToggle();
  const ta = language === 'ta';
  return (
    <div
      lang={language}
      className="min-h-screen bg-[#FAF6F0] dark:bg-[#141010] text-[#231917] dark:text-[#F7F1E8] flex flex-col"
    >
      <header className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 border-b border-[#E6DDD0] dark:border-[#2E2422] bg-white/85 dark:bg-[#1D1716]/85 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src="/assets/aistudio/llogo1_de1b80dd.jpg"
            alt="Paanagam Café emblem"
            className="w-10 h-10 shrink-0 rounded-lg object-contain bg-white p-0.5 border border-[#D99B26]/40"
          />
          <div className="min-w-0">
            <span className="font-display text-lg font-bold text-[#6B1D2F] dark:text-[#EAB344] block leading-tight">
              {ta ? 'பானகம் POS' : 'Paanagam POS'}
            </span>
            <span className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2] block truncate">
              {subtitle}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setLanguage(ta ? 'en' : 'ta')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#261E1D] text-xs font-medium hover:bg-[#F3ECE1] dark:hover:bg-[#2E2422]"
          >
            <Globe className="w-3.5 h-3.5" />
            {ta ? 'English' : 'தமிழ்'}
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#261E1D] hover:bg-[#F3ECE1] dark:hover:bg-[#2E2422]"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-12 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 flex flex-col rounded-2xl overflow-hidden border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] shadow-sm">
          <div className="relative h-64 sm:h-72 lg:h-80">
            <img
              src={heroCafe}
              alt="Paanagam Café heritage counter"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex flex-col justify-end p-6 text-white">
              <p className="text-xs tracking-wide text-[#EAB344] font-medium">
                பானகம் கஃபே · காபியும் கதையும்
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1 leading-snug">
                {ta
                  ? 'உங்கள் கஃபே. ஒரே நிர்வாக தளம்.'
                  : 'Your café. One simple workspace.'}
              </h1>
            </div>
          </div>
          <div className="p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="p-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#261E1D] border border-[#E6DDD0] dark:border-[#2E2422]">
                <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
                  {ta ? 'விற்பனையகம்' : 'Outlet'}
                </p>
                <p className="font-semibold mt-0.5 text-sm">Valayapatty</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#261E1D] border border-[#E6DDD0] dark:border-[#2E2422]">
                <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
                  {ta ? 'நாணயம் மற்றும் நேரம்' : 'Currency & time'}
                </p>
                <p className="font-semibold mt-0.5 text-sm font-mono-tabular">INR (₹) · IST</p>
              </div>
            </div>
            <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2] leading-relaxed">
              {ta
                ? 'பில்லிங், கொள்முதல், சரக்கு, சமையல் குறிப்புகள் மற்றும் தினசரி நிதி — ஒரே பாதுகாப்பான தளத்தில்.'
                : 'Billing, purchases, inventory, recipes and daily finance in one secure workspace.'}
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 flex flex-col justify-center rounded-2xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-6 sm:p-8 shadow-sm kolam-border-subtle">
          <div className="bg-white/95 dark:bg-[#1D1716]/95 rounded-xl p-5 sm:p-6 border border-[#E6DDD0]/80 dark:border-[#2E2422] space-y-5">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
};

interface VerifiedSessionMeta {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  aal: string;
  authenticationMethod: string;
  previewReadOnly: boolean;
  ownerTools: boolean;
  cashEnabled: boolean;
}

const ownerDayKey = 'paanagam-pos-google-owner-date-v1';
const ownerStorageKey = 'paanagam-pos-google-owner-v1';
const isProductionOwner = () => location.origin === 'https://pos.96degree.co.in';
const currentIstDay = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
function productionOwnerStorage(): Storage {
  if (!isProductionOwner()) return sessionStorage;
  if (localStorage.getItem(ownerDayKey) !== currentIstDay()) {
    for (const key of Object.keys(localStorage)) {
      if (key === ownerStorageKey || key.startsWith(ownerStorageKey + '-')) localStorage.removeItem(key);
    }
    localStorage.removeItem(ownerDayKey);
  }
  return localStorage;
}

function GoogleOwnerApp({
  client,
  clientId,
  capabilities,
}: {
  client: Client;
  clientId: string;
  capabilities?: ServerCapabilities;
}) {
  const [language, setLanguage] = useState<Language>('en');
  const ta = language === 'ta';
  const [reason, setReason] = useState('SESSION_CHECK');
  const slotRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'checking' | 'login' | 'ready' | 'error'>('checking');
  const [sessionMeta, setSessionMeta] = useState<VerifiedSessionMeta | null>(null);
  const epoch = useRef(0);

  const token = useCallback(async () => {
    if (isProductionOwner() && localStorage.getItem(ownerDayKey) !== currentIstDay()) return null;
    const r = await client.auth.getSession();
    return r.error ? null : r.data.session?.access_token ?? null;
  }, [client]);

  const logout = useCallback(async () => {
    epoch.current++;
    setReason('SESSION_CHECK');
    setSessionMeta(null);
    setState('checking');
    identity()?.disableAutoSelect();
    try {
      const result = await client.auth.signOut({ scope: 'local' });
      if (isProductionOwner()) localStorage.removeItem(ownerDayKey);
      setState(result.error ? 'error' : 'login');
    } catch {
      setState('error');
    }
  }, [client]);

  useEffect(() => {
    if (state === 'ready' && sessionMeta?.ownerTools) {
      showVerifiedOwnerAdministration(sessionMeta.cashEnabled);
    } else {
      showOwnerPreview(false);
    }
    return () => showOwnerPreview(false);
  }, [state, sessionMeta]);

  const verify = useCallback(async () => {
    const attempt = ++epoch.current;
    try {
      if (isProductionOwner() && localStorage.getItem(ownerDayKey) !== currentIstDay()) {
        await logout();
        return;
      }
      const sessionRes = await client.auth.getSession();
      const s = sessionRes.error ? null : sessionRes.data.session;
      const t = s?.access_token ?? null;
      if (attempt !== epoch.current) return;
      if (!t) {
        setSessionMeta(null);
        setState('login');
        return;
      }

      const { status, ok, data } = await fetchSessionStatus(t);
      if (attempt !== epoch.current) return;

      const userId = s?.user?.id || 'owner_session';
      const userEmail = s?.user?.email || '';
      const displayName =
        s?.user?.user_metadata?.full_name ||
        s?.user?.user_metadata?.name ||
        userEmail ||
        'Paanagam Owner';

      if (
        !ok ||
        data.authenticationMethod !== 'google_session' ||
        data.role !== 'OWNER' ||
        data.aal !== 'aal1' ||
        data.expressEnabled !== true
      ) {
        if (status === 403 && client.auth.mfa) {
          const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel(t);
          if (attempt !== epoch.current) return;
          if (assurance.data?.currentLevel === 'aal2') {
            const grantRes = await callCandidateOwnerAdmin<Access>(t, 'session');
            if (attempt !== epoch.current) return;
            const grant = grantRes.body?.result ?? (grantRes.body as unknown as Access);
            if (grant?.role === 'OWNER' && grant.aal === 'aal2') {
              const isReadOnly = grant.previewReadOnly === true || data.previewReadOnly === true;
              setSessionMeta({
                uid: userId,
                email: userEmail,
                displayName,
                role: 'OWNER',
                aal: 'aal2',
                authenticationMethod: 'mfa_session',
                previewReadOnly: isReadOnly,
                ownerTools: true,
                cashEnabled: !isReadOnly && (grant.cashRelease === true || data.cashRelease === true),
              });
              setState('ready');
              return;
            }
          }
        }
        await logout();
        return;
      }

      const isPreviewReadOnly = data.previewReadOnly === true;
      setSessionMeta({
        uid: userId,
        email: userEmail,
        displayName,
        role: asUserRole(data.role),
        aal: data.aal || 'aal1',
        authenticationMethod: data.authenticationMethod || 'google_session',
        previewReadOnly: isPreviewReadOnly,
        ownerTools: data.ownerTools === true,
        cashEnabled: !isPreviewReadOnly && data.cashRelease === true,
      });
      setState('ready');
    } catch (err) {
      if (attempt === epoch.current) {
        setReason(err instanceof TypeError ? 'NETWORK' : 'SESSION_CHECK');
        setState('error');
      }
    }
  }, [client, token, logout]);

  useEffect(() => {
    void verify();
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event: string) => {
      if (event === 'SIGNED_OUT') {
        epoch.current++;
        setSessionMeta(null);
        setState('login');
      }
      if (event === 'TOKEN_REFRESHED') queueMicrotask(() => void verify());
    });
    return () => {
      epoch.current++;
      subscription.unsubscribe();
    };
  }, [client, verify]);

  useEffect(() => {
    if (state !== 'ready') return;
    const refresh = () => void verify();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [state, verify]);

  useEffect(() => {
    if (state !== 'login') return;
    let active = true;
    let submitted = false;
    const fail = (code: string) => {
      if (active) {
        setReason(code);
        setState('error');
      }
    };
    const timeout = window.setTimeout(() => fail('GIS_TIMEOUT'), 20000);
    const gis = document.createElement('script');
    const start = async () => {
      try {
        const broker = createGoogleOwnerBrowser({ client, apiBaseUrl: API_BASE_URL });
        const { nonce } = await broker.prepare();
        if (!active || !slotRef.current) return;
        const api = identity();
        if (!api) throw Error('GIS unavailable');
        api.initialize({
          client_id: clientId,
          nonce,
          auto_select: false,
          callback: async (result) => {
            if (!active || submitted) return;
            submitted = true;
            try {
              await broker.acceptCredential(result?.credential);
              if (isProductionOwner()) localStorage.setItem(ownerDayKey, currentIstDay());
              if (active) await verify();
            } catch (error) {
              fail(googleReason(error, 'CALLBACK_INVALID'));
            }
          },
        });
        slotRef.current.replaceChildren();
        api.renderButton(slotRef.current, {
          type: 'standard',
          text: 'continue_with',
          theme: 'outline',
          size: 'large',
        });
        window.clearTimeout(timeout);
      } catch (error) {
        fail(googleReason(error, 'GIS_INIT'));
      }
    };
    if (identity()) {
      void start();
    } else {
      gis.src = 'https://accounts.google.com/gsi/client';
      gis.onload = () => void start();
      gis.onerror = () => fail('GIS_LOAD');
      document.head.append(gis);
    }
    return () => {
      active = false;
      window.clearTimeout(timeout);
      gis.remove();
    };
  }, [state, client, clientId, verify]);

  // On verified authentication, mount the APPROVED NEW AI STUDIO POS UI (never legacy OpeningRegister / OwnerAdmin)
  if (state === 'ready' && sessionMeta) {
    return (
      <LiveBackendProvider
        token={token}
        role={sessionMeta.role}
        aal={sessionMeta.aal}
        authenticationMethod={sessionMeta.authenticationMethod}
        previewReadOnly={sessionMeta.previewReadOnly}
        ownerTools={sessionMeta.ownerTools}
        cashEnabled={sessionMeta.cashEnabled}
        capabilities={capabilities}
        logout={logout}
      >
        <BusinessOSProvider
          externalSession={{
            uid: sessionMeta.uid,
            name: sessionMeta.displayName,
            email: sessionMeta.email,
            role: sessionMeta.role,
            branchId: 'branch_valayapatty',
            previewReadOnly: sessionMeta.previewReadOnly,
            onLogout: logout,
          }}
        >
          <App />
        </BusinessOSProvider>
      </LiveBackendProvider>
    );
  }

  return (
    <HeritageShell
      language={language}
      setLanguage={setLanguage}
      subtitle={ta ? 'வலையப்பட்டி · உரிமையாளர் உள்நுழைவு' : 'Valayapatty · Owner Sign-In'}
    >
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1E4D3B] dark:text-[#4BB88A]">
          <ShieldCheck className="w-4 h-4" />
          <span>{ta ? 'பாதுகாக்கப்பட்ட உரிமையாளர் அணுகல்' : 'Server-Verified Owner Access'}</span>
        </div>
        <h2 className="font-display text-2xl font-bold text-[#231917] dark:text-[#F7F1E8]">
          {ta ? 'உங்கள் POS பணித்தளத்தில் உள்நுழையவும்' : 'Sign in to Paanagam POS'}
        </h2>
        <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2] leading-relaxed">
          {ta
            ? 'அங்கீகரிக்கப்பட்ட Google கணக்கைப் பயன்படுத்தி தொடரவும். அனைத்து அனுமதிகளும் சேவையகத்தில் சரிபார்க்கப்படும்.'
            : 'Continue with your approved Google account. Server-side permissions and read-only preview restrictions apply.'}
        </p>
      </div>

      {state === 'checking' && (
        <div role="status" className="flex items-center gap-3 py-4 text-sm text-[#6B5D57] dark:text-[#B6A9A2]">
          <Loader2 className="w-4 h-4 animate-spin text-[#6B1D2F] dark:text-[#EAB344]" />
          <span>{ta ? 'அணுகலைச் சரிபார்க்கிறது…' : 'Checking authorized session…'}</span>
        </div>
      )}

      {state === 'login' && (
        <div className="space-y-3 py-2">
          <div
            ref={slotRef}
            aria-label="Continue with Google"
            className="min-h-[44px] flex items-center"
          />
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
            {ta ? 'பின்புற சேவையகம்: ' : 'Backend: '}
            <span className="font-mono-tabular">{describeApiTarget()}</span>
          </p>
        </div>
      )}

      {state === 'error' &&
        (() => {
          if (reason === 'ORIGIN_DENIED' && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
            return (
              <div className="space-y-3 py-2">
                <p className="text-sm">
                  {ta
                    ? 'Google உள்நுழைவுக்கு அங்கீகரிக்கப்பட்ட POS தளத்தைத் திறக்கவும். இந்த உள்ளூர் முன்னோட்டம் தனியாக இருக்கும்.'
                    : 'Google sign-in is available on the approved POS site. Your local preview will stay open in this tab.'}
                </p>
                <a
                  href={APPROVED_POS_ORIGINS[0]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#6B1D2F] px-4 py-2 text-sm font-semibold text-white"
                >
                  {ta ? 'pos.96degree.co.in தளத்தில் தொடர்க' : 'Continue on pos.96degree.co.in'}
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            );
          }
          const info = describeGoogleOwnerError(reason, ta);
          return (
            <div
              role="alert"
              className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 space-y-3 text-xs"
            >
              <div className="flex items-start gap-2.5 text-red-800 dark:text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    {ta ? 'Google உரிமையாளர் உள்நுழைவு பிழை' : 'Google Owner sign-in error'} ({reason})
                  </p>
                  <p className="text-[#231917] dark:text-[#F7F1E8]/90 leading-relaxed">{info.message}</p>
                </div>
              </div>
              <dl className="grid grid-cols-1 gap-1.5 pt-2 border-t border-red-200/70 dark:border-red-900/60 font-mono-tabular text-[11px]">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">{ta ? 'தற்போதைய முகவரி:' : 'Origin:'}</dt>
                  <dd className="break-all">{currentOrigin()}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">{ta ? 'பின்புற முகவரி:' : 'Backend:'}</dt>
                  <dd className="break-all">{describeApiTarget()}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">VITE_API_BASE_URL:</dt>
                  <dd className="break-words [overflow-wrap:anywhere]">{CONFIGURED_VITE_API_BASE_URL}</dd>
                </div>
              </dl>
              {info.showApprovedOrigins && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {APPROVED_POS_ORIGINS.map((url) => (
                    <a
                      key={url}
                      href={url}
                      rel="noopener"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] font-medium hover:border-[#6B1D2F]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {url.replace('https://', '')}
                    </a>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6B1D2F] text-white font-semibold hover:opacity-95"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {ta ? 'மீண்டும் முயற்சி' : 'Retry sign-in'}
              </button>
            </div>
          );
        })()}
    </HeritageShell>
  );
}

function CandidateAuthFallback({
  ownerPreview,
  client,
  googlePreview,
  capabilities,
}: {
  ownerPreview: boolean;
  client: Client;
  googlePreview: boolean;
  capabilities?: ServerCapabilities;
}) {
  const [language, setLanguage] = useState<Language>('en');
  const ta = language === 'ta';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signed, setSigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [factor, setFactor] = useState('');
  const [code, setCode] = useState('');
  const [access, setAccess] = useState<Access | null>(null);
  const [userMeta, setUserMeta] = useState<{ uid: string; email: string; displayName: string }>({
    uid: 'staff_session',
    email: '',
    displayName: 'Paanagam Staff',
  });

  const token = useCallback(async () => {
    const r = await client.auth.getSession();
    return r.error ? null : r.data.session?.access_token ?? null;
  }, [client]);

  const checkAccess = useCallback(
    async (t: string) => {
      const res = await fetchSessionStatus(t);
      if (res.status === 401) {
        setMessage(describeSessionHttpError(401, ta));
        setAccess(null);
        return;
      }
      if (res.ok && res.data.ok) {
        setAccess(res.data);
      } else {
        setAccess({ ...res.data, ok: false });
      }
    },
    [ta],
  );

  useEffect(() => {
    void (async () => {
      if (googlePreview) {
        try {
          await completeGoogleCallback(client);
        } catch {
          /* ignore if no callback */
        }
      }
      const s = await client.auth.getSession();
      const session = s.data?.session;
      if (session?.access_token) {
        setSigned(true);
        setUserMeta({
          uid: session.user?.id || 'staff_session',
          email: session.user?.email || '',
          displayName: session.user?.email || 'Paanagam Staff',
        });
        await checkAccess(session.access_token);
      }
    })();
  }, [client, googlePreview, checkAccess]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const res = await checked<SessionResult>(
        () => client.auth.signInWithPassword({ email, password }),
        'Invalid credentials or sign-in unavailable.',
      );
      const s = res.data?.session;
      if (s?.access_token) {
        setSigned(true);
        setUserMeta({
          uid: s.user?.id || 'staff_session',
          email: s.user?.email || email,
          displayName: s.user?.email || email,
        });
        await checkAccess(s.access_token);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBeginMfa = async () => {
    setBusy(true);
    setMessage('');
    try {
      const r = await checked<{ totp?: Factor[]; all?: Factor[] }>(
        () => client.auth.mfa.listFactors(),
        'Could not load authenticators.',
      );
      const list = [...(r.data?.totp ?? []), ...(r.data?.all ?? [])];
      const verified = list.find((f) => f?.status === 'verified' && f.id);
      if (!verified) {
        setMessage('No verified TOTP authenticator found.');
        return;
      }
      setFactor(verified.id);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'MFA check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await checked(
        () => client.auth.mfa.challengeAndVerify({ factorId: factor, code }),
        'Authenticator verification failed.',
      );
      const refreshed = await checked<SessionResult>(
        () => client.auth.refreshSession(),
        EXPIRED_MSG,
      );
      const t = refreshed.data?.session?.access_token;
      if (t) await checkAccess(t);
      setFactor('');
      setCode('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = useCallback(async () => {
    setAccess(null);
    setSigned(false);
    setFactor('');
    setCode('');
    await client.auth.signOut({ scope: 'local' });
  }, [client]);

  if (access?.ok) {
    const isReadOnly = access.previewReadOnly === true;
    const role = asUserRole(access.role);
    return (
      <LiveBackendProvider
        token={token}
        role={role}
        aal={access.aal || 'aal2'}
        authenticationMethod={access.authenticationMethod || 'password_mfa'}
        previewReadOnly={isReadOnly}
        ownerTools={role === 'OWNER' || role === 'BRANCH_MANAGER'}
        cashEnabled={!isReadOnly && access.cashRelease === true}
        capabilities={capabilities}
        logout={handleSignOut}
      >
        <BusinessOSProvider
          externalSession={{
            uid: userMeta.uid,
            name: userMeta.displayName,
            email: userMeta.email,
            role,
            branchId: 'branch_valayapatty',
            previewReadOnly: isReadOnly,
            onLogout: handleSignOut,
          }}
        >
          <App />
        </BusinessOSProvider>
      </LiveBackendProvider>
    );
  }

  return (
    <HeritageShell
      language={language}
      setLanguage={setLanguage}
      subtitle={ta ? 'வலையப்பட்டி · பானகம் கஃபே' : 'Valayapatty · Paanagam Café'}
    >
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-bold">
          {ta ? 'POS உள்நுழைவு' : 'Sign in to Paanagam POS'}
        </h2>
        <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
          {ownerPreview
            ? ta
              ? 'உரிமையாளர் கணக்கு · சரிபார்க்கப்பட்ட அணுகல்.'
              : 'Verified owner access for operations and administration.'
            : ta
              ? 'அங்கீகரிக்கப்பட்ட பணியாளர் கணக்கைப் பயன்படுத்தவும்.'
              : 'Use your authorized staff account.'}
        </p>
      </div>

      {!signed ? (
        <div className="space-y-4">
          {googlePreview && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void beginGoogleSignIn(client)}
              className="w-full py-2.5 px-4 rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] text-sm font-semibold hover:border-[#6B1D2F]"
            >
              {ta ? 'Google மூலம் தொடரவும்' : 'Continue with Google'}
            </button>
          )}
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1">{ta ? 'மின்னஞ்சல்' : 'Email'}</label>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{ta ? 'கடவுச்சொல்' : 'Password'}</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-3 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-[#6B1D2F] text-white text-sm font-semibold hover:opacity-95 disabled:opacity-50"
            >
              {ta ? 'உள்நுழை' : 'Sign in'}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-3">
          {!factor ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBeginMfa()}
              className="w-full py-2.5 rounded-xl bg-[#1E4D3B] text-white text-sm font-semibold hover:opacity-95"
            >
              {ta ? 'அங்கீகாரி சரிபார்' : 'Verify authenticator'}
            </button>
          ) : (
            <form onSubmit={handleVerifyMfa} className="space-y-3">
              <input
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="6-digit code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-3 py-2.5 text-sm font-mono-tabular"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-[#6B1D2F] text-white text-sm font-semibold"
              >
                {ta ? 'MFA சரிபார்' : 'Verify MFA'}
              </button>
            </form>
          )}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full py-2 rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] text-xs font-medium"
          >
            {ta ? 'வெளியேறு' : 'Sign out'}
          </button>
        </div>
      )}

      {message && (
        <p role="status" className="text-xs text-red-700 dark:text-red-400">
          {message}
        </p>
      )}
    </HeritageShell>
  );
}

function BootErrorScreen({ failure }: { failure: ConnectionFailure }) {
  const [language, setLanguage] = useState<Language>('en');
  const ta = language === 'ta';
  return (
    <HeritageShell
      language={language}
      setLanguage={setLanguage}
      subtitle={ta ? 'வலையப்பட்டி · இணைப்புப் பிழை' : 'Valayapatty · Connection Issue'}
    >
      <div role="alert" className="space-y-4">
        <div className="flex items-start gap-3 text-red-800 dark:text-red-300">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold">
              {ta ? failure.titleTa : failure.titleEn}
            </h2>
            <p className="text-xs font-mono-tabular opacity-80">{failure.code}</p>
          </div>
        </div>
        <p className="text-sm text-[#6B5D57] dark:text-[#B6A9A2] leading-relaxed">
          {ta ? failure.detailTa : failure.detailEn}
        </p>
        <dl className="rounded-xl bg-[#FAF6F0] dark:bg-[#261E1D] border border-[#E6DDD0] dark:border-[#2E2422] p-3.5 space-y-1.5 text-[11px] font-mono-tabular">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">Origin:</dt>
            <dd className="break-all">{failure.origin}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">Endpoint:</dt>
            <dd className="break-all">{failure.endpoint}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">VITE_API_BASE_URL:</dt>
            <dd className="break-words [overflow-wrap:anywhere]">{CONFIGURED_VITE_API_BASE_URL}</dd>
          </div>
          {failure.httpStatus !== undefined && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-[#6B5D57] dark:text-[#B6A9A2]">HTTP:</dt>
              <dd>{failure.httpStatus}</dd>
            </div>
          )}
        </dl>
        <div className="flex flex-wrap gap-2">
          {APPROVED_POS_ORIGINS.map((url) => (
            <a
              key={url}
              href={url}
              rel="noopener"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] text-xs font-medium hover:border-[#6B1D2F]"
            >
              <ExternalLink className="w-3 h-3" />
              {url.replace('https://', '')}
            </a>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6B1D2F] text-white text-xs font-semibold hover:opacity-95"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {ta ? 'மீண்டும் முயற்சி' : 'Retry connection'}
        </button>
      </div>
    </HeritageShell>
  );
}

function BootLoadingScreen({ slow }: { slow: boolean }) {
  return (
    <div className="min-h-screen bg-[#FAF6F0] dark:bg-[#141010] text-[#231917] dark:text-[#F7F1E8] flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-2xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-8 text-center space-y-4 shadow-sm">
        <img
          src={brandLogo}
          alt="Paanagam Café"
          className="w-14 h-14 mx-auto rounded-xl object-cover border border-[#D99B26]/40"
        />
        <div>
          <h1 className="font-display text-2xl font-bold text-[#6B1D2F] dark:text-[#EAB344]">
            Paanagam POS
          </h1>
          <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2] mt-0.5">
            பானகம் · Valayapatty
          </p>
        </div>
        <div role="status" className="flex items-center justify-center gap-2 text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
          <Loader2 className="w-4 h-4 animate-spin text-[#6B1D2F] dark:text-[#EAB344]" />
          <span>
            {slow
              ? 'Backend is waking up (Render cold start)…'
              : 'Connecting to Paanagam backend…'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function mountModernPos() {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  const root = createRoot(rootEl);
  root.render(<BootLoadingScreen slow={false} />);

  void (async () => {
    try {
      const cfg = await fetchCandidateConfig(() => root.render(<BootLoadingScreen slow={true} />));
      if (cfg.ownerPreview === true) showOwnerPreview(!cfg.googleOwnerClientId);

      if (cfg.googleOwnerClientId) {
        if (cfg.ownerPreview !== true || 'paanagamTerminal' in window) {
          throw new BackendConnectionError({
            code: 'INVALID_CONFIG',
            titleEn: 'Unsupported owner preview runtime',
            titleTa: 'ஆதரிக்கப்படாத உரிமையாளர் முன்னோட்ட சூழல்',
            detailEn:
              'Google Owner preview requires ownerPreview=true in /api/candidate/config and a standard browser window.',
            detailTa: 'Google உரிமையாளர் உள்நுழைவுக்கு ownerPreview=true மற்றும் சாதாரண உலாவி தேவை.',
            endpoint: apiUrl('/api/candidate/config'),
            target: describeApiTarget(),
            origin: currentOrigin(),
          });
        }
        let client: Client;
        try {
          sessionStorage.setItem('pos-storage-check', '1');
          sessionStorage.removeItem('pos-storage-check');
          client = createCandidateBrowserClient(cfg.publishableKey, productionOwnerStorage(), true);
        } catch {
          root.render(
            <BootErrorScreen
              failure={{
                code: 'INVALID_CONFIG',
                titleEn: 'Session storage required',
                titleTa: 'அமர்வு சேமிப்பகம் தேவை',
                detailEn: 'Allow session storage for this site and reload (SESSION_STORAGE).',
                detailTa: 'இந்தத் தளத்திற்கு session storage அனுமதித்து மீண்டும் ஏற்றவும்.',
                endpoint: apiUrl('/api/candidate/config'),
                target: describeApiTarget(),
                origin: currentOrigin(),
              }}
            />,
          );
          return;
        }
        root.render(
          <GoogleOwnerApp
            client={client}
            clientId={cfg.googleOwnerClientId}
            capabilities={cfg.capabilities}
          />,
        );
        return;
      }

      const storage = privateBrowserStorage(cfg.ownerPreview === true);
      const client = createCandidateBrowserClient(cfg.publishableKey, storage);
      root.render(
        <CandidateAuthFallback
          ownerPreview={cfg.ownerPreview === true}
          client={client}
          googlePreview={cfg.googleLoginPreview === true}
          capabilities={cfg.capabilities}
        />,
      );
    } catch (err) {
      const failure: ConnectionFailure =
        err instanceof BackendConnectionError
          ? err.failure
          : {
              code: 'CORS_OR_NETWORK',
              titleEn: 'Backend authentication connection failed',
              titleTa: 'பின்புற அங்கீகார இணைப்பு தோல்வியடைந்தது',
              detailEn: err instanceof Error ? err.message : 'Unknown connection error.',
              detailTa: 'தெரியாத இணைப்புப் பிழை.',
              endpoint: apiUrl('/api/candidate/config'),
              target: describeApiTarget(),
              origin: currentOrigin(),
            };
      root.render(<BootErrorScreen failure={failure} />);
    }
  })();
}
