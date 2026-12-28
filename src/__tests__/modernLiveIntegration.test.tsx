import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import { BusinessOSProvider } from '../store/BusinessOSContext';
import {
  LiveBackendContext,
  parseWorkspaceOverview,
  type LiveBackendState,
  type LiveStockIngredient,
  type LiveFifoLot,
  type LiveStockReceipt,
  type ResourceState,
} from '../lib/liveBackendContext';
import {
  LiveAdminIntegrationsView,
  LiveDashboardView,
  LiveFinanceView,
  LiveIngredientsView,
  LiveMenuView,
  LiveProductionView,
  LivePurchasesView,
  LiveRecipesBomView,
  LiveReportsView,
  LiveSalesView,
  LiveShiftView,
  LiveStaffView,
  LiveSuppliersView,
} from '../components/LiveOperationalModules';
import { LiveCashierView } from '../components/LiveCashierView';
import { BackupSelfHealingAdminModule } from '../components/GovernanceSystemModules';
import {
  createNumpadState,
  handleNumpadKey,
} from '../plugins/express-cashier/numpadEngine';
import { summarize, type FinanceRow } from '../services/ownerFinanceModel';
import { consolidateCashFlow, type CommercialFinance } from '../services/unifiedCashFlow';
import type { PurchaseFinanceRow } from '../services/purchaseFinanceModel';
import type { Product } from '../types/domain';

function makeProduct(id: string, sku: string, name: string, pricePaise: number, category = 'Beverages'): Product {
  return {
    id,
    sku,
    barcode: sku,
    name,
    tamilName: name,
    category,
    pricePaise,
    taxRatePercent: 0,
    taxInclusive: true,
    packagingCostPaise: 0,
    description: name,
    allergens: [],
    isVeg: true,
    available: true,
    department: 'BEVERAGE',
    modifiers: [],
  };
}

// Isolated fixtures mirroring the 25 December acceptance audit baseline (test data only, never hardcoded in app).
const BASELINE_PRODUCTS: Product[] = [
  makeProduct('sku_ginger_tea', 'GT01', 'Ginger Tea', 1700),
  makeProduct('sku_filter_coffee', 'FC01', 'Filter Coffee', 2000),
  makeProduct('sku_tea', 'T01', 'Regular Tea', 1500),
  makeProduct('sku_lemon_tea', 'LT01', 'Lemon Tea', 1500),
  makeProduct('sku_sukku_coffee', 'SC01', 'Sukku Coffee', 2000),
  makeProduct('sku_boost', 'B01', 'Boost', 2500),
  makeProduct('sku_horlicks', 'H01', 'Horlicks', 2500),
  makeProduct('sku_milk', 'M01', 'Hot Milk', 1500),
  makeProduct('sku_samosa', 'S01', 'Samosa', 1500, 'Snacks'),
  makeProduct('sku_vada', 'V01', 'Medhu Vada', 1500, 'Snacks'),
  makeProduct('sku_bajji', 'BJ01', 'Onion Bajji', 1500, 'Snacks'),
];

const BASELINE_STOCK: LiveStockIngredient[] = Array.from({ length: 93 }, (_, idx) => ({
  id: `ing_${idx + 1}`,
  name: idx === 0 ? 'Drinking Water (20L Can)' : `Ingredient ${idx + 1}`,
  unit: idx === 0 ? 'can' : 'g',
  quantity: idx < 6 ? 10 : 0,
}));

const BASELINE_FIFO: LiveFifoLot[] = Array.from({ length: 6 }, (_, idx) => ({
  ingredient: `ing_${idx + 1}`,
  code: `LOT-00${idx + 1}`,
  date: '2026-12-25T05:00:00Z',
  remaining: 10,
  value: 100000,
}));

