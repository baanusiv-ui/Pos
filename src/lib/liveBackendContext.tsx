import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ServerCapabilities } from './apiBase';
import {
  callCandidateCashier,
  callCandidateFinance,
  callCandidateOwnerAdmin,
  fetchRecipeCosting,
  type RecipeCostingResult,
  type TokenProvider,
} from './posApiClient';
import type { Product, PurchaseOrder, UserRole } from '../types/domain';
import type { MenuDisplay } from '../services/menuDisplay';
import { summarize, type FinanceRow, type Summary } from '../services/ownerFinanceModel';
import {
  consolidateCashFlow,
  type CommercialFinance,
} from '../services/unifiedCashFlow';
import type { PurchaseFinanceRow } from '../services/purchaseFinanceModel';
import type { reviewMasters } from '../services/masterReview';

export type ResourceStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'error'
  | 'forbidden'
  | 'expired'
  | 'unavailable';

export interface ResourceState<T> {
  status: ResourceStatus;
  data: T | null;
  error: string | null;
  httpStatus?: number;
}

export interface LiveShiftHistoryItem {
  closed: string;
  opened?: string;
  openingCashPaise?: number;
  closingCashPaise?: number;
  variance: number;
  petty: number;
  counted: boolean;
  reviewed: boolean;
}

export interface LiveWorkspaceOverview {
  trialApproved?: boolean;
  version: string;
  issue: string;
  receiptWorker: boolean;
  exchangeWorker: boolean;
  held: number;
  bills: number;
  refunds: number;
  revenue: number;
  cost: number;
  pettyCashFloatPaise?: number;
  active?: {
    id: string;
    opened: string;
    name: string;
    own: boolean;
    cashier: boolean;
    openingCashPaise?: number;
    openingPettyCashPaise?: number;
    drawerCapitalPaise?: number;
    drawerCapitalEnabled?: boolean;
  };
  history: LiveShiftHistoryItem[];
}

export interface LiveBillingMenu {
  display: MenuDisplay;
  products: Product[];
}

export interface LiveStockReceipt {
  id: string;
  date: string;
  invoice: string;
  supplier: string;
  total: number;
  lines: number;
}

export interface LiveStockIngredient {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  recordedQuantity?: number;
  expiredQuantity?: number;
  unavailableQuantity?: number;
}

export interface LiveStockPayload {
  commercialFinance?: CommercialFinance;
  purchaseFinance?: PurchaseFinanceRow[];
  receipts?: LiveStockReceipt[];
  revision: number;
  pending: PurchaseOrder[];
  suppliers: { id: string; name: string }[];
  orders: PurchaseOrder[];
  stock: LiveStockIngredient[];
}

export interface LiveFifoLot {
  ingredient: string;
  code: string;
  date: string;
  remaining: number;
  value: number;
  expiryDate?: string;
  expiresAt?: string;
}

export interface LiveOwnerReview {
  review: ReturnType<typeof reviewMasters> | null;
  fifo: LiveFifoLot[];
}

export interface LiveStaffMember {
  name: string;
  role: string;
  active: boolean;
}

export interface LiveMovementRow {
  date: string;
  ingredient: string;
  kind: string;
  quantity: number;
}

export interface LiveReceiptReadiness {
  ready?: boolean;
  status?: string;
  provider?: string;
  detail?: string;
  [key: string]: unknown;
}

export interface LiveCashFlowSummary {
  phase: string;
  capitalPaise: number;
  manualOutPaise: number;
  purchasePaidPaise: number;
  purchaseCreditPaise: number;
  salesPaise: number;
  refundPaise: number;
  cashPaise: number;
  bankAndUpiPaise: number;
  clearingPaise: number;
  availablePaise: number;
  netIncludingClearingPaise: number;
  reviewRequired: boolean;
  duplicateCandidates: number;
}

