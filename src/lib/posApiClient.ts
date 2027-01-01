import { apiUrl, type ServerCapabilities } from './apiBase';
export type { ServerCapabilities };

/**
 * Centralized typed API client for the authoritative Paanagam Supabase runtime
 * (reference: baanusiv-ui/paanagam-ai-pos PR #129, docs/openapi.pos-backend.yaml).
 *
 * Every request:
 *  - Resolves through apiUrl() (Render backend in preview/non-approved origins;
 *    same-origin on https://pos.96degree.co.in and https://paanagam-pos-supabase-candidate.onrender.com)
 *  - Sends credentials: 'include' for partitioned CHIPS preview cookie compatibility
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
  previewReadOnly?: boolean;
  role?: string;
  aal?: string;
  authenticationMethod?: string;
  expressEnabled?: boolean;
  ownerEnrollment?: boolean;
  enroll?: boolean;
  pending?: boolean;
};

export type PurchaseAmendmentPreviewInput = {
  receiptId: string;
  expectedTotalPaise: number;
  correctedTotalPaise: number;
  reason: string;
};

export type PurchaseAmendmentPreviewResult = {
  status: 'preview_only' | 'manual_review';
  receiptId?: string;
  payment?: string;
  ingredientId?: string;
  originalQty?: number;
  remainingQty?: number;
  consumedQty?: number;
  unit?: string;
  originalTotalPaise?: number;
  correctedTotalPaise?: number;
  inventoryReductionPaise?: number;
  consumedCostReductionPaise?: number;
  totalAdjustmentPaise?: number;
  canPost?: boolean;
  token?: string;
  message: string;
};

export type PurchaseAmendmentSaveInput = PurchaseAmendmentPreviewInput & {
  token: string;
};

export type PurchaseAmendmentSaveResult = {
  status: 'saved';
  receiptId: string;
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

export type RecipeCostingInput = {
  productId?: string;
  recipeId?: string;
};

export type RecipeCostingItem = {
  recipeId: string | null;
  bomLinked?: boolean;
  productId: string;
  name: string;
  targetType: 'FINISHED_PRODUCT' | 'SEMI_FINISHED';
  currentSellingPricePaise: number;
  ingredientCostPerServingPaise: number;
  totalProductionCostPerServingPaise: number;
  foodCostPercent: number;
  isFullyCosted: boolean;
  uncostedIngredientIds: string[];
  validationIssues: string[];
  suggestedSellingPricePaise: number | null;
  suggestedSellingPriceMultiplier: 3;
  suggestedSellingPriceRequiresOwnerApproval: true;
};

export type RecipeCostingResult = {
  status: 'review_only';
  outletId: string;
  pricingRule: 'INGREDIENT_COST_X3_OWNER_APPROVAL_REQUIRED';
  asOfDate: string;
  items: RecipeCostingItem[];
};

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
  | 'waBatchDrafts'
  | 'waBatchReview'
  | 'waBatchConfirm'
  | 'recipeDraftSnapshot'
  | 'recipeCosting'
  | 'receiptDeliverySummary'
  | 'receiptReadiness'
  | 'sendDemoReceipt'
  | 'purchaseAmendmentPreview'
  | 'purchaseAmendmentSave';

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

export function isValidPurchaseAmendmentRequest(input: unknown): input is PurchaseAmendmentPreviewInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const v = input as Record<string, unknown>;
  return (
    Object.keys(v).length === 4 &&
    Object.keys(v).every(k => ['receiptId', 'expectedTotalPaise', 'correctedTotalPaise', 'reason'].includes(k)) &&
    typeof v.receiptId === 'string' &&
    /^[A-Za-z0-9_-]{1,256}$/.test(v.receiptId) &&
    typeof v.expectedTotalPaise === 'number' &&
    Number.isSafeInteger(v.expectedTotalPaise) &&
    v.expectedTotalPaise > 0 &&
    typeof v.correctedTotalPaise === 'number' &&
    Number.isSafeInteger(v.correctedTotalPaise) &&
    v.correctedTotalPaise > 0 &&
    v.correctedTotalPaise < v.expectedTotalPaise &&
    typeof v.reason === 'string' &&
    v.reason.trim().length >= 3 &&
    v.reason.length <= 500
  );
}

export function isValidPurchaseAmendmentSave(input: unknown): input is PurchaseAmendmentSaveInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const { token, ...request } = input as Record<string, unknown>;
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) && isValidPurchaseAmendmentRequest(request);
}

export async function previewPurchaseAmendment(
  token: string,
  input: PurchaseAmendmentPreviewInput,
  signal?: AbortSignal,
): Promise<{ status: number; body: ApiEnvelope<PurchaseAmendmentPreviewResult> }> {
  if (!isValidPurchaseAmendmentRequest(input)) {
    throw new PosApiError(
      'Enter a valid corrected total lower than the original invoice amount and a reason (3–500 characters).',
      400,
      'INVALID_AMENDMENT_INPUT',
    );
  }
  return callCandidateOwnerAdmin<PurchaseAmendmentPreviewResult>(token, 'purchaseAmendmentPreview', input, signal);
}

export function isValidRecipeCostingInput(input: unknown): input is RecipeCostingInput | null | undefined {
  if (input == null) return true;
  if (typeof input !== 'object' || Array.isArray(input)) return false;
  const v = input as Record<string, unknown>;
  if (Object.keys(v).some(k => k !== 'productId' && k !== 'recipeId')) return false;
  if (v.productId !== undefined && (typeof v.productId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(v.productId))) return false;
  if (v.recipeId !== undefined && (typeof v.recipeId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(v.recipeId))) return false;
  return true;
}

export async function fetchRecipeCosting(
  token: string,
  input?: RecipeCostingInput,
  signal?: AbortSignal,
): Promise<{ status: number; body: ApiEnvelope<RecipeCostingResult> }> {
  if (!isValidRecipeCostingInput(input)) {
    throw new PosApiError('Invalid recipeCosting filter.', 400, 'INVALID_RECIPE_COSTING_FILTER');
  }
  return callCandidateOwnerAdmin<RecipeCostingResult>(token, 'recipeCosting', input ?? null, signal);
}

export async function savePurchaseAmendment(
  token: string,
  input: PurchaseAmendmentSaveInput,
  signal?: AbortSignal,
): Promise<{ status: number; body: ApiEnvelope<PurchaseAmendmentSaveResult> }> {
  if (!isValidPurchaseAmendmentSave(input)) {
    throw new PosApiError('Valid server preview confirmation token required before saving.', 400, 'INVALID_AMENDMENT_TOKEN');
  }
  return callCandidateOwnerAdmin<PurchaseAmendmentSaveResult>(token, 'purchaseAmendmentSave', input, signal);
}
