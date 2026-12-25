import React, { useMemo } from 'react';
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
import { Boxes, CreditCard, PackageCheck, ReceiptIndianRupee, RefreshCw, ShieldCheck } from 'lucide-react';
import { useBusinessOS } from '../store/BusinessOSContext';
import { useLiveBackend } from '../lib/liveBackendContext';
import { canViewFinancialSecrets } from '../utils/rbac';
import { getQuickModules, isNavigableModule, istDateKey, visibleSales } from '../utils/navigation';
import { labelModule } from '../i18n/translations';
import { formatINR } from '../utils/formatters';

interface DailyRevenuePoint {
  dateKey: string;
  label: string;
  revenuePaise: number;
  revenueRupees: number;
  bills: number;
  isToday: boolean;
}

export const DashboardOverview: React.FC = () => {
  const { sessionUser, selectedBranchId, sales, language, darkMode, setActiveModule } = useBusinessOS();
  const live = useLiveBackend();
  const ta = language === 'ta';
  const today = istDateKey(new Date().toISOString());

  const { recorded, total, weeklyData, weekTotalPaise, weekBillCount } = useMemo(() => {
    if (!sessionUser) {
      return {
        recorded: [],
        total: 0,
        weeklyData: [] as DailyRevenuePoint[],
        weekTotalPaise: 0,
        weekBillCount: 0,
      };
    }

    const authorized = visibleSales(sales, sessionUser.role, sessionUser.branchId, selectedBranchId, sessionUser.uid)
      .filter(s => s.paymentStatus !== 'REFUNDED' && s.kdsStatus !== 'CANCELLED');

    const byDay = new Map<string, { paise: number; bills: number }>();
    for (const sale of authorized) {
      const key = istDateKey(sale.createdAt);
      if (!key) continue;
      const existing = byDay.get(key) ?? { paise: 0, bills: 0 };
      existing.paise += sale.totalPaise;
      existing.bills += 1;
      byDay.set(key, existing);
    }

    const [y, m, d] = today.split('-').map(Number);
    const baseUtc = Date.UTC(y, m - 1, d);
    const dayFormatter = new Intl.DateTimeFormat(ta ? 'ta-IN' : 'en-IN', {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

    const points: DailyRevenuePoint[] = [];
    let runningPaise = 0;
    let runningBills = 0;

    for (let offset = 6; offset >= 0; offset -= 1) {
      const dt = new Date(baseUtc - offset * 86_400_000);
      const key = dt.toISOString().slice(0, 10);
      const bucket = byDay.get(key) ?? { paise: 0, bills: 0 };
      runningPaise += bucket.paise;
      runningBills += bucket.bills;
      points.push({
        dateKey: key,
        label: dayFormatter.format(dt),
        revenuePaise: bucket.paise,
        revenueRupees: bucket.paise / 100,
        bills: bucket.bills,
        isToday: offset === 0,
      });
    }

    const todaySales = authorized.filter(s => istDateKey(s.createdAt) === today);
    const todayTotal = todaySales.reduce((sum, s) => sum + s.totalPaise, 0);

    return {
      recorded: todaySales,
      total: todayTotal,
      weeklyData: points,
      weekTotalPaise: runningPaise,
      weekBillCount: runningBills,
    };
  }, [sessionUser, sales, selectedBranchId, today, ta]);

  if (!sessionUser) return null;
  const { role } = sessionUser;

  const shortcuts = [
    ...new Set([
      ...getQuickModules(role),
      'pos_billing',
      'procurement',
      'inventory',
      'recipes_production',
      'daily_expenses',
      'finance_accounting',
      'reports',
    ] as const),
  ].filter(id => id !== 'executive_dashboard' && id !== 'branch_management' && id !== 'franchise_management' && isNavigableModule(role, id));

  const gridColor = darkMode ? '#2E2422' : '#E6DDD0';
  const tickColor = darkMode ? '#B6A9A2' : '#6B5D57';
  const todayBarColor = darkMode ? '#EAB344' : '#6B1D2F';
  const priorBarColor = darkMode ? '#A63A50' : '#D99B26';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#231917] dark:text-[#F7F1E8]">
            {ta ? 'நிர்வாக முகப்பு' : 'Executive Dashboard'}
          </h1>
          <p className="text-xs sm:text-sm text-[#6B5D57] dark:text-[#B6A9A2] mt-1">
            {today} · IST · Valayapatty · {ta ? 'பானகம் கஃபே' : 'Paanagam Café'}
          </p>
        </div>
        {live && (
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-xs font-medium text-[#1E4D3B] dark:text-[#4BB88A]">
              <ShieldCheck className="w-3.5 h-3.5" />
              {live.previewReadOnly
                ? ta ? 'வாசிப்பு-மட்டும் முன்னோட்டம்' : 'Read-only preview'
                : ta ? 'நேரலை சேவையகம்' : 'Live backend'}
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
        )}
      </div>

      {live && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            {
              label: ta ? 'பில்லிங் மெனு SKUs' : 'Billing Menu SKUs',
              value: live.billingMenuCount !== null ? String(live.billingMenuCount) : live.loading ? '…' : '—',
              icon: CreditCard,
            },
            {
              label: ta ? 'FIFO சரக்கு தொகுதிகள்' : 'FIFO Stock Lots',
              value: live.stockSummary !== null ? String(live.stockSummary.lotCount) : live.loading ? '…' : '—',
              icon: Boxes,
            },
            {
              label: ta ? 'குறைந்த சரக்கு எச்சரிக்கைகள்' : 'Low-Stock Alerts',
              value: live.stockSummary !== null ? String(live.stockSummary.lowStockCount) : live.loading ? '…' : '—',
              icon: PackageCheck,
            },
            {
              label: ta ? 'நிதி பதிவுகள்' : 'Finance Entries',
              value: live.financeEntryCount !== null ? String(live.financeEntryCount) : live.loading ? '…' : '—',
              icon: ReceiptIndianRupee,
            },
          ].map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4 shadow-sm"
            >
              <div className="flex items-center justify-between text-[#6B5D57] dark:text-[#B6A9A2]">
                <p className="text-xs font-medium">{label}</p>
                <Icon className="w-4 h-4 text-[#D99B26]" />
              </div>
              <p className="font-mono-tabular text-2xl font-bold mt-2 text-[#6B1D2F] dark:text-[#EAB344]">
                {value}
              </p>
            </div>
          ))}
        </div>
      )}

      {live?.error && (
        <div role="status" className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
          {ta ? 'சேவையக தரவு புதுப்பிப்பு பிழை: ' : 'Backend sync notice: '}
          {live.error}
        </div>
      )}

      {canViewFinancialSecrets(role) && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {[
              [ta ? 'இன்றைய விற்பனை' : 'Today’s recorded sales', formatINR(total)],
              [ta ? 'ரசீதுகள்' : 'Bills', String(recorded.length)],
              [ta ? 'சராசரி ரசீது' : 'Average bill', formatINR(recorded.length ? Math.round(total / recorded.length) : 0)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4"
              >
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">{label}</p>
                <p className="font-mono-tabular text-2xl font-bold mt-2">{value}</p>
              </div>
            ))}
          </div>

          <section
            aria-label={ta ? 'வாராந்திர வருவாய் போக்கு' : 'Weekly revenue trend'}
            className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-4 sm:p-5 shadow-sm space-y-4 min-w-0"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#231917] dark:text-[#F7F1E8]">
                  {ta ? 'வாராந்திர வருவாய் போக்கு' : 'Weekly revenue trend'}
                </h2>
                <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2] mt-0.5">
                  {ta ? 'கடந்த 7 நாட்கள் · IST' : 'Daily recorded sales · Past 7 days (IST)'}
                </p>
              </div>
              <div className="flex items-baseline gap-4 text-right">
                <div>
                  <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
                    {ta ? '7 நாள் மொத்தம்' : '7-day total'}
                  </p>
                  <p className="font-mono-tabular text-base font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                    {formatINR(weekTotalPaise)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
                    {ta ? 'ரசீதுகள்' : 'Bills'}
                  </p>
                  <p className="font-mono-tabular text-base font-bold">
                    {weekBillCount}
                  </p>
                </div>
              </div>
            </div>

            <div className="relative h-60 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    dy={6}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={54}
                    allowDecimals={false}
                    domain={weekTotalPaise === 0 ? [0, 100] : [0, 'auto']}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickFormatter={(value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`}
                  />
                  <Tooltip
                    cursor={{ fill: darkMode ? 'rgba(234, 179, 68, 0.08)' : 'rgba(107, 29, 47, 0.06)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const point = payload[0].payload as DailyRevenuePoint;
                      return (
                        <div className="rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] px-3 py-2 shadow-md text-xs space-y-0.5">
                          <p className="font-semibold text-[#231917] dark:text-[#F7F1E8]">
                            {point.dateKey}{point.isToday ? (ta ? ' · இன்று' : ' · Today') : ''}
                          </p>
                          <p className="font-mono-tabular font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                            {formatINR(point.revenuePaise)}
                          </p>
                          <p className="text-[#6B5D57] dark:text-[#B6A9A2]">
                            {point.bills} {ta ? 'ரசீதுகள்' : point.bills === 1 ? 'bill' : 'bills'}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="revenueRupees" radius={[6, 6, 0, 0]} maxBarSize={44}>
                    {weeklyData.map(entry => (
                      <Cell
                        key={entry.dateKey}
                        fill={entry.isToday ? todayBarColor : priorBarColor}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>

              {weekTotalPaise === 0 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-6">
                  <p className="rounded-lg bg-[#FAF6F0]/90 dark:bg-[#261E1D]/90 border border-[#E6DDD0] dark:border-[#2E2422] px-3 py-1.5 text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
                    {ta ? 'கடந்த 7 நாட்களில் விற்பனைப் பதிவு இல்லை' : 'No recorded sales in the past 7 days'}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#6B1D2F] dark:bg-[#EAB344]" />
                {ta ? 'இன்று' : 'Today'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#D99B26] dark:bg-[#A63A50]" />
                {ta ? 'முந்தைய 6 நாட்கள்' : 'Previous 6 days'}
              </span>
            </div>
          </section>
        </>
      )}

      <div className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#231917] dark:text-[#F7F1E8]">
          {ta ? 'விரைவு செயல்கள்' : 'Quick actions'}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {shortcuts.map(id => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveModule(id)}
              className="rounded-xl min-h-[52px] border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] px-4 py-3 text-left text-sm font-medium hover:border-[#6B1D2F] dark:hover:border-[#EAB344] transition"
            >
              {labelModule(id, language)}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
        {live?.lastSyncedAt
          ? ta
            ? `கடைசி ஒத்திசைவு: ${new Date(live.lastSyncedAt).toLocaleTimeString('en-IN')}. விரிவான கணக்குகளுக்கு அறிக்கைகளைப் பார்க்கவும்.`
            : `Last synced ${new Date(live.lastSyncedAt).toLocaleTimeString('en-IN')}. Open authorized finance and reports modules for full ledger details.`
          : ta
            ? 'விரிவான கணக்குகளுக்கு அறிக்கைகளைப் பார்க்கவும்.'
            : 'Open authorized finance and reports pages for detailed accounting. This summary is not a ledger or a projection.'}
      </p>
    </div>
  );
};