const BASELINE_RECEIPTS: LiveStockReceipt[] = [
  { id: 'rcpt_1', date: '2026-12-25T04:00:00Z', invoice: 'INV-1', supplier: 'Supplier A', total: 2500, lines: 1 },
  { id: 'rcpt_2', date: '2026-12-25T04:10:00Z', invoice: 'INV-2', supplier: 'Supplier A', total: 100000, lines: 2 },
  { id: 'rcpt_3', date: '2026-12-25T04:20:00Z', invoice: 'INV-3', supplier: 'Supplier B', total: 150000, lines: 2 },
  { id: 'rcpt_4', date: '2026-12-25T04:30:00Z', invoice: 'INV-4', supplier: 'Supplier B', total: 200000, lines: 3 },
  { id: 'rcpt_5', date: '2026-12-25T04:40:00Z', invoice: 'INV-5', supplier: 'Supplier C', total: 162000, lines: 1 },
  { id: 'rcpt_6', date: '2026-12-25T04:50:00Z', invoice: 'INV-6', supplier: 'Supplier C', total: 100000, lines: 1 },
];

const BASELINE_PURCHASE_FINANCE: PurchaseFinanceRow[] = BASELINE_RECEIPTS.map((r) => ({
  id: r.id,
  date: '2026-12-25',
  supplier: r.supplier,
  reference: r.invoice,
  totalPaise: r.total,
  cashPaise: r.total,
  bankPaise: 0,
  payablePaise: 0,
  unclassifiedPaise: 0,
  method: 'CASH',
}));

const BASELINE_COMMERCIAL_FINANCE: CommercialFinance = {
  flows: [
    {
      id: 'bill_1',
      kind: 'SALE',
      date: '2026-12-25',
      at: '2026-12-25T06:00:00Z',
      cashPaise: 1500,
      upiPaise: 0,
      otherDigitalPaise: 0,
      clearingPaise: 0,
    },
  ],
  unverifiedBills: 0,
  excludedBills: 0,
  firstSaleAt: '2026-12-25T06:00:00Z',
  reviewRequired: false,
};

const BASELINE_FINANCE_ROWS: FinanceRow[] = [
  {
    id: 'fin_cap_1',
    seq: 1,
    kind: 'ENTRY',
    entryType: 'OWNER_CAPITAL',
    category: 'Capital',
    direction: 'IN',
    amountPaise: 2000000,
    paymentMethod: 'BANK',
    occurredOn: '2026-12-20',
    payee: 'Owner',
    supplierPhone: '',
    supplierGstin: '',
    invoiceRef: '',
    description: 'Initial Capital',
    reversesId: null,
    reason: '',
    attachmentName: '',
    createdBy: 'owner',
    createdAt: '2026-12-20T05:00:00Z',
  },
  {
    id: 'fin_exp_1',
    seq: 2,
    kind: 'ENTRY',
    entryType: 'DAILY',
    category: 'Setup',
    direction: 'OUT',
    amountPaise: 2550000,
    paymentMethod: 'BANK',
    occurredOn: '2026-12-22',
    payee: 'Contractor',
    supplierPhone: '',
    supplierGstin: '',
    invoiceRef: '',
    description: 'Other payments',
    reversesId: null,
    reason: '',
    attachmentName: '',
    createdBy: 'owner',
    createdAt: '2026-12-22T05:00:00Z',
  },
];

function ready<T>(data: T): ResourceState<T> {
  return { status: 'ready', data, error: null, httpStatus: 200 };
}

