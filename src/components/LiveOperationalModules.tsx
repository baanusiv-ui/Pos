import {WaBatchDraftInbox} from './WaBatchDraftInbox';
import { ledgerView, type LedgerScope } from '../services/ledgerView';
import { canAccessModule } from '../utils/rbac';
import {LiveShiftOpening} from './LiveShiftOpening';
import {ReceiptDeliverySummary} from './ReceiptDeliverySummary';
import {OwnerFinance} from '../plugins/finance/OwnerFinance';
import {adminRequest} from '../plugins/express-cashier/OwnerAdmin';
import {ExpiredWastePanel} from './ExpiredWastePanel';
import {PremixFifoReview} from '../plugins/express-cashier/PremixFifoReview';
import {callCandidateOwnerAdmin as productionRequest} from '../lib/posApiClient';
import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  LayoutDashboard,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  CreditCard,
  Lock,
  PackageCheck,
  ReceiptIndianRupee,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import { useLiveBackend, type ResourceState } from '../lib/liveBackendContext';
import { useBusinessOS } from '../store/BusinessOSContext';
import { formatINR } from '../utils/formatters';
import { istDateKey } from '../utils/navigation';
import { previewPurchaseAmendment, savePurchaseAmendment } from '../lib/posApiClient';
import { labelModule } from '../i18n/translations';
import type { ModuleId } from '../types/domain';
import { PAYMENT_METHODS, TYPE_LABELS } from '../services/ownerFinanceModel';

const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' : '—';

