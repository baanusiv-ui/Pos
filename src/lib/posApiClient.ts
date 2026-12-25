import { apiUrl } from './apiBase';

/**
 * Centralized typed API client for the authoritative Paanagam Supabase runtime.
 *
 * Every request:
 *  - Resolves through apiUrl() (Render backend in preview/non-approved origins;
 *    same-origin on https://pos.96degree.co.in and https://paanagam-pos-supabase-candidate.onrender.com)
 *  - Sends credentials: 'include' for PR #132 / CHIPS partitioned cookie compatibility
 *  - Uses cache: 'no-store' so auth, finance, and inventory data are never cached
 *  - Requires zero backend secrets in the browser
 */

export type TokenProvider = () => Promise<string | null>;

export type ReleaseStatus = {
  layout?: string;
  webBilling: boolean;
  desktopBilling: boolean;
  exchangeWorker: boolean;
  receiptWorker: boolean;
  ownerPreview: boolean;
};

export type SessionResponse = {
  ok: boolean;
  cashRelease?: boolean;
  ownerTools?: boolean;
  adminReady?: boolean;
  role?: string;
  aal?: string;
  authenticationMethod?: string;
  expressEnabled?: boolean;
  ownerEnrollment?: boolean;
  enroll?: boolean;
  pending?: boolean;
};

export type CashierOp =
  | 'state'
  | 'workspace'
  | 'openingReadiness'
  | 'open'
  | 'close'
  | 'reviewClose'
  | 'hold'
  | 'retrieve'
  | 'discard'
  | 'checkout'
  | 'reconcile'
  | 'catalogue'
  | 'editCatalogue'
  | 'menuDisplay'
  | 'billingMenu'
  | 'saveMenuDisplay'
  | 'stock'
  | 'movements'
  | 'physicalStock'
  | 'inventoryImport'
  | 'purchase'
  | 'receive'
  | 'produce'
  | 'pack'
  | 'recordRefund'
  | 'refund'
  | 'fullRefund'
  | 'savePrinter'
  | 'ownerReview'
  | 'staff'
  | 'previewZero'
  | 'approveZero'
  | 'trialPreview'
  | 'trialReview'
  | 'trialApprove'
  | 'pendingPayment';

export type OwnerAdminOp =
  | 'session'
  | 'staff'
  | 'catalogue'
  | 'editCatalogue'
  | 'billingMenu'
  | 'saveMenuDisplay'
  | 'stock'
  | 'purchase'
  | 'finance'
  | 'inventoryImport'
  | 'reviewDisabledProducts'
  | 'saveDisabledProducts'
  | 'reviewIngredientRegistration'
  | 'saveIngredientRegistration'
  | 'reviewBomDrafts'
  | 'saveBomDrafts'
  | 'bomVersionReview'
  | 'premixFifoPreview'
  | 'premixProductionAcceptance'
  | 'sheetPull'
  | 'recipeDraftSnapshot'
  | 'receiptReadiness'
  | 'sendDemoReceipt';

export type FinanceOp = 'list' | 'audit' | 'attachment' | 'create' | 'reverse';

export type ApiEnvelope<T = unknown> = {
  ok: boolean;
  result?: T;
  code?: string;
  error?: string;
  canCheckOpening?: boolean;
  commercialOpeningAt?: string;
};

export class PosApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'PosApiError';
    this.status = status;
    this.code = code;
  }
}

export async function posFetch(
  path: string,
  init: {
    method?: 'GET' | 'POST';
    token?: string | null;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (init.token) {
    headers.Authorization = `Bearer ${init.token}`;
  }
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  return fetch(apiUrl(path), {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    cache: 'no-store',
    credentials: 'include',
    signal: init.signal,
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

export async function fetchReleaseStatus(signal?: AbortSignal): Promise<ReleaseStatus> {
  const response = await posFetch('/api/candidate/release', { method: 'GET', signal });
  if (!response.ok) {
    throw new PosApiError(`Release status unavailable (HTTP ${response.status})`, response.status);
  }
  const ct = response.headers.get('content-type') || '';
  if (!ct.toLowerCase().includes('application/json')) {
    throw new PosApiError('Release status returned non-JSON response', response.status, 'NON_JSON_RESPONSE');
  }
  return (await response.json()) as ReleaseStatus;
}

export async function fetchSessionStatus(token: string, signal?: AbortSignal): Promise<{
  status: number;
  ok: boolean;
  data: SessionResponse;
}> {
  const response = await posFetch('/api/candidate/session', { method: 'GET', token, signal });
  const ct = response.headers.get('content-type') || '';
  const data = (ct.toLowerCase().includes('application/json') ? await response.json() : { ok: false }) as SessionResponse;
  return { status: response.status, ok: response.ok && data.ok === true, data };
}

export async function callCandidateCashier(
  token: string,
  payload: { op: CashierOp | string; input?: unknown; shiftId?: string },
  signal?: AbortSignal,
): Promise<Response> {
  return posFetch('/api/candidate/cashier', { method: 'POST', token, body: payload, signal });
}

export async function callCandidateOwnerAdmin<T = unknown>(
  token: string,
  op: OwnerAdminOp | string,
  input?: unknown,
  signal?: AbortSignal,
): Promise<{ status: number; body: ApiEnvelope<T> }> {
  const response = await posFetch('/api/candidate/owner-admin', {
    method: 'POST',
    token,
    body: { op, input },
    signal,
  });
  const body = (await response.json().catch(() => ({ ok: false }))) as ApiEnvelope<T>;
  return { status: response.status, body };
}

export async function callCandidateFinance<T = unknown>(
  token: string,
  op: FinanceOp | string,
  input?: unknown,
  endpoint = '/api/candidate/finance',
  signal?: AbortSignal,
): Promise<{ status: number; ok: boolean; body: ApiEnvelope<T> }> {
  const response = await posFetch(endpoint, { method: 'POST', token, body: { op, input }, signal });
  const body = (await response.json().catch(() => ({ ok: false }))) as ApiEnvelope<T>;
  return { status: response.status, ok: response.ok && body.ok === true, body };
}