export interface LiveBackendState {
  token: TokenProvider;
  role: UserRole;
  aal: string;
  authenticationMethod: string;
  previewReadOnly: boolean;
  ownerTools: boolean;
  cashEnabled: boolean;
  canMutate: boolean;
  capabilities?: ServerCapabilities;
  workspace: ResourceState<LiveWorkspaceOverview>;
  billingMenu: ResourceState<LiveBillingMenu>;
  stock: ResourceState<LiveStockPayload>;
  ownerReview: ResourceState<LiveOwnerReview>;
  recipeCosting: ResourceState<RecipeCostingResult>;
  staff: ResourceState<LiveStaffMember[]>;
  movements: ResourceState<LiveMovementRow[]>;
  financeRows: ResourceState<FinanceRow[]>;
  financeSummary: Summary | null;
  cashFlow: LiveCashFlowSummary | null;
  receiptReadiness: ResourceState<LiveReceiptReadiness>;
  lastSyncedAt: string | null;
  loading: boolean;
  sessionExpired: boolean;
  // Legacy summary aliases retained for compatibility
  billingMenuCount: number | null;
  stockSummary: { lotCount: number; ingredientCount: number; lowStockCount: number } | null;
  financeEntryCount: number | null;
  error: string | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const initialResource = <T,>(): ResourceState<T> => ({
  status: 'idle',
  data: null,
  error: null,
});

export const LiveBackendContext = createContext<LiveBackendState | null>(null);

function statusFromHttp(httpStatus: number, fallbackMessage: string): ResourceState<never> {
  if (httpStatus === 401) {
    return { status: 'expired', data: null, error: 'Session expired. Please sign in again.', httpStatus };
  }
  if (httpStatus === 403) {
    return { status: 'forbidden', data: null, error: 'Permission restricted by server policy.', httpStatus };
  }
  if (httpStatus === 404 || httpStatus === 501) {
    return { status: 'unavailable', data: null, error: fallbackMessage, httpStatus };
  }
  return { status: 'error', data: null, error: fallbackMessage, httpStatus };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function asFiniteNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/**
 * Parses the authoritative Render/Supabase `POST /api/candidate/cashier` (`op: 'workspace'`)
 * result envelope. Production returns `{ sessionUser, branches, activeShift?, overview: { ... } }`
 * (nested `overview`), while legacy callers may pass a flat `Overview` directly.
 * Never fabricates ₹0 for missing opening cash fields.
 */
export function parseWorkspaceOverview(raw: unknown): LiveWorkspaceOverview | null {
  if (!isObject(raw)) return null;
  const nested = isObject(raw.overview) ? raw.overview : raw;
  if (!Array.isArray(nested.history)) return null;
  const revenue = asFiniteNumber(nested.revenue);
  const cost = asFiniteNumber(nested.cost);
  const bills = asFiniteNumber(nested.bills);
  const refunds = asFiniteNumber(nested.refunds);
  const held = asFiniteNumber(nested.held);
  if (revenue === undefined || cost === undefined || bills === undefined || refunds === undefined || held === undefined) {
    return null;
  }

  const activeShiftObj = isObject(raw.activeShift) ? raw.activeShift : undefined;
  const activeRaw = isObject(nested.active) ? nested.active : undefined;
  const active = activeRaw && typeof activeRaw.id === 'string' && typeof activeRaw.opened === 'string'
    ? {
        id: activeRaw.id,
        opened: activeRaw.opened,
        name: typeof activeRaw.name === 'string' ? activeRaw.name : activeRaw.id,
        own: activeRaw.own === true,
        cashier: activeRaw.cashier === true,
        openingCashPaise: asFiniteNumber(activeRaw.openingCashPaise) ?? asFiniteNumber(activeShiftObj?.openingCashPaise),
        openingPettyCashPaise:
          asFiniteNumber(activeRaw.openingPettyCashPaise) ?? asFiniteNumber(activeShiftObj?.openingPettyCashPaise),
        drawerCapitalPaise: asFiniteNumber(activeRaw.drawerCapitalPaise),
        drawerCapitalEnabled: activeRaw.drawerCapitalEnabled === true,
      }
    : activeShiftObj && typeof activeShiftObj.id === 'string' && typeof activeShiftObj.openedAt === 'string'
      ? {
          id: activeShiftObj.id,
          opened: activeShiftObj.openedAt,
          name: typeof activeShiftObj.cashierName === 'string' ? activeShiftObj.cashierName : activeShiftObj.id,
          own: false,
          cashier: true,
          openingCashPaise: asFiniteNumber(activeShiftObj.openingCashPaise),
          openingPettyCashPaise: asFiniteNumber(activeShiftObj.openingPettyCashPaise),
        }
      : undefined;

  const branchesArr = Array.isArray(raw.branches) ? raw.branches : [];
  const firstBranch = isObject(branchesArr[0]) ? branchesArr[0] : undefined;
  const pettyCashFloatPaise =
    asFiniteNumber(firstBranch?.pettyCashFloatPaise) ?? asFiniteNumber(nested.pettyCashFloatPaise);

  const history: LiveShiftHistoryItem[] = [];
  for (const row of nested.history) {
    if (!isObject(row) || typeof row.closed !== 'string') continue;
    history.push({
      closed: row.closed,
      opened: typeof row.opened === 'string' ? row.opened : undefined,
      openingCashPaise: asFiniteNumber(row.openingCashPaise),
      closingCashPaise: asFiniteNumber(row.closingCashPaise),
      variance: asFiniteNumber(row.variance) ?? 0,
      petty: asFiniteNumber(row.petty) ?? 0,
      counted: row.counted === true,
      reviewed: row.reviewed === true,
    });
  }

  return {
    trialApproved: typeof nested.trialApproved === 'boolean' ? nested.trialApproved : undefined,
    version: typeof nested.version === 'string' ? nested.version : '',
    issue: typeof nested.issue === 'string' ? nested.issue : '',
    receiptWorker: nested.receiptWorker === true,
    exchangeWorker: nested.exchangeWorker === true,
    held,
    bills,
    refunds,
    revenue,
    cost,
    pettyCashFloatPaise,
    active,
    history,
  };
}

export const LiveBackendProvider: React.FC<{
  token: TokenProvider;
  role: UserRole;
  aal: string;
  authenticationMethod: string;
  previewReadOnly: boolean;
  ownerTools: boolean;
  cashEnabled: boolean;
  capabilities?: ServerCapabilities;
  logout: () => Promise<void>;
  children: React.ReactNode;
}> = ({
  token,
  role,
  aal,
  authenticationMethod,
  previewReadOnly,
  ownerTools,
  cashEnabled,
  capabilities,
  logout,
  children,
}) => {
  const [workspace, setWorkspace] = useState<ResourceState<LiveWorkspaceOverview>>(initialResource);
  const [billingMenu, setBillingMenu] = useState<ResourceState<LiveBillingMenu>>(initialResource);
  const [stock, setStock] = useState<ResourceState<LiveStockPayload>>(initialResource);
  const [ownerReview, setOwnerReview] = useState<ResourceState<LiveOwnerReview>>(initialResource);
  const [recipeCosting, setRecipeCosting] = useState<ResourceState<RecipeCostingResult>>(initialResource);
  const [staff, setStaff] = useState<ResourceState<LiveStaffMember[]>>(initialResource);
  const [movements, setMovements] = useState<ResourceState<LiveMovementRow[]>>(initialResource);
  const [financeRows, setFinanceRows] = useState<ResourceState<FinanceRow[]>>(initialResource);
  const [receiptReadiness, setReceiptReadiness] = useState<ResourceState<LiveReceiptReadiness>>(initialResource);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const canMutate = !previewReadOnly && cashEnabled;

  const refresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const signal = controller.signal;

    const accessToken = await token();
    if (signal.aborted) return;
    if (!accessToken) {
      setSessionExpired(true);
      const expired: ResourceState<never> = {
        status: 'expired',
        data: null,
        error: 'Session expired. Please sign in again.',
        httpStatus: 401,
      };
      setWorkspace(expired);
      setBillingMenu(expired);
      setStock(expired);
      setOwnerReview(expired);
      setRecipeCosting(expired);
      setStaff(expired);
      setMovements(expired);
      setFinanceRows(expired);
      setReceiptReadiness(expired);
      return;
    }

    setSessionExpired(false);
    setLoading(true);
    setWorkspace(prev => ({ ...prev, status: 'loading', error: null }));
    setBillingMenu(prev => ({ ...prev, status: 'loading', error: null }));
    setStock(prev => ({ ...prev, status: 'loading', error: null }));
    setOwnerReview(prev => ({ ...prev, status: 'loading', error: null }));
    setRecipeCosting(prev => ({ ...prev, status: 'loading', error: null }));
    setStaff(prev => ({ ...prev, status: 'loading', error: null }));
    setMovements(prev => ({ ...prev, status: 'loading', error: null }));
    setFinanceRows(prev => ({ ...prev, status: 'loading', error: null }));
    setReceiptReadiness(prev => ({ ...prev, status: 'loading', error: null }));

    let anySuccess = false;
    let saw401 = false;

    const runCashierOp = async <T,>(
      op: string,
      input: unknown | undefined,
      parse: (val: unknown) => T | null,
      setter: React.Dispatch<React.SetStateAction<ResourceState<T>>>,
      label: string,
    ) => {
      try {
        const res = await callCandidateCashier(accessToken, input !== undefined ? { op, input } : { op }, signal);
        if (signal.aborted) return;
        if (!res.ok) {
          if (res.status === 401) saw401 = true;
          const errBody = await res.json().catch(() => null);
          const code = isObject(errBody) && typeof errBody.code === 'string' ? ` (${errBody.code})` : '';
          setter(statusFromHttp(res.status, `${label} unavailable (HTTP ${res.status}${code})`));
          return;
        }
        const body = await res.json().catch(() => null);
        if (!isObject(body) || body.ok !== true) {
          setter({ status: 'error', data: null, error: `${label} returned an invalid envelope.` });
          return;
        }
        const parsed = parse(body.result);
        if (parsed === null) {
          setter({ status: 'error', data: null, error: `${label} returned an unexpected schema.` });
          return;
        }
        anySuccess = true;
        setter({ status: 'ready', data: parsed, error: null });
      } catch (err) {
        if (signal.aborted) return;
        setter({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : `${label} request failed.`,
        });
      }
    };

    const runFinanceList = async () => {
      try {
        const res = await callCandidateFinance<{ rows: FinanceRow[] }>(
          accessToken,
          'list',
          undefined,
          '/api/candidate/finance',
          signal,
        );
        if (signal.aborted) return;
        if (!res.ok) {
          if (res.status === 401) saw401 = true;
          const code = typeof res.body?.code === 'string' ? ` (${res.body.code})` : '';
          setFinanceRows(statusFromHttp(res.status, `Finance ledger unavailable (HTTP ${res.status}${code})`));
          return;
        }
        const rows = res.body?.result?.rows;
        if (!Array.isArray(rows)) {
          setFinanceRows({ status: 'error', data: null, error: 'Finance ledger returned an unexpected schema.' });
          return;
        }
        anySuccess = true;
        setFinanceRows({ status: 'ready', data: rows, error: null });
      } catch (err) {
        if (signal.aborted) return;
        setFinanceRows({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Finance ledger request failed.',
        });
      }
    };

    const runReceiptReadiness = async () => {
      try {
        const res = await callCandidateOwnerAdmin<LiveReceiptReadiness>(
          accessToken,
          'receiptReadiness',
          undefined,
          signal,
        );
        if (signal.aborted) return;
        if (res.status === 401) {
          saw401 = true;
          setReceiptReadiness(statusFromHttp(401, 'Session expired.'));
          return;
        }
        if (res.status < 200 || res.status >= 300 || res.body?.ok !== true) {
          setReceiptReadiness(
            statusFromHttp(res.status, `Receipt readiness unavailable (HTTP ${res.status}).`),
          );
          return;
        }
        anySuccess = true;
        setReceiptReadiness({
          status: 'ready',
          data: isObject(res.body.result) ? res.body.result : { status: 'available' },
          error: null,
        });
      } catch (err) {
        if (signal.aborted) return;
        setReceiptReadiness({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Receipt readiness probe failed.',
        });
      }
    };

    const runRecipeCosting = async () => {
      try {
        const res = await fetchRecipeCosting(accessToken, undefined, signal);
        if (signal.aborted) return;
        if (res.status === 401) {
          saw401 = true;
          setRecipeCosting(statusFromHttp(401, 'Session expired.'));
          return;
        }
        if (res.status < 200 || res.status >= 300 || res.body?.ok !== true || !res.body.result || !Array.isArray(res.body.result.items)) {
          const code = typeof res.body?.code === 'string' ? ` (${res.body.code})` : '';
          setRecipeCosting(statusFromHttp(res.status, `Recipe costing unavailable (HTTP ${res.status}${code}).`));
          return;
        }
        anySuccess = true;
        setRecipeCosting({ status: 'ready', data: res.body.result, error: null });
      } catch (err) {
        if (signal.aborted) return;
        setRecipeCosting({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Recipe costing request failed.',
        });
      }
    };

    await Promise.allSettled([
      runCashierOp<LiveWorkspaceOverview>(
        'workspace',
        undefined,
        parseWorkspaceOverview,
        setWorkspace,
        'Register workspace',
      ),
      runCashierOp<LiveBillingMenu>(
        'billingMenu',
        undefined,
        (v) => (isObject(v) && Array.isArray(v.products) ? (v as unknown as LiveBillingMenu) : null),
        setBillingMenu,
        'Billing menu',
      ),
      runCashierOp<LiveStockPayload>(
        'stock',
        undefined,
        (v) => (isObject(v) && Array.isArray(v.stock) && Array.isArray(v.suppliers) ? (v as unknown as LiveStockPayload) : null),
        setStock,
        'Inventory & purchasing',
      ),
      runCashierOp<LiveOwnerReview>(
        'ownerReview',
        undefined,
        (v) => (isObject(v) && Array.isArray(v.fifo) ? (v as unknown as LiveOwnerReview) : null),
        setOwnerReview,
        'Recipes, BOM & FIFO review',
      ),
      runCashierOp<LiveStaffMember[]>(
        'ownerReview',
        { section: 'staff' },
        (v) => (Array.isArray(v) ? (v as LiveStaffMember[]) : null),
        setStaff,
        'Outlet staff roster',
      ),
      runCashierOp<LiveMovementRow[]>(
        'movements',
        undefined,
        (v) => (Array.isArray(v) ? (v as LiveMovementRow[]) : null),
        setMovements,
        'Stock movements',
      ),
      runFinanceList(),
      runRecipeCosting(),
      runReceiptReadiness(),
    ]);

    if (signal.aborted) return;
    if (saw401) setSessionExpired(true);
    if (anySuccess) setLastSyncedAt(new Date().toISOString());
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void refresh();
    return () => {
      abortRef.current?.abort();
    };
  }, [refresh]);