function buildLiveState(overrides: Partial<LiveBackendState> = {}): LiveBackendState {
  const cf = consolidateCashFlow(
    BASELINE_FINANCE_ROWS,
    BASELINE_PURCHASE_FINANCE,
    BASELINE_COMMERCIAL_FINANCE,
  );
  const finSummary = summarize(BASELINE_FINANCE_ROWS);

  return {
    token: vi.fn().mockResolvedValue(null),
    role: 'OWNER',
    aal: 'aal1',
    authenticationMethod: 'google_session',
    previewReadOnly: true,
    ownerTools: true,
    cashEnabled: false,
    canMutate: false,
    capabilities: {
      googleOnly: true,
      cashRelease: false,
      purchaseAmendmentEnabled: true, // Server capability ON, yet previewReadOnly MUST still block mutation!
      metaReceiptsEnabled: false,
      websiteMenuSyncEnabled: false,
      pbosExchangeEnabled: false,
    },
    recipeCosting: ready({
      status: 'review_only',
      outletId: 'branch_valayapatty',
      pricingRule: 'INGREDIENT_COST_X3_OWNER_APPROVAL_REQUIRED',
      asOfDate: '2026-12-25',
      items: [
        {
          recipeId: 'rec_ginger_tea',
          productId: 'sku_ginger_tea',
          name: 'Ginger Tea',
          targetType: 'FINISHED_PRODUCT',
          currentSellingPricePaise: 1700,
          ingredientCostPerServingPaise: 500,
          totalProductionCostPerServingPaise: 700,
          foodCostPercent: 29.4,
          isFullyCosted: true,
          uncostedIngredientIds: [],
          validationIssues: [],
          suggestedSellingPricePaise: 1500,
          suggestedSellingPriceMultiplier: 3,
          suggestedSellingPriceRequiresOwnerApproval: true,
        },
        {
          recipeId: 'rec_filter_coffee',
          productId: 'sku_filter_coffee',
          name: 'Filter Coffee',
          targetType: 'FINISHED_PRODUCT',
          currentSellingPricePaise: 2000,
          ingredientCostPerServingPaise: 600,
          totalProductionCostPerServingPaise: 850,
          foodCostPercent: 30.0,
          isFullyCosted: true,
          uncostedIngredientIds: [],
          validationIssues: [],
          suggestedSellingPricePaise: 1800,
          suggestedSellingPriceMultiplier: 3,
          suggestedSellingPriceRequiresOwnerApproval: true,
        },
      ],
    }),
    workspace: ready({
      version: 'test-1',
      issue: '',
      receiptWorker: false,
      exchangeWorker: false,
      held: 0,
      bills: 1,
      refunds: 0,
      revenue: 1500,
      cost: 0,
      active: {
        id: 'shift_active_1',
        opened: '2026-12-25T03:00:00Z',
        name: 'Morning Register',
        own: false,
        cashier: true,
      },
      history: [],
    }),
    billingMenu: ready({
      display: {
        version: 1,
        hiddenProductIds: [],
        orderedProductIds: BASELINE_PRODUCTS.map((p) => p.id),
        updatedAt: '2026-12-25T00:00:00Z',
      },
      products: BASELINE_PRODUCTS,
    }),
    stock: ready({
      commercialFinance: BASELINE_COMMERCIAL_FINANCE,
      purchaseFinance: BASELINE_PURCHASE_FINANCE,
      receipts: BASELINE_RECEIPTS,
      revision: 1,
      pending: [],
      suppliers: [
        { id: 'sup_1', name: 'Supplier A' },
        { id: 'sup_2', name: 'Supplier B' },
        { id: 'sup_3', name: 'Supplier C' },
      ],
      orders: [],
      stock: BASELINE_STOCK,
    }),
    ownerReview: ready({
      review: {
        masters: BASELINE_STOCK.map((s) => ({
          id: s.id,
          name: s.name,
          unit: s.unit,
          purchaseUnit: s.unit,
          issues: [],
        })),
        summary: { total: 93, ok: 93, issues: 0 },
      } as unknown as NonNullable<LiveBackendState['ownerReview']['data']>['review'],
      fifo: BASELINE_FIFO,
    }),
    staff: ready([
      { name: 'Baanu', role: 'OWNER', active: true },
      { name: 'Counter Staff', role: 'CASHIER', active: true },
    ]),
    movements: ready([
      { date: '2026-12-25T04:00:00Z', ingredient: 'Drinking Water (20L Can)', kind: 'PURCHASE', quantity: 10 },
    ]),
    financeRows: ready(BASELINE_FINANCE_ROWS),
    financeSummary: finSummary,
    cashFlow: {
      phase: cf.phase,
      capitalPaise: cf.capitalPaise,
      manualOutPaise: cf.manualOutPaise,
      purchasePaidPaise: cf.purchasePaidPaise,
      purchaseCreditPaise: cf.purchaseCreditPaise,
      salesPaise: cf.salesPaise,
      refundPaise: cf.refundPaise,
      cashPaise: cf.cashPaise,
      bankAndUpiPaise: cf.bankAndUpiPaise,
      clearingPaise: cf.clearingPaise,
      availablePaise: cf.availablePaise,
      netIncludingClearingPaise: cf.netIncludingClearingPaise,
      reviewRequired: cf.reviewRequired,
      duplicateCandidates: cf.duplicateCandidates,
    },
    receiptReadiness: ready({ ready: false, status: 'NOT_CONFIGURED' }),
    lastSyncedAt: '2026-12-25T06:30:00Z',
    loading: false,
    sessionExpired: false,
    billingMenuCount: 11,
    stockSummary: { lotCount: 6, ingredientCount: 93, lowStockCount: 87 },
    financeEntryCount: 2,
    error: null,
    refresh: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function renderWithProviders(node: React.ReactElement, liveState: LiveBackendState): string {
  return renderToStaticMarkup(
    <BusinessOSProvider
      externalSession={{
        uid: 'owner_test',
        name: 'Baanu',
        email: 'owner@paanagam.in',
        role: 'OWNER',
        branchId: 'branch_valayapatty',
        previewReadOnly: liveState.previewReadOnly,
      }}
    >
      <LiveBackendContext.Provider value={liveState}>{node}</LiveBackendContext.Provider>
    </BusinessOSProvider>,
  );
}

describe('Modern AI Studio live backend integration', () => {
  it('reconciles the isolated baseline fixture exactly (zero hardcoded values)', () => {
    const state = buildLiveState();
    expect(state.cashFlow?.capitalPaise).toBe(2000000); // ₹20,000
    expect(state.cashFlow?.manualOutPaise).toBe(2550000); // ₹25,500
    expect(state.cashFlow?.purchasePaidPaise).toBe(714500); // ₹7,145
    expect(state.cashFlow?.salesPaise).toBe(1500); // ₹15
    expect(state.cashFlow?.netIncludingClearingPaise).toBe(-1263000); // −₹12,630

    const html = renderWithProviders(<LiveDashboardView />, state);
    expect(html).toContain('Owner preview · Read only · No billing');
    expect(html).toContain('11');
    expect(html).toContain('93');
    expect(html).toContain('6 stocked · 87 zero stock');
    expect(html).toContain('6 receipts');
    expect(html).toContain('15');
    expect(html).toContain('20,000');
    expect(html).toContain('25,500');
    expect(html).toContain('7,145');
    expect(html).toContain('12,630');
  });

  it('distinguishes recorded, usable and expired inventory without fabricating unavailable stock',()=>{
    const old=buildLiveState();
    expect(renderWithProviders(<LiveIngredientsView/>,old)).toContain('Expired/unavailable balances have not been verified');
    const state=buildLiveState({stock:ready({...old.stock.data!,stock:[{id:'milk',name:'Milk',unit:'ml',quantity:1000,recordedQuantity:1950,expiredQuantity:950,unavailableQuantity:950}]})});
    const html=renderWithProviders(<LiveIngredientsView/>,state);
    expect(html).toContain('recorded stock excluded from use');
    expect(html).toContain('950 expired');
    expect(html).toContain('1950');
    expect(html).toContain('1000');
  });

  it('shows the direct Finance Add entry control independently of cash billing but never in preview',()=>{
    const owner=buildLiveState({previewReadOnly:false,ownerTools:true,authenticationMethod:'google_session',cashEnabled:false});
    for(const filterType of ['ALL','INVESTMENT','EXPENSE','PETTY_CASH'] as const){
      expect(renderWithProviders(<LiveFinanceView filterType={filterType}/>,owner)).toContain('+ Add entry');
      const preview=renderWithProviders(<LiveFinanceView filterType={filterType}/>,{...owner,previewReadOnly:true});
      expect(preview).not.toContain('+ Add entry');
      expect(preview).toContain('This preview is read-only');
    }
    expect(renderWithProviders(<LiveFinanceView/>,{...owner,ownerTools:false})).not.toContain('+ Add entry');
    expect(renderWithProviders(<LiveFinanceView/>,{...owner,sessionExpired:true})).not.toContain('+ Add entry');
  });

  it('shows expired disposal only to the normal authenticated Google owner',()=>{
    const preview=buildLiveState({previewReadOnly:true,ownerTools:true,authenticationMethod:'google_session'});
    expect(renderWithProviders(<LiveIngredientsView/>,preview)).not.toContain('Expired stock disposal');
    const owner=buildLiveState({previewReadOnly:false,ownerTools:true,authenticationMethod:'google_session'});
    expect(renderWithProviders(<LiveIngredientsView/>,owner)).toContain('Load expired lots');
  });

  it('never substitutes demo records or zero balances on loading, error, 401 expired, or 403 forbidden', () => {
    const loadingState = buildLiveState({
      workspace: { status: 'loading', data: null, error: null },
      billingMenu: { status: 'loading', data: null, error: null },
      stock: { status: 'loading', data: null, error: null },
      ownerReview: { status: 'loading', data: null, error: null },
      cashFlow: null,
    });
    const loadingHtml = renderWithProviders(<LiveIngredientsView />, loadingState);
    expect(loadingHtml).toContain('Loading ingredient stock from server');

    const errorState = buildLiveState({
      stock: { status: 'error', data: null, error: 'HTTP 500 Upstream failure', httpStatus: 500 },
      billingMenu: { status: 'error', data: null, error: 'HTTP 500', httpStatus: 500 },
      workspace: { status: 'error', data: null, error: 'HTTP 500', httpStatus: 500 },
      ownerReview: { status: 'error', data: null, error: 'HTTP 500', httpStatus: 500 },
      cashFlow: null,
    });
    const dashErrHtml = renderWithProviders(<LiveDashboardView />, errorState);
    expect(dashErrHtml).toContain('Unavailable');
    expect(dashErrHtml).not.toContain('Ginger Tea');
    const stockErrHtml = renderWithProviders(<LiveIngredientsView />, errorState);
    expect(stockErrHtml).toContain('ingredient stock unavailable');
    expect(stockErrHtml).toContain('HTTP 500 Upstream failure');

    const expiredState = buildLiveState({
      sessionExpired: true,
      financeRows: { status: 'expired', data: null, error: 'Session expired.', httpStatus: 401 },
    });
    const finExpHtml = renderWithProviders(<LiveFinanceView />, expiredState);
    expect(finExpHtml).toContain('Session expired');
    const appExpHtml = renderWithProviders(<App />, expiredState);
    expect(appExpHtml).toContain('Session expired');
    expect(appExpHtml).toContain('Owner preview · Read only · No billing');

    const forbiddenState = buildLiveState({
      staff: { status: 'forbidden', data: null, error: 'AAL2 required', httpStatus: 403 },
    });
    const staffForbHtml = renderWithProviders(<LiveStaffView />, forbiddenState);
    expect(staffForbHtml).toContain('Permission restricted');
    expect(staffForbHtml).toContain('AAL2 required');
  });

  it('renders 4x6 (24-slot) live cashier with approved prices, read-only gating, and numpad keyboard support', () => {
    const state = buildLiveState();
    const html = renderWithProviders(<LiveCashierView />, state);
    expect(html).toContain('Ginger Tea');
    expect(html).toContain('17');
    expect(html).toContain('Filter Coffee');
    expect(html).toContain('20');
    expect(html).toContain('Owner preview · Read only · No billing');
    expect(html).toContain('#12'); // remaining 13 of 24 slots rendered
    expect(html).toContain('#24'); // full 4x6 (24-slot) grid
    expect(html).toContain('Billing disabled (Preview)');
    expect(html).not.toMatch(/\bGST\b|\bGSTIN\b|Table:|Branch Scope/i);

    // Physical numpad keyboard workflow check
    let np = createNumpadState();
    np = handleNumpadKey(np, '1', 'Numpad1', 1000).state;
    np = handleNumpadKey(np, '*', 'NumpadMultiply', 1100).state;
    np = handleNumpadKey(np, '3', 'Numpad3', 1200).state;
    const enterRes = handleNumpadKey(np, 'Enter', 'NumpadEnter', 1500);
    expect(enterRes.action.type).not.toBe('NONE');
  });

  it('disables purchase amendment mutations in previewReadOnly even when server capability is enabled', () => {
    const state = buildLiveState({
      previewReadOnly: true,
      cashEnabled: false,
      canMutate: false,
      capabilities: {
        googleOnly: true,
        cashRelease: false,
        purchaseAmendmentEnabled: true,
        metaReceiptsEnabled: false,
        websiteMenuSyncEnabled: false,
        pbosExchangeEnabled: false,
      },
    });
    const html = renderWithProviders(<LivePurchasesView />, state);
    expect(html).toContain('Owner preview · Read only · No billing');
    expect(html).toContain('disabled');
  });

  it('excludes GST, GSTIN, Table, Branch Scope, and PBOS duplicate labels across live operational views', () => {
    const state = buildLiveState();
    const views: React.ReactElement[] = [
      <LiveDashboardView key="dash" />,
      <LiveCashierView key="pos" />,
      <LiveShiftView key="shift" />,
      <LiveSalesView key="sales" />,
      <LiveMenuView key="menu" />,
      <LiveIngredientsView key="ing" />,
      <LiveRecipesBomView key="rec" />,
      <LiveProductionView key="prod" />,
      <LivePurchasesView key="pur" />,
      <LiveSuppliersView key="sup" />,
      <LiveFinanceView key="fin" />,
      <LiveReportsView key="rep" />,
      <LiveStaffView key="staff" />,
      <LiveAdminIntegrationsView key="admin" />,
    ];
    for (const v of views) {
      const html = renderWithProviders(v, state);
      expect(html).not.toMatch(/\bGSTIN\b|Table:|Branch Scope|Own Independent Firebase|\bPBOS\b/i);
    }
  });

  it('parses nested workspace.overview payload from Render backend without fabricating missing opening cash', () => {
    const parsed = parseWorkspaceOverview({
      sessionUser: { uid: 'u1', branchId: 'branch_valayapatty', role: 'OWNER', name: 'Baanu' },
      branches: [{ id: 'branch_valayapatty', pettyCashFloatPaise: 50000 }],
      activeShift: {
        id: 'shift_live_1',
        openedAt: '2026-12-25T03:00:00Z',
        cashierName: 'Counter Staff',
        openingCashPaise: 100000,
        openingPettyCashPaise: 25000,
      },
      overview: {
        version: 'v-2cb6132',
        issue: '',
        receiptWorker: false,
        exchangeWorker: false,
        held: 2,
        bills: 1,
        refunds: 0,
        revenue: 1500,
        cost: 500,
        active: { id: 'shift_live_1', opened: '2026-12-25T03:00:00Z', name: 'Counter Staff', own: false, cashier: true, drawerCapitalPaise:98500,drawerCapitalEnabled:true },
        history: [
          { closed: '2026-12-24T15:00:00Z', variance: -500, petty: 20000, counted: true, reviewed: true },
        ],
      },
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.revenue).toBe(1500);
    expect(parsed?.bills).toBe(1);
    expect(parsed?.held).toBe(2);
    expect(parsed?.pettyCashFloatPaise).toBe(50000);
    expect(parsed?.active?.openingCashPaise).toBe(100000);
    expect(parsed?.active?.openingPettyCashPaise).toBe(25000);
    expect(parsed?.active?.drawerCapitalPaise).toBe(98500);
    expect(parsed?.active?.drawerCapitalEnabled).toBe(true);
    expect(parsed?.history).toHaveLength(1);
    expect(parsed?.history[0].variance).toBe(-500);

    // When backend omits opening cash, parser leaves it undefined (UI shows Unavailable, not ₹0)
    const minimal = parseWorkspaceOverview({
      overview: {
        version: 'google-v1',
        issue: '',
        receiptWorker: false,
        exchangeWorker: false,
        held: 0,
        bills: 1,
        refunds: 0,
        revenue: 1500,
        cost: 0,
        active: { id: 'shift_2', opened: '2026-12-25T03:00:00Z', name: 'Register', own: false, cashier: true },
        history: [],
      },
    });
    expect(minimal?.active?.openingCashPaise).toBeUndefined();
    const shiftHtml = renderWithProviders(
      <LiveShiftView />,
      buildLiveState({ workspace: ready(minimal!) }),
    );
    expect(shiftHtml).toContain('Unavailable');
  });

  it('displays signed finance reversals, reversed badges, reasons, and reconciled method balances', () => {
    const rows: FinanceRow[] = [
      ...BASELINE_FINANCE_ROWS,
      {
        id: 'fin_rev_1',
        seq: 3,
        kind: 'REVERSAL',
        entryType: 'DAILY',
        category: 'Setup',
        direction: 'OUT',
        amountPaise: 2550000,
        paymentMethod: 'BANK',
        occurredOn: '2026-12-23',
        payee: 'Contractor',
        supplierPhone: '',
        supplierGstin: '',
        invoiceRef: '',
        description: 'Other payments',
        reversesId: 'fin_exp_1',
        reason: 'Entered twice by mistake',
        attachmentName: '',
        createdBy: 'owner',
        createdAt: '2026-12-23T06:00:00Z',
      },
    ];
    const state = buildLiveState({
      financeRows: ready(rows),
      financeSummary: summarize(rows),
    });
    const html = renderWithProviders(<LiveFinanceView />, state);
    expect(html).toContain('Reversal of #2');
    expect(html).toContain('Entered twice by mistake');
    expect(html).toContain('BANK Ledger');
    expect(html).toContain('Reversed');
    expect(html).toContain('+₹25,500.00');
  });

  it('honors server-configured menuDisplay (hidden & ordered products) and keeps payment footer mounted', () => {
    const state = buildLiveState({
      billingMenu: ready({
        display: {
          version: 2,
          rows: 4,
          columns: 6,
          hiddenProductIds: ['sku_bajji'],
          orderedProductIds: ['sku_filter_coffee', 'sku_ginger_tea'],
          categories: { sku_ginger_tea: 'Specials' },
        },
        products: BASELINE_PRODUCTS,
      }),
    });
    const html = renderWithProviders(<LiveCashierView />, state);
    expect(html).not.toContain('Onion Bajji');
    expect(html.indexOf('Filter Coffee')).toBeLessThan(html.indexOf('Ginger Tea'));
    expect(html).toContain('Specials');
    expect(html).toContain('data-testid="cashier-payment-footer"');
  });

  it('links menu SKUs to authoritative recipe costing x3 with owner approval required', () => {
    const state = buildLiveState();
    const html = renderWithProviders(<LiveMenuView />, state);
    expect(html).toContain('Ginger Tea');
    expect(html).toContain('₹17.00');
    expect(html).toContain('₹5.00');
    expect(html).toContain('₹15.00');
    expect(html).toContain('Filter Coffee');
    expect(html).toContain('₹20.00');
    expect(html).toContain('₹6.00');
    expect(html).toContain('₹18.00');
    expect(html).toContain('Suggested (3×)');
    expect(html).toContain('Linked');
    expect(html).toContain('Owner approval required');
  });

  it('renders BackupSelfHealingAdminModule across all modes without React Rules of Hooks violations', () => {
    const state = buildLiveState();
    for (const mode of ['backup_recovery', 'self_healing', 'system_admin'] as const) {
      const html = renderWithProviders(<BackupSelfHealingAdminModule mode={mode} />, state);
      expect(html.length).toBeGreaterThan(20);
    }
  });
});