const ResourceBoundary: React.FC<{
  state: ResourceState<unknown>;
  title: string;
  onRetry: () => void;
  children: React.ReactNode;
}> = ({ state, title, onRetry, children }) => {
  if (state.status === 'idle' || (state.status === 'loading' && state.data === null)) {
    return (
      <div className="p-8 rounded-2xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-center space-y-2">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#6B1D2F] dark:text-[#EAB344]" />
        <p className="text-sm text-[#6B5D57] dark:text-[#B6A9A2]">Loading {title} from server…</p>
      </div>
    );
  }
  if (state.status === 'expired') {
    return (
      <div role="alert" className="p-6 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-2 text-sm">
        <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
          <Lock className="w-4 h-4" />
          <span>Session expired</span>
        </div>
        <p className="text-xs">{state.error || 'Your session expired. Sign in again to view authoritative records.'}</p>
      </div>
    );
  }
  if (state.status === 'forbidden') {
    return (
      <div role="alert" className="p-6 rounded-2xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 space-y-2 text-sm">
        <div className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-300">
          <Lock className="w-4 h-4" />
          <span>Permission restricted</span>
        </div>
        <p className="text-xs">{state.error || `Server policy does not authorize ${title} for this session.`}</p>
      </div>
    );
  }
  if (state.status === 'unavailable' || state.status === 'error') {
    return (
      <div role="alert" className="p-6 rounded-2xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 space-y-3 text-sm">
        <div className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-300">
          <AlertTriangle className="w-4 h-4" />
          <span>{title} unavailable</span>
        </div>
        <p className="text-xs">{state.error || 'Could not load authoritative records from the backend.'}</p>
        <button
          type="button"
          onClick={onRetry}
          className="px-3.5 py-1.5 rounded-lg bg-[#6B1D2F] text-white text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }
  return <>{children}</>;
};

const PageHeader: React.FC<{
  title: string;
  subtitle: string;
  onRefresh?: () => void;
  loading?: boolean;
  action?: React.ReactNode;
}> = ({ title, subtitle, onRefresh, loading, action }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#231917] dark:text-[#F7F1E8]">
        {title}
      </h1>
      <p className="text-xs sm:text-sm text-[#6B5D57] dark:text-[#B6A9A2] mt-0.5">{subtitle}</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">{action}{onRefresh && (
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-xs font-medium hover:border-[#6B1D2F] disabled:opacity-50"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        Refresh
      </button>
    )}</div>
  </div>
);

export const LiveDashboardView: React.FC = () => {
  const live = useLiveBackend();
  const { language, darkMode, setActiveModule } = useBusinessOS();
  const ta = language === 'ta';
  const today = istDateKey(new Date().toISOString());

  const weeklyChart = useMemo(() => {
    const flows = live?.stock.data?.commercialFinance?.flows ?? [];
    const byDay = new Map<string, { paise: number; bills: number }>();
    for (const f of flows) {
      const cur = byDay.get(f.date) ?? { paise: 0, bills: 0 };
      cur.paise += f.cashPaise + f.clearingPaise;
      if (f.kind === 'SALE') cur.bills += 1;
      byDay.set(f.date, cur);
    }

    const [y, m, d] = today.split('-').map(Number);
    const baseUtc = Date.UTC(y, m - 1, d);
    const fmt = new Intl.DateTimeFormat(ta ? 'ta-IN' : 'en-IN', {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

    const points = [];
    let totalPaise = 0;
    let totalBills = 0;
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(baseUtc - i * 86_400_000);
      const key = dt.toISOString().slice(0, 10);
      const b = byDay.get(key) ?? { paise: 0, bills: 0 };
      totalPaise += b.paise;
      totalBills += b.bills;
      points.push({
        dateKey: key,
        label: fmt.format(dt),
        revenuePaise: b.paise,
        revenueRupees: b.paise / 100,
        bills: b.bills,
        isToday: i === 0,
      });
    }
    return { points, totalPaise, totalBills };
  }, [live?.stock.data?.commercialFinance, today, ta]);

  if (!live) return null;

  const stockedCount = live.stock.data
    ? live.stock.data.stock.filter(i => Number.isFinite(i.quantity) && i.quantity > 0).length
    : null;
  const zeroStockCount = live.stock.data
    ? live.stock.data.stock.filter(i => !Number.isFinite(i.quantity) || i.quantity <= 0).length
    : null;
  const receiptCount = live.stock.data?.receipts ? live.stock.data.receipts.length : null;
  const receiptTotal = live.stock.data?.receipts
    ? live.stock.data.receipts.reduce((s, r) => s + r.total, 0)
    : null;

  const gridColor = darkMode ? '#2E2422' : '#E6DDD0';
  const tickColor = darkMode ? '#B6A9A2' : '#6B5D57';
  const todayBarColor = darkMode ? '#EAB344' : '#6B1D2F';
  const priorBarColor = darkMode ? '#A63A50' : '#D99B26';

  const quickLinks: ModuleId[] = [
    'pos_billing',
    'shift_cash',
    'menu_engineering',
    'inventory',
    'recipes_production',
    'procurement',
    'suppliers',
    'finance_accounting',
    'reports',
    'employees_attendance',
    'system_admin',
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl bg-[#35271E] text-white p-5 sm:p-7">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F4C15E] mb-2"><LayoutDashboard aria-hidden="true" className="w-4 h-4" /> Paanagam Café · POS</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {ta ? 'நிர்வாக முகப்பு' : 'Executive Dashboard'}
          </h1>
          <p className="text-xs sm:text-sm text-[#F8F5EF] mt-1">
            {today} · IST · Valayapatty · {ta ? 'பானகம் கஃபே' : 'Paanagam Café'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-xs font-medium text-[#1E4D3B] dark:text-[#4BB88A]">
            <ShieldCheck className="w-3.5 h-3.5" />
            {live.previewReadOnly ? 'Owner preview · Read only · No billing' : 'Authorized Live Session'}
          </span>
          <button
            type="button"
            onClick={() => void live.refresh()}
            disabled={live.loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-xs font-medium hover:border-[#6B1D2F] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${live.loading ? 'animate-spin' : ''}`} />
            {ta ? 'புதுப்பி' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Primary Live KPI Cards (Zero fabricated fallbacks) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          {
            label: ta ? 'பில்லிங் மெனு SKUs' : 'Billing SKUs',
            value: live.billingMenu.data ? String(live.billingMenu.data.products.length) : live.billingMenu.status === 'loading' ? '…' : 'Unavailable',
            sub: live.billingMenu.status === 'ready' ? 'Approved menu' : live.billingMenu.error || 'Pending',
            icon: CreditCard,
          },
          {
            label: ta ? 'வணிக விற்பனை' : 'Commercial sales',
            value: live.workspace.data ? formatINR(live.workspace.data.revenue) : live.workspace.status === 'loading' ? '…' : 'Unavailable',
            sub: live.workspace.data ? `${live.workspace.data.bills} bill(s) · ${live.workspace.data.refunds} refund(s)` : live.workspace.error || 'Pending',
            icon: ReceiptIndianRupee,
          },
          {
            label: ta ? 'மூலப்பொருட்கள்' : 'Ingredients',
            value: live.stock.data ? String(live.stock.data.stock.length) : live.stock.status === 'loading' ? '…' : 'Unavailable',
            sub: stockedCount !== null && zeroStockCount !== null ? `${stockedCount} stocked · ${zeroStockCount} zero stock` : live.stock.error || 'Pending',
            icon: Boxes,
          },
          {
            label: ta ? 'FIFO தொகுதிகள்' : 'Eligible FIFO lots',
            value: live.ownerReview.data ? String(live.ownerReview.data.fifo.length) : live.ownerReview.status === 'loading' ? '…' : 'Unavailable',
            sub: receiptCount !== null && receiptTotal !== null ? `${receiptCount} receipts (${formatINR(receiptTotal)})` : live.ownerReview.error || 'Pending',
            icon: PackageCheck,
          },
        ].map(({ label, value, sub, icon: Icon }) => (
          <div key={label} className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4 shadow-sm">
            <div className="flex items-center justify-between text-[#6B5D57] dark:text-[#B6A9A2]">
              <p className="text-xs font-medium">{label}</p>
              <Icon className="w-4 h-4 text-[#D99B26]" />
            </div>
            <p className="font-mono-tabular text-2xl font-bold mt-2 text-[#6B1D2F] dark:text-[#EAB344]">
              {value}
            </p>
            <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2] mt-1 truncate">{sub}</p>
          </div>
        ))}
      </div>

      {/* Live Cash Flow & Ledger Reconciliation Row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: ta ? 'மூலதனம்' : 'Capital', value: live.cashFlow ? formatINR(live.cashFlow.capitalPaise) : live.financeRows.status === 'loading' ? '…' : 'Unavailable' },
          { label: ta ? 'பிற செலுத்துதல்கள்' : 'Other payments', value: live.cashFlow ? formatINR(live.cashFlow.manualOutPaise) : live.financeRows.status === 'loading' ? '…' : 'Unavailable' },
          { label: ta ? 'கொள்முதல்' : 'Purchases', value: live.cashFlow ? formatINR(live.cashFlow.purchasePaidPaise) : live.stock.status === 'loading' ? '…' : 'Unavailable' },
          { label: ta ? 'விற்பனை வசூல்' : 'Sales collections', value: live.cashFlow ? formatINR(live.cashFlow.salesPaise) : live.stock.status === 'loading' ? '…' : 'Unavailable' },
          { label: ta ? 'லெட்ஜர் இருப்பு' : 'Ledger funds', value: live.cashFlow ? formatINR(live.cashFlow.netIncludingClearingPaise) : live.financeRows.status === 'loading' ? '…' : 'Unavailable', highlight: true },
        ].map(item => (
          <div key={item.label} className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-3.5">
            <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">{item.label}</p>
            <p className={`font-mono-tabular text-lg font-bold mt-1 ${item.highlight ? 'text-[#6B1D2F] dark:text-[#EAB344]' : ''}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Live Active Shift & Closed History Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-3.5">
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">{ta ? 'திறந்த ஷிஃப்ட்' : 'Active shift'}</p>
          <p className="text-sm font-bold mt-1 truncate">
            {live.workspace.data
              ? live.workspace.data.active
                ? live.workspace.data.active.name
                : 'No active shift'
              : live.workspace.status === 'loading'
                ? '…'
                : 'Unavailable'}
          </p>
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2] mt-0.5 truncate">
            {live.workspace.data?.active ? fmtTime(live.workspace.data.active.opened) : 'Auto-open disabled'}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-3.5">
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">{ta ? 'தொடக்க ரொக்கம்' : 'Opening cash'}</p>
          <p className="font-mono-tabular text-lg font-bold mt-1">
            {live.workspace.data?.active?.openingCashPaise !== undefined
              ? formatINR(live.workspace.data.active.openingCashPaise)
              : live.workspace.data?.active
                ? 'Unavailable'
                : '—'}
          </p>
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2] mt-0.5">
            {live.workspace.data?.active?.openingPettyCashPaise !== undefined
              ? `Petty: ${formatINR(live.workspace.data.active.openingPettyCashPaise)}`
              : live.workspace.data?.pettyCashFloatPaise !== undefined
                ? `Outlet float: ${formatINR(live.workspace.data.pettyCashFloatPaise)}`
                : 'Reported by backend when provided'}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-3.5">
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">{ta ? 'மூடிய ஷிஃப்ட் வரலாறு' : 'Closed shifts'}</p>
          <p className="font-mono-tabular text-lg font-bold mt-1">
            {live.workspace.data ? String(live.workspace.data.history.length) : live.workspace.status === 'loading' ? '…' : 'Unavailable'}
          </p>
          <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2] mt-0.5">
            {live.workspace.data?.history[0]
              ? `Latest: ${fmtTime(live.workspace.data.history[0].closed)}`
              : 'No closed shifts recorded'}
          </p>
        </div>
      </div>

      {/* Recharts 7-day Revenue Trend (Strict Live Commercial Flows) */}
      <section
        aria-label="Weekly revenue trend"
        className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4 sm:p-5 shadow-sm space-y-4 min-w-0"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">
              {ta ? 'வாராந்திர வருவாய் போக்கு' : 'Weekly revenue trend'}
            </h2>
            <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
              Authoritative commercial sales flows · Past 7 days (IST)
            </p>
          </div>
          <div className="flex items-baseline gap-4 text-right">
            <div>
              <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">7-day total</p>
              <p className="font-mono-tabular text-base font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                {live.stock.status === 'ready' ? formatINR(weeklyChart.totalPaise) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">Bills</p>
              <p className="font-mono-tabular text-base font-bold">
                {live.stock.status === 'ready' ? weeklyChart.totalBills : '—'}
              </p>
            </div>
          </div>
        </div>

        <div className="relative h-60 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeklyChart.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: tickColor, fontSize: 11 }} dy={6} />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={54}
                allowDecimals={false}
                domain={weeklyChart.totalPaise === 0 ? [0, 100] : [0, 'auto']}
                tick={{ fill: tickColor, fontSize: 11 }}
                tickFormatter={(value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`}
              />
              <Tooltip
                cursor={{ fill: darkMode ? 'rgba(234, 179, 68, 0.08)' : 'rgba(107, 29, 47, 0.06)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload as { dateKey: string; revenuePaise: number; bills: number; isToday: boolean };
                  return (
                    <div className="rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] px-3 py-2 shadow-md text-xs space-y-0.5">
                      <p className="font-semibold">{pt.dateKey}{pt.isToday ? ' · Today' : ''}</p>
                      <p className="font-mono-tabular font-bold text-[#6B1D2F] dark:text-[#EAB344]">{formatINR(pt.revenuePaise)}</p>
                      <p className="text-[#6B5D57] dark:text-[#B6A9A2]">{pt.bills} bill(s)</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="revenueRupees" radius={[6, 6, 0, 0]} maxBarSize={44}>
                {weeklyChart.points.map(entry => (
                  <Cell key={entry.dateKey} fill={entry.isToday ? todayBarColor : priorBarColor} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          {live.stock.status === 'ready' && weeklyChart.totalPaise === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-6">
              <p className="rounded-lg bg-[#FAF6F0]/90 dark:bg-[#261E1D]/90 border border-[#E6DDD0] dark:border-[#2E2422] px-3 py-1.5 text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
                No commercial sales recorded in the past 7 days
              </p>
            </div>
          )}
        </div>
      </section>

      <div className="space-y-3">
        <h2 className="font-display text-lg font-bold">{ta ? 'விரைவு செயல்கள்' : 'Quick actions'}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {quickLinks.filter(id => canAccessModule(live.role, id)).map(id => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveModule(id)}
              className="rounded-xl min-h-[64px] border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] px-4 py-3 text-left text-sm font-semibold flex items-center justify-between gap-3 hover:border-[#6B1D2F] dark:hover:border-[#EAB344] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D99B26] transition"
            >
              <span>{labelModule(id, language)}</span><ArrowRight aria-hidden="true" className="w-4 h-4 shrink-0" />
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
        {live.lastSyncedAt
          ? `Last authoritative sync: ${fmtTime(live.lastSyncedAt)}.`
          : 'Waiting for authoritative backend response.'}
      </p>
    </div>
  );
};

export const LiveShiftView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  const ws = live.workspace.data;
  return (
    <div className="space-y-5">
      <PageHeader title="Shifts & Active Register" subtitle="Authoritative shift state and blind-close history" onRefresh={() => void live.refresh()} loading={live.loading} />
      <LiveShiftOpening />
      <ResourceBoundary state={live.workspace} title="register workspace" onRetry={() => void live.refresh()}>
        {ws && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Active Register</p>
                <p className="text-sm font-bold mt-1">{ws.active ? ws.active.name || ws.active.id : 'No active shift'}</p>
                <p className="text-[11px] text-[#6B5D57] mt-0.5">{ws.active ? fmtTime(ws.active.opened) : 'Auto-open disabled'}</p>
              </div>
              <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Opening Cash / Petty</p>
                <p className="font-mono-tabular text-lg font-bold mt-1">
                  {ws.active?.openingCashPaise !== undefined ? formatINR(ws.active.openingCashPaise) : 'Unavailable'}
                </p>
                <p className="text-[11px] text-[#6B5D57] mt-0.5">
                  {ws.active?.openingPettyCashPaise !== undefined
                    ? `Petty: ${formatINR(ws.active.openingPettyCashPaise)}`
                    : ws.pettyCashFloatPaise !== undefined
                      ? `Outlet float: ${formatINR(ws.pettyCashFloatPaise)}`
                      : 'Not returned by session'}
                </p>
                {live.role==='OWNER'&&ws.active?.drawerCapitalPaise!==undefined&&<p className="text-[11px] mt-1">Linked owner capital: {formatINR(ws.active.drawerCapitalPaise)}</p>}
              </div>
              <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Bills / Refunds</p>
                <p className="font-mono-tabular text-2xl font-bold mt-1">{ws.bills} / {ws.refunds}</p>
              </div>
              <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Commercial Revenue</p>
                <p className="font-mono-tabular text-2xl font-bold mt-1 text-[#6B1D2F] dark:text-[#EAB344]">{formatINR(ws.revenue)}</p>
              </div>
              <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Held Bills</p>
                <p className="font-mono-tabular text-2xl font-bold mt-1">{ws.held}</p>
              </div>
            </div>
            {ws.issue && (
              <div role="status" className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                {ws.issue}
              </div>
            )}
            <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
              <div className="px-4 py-3 border-b border-[#E6DDD0] dark:border-[#2E2422] font-semibold text-sm flex items-center gap-2">
                <Coins className="w-4 h-4 text-[#D99B26]" />
                Closed shift history ({ws.history.length})
              </div>
              {ws.history.length === 0 ? (
                <p className="p-4 text-xs text-[#6B5D57] dark:text-[#B6A9A2]">No closed shifts recorded yet.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
                    <tr>
                      <th className="text-left px-4 py-2.5">Closed (IST)</th>
                      <th className="text-right px-4 py-2.5">Opening Cash</th>
                      <th className="text-right px-4 py-2.5">Variance</th>
                      <th className="text-right px-4 py-2.5">Petty</th>
                      <th className="text-left px-4 py-2.5">Count</th>
                      <th className="text-left px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
                    {ws.history.map((h, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2.5 font-mono-tabular whitespace-nowrap">{fmtTime(h.closed)}</td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular">
                          {h.openingCashPaise !== undefined ? formatINR(h.openingCashPaise) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular">{formatINR(h.variance)}</td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular">{formatINR(h.petty)}</td>
                        <td className="px-4 py-2.5">{h.counted ? 'Blind count recorded' : 'Unverified'}</td>
                        <td className={`px-4 py-2.5 font-semibold ${h.reviewed ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-amber-700 dark:text-amber-300'}`}>
                          {h.reviewed ? 'Reviewed' : 'Pending review'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </ResourceBoundary>
    </div>
  );
};

export const LiveSalesView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  const cf = live.stock.data?.commercialFinance;
  return (
    <div className="space-y-5">
      <PageHeader title="Commercial Sales History" subtitle="Server-verified commercial checkout flows" onRefresh={() => void live.refresh()} loading={live.loading} />
      <ResourceBoundary state={live.stock} title="commercial sales" onRetry={() => void live.refresh()}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
            <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Commercial Revenue</p>
            <p className="font-mono-tabular text-2xl font-bold mt-1 text-[#6B1D2F] dark:text-[#EAB344]">
              {live.workspace.data ? formatINR(live.workspace.data.revenue) : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
            <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Verified Commercial Bills</p>
            <p className="font-mono-tabular text-2xl font-bold mt-1">{live.workspace.data?.bills ?? '—'}</p>
          </div>
          <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4">
            <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">Unverified / Excluded Bills</p>
            <p className="font-mono-tabular text-2xl font-bold mt-1">{cf ? `${cf.unverifiedBills} / ${cf.excludedBills}` : '—'}</p>
          </div>
        </div>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">Timestamp</th>
                <th className="text-left px-4 py-2.5">Type</th>
                <th className="text-right px-4 py-2.5">Cash</th>
                <th className="text-right px-4 py-2.5">UPI</th>
                <th className="text-right px-4 py-2.5">Other Digital</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {!cf || cf.flows.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[#6B5D57]">No commercial sales flows recorded.</td></tr>
              ) : (
                cf.flows.map(f => (
                  <tr key={`${f.kind}:${f.id}`}>
                    <td className="px-4 py-2.5 font-mono-tabular">{fmtTime(f.at)}</td>
                    <td className="px-4 py-2.5 font-semibold">{f.kind}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{formatINR(f.cashPaise)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{formatINR(f.upiPaise)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{formatINR(f.otherDigitalPaise)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveMenuView: React.FC = () => {
  const live = useLiveBackend();
  const [query, setQuery] = useState('');
  if (!live) return null;
  const products = live.billingMenu.data?.products ?? [];
  const costingByProduct = new Map((live.recipeCosting.data?.items ?? []).map(i => [i.productId, i]));
  const costingByRecipe = new Map(
    (live.recipeCosting.data?.items ?? [])
      .filter((i): i is typeof i & { recipeId: string } => typeof i.recipeId === 'string' && i.recipeId.length > 0)
      .map(i => [i.recipeId, i]),
  );
  const filtered = products.filter(p =>
    !query.trim() ||
    p.name.toLowerCase().includes(query.toLowerCase()) ||
    (p.sku || '').toLowerCase().includes(query.toLowerCase()) ||
    (p.category || '').toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Menu & Products" subtitle={`${products.length} authoritative billing SKU(s) · suggested price = ingredient cost × 3 (owner approval required)`} onRefresh={() => void live.refresh()} loading={live.loading} />
      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-3 top-2.5" />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search products or SKUs…"
          className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-3 py-2 text-xs"
        />
      </div>
      <ResourceBoundary state={live.billingMenu} title="billing menu" onRetry={() => void live.refresh()}>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">SKU</th>
                <th className="text-left px-4 py-2.5">Product</th>
                <th className="text-left px-4 py-2.5">Category</th>
                <th className="text-right px-4 py-2.5">Approved Price</th>
                <th className="text-right px-4 py-2.5">Food Cost</th>
                <th className="text-right px-4 py-2.5">Suggested (3×)</th>
                <th className="text-left px-4 py-2.5">BOM Linked</th>
                <th className="text-left px-4 py-2.5">Approval</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {filtered.map(p => {
                const costing = costingByProduct.get(p.id) ?? (p.recipeId ? costingByRecipe.get(p.recipeId) : undefined);
                const linked = costing?.bomLinked === true;
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono-tabular">{p.sku || p.id}</td>
                    <td className="px-4 py-2.5 font-semibold">{p.name}</td>
                    <td className="px-4 py-2.5">{p.category || '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-bold text-[#6B1D2F] dark:text-[#EAB344]">{formatINR(p.pricePaise)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">
                      {costing ? (costing.isFullyCosted ? formatINR(costing.ingredientCostPerServingPaise) : 'Incomplete') : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">
                      {costing?.suggestedSellingPricePaise != null ? formatINR(costing.suggestedSellingPricePaise) : '—'}
                    </td>
                    <td className={`px-4 py-2.5 font-medium ${linked ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-[#6B5D57]'}`}>
                      {linked ? 'Linked' : 'Unlinked'}
                    </td>
                    <td className="px-4 py-2.5 text-[#6B5D57] dark:text-[#B6A9A2]">
                      {costing?.suggestedSellingPriceRequiresOwnerApproval ? 'Owner approval required' : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveIngredientsView: React.FC = () => {
  const live = useLiveBackend();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'STOCKED' | 'ZERO' | 'UNAVAILABLE'>('ALL');
  const [tab, setTab] = useState<'BALANCES' | 'FIFO' | 'MOVEMENTS'>('BALANCES');
  if (!live) return null;
  const rows = live.stock.data?.stock ?? [];
  const stocked = rows.filter(r => r.quantity > 0).length;
  const zero = rows.length - stocked;
  const unavailableRows=rows.filter(r=>typeof r.unavailableQuantity==='number'&&r.unavailableQuantity>0).length;
  const knownAvailability=rows.length>0&&rows.every(r=>Number.isFinite(r.recordedQuantity)&&Number.isFinite(r.expiredQuantity)&&Number.isFinite(r.unavailableQuantity));
  const fifoCount = live.ownerReview.data?.fifo.length ?? 0;
  const moveCount = live.movements.data?.length ?? 0;
  const filtered = rows.filter(r => {
    const okF = filter === 'ALL' || (filter === 'STOCKED' ? r.quantity > 0 : filter==='UNAVAILABLE' ? (r.unavailableQuantity??0)>0 : r.quantity <= 0);
    const okQ = !query.trim() || r.name.toLowerCase().includes(query.toLowerCase()) || r.id.toLowerCase().includes(query.toLowerCase());
    return okF && okQ;
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E6DDD0] dark:border-[#2E2422] pb-2">
        {([
          ['BALANCES', `Stock Balances (${rows.length})`],
          ['FIFO', `Eligible FIFO Lots (${fifoCount})`],
          ['MOVEMENTS', `Movements (${moveCount})`],
        ] as const).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              tab === k
                ? 'bg-[#6B1D2F] text-white'
                : 'bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] text-[#231917] dark:text-[#F7F1E8] hover:border-[#6B1D2F]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>
      {tab === 'FIFO' ? (
        <LiveFifoView />
      ) : tab === 'MOVEMENTS' ? (
        <LiveMovementsView />
      ) : (
        <>
          <PageHeader title="Ingredients & Stock Balances" subtitle={live.stock.data ? `${rows.length} total · ${stocked} stocked · ${zero} without usable stock` : 'Authoritative ingredient balances'} onRefresh={() => void live.refresh()} loading={live.loading} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-3 top-2.5" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search ingredients…" className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-3 py-2 text-xs" />
            </div>
            {([['ALL', `All (${rows.length})`], ['STOCKED', `Stocked (${stocked})`], ['ZERO', `Zero stock (${zero})`], ... (knownAvailability ? [['UNAVAILABLE',`Unavailable (${unavailableRows})`] as const] : [])] as const).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-2 rounded-lg text-xs font-medium border ${filter === k ? 'bg-[#6B1D2F] text-white border-[#6B1D2F]' : 'bg-white dark:bg-[#1D1716] border-[#E6DDD0] dark:border-[#2E2422]'}`}>
                {lbl}
              </button>
            ))}
          </div>
          <ExpiredWastePanel />
          <ResourceBoundary state={live.stock} title="ingredient stock" onRetry={() => void live.refresh()}>
            {knownAvailability&&unavailableRows>0&&<p role="status" className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">{unavailableRows} ingredient(s) have recorded stock excluded from use. Check expired or unavailable lots before using or adjusting physical stock.</p>}
            {!knownAvailability&&rows.length>0&&<p className="text-xs text-[#6B5D57]">Expired/unavailable balances have not been verified by this backend.</p>}
            <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto max-h-[60vh]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
                  <tr>
                    <th className="text-left px-4 py-2.5">Ingredient</th>
                    <th className="text-left px-4 py-2.5">ID</th>
                    <th className="text-right px-4 py-2.5">Usable Stock</th>
                    <th className="text-right px-4 py-2.5">Recorded</th>
                    <th className="text-right px-4 py-2.5">Expired / unavailable</th>
                    <th className="text-left px-4 py-2.5">Unit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
                  {filtered.map(r => (
                    <tr key={r.id}>
                      <td className="px-4 py-2 font-medium">{r.name}</td>
                      <td className="px-4 py-2 font-mono-tabular text-[#6B5D57]">{r.id}</td>
                      <td className={`px-4 py-2 text-right font-mono-tabular font-semibold ${r.quantity > 0 ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-[#6B5D57]/60'}`}>{r.quantity}</td>
                      <td className="px-4 py-2 text-right">{Number.isFinite(r.recordedQuantity)?r.recordedQuantity:'Not verified'}</td>
                      <td className="px-4 py-2 text-right">{Number.isFinite(r.expiredQuantity)&&Number.isFinite(r.unavailableQuantity)?<><span className={r.expiredQuantity!>0?'text-red-700 font-semibold':''}>{r.expiredQuantity} expired</span><br/>{r.unavailableQuantity} unavailable</>:'Not verified'}</td>
                      <td className="px-4 py-2">{r.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ResourceBoundary>
        </>
      )}
    </div>
  );
};

export const LiveFifoView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  const lots = live.ownerReview.data?.fifo ?? [];
  const nameOf = (id: string) =>
    live.ownerReview.data?.review?.masters.find(m => m.id === id)?.name ??
    live.stock.data?.stock.find(s => s.id === id)?.name ??
    id;
  const totalValue = lots.reduce((s, l) => s + l.value, 0);
  return (
    <div className="space-y-4">
      <PageHeader title="FIFO Lots & Valuation" subtitle={`${lots.length} eligible FIFO lot(s) · Remaining value ${formatINR(totalValue)}`} onRefresh={() => void live.refresh()} loading={live.loading} />
      <ResourceBoundary state={live.ownerReview} title="FIFO lots" onRetry={() => void live.refresh()}>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">Batch Code</th>
                <th className="text-left px-4 py-2.5">Ingredient</th>
                <th className="text-left px-4 py-2.5">Received</th>
                <th className="text-left px-4 py-2.5">Expiry</th>
                <th className="text-right px-4 py-2.5">Remaining</th>
                <th className="text-right px-4 py-2.5">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {lots.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-[#6B5D57]">No eligible FIFO lots found.</td></tr>
              ) : (
                lots.map(l => (
                  <tr key={`${l.ingredient}:${l.code}:${l.date}`}>
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold">{l.code}</td>
                    <td className="px-4 py-2.5">{nameOf(l.ingredient)}</td>
                    <td className="px-4 py-2.5 font-mono-tabular">{fmtTime(l.date)}</td>
                    <td className="px-4 py-2.5 font-mono-tabular">{l.expiresAt?fmtTime(l.expiresAt):l.expiryDate??'Not recorded'}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{l.remaining}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">{formatINR(l.value)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveRecipesBomView: React.FC = () => {
  const live = useLiveBackend();
  const [query, setQuery] = useState('');
  if (!live) return null;
  const review = live.ownerReview.data?.review;
  const costingItems = (live.recipeCosting.data?.items ?? []).filter(
    r => !query.trim() || r.name.toLowerCase().includes(query.toLowerCase()) || r.productId.toLowerCase().includes(query.toLowerCase()) || (r.recipeId ?? '').toLowerCase().includes(query.toLowerCase()),
  );
  const masters = review?.masters ?? [];
  const stockUnitById = new Map((live.stock.data?.stock ?? []).map(s => [s.id, s.unit]));
  const filteredMasters = masters.filter(m => !query.trim() || (m.name || '').toLowerCase().includes(query.toLowerCase()) || (m.id || '').toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="space-y-4">
      <PageHeader title="Recipes, BOM & Food Costing" subtitle="Authoritative live server costing (suggested selling price = actual ingredient cost × 3; owner approval required)" onRefresh={() => void live.refresh()} loading={live.loading} />
      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-3 top-2.5" />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search recipes or ingredients…" className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-3 py-2 text-xs" />
      </div>
      <ResourceBoundary state={live.recipeCosting} title="authoritative recipe costing" onRetry={() => void live.refresh()}>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <div className="px-4 py-2.5 border-b border-[#E6DDD0] dark:border-[#2E2422] text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
            <span>Live Food Costing &amp; 3× Suggested Pricing ({costingItems.length})</span>
            <span className="text-[11px] font-normal text-[#6B5D57] dark:text-[#B6A9A2]">
              Rule: ingredient cost × 3 · Owner approves final price (existing prices preserved)
            </span>
          </div>
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">Recipe / Product</th>
                <th className="text-right px-4 py-2.5">Current Price</th>
                <th className="text-right px-4 py-2.5">Ingredient Cost</th>
                <th className="text-right px-4 py-2.5">Suggested (3×)</th>
                <th className="text-left px-4 py-2.5">Approval Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {costingItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#6B5D57] dark:text-[#B6A9A2]">
                    No approved recipes returned by the live backend for this filter.
                  </td>
                </tr>
              ) : (
                costingItems.map(r => (
                  <tr key={JSON.stringify([r.productId, r.recipeId])}>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">
                      {r.currentSellingPricePaise > 0 ? formatINR(r.currentSellingPricePaise) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">
                      {r.isFullyCosted ? formatINR(r.ingredientCostPerServingPaise) : 'Incomplete'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold text-[#6B1D2F] dark:text-[#EAB344]">
                      {r.suggestedSellingPricePaise !== null ? formatINR(r.suggestedSellingPricePaise) : 'Incomplete costing'}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.suggestedSellingPriceRequiresOwnerApproval ? 'Owner approval required' : '—'}
                      {!r.isFullyCosted && r.validationIssues.length > 0 ? ` (${r.validationIssues.join(', ')})` : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
      <ResourceBoundary state={live.ownerReview} title="recipes & BOM review" onRetry={() => void live.refresh()}>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto max-h-[50vh]">
          <div className="px-4 py-2.5 border-b border-[#E6DDD0] dark:border-[#2E2422] text-xs font-semibold flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#D99B26]" />
            Ingredient master & costing verification ({filteredMasters.length})
          </div>
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2">Ingredient</th>
                <th className="text-left px-4 py-2">ID</th>
                <th className="text-left px-4 py-2">Unit</th>
                <th className="text-left px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {filteredMasters.map(m => {
                const unit = stockUnitById.get(m.id);
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-2 font-medium">{m.name}</td>
                    <td className="px-4 py-2 font-mono-tabular text-[#6B5D57]">{m.id}</td>
                    <td className="px-4 py-2 font-mono-tabular">{unit ? unit : 'Unavailable'}</td>
                    <td className="px-4 py-2">{m.issues.length ? m.issues.join('; ') : 'Valid'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveMovementsView: React.FC = () => {
  const live = useLiveBackend();
  const [query, setQuery] = useState('');
  if (!live) return null;
  const rows = live.movements.data ?? [];
  const nameOf = (id: string) => live.stock.data?.stock.find(s => s.id === id)?.name ?? id;
  const filtered = rows.filter(r => !query.trim() || nameOf(r.ingredient).toLowerCase().includes(query.toLowerCase()) || r.kind.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="space-y-4">
      <PageHeader title="Stock Movements" subtitle={`Latest ${rows.length} stock ledger movements`} onRefresh={() => void live.refresh()} loading={live.loading} />
      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-3 top-2.5" />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search ingredient or movement type…" className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-3 py-2 text-xs" />
      </div>
      <ResourceBoundary state={live.movements} title="stock movements" onRetry={() => void live.refresh()}>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Ingredient</th>
                <th className="text-left px-4 py-2.5">Type</th>
                <th className="text-right px-4 py-2.5">Qty Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {filtered.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-[#6B5D57]">No stock movements recorded.</td></tr>
              ) : (
                filtered.map((m, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2 font-mono-tabular">{fmtTime(m.date)}</td>
                    <td className="px-4 py-2 font-medium">{nameOf(m.ingredient)}</td>
                    <td className="px-4 py-2">{m.kind}</td>
                    <td className={`px-4 py-2 text-right font-mono-tabular font-semibold ${m.quantity >= 0 ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-red-700 dark:text-red-400'}`}>
                      {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LivePurchasesView: React.FC = () => {
  const live = useLiveBackend();
  const [amendTarget, setAmendTarget] = useState<{ id: string; invoice: string; total: number } | null>(null);
  const [corrected, setCorrected] = useState('');
  const [reason, setReason] = useState('');
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [amendMsg, setAmendMsg] = useState('');
  const [busy, setBusy] = useState(false);

  if (!live) return null;
  const receipts = live.stock.data?.receipts ?? [];
  const total = receipts.reduce((s, r) => s + r.total, 0);
  const canAmend = !live.previewReadOnly && live.ownerTools && live.capabilities?.purchaseAmendmentEnabled === true;

  const runPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendTarget || !canAmend) return;
    setBusy(true);
    setAmendMsg('');
    try {
      const t = await live.token();
      if (!t) throw new Error('Session expired.');
      const res = await previewPurchaseAmendment(t, {
        receiptId: amendTarget.id,
        expectedTotalPaise: amendTarget.total,
        correctedTotalPaise: Math.round(Number(corrected) * 100),
        reason: reason.trim(),
      });
      setPreviewToken(res.body.result?.token ?? null);
      setAmendMsg(res.body.result?.message || 'Preview completed.');
    } catch (err) {
      setAmendMsg(err instanceof Error ? err.message : 'Amendment preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const runSave = async () => {
    if (!amendTarget || !previewToken || !canAmend) return;
    setBusy(true);
    try {
      const t = await live.token();
      if (!t) throw new Error('Session expired.');
      await savePurchaseAmendment(t, {
        receiptId: amendTarget.id,
        expectedTotalPaise: amendTarget.total,
        correctedTotalPaise: Math.round(Number(corrected) * 100),
        reason: reason.trim(),
        token: previewToken,
      });
      setAmendMsg('Purchase amendment saved.');
      setAmendTarget(null);
      setPreviewToken(null);
      void live.refresh();
    } catch (err) {
      setAmendMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Purchases & Receipts" subtitle={`${receipts.length} posted receipt(s) · Total ${formatINR(total)}`} onRefresh={() => void live.refresh()} loading={live.loading} />
      {live.previewReadOnly && (
        <div role="status" className="rounded-xl border border-[#D99B26]/50 bg-[#D99B26]/15 px-3.5 py-2 text-xs font-medium">
          Owner preview · Read only · No billing — purchase creation and amendments are disabled.
        </div>
      )}
      <ResourceBoundary state={live.stock} title="purchase receipts" onRetry={() => void live.refresh()}>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Invoice</th>
                <th className="text-left px-4 py-2.5">Supplier</th>
                <th className="text-right px-4 py-2.5">Lines</th>
                <th className="text-right px-4 py-2.5">Total</th>
                <th className="text-right px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {receipts.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-[#6B5D57]">No posted purchase receipts found.</td></tr>
              ) : (
                receipts.map(r => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono-tabular">{fmtTime(r.date)}</td>
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold">{r.invoice}</td>
                    <td className="px-4 py-2.5">{r.supplier}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{r.lines}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-bold text-[#6B1D2F] dark:text-[#EAB344]">{formatINR(r.total)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={!canAmend}
                        onClick={() => {
                          setAmendTarget({ id: r.id, invoice: r.invoice, total: r.total });
                          setPreviewToken(null);
                          setAmendMsg('');
                        }}
                        className="px-2.5 py-1 rounded border border-[#E6DDD0] dark:border-[#2E2422] font-medium disabled:opacity-40"
                      >
                        Amend
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {amendTarget && (
          <form onSubmit={runPreview} className="rounded-xl border border-[#6B1D2F]/40 bg-white dark:bg-[#1D1716] p-4 space-y-3 text-xs">
            <h3 className="font-bold">Amend Receipt {amendTarget.invoice} (original {formatINR(amendTarget.total)})</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required type="number" step="0.01" placeholder="Corrected total (₹)" value={corrected} onChange={e => setCorrected(e.target.value)} className="rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-3 py-2" />
              <input required minLength={3} placeholder="Reason" value={reason} onChange={e => setReason(e.target.value)} className="rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] px-3 py-2" />
            </div>
            {amendMsg && <p role="status">{amendMsg}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className="px-3.5 py-2 rounded-lg bg-[#6B1D2F] text-white font-semibold">Preview</button>
              {previewToken && <button type="button" disabled={busy} onClick={() => void runSave()} className="px-3.5 py-2 rounded-lg bg-[#1E4D3B] text-white font-semibold">Confirm Save</button>}
              <button type="button" onClick={() => setAmendTarget(null)} className="px-3.5 py-2 rounded-lg border">Cancel</button>
            </div>
          </form>
        )}
      </ResourceBoundary>
    </div>
  );
};

export const LiveSuppliersView: React.FC = () => {
  const live = useLiveBackend();
  const [query, setQuery] = useState('');
  if (!live) return null;
  const suppliers = live.stock.data?.suppliers ?? [];
  const filtered = suppliers.filter(s => !query.trim() || s.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="space-y-4">
      <PageHeader title="Suppliers" subtitle={`${suppliers.length} authoritative supplier record(s)`} onRefresh={() => void live.refresh()} loading={live.loading} />
      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-3 top-2.5" />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search suppliers…" className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-3 py-2 text-xs" />
      </div>
      <ResourceBoundary state={live.stock} title="suppliers" onRetry={() => void live.refresh()}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.length === 0 ? (
            <p className="text-xs text-[#6B5D57]">No suppliers found.</p>
          ) : (
            filtered.map(s => (
              <div key={s.id} className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4 flex items-center gap-3">
                <Truck className="w-5 h-5 text-[#D99B26] shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate">{s.name}</p>
                  <p className="font-mono-tabular text-[11px] text-[#6B5D57] truncate">{s.id}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveFinanceView: React.FC<{ title?: string; filterType?: LedgerScope }> = ({
  title = 'Finance & Cash Flow',
  filterType = 'ALL',
}) => {
  const live = useLiveBackend();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'REVERSED'>('ALL');
  const [adding,setAdding]=useState(false);
  const token=live?.token;
  const admin=React.useCallback((op:string,input?:unknown)=>{
    if(!token) return Promise.reject(new Error('Owner session unavailable'));
    return op==='stock'?adminRequest(token,'stock'):adminRequest(token,'finance',{op,input});
  },[token]);
  if (!live) return null;
  // Access is independent of commercial billing. The server still enforces
  // owner authorization and denies all writes in a read-only preview.
  const canAdd=live.role==='OWNER'&&live.ownerTools&&!live.previewReadOnly&&!live.sessionExpired;
  if(adding&&canAdd) return <div className="space-y-4">
    <button type="button" className="px-4 py-2 rounded-lg border border-[#6B1D2F] font-semibold" onClick={()=>{setAdding(false);void live.refresh()}}>Return to finance records</button>
    <OwnerFinance embedded initialEntryType={filterType==='INVESTMENT'?'OWNER_CAPITAL':filterType==='PETTY_CASH'?'PETTY_CASH':'DAILY'} admin={admin} token={live.token} logout={live.logout}/>
  </div>;
  const rows = live.financeRows.data ?? [];
  const cf = live.cashFlow;
  const fs = live.financeSummary;
  const { matches, reversed: reversedIds, capital, spending } = ledgerView(rows, filterType, query);
  const seqById = new Map(rows.map(r => [r.id, r.seq]));
  const filtered = matches.filter(r => {
    const reversed = r.kind === 'REVERSAL' || reversedIds.has(r.id);
    return statusFilter === 'ALL' || (statusFilter === 'REVERSED' ? reversed : !reversed);
  });

  return (
    <div className="space-y-5">
      <PageHeader title={title} subtitle="Full ledger includes pre-opening expenses. Reversed entries are excluded from active totals." onRefresh={() => void live.refresh()} loading={live.loading}
        action={canAdd?<button type="button" onClick={()=>setAdding(true)} className="inline-flex min-h-11 items-center px-4 py-2 rounded-lg bg-[#6B1D2F] text-white font-semibold">+ Add entry</button>:undefined}/>
      {live.previewReadOnly&&<p role="status" className="rounded-lg border border-amber-300 p-3 text-sm">This preview is read-only. <a className="underline font-semibold" href="https://pos.96degree.co.in">Open production POS</a> to add entries.</p>}
      {!live.previewReadOnly&&live.role==='OWNER'&&!canAdd&&<p role="status" className="rounded-lg border border-amber-300 p-3 text-sm">Owner entry access is unavailable. Sign in again with your authorized Google account.</p>}
      <ResourceBoundary state={live.financeRows} title="finance ledger" onRetry={() => void live.refresh()}>
        {filterType !== 'ALL' && statusFilter !== 'REVERSED' && (
          <div className="flex flex-wrap gap-4 rounded-xl border border-[#E6DDD0] p-4 text-sm">
            {filterType === 'INVESTMENT' && <span>Owner contributions <strong>{formatINR(capital)}</strong></span>}
            <span>{filterType === 'INVESTMENT' ? 'Asset purchases' : 'Active spending'} <strong>{formatINR(spending)}</strong></span>
          </div>
        )}
        {filterType === 'ALL' && cf && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ['Capital', cf.capitalPaise],
              ['Other payments', cf.manualOutPaise],
              ['Purchases', cf.purchasePaidPaise],
              ['Sales collections', cf.salesPaise],
              ['Ledger funds', cf.netIncludingClearingPaise],
            ].map(([label, amount]) => (
              <div key={String(label)} className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-3.5">
                <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">{label}</p>
                <p className="font-mono-tabular text-lg font-bold mt-1 text-[#6B1D2F] dark:text-[#EAB344]">
                  {formatINR(Number(amount))}
                </p>
              </div>
            ))}
          </div>
        )}
        {filterType === 'ALL' && fs && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {PAYMENT_METHODS.map(m => {
              const bal = fs.byMethod[m];
              return (
                <div key={m} className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0]/60 dark:bg-[#261E1D]/60 p-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold">{m} Ledger</p>
                    <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2] font-mono-tabular">
                      In {formatINR(bal.inPaise)} · Out {formatINR(bal.outPaise)}
                    </p>
                  </div>
                  <p className="font-mono-tabular text-sm font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                    {formatINR(bal.balancePaise)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-3 top-2.5" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search payee, category, or reason…" className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-3 py-2 text-xs" />
          </div>
          {(['ALL', 'ACTIVE', 'REVERSED'] as const).map(st => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-2 rounded-lg text-xs font-medium border ${
                statusFilter === st
                  ? 'bg-[#6B1D2F] text-white border-[#6B1D2F]'
                  : 'bg-white dark:bg-[#1D1716] border-[#E6DDD0] dark:border-[#2E2422]'
              }`}
            >
              {st === 'ALL' ? `All (${matches.length})` : st === 'ACTIVE' ? 'Active' : 'Reversed / Reversals'}
            </button>
          ))}
        </div>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF6F0] dark:bg-[#261E1D] text-[#6B5D57] dark:text-[#B6A9A2]">
              <tr>
                <th className="text-left px-4 py-2.5">#</th>
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Type &amp; Status</th>
                <th className="text-left px-4 py-2.5">Payee / Description</th>
                <th className="text-left px-4 py-2.5">Method</th>
                <th className="text-right px-4 py-2.5">Signed Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
              {filtered.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-[#6B5D57]">No matching ledger entries.</td></tr>
              ) : (
                filtered.map(r => {
                  const isReversalRow = r.kind === 'REVERSAL';
                  const wasReversed = !isReversalRow && reversedIds.has(r.id);
                  // A REVERSAL row offsets the original entry's direction in the ledger.
                  const netPositive = isReversalRow ? r.direction === 'OUT' : r.direction === 'IN';
                  const targetSeq = r.reversesId ? seqById.get(r.reversesId) : undefined;
                  return (
                    <tr key={r.id} className={wasReversed ? 'opacity-65' : ''}>
                      <td className="px-4 py-2.5 font-mono-tabular whitespace-nowrap">#{r.seq}</td>
                      <td className="px-4 py-2.5 font-mono-tabular whitespace-nowrap">{r.occurredOn}</td>
                      <td className="px-4 py-2.5">
                        <p>{TYPE_LABELS[r.entryType] || r.entryType}</p>
                        {isReversalRow ? (
                          <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                            Reversal{targetSeq ? ` of #${targetSeq}` : ''}
                          </span>
                        ) : wasReversed ? (
                          <span className="text-[11px] font-semibold text-[#6B5D57]">Reversed</span>
                        ) : (
                          <span className="text-[11px] text-[#1E4D3B] dark:text-[#6EE7B7]">Active</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{r.payee}</p>
                        <p className="text-[11px] text-[#6B5D57]">{r.description}</p>
                        {isReversalRow && r.reason && (
                          <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">Reason: {r.reason}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular">{r.paymentMethod}</td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono-tabular font-bold ${
                          wasReversed ? 'line-through text-[#6B5D57]' : netPositive ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-[#6B1D2F] dark:text-[#EAB344]'
                        }`}
                      >
                        {netPositive ? '+' : '−'}{formatINR(r.amountPaise)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveProductionView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  return (
    <div className="space-y-4">
      <PageHeader title="Production & Semi-Finished" subtitle="Server-gated premix FIFO production status" onRefresh={() => void live.refresh()} loading={live.loading} />
      {live.role==='OWNER'&&!live.previewReadOnly&&<WaBatchDraftInbox token={live.token}/>}
      {live.role==='OWNER'?<PremixFifoReview readOnly={live.previewReadOnly} command={async(op,input)=>{
        const token=await live.token();
        if(!token)throw Error('Sign in again with Google.');
        const {status,body}=await productionRequest(token,op,input);
        if(status===403)throw Error('Verified owner access required. Preview sessions cannot save changes.');
        if(!body.ok)throw Error('Request failed. Check ingredient units and refresh the register before retrying.');
        return body.result;
      }}/>:<p>Owner access required for recipe configuration and FIFO costing.</p>}
    </div>
  );
};

export const LiveReportsView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  const cf = live.cashFlow;
  const fifoValue = live.ownerReview.data ? live.ownerReview.data.fifo.reduce((s, l) => s + l.value, 0) : null;
  return (
    <div className="space-y-5">
      <PageHeader title="Reports & Reconciliation" subtitle="Consolidated operational snapshot from authoritative backend records" onRefresh={() => void live.refresh()} loading={live.loading} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-bold">Cash Flow Reconciliation</h2>
          {cf ? (
            <dl className="space-y-2 font-mono-tabular">
              <div className="flex justify-between"><dt>Capital invested</dt><dd className="font-semibold">{formatINR(cf.capitalPaise)}</dd></div>
              <div className="flex justify-between"><dt>Other payments</dt><dd>{formatINR(cf.manualOutPaise)}</dd></div>
              <div className="flex justify-between"><dt>Purchases paid</dt><dd>{formatINR(cf.purchasePaidPaise)}</dd></div>
              <div className="flex justify-between"><dt>Sales collections</dt><dd>{formatINR(cf.salesPaise)}</dd></div>
              <div className="flex justify-between"><dt>Refunds</dt><dd>{formatINR(cf.refundPaise)}</dd></div>
              <div className="flex justify-between pt-2 border-t border-[#E6DDD0] dark:border-[#2E2422] font-bold text-sm">
                <dt>Ledger funds</dt><dd className="text-[#6B1D2F] dark:text-[#EAB344]">{formatINR(cf.netIncludingClearingPaise)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-[#6B5D57]">Waiting for both finance ledger and stock payloads.</p>
          )}
        </div>
        <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-bold">Inventory & Menu Summary</h2>
          <dl className="space-y-2 font-mono-tabular">
            <div className="flex justify-between"><dt>Billing SKUs</dt><dd>{live.billingMenu.data?.products.length ?? 'Unavailable'}</dd></div>
            <div className="flex justify-between"><dt>Ingredients tracked</dt><dd>{live.stock.data?.stock.length ?? 'Unavailable'}</dd></div>
            <div className="flex justify-between"><dt>Eligible FIFO lots</dt><dd>{live.ownerReview.data?.fifo.length ?? 'Unavailable'}</dd></div>
            <div className="flex justify-between"><dt>FIFO stock value</dt><dd>{fifoValue !== null ? formatINR(fifoValue) : 'Unavailable'}</dd></div>
            <div className="flex justify-between"><dt>Suppliers</dt><dd>{live.stock.data?.suppliers.length ?? 'Unavailable'}</dd></div>
            <div className="flex justify-between"><dt>Posted purchase receipts</dt><dd>{live.stock.data?.receipts?.length ?? 'Unavailable'}</dd></div>
          </dl>
        </div>
      </div>
    </div>
  );
};

export const LiveStaffView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  const rows = live.staff.data ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Outlet Staff Roster" subtitle="Server-authorized read-only staff overview (no credentials or account IDs exposed)" onRefresh={() => void live.refresh()} loading={live.loading} />
      <ResourceBoundary state={live.staff} title="staff roster" onRetry={() => void live.refresh()}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {rows.length === 0 ? (
            <p className="text-xs text-[#6B5D57]">No staff records returned for this outlet.</p>
          ) : (
            rows.map((s, i) => (
              <div key={i} className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Users className="w-4 h-4 text-[#D99B26] shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{s.name}</p>
                    <p className="text-[11px] text-[#6B5D57]">{s.role.replace('_', ' ')}</p>
                  </div>
                </div>
                <span className={`text-[11px] font-semibold ${s.active ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-[#6B5D57]'}`}>
                  {s.active ? 'Active' : 'Inactive'}
                </span>
              </div>
            ))
          )}
        </div>
      </ResourceBoundary>
    </div>
  );
};

export const LiveAdminIntegrationsView: React.FC = () => {
  const live = useLiveBackend();
  if (!live) return null;
  const caps = live.capabilities;
  const statusRows = [
    { label: 'Google Owner Authentication', enabled: true, note: `${live.authenticationMethod} · ${live.aal.toUpperCase()}` },
    { label: 'Preview Read-Only Policy', enabled: live.previewReadOnly, note: live.previewReadOnly ? 'Owner preview · Read only · No billing' : 'Active write checks enforced by server' },
    { label: 'Commercial Cash Release', enabled: live.cashEnabled, note: live.cashEnabled ? 'Enabled by server' : 'Disabled for current session' },
    { label: 'Purchase Amendments', enabled: !live.previewReadOnly && caps?.purchaseAmendmentEnabled === true, note: live.previewReadOnly ? 'Disabled in read-only preview' : caps?.purchaseAmendmentEnabled ? 'purchaseAmendmentPreview / Save' : 'Disabled by server policy' },
    { label: 'WhatsApp Receipts Release', enabled: caps?.metaReceiptsEnabled === true && !live.previewReadOnly, note: caps?.metaReceiptsEnabled===true&&!live.previewReadOnly?'Enabled by server':'On hold — no automated sending' },
    { label: 'WhatsApp Provider Readiness', enabled: live.receiptReadiness.data?.direct==='READY'||live.receiptReadiness.data?.fallback==='READY', note: live.receiptReadiness.data?('Direct: '+String(live.receiptReadiness.data.direct??'Not verified')+' · Fallback: '+String(live.receiptReadiness.data.fallback??'Not verified')):live.receiptReadiness.error||'Not verified' },
    { label: 'Website Menu Synchronization', enabled: caps?.websiteMenuSyncEnabled === true, note: caps?.websiteMenuSyncEnabled ? 'Triggered server-side on menu edit' : 'Unavailable' },
    { label: 'Loyalty Program API', enabled: false, note: 'Not exposed by current backend contract' },
    { label: 'Database Backup & Restore', enabled: false, note: 'Managed outside browser UI (no client restore endpoint)' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Administration & Integrations" subtitle="Single unified status view of server-authorized capabilities" onRefresh={() => void live.refresh()} loading={live.loading} />
      <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422]">
        {statusRows.map(row => (
          <div key={row.label} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5">
              {row.enabled ? (
                <CheckCircle2 className="w-4 h-4 text-[#1E4D3B] dark:text-[#6EE7B7] shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-[#6B5D57] shrink-0" />
              )}
              <span className="font-semibold text-sm">{row.label}</span>
            </div>
            <span className="text-[#6B5D57] dark:text-[#B6A9A2] font-mono-tabular">{row.note}</span>
          </div>
        ))}
      </div>
      <ReceiptDeliverySummary />
    </div>
  );
};