  const financeSummary = useMemo<Summary | null>(() => {
    if (!financeRows.data) return null;
    try {
      return summarize(financeRows.data);
    } catch {
      return null;
    }
  }, [financeRows.data]);

  const cashFlow = useMemo<LiveCashFlowSummary | null>(() => {
    if (!financeRows.data || !stock.data?.purchaseFinance || !stock.data?.commercialFinance) {
      return null;
    }
    try {
      return consolidateCashFlow(
        financeRows.data,
        stock.data.purchaseFinance,
        stock.data.commercialFinance,
      );
    } catch {
      return null;
    }
  }, [financeRows.data, stock.data]);

  const billingMenuCount = billingMenu.data ? billingMenu.data.products.length : null;
  const stockSummary = useMemo(() => {
    if (!stock.data) return null;
    const totalIngredients = stock.data.stock.length;
    const zeroStock = stock.data.stock.filter(i => !Number.isFinite(i.quantity) || i.quantity <= 0).length;
    return {
      lotCount: ownerReview.data ? ownerReview.data.fifo.length : 0,
      ingredientCount: totalIngredients,
      lowStockCount: zeroStock,
    };
  }, [stock.data, ownerReview.data]);
  const financeEntryCount = financeRows.data ? financeRows.data.length : null;

  const firstError =
    workspace.error ||
    billingMenu.error ||
    stock.error ||
    financeRows.error ||
    null;

  return (
    <LiveBackendContext.Provider
      value={{
        token,
        role,
        aal,
        authenticationMethod,
        previewReadOnly,
        ownerTools,
        cashEnabled,
        canMutate,
        capabilities,
        workspace,
        billingMenu,
        stock,
        ownerReview,
        recipeCosting,
        staff,
        movements,
        financeRows,
        financeSummary,
        cashFlow,
        receiptReadiness,
        lastSyncedAt,
        loading,
        sessionExpired,
        billingMenuCount,
        stockSummary,
        financeEntryCount,
        error: firstError,
        refresh,
        logout,
      }}
    >
      {children}
    </LiveBackendContext.Provider>
  );
};

export function useLiveBackend(): LiveBackendState | null {
  return useContext(LiveBackendContext);
}
