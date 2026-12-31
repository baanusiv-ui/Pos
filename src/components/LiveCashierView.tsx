import { parseQuantity } from './billingEntry';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  Delete,
  Grid,
  Lock,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { useLiveBackend } from '../lib/liveBackendContext';
import {LiveShiftOpening} from './LiveShiftOpening';
import { useBusinessOS } from '../store/BusinessOSContext';
import { formatINR } from '../utils/formatters';
import {
  createNumpadState,
  handleNumpadKey,
  type NumpadState,
} from '../plugins/express-cashier/numpadEngine';
import { callCandidateCashier, fetchReleaseStatus } from '../lib/posApiClient';
import { billingCategory, displayedProducts } from '../services/menuDisplay';
import type { Product } from '../types/domain';
import type {CheckoutInput} from '../engines/sharedCheckoutEngine';
import {cashPendingKey, checkRegisterReadiness, makeCashOrder, verifiedCashReceipt, verifiedReconciledCash, withCashLock} from './liveCashCheckout';

interface LiveCartLine {
  product: Product;
  qty: number;
  unitPricePaise: number;
  code: string;
}

interface ServerHeldBill {
  id: string;
  label: string;
  createdAt?: string;
  lines: { productId: string; qty?: number; quantity?: number; unitPricePaise?: number }[];
}

function getSlotProducts(products: Product[], totalSlots: number): (Product | null)[] {
  const slots: (Product | null)[] = products.slice(0, totalSlots);
  while (slots.length < totalSlots) slots.push(null);
  return slots;
}

export const LiveCashierView: React.FC = () => {
  const live = useLiveBackend();
  const { language, sessionUser } = useBusinessOS();
  const ta = language === 'ta';

  const billRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'CASH' | 'CARD' | 'SPLIT'>('CASH');
  const [lines, setLines] = useState<LiveCartLine[]>([]);
  const [heldBills, setHeldBills] = useState<ServerHeldBill[]>([]);
  const [showHeld, setShowHeld] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [numpad, setNumpad] = useState<NumpadState>(() => createNumpadState());
  const [feedback, setFeedback] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastEnterTsRef = useRef<number>(0);
  const posting=useRef(false);
  const pendingKey=sessionUser?cashPendingKey(sessionUser.uid,sessionUser.branchId):null;
  const [pendingCash,setPendingCash]=useState(false);
  const [registerReady, setRegisterReady] = useState<'checking' | 'ready' | 'error'>('checking');
  const [registerError, setRegisterError] = useState<string>('');
  useEffect(()=>{try{setPendingCash(!!pendingKey&&!!localStorage.getItem(pendingKey));}catch{setPendingCash(true);}},[pendingKey]);

  const canMutate = live?.canMutate === true;
  const readOnly = !canMutate;
  const rawProducts = live?.billingMenu.data?.products ?? [];
  const menuDisplay = live?.billingMenu.data?.display;
  const gridRows = Math.min(6, Math.max(2, menuDisplay?.rows ?? 4));
  const gridCols = Math.min(8, Math.max(3, menuDisplay?.columns ?? 6));
  const totalSlots = gridRows * gridCols;
  const activeShift = live?.workspace.data?.active;
  const isShiftOpen = Boolean(activeShift?.id);
  const shiftKnown = live?.workspace.status === 'ready' && Boolean(live.workspace.data);

  const products = useMemo(
    () => displayedProducts(rawProducts, menuDisplay),
    [rawProducts, menuDisplay],
  );

  const productWithCodes = useMemo(() => {
    const rawSlots = getSlotProducts(products, totalSlots);
    return rawSlots.map((product, index) => ({
      slot: index + 1,
      code: String(index + 1).padStart(2, '0'),
      product,
      category: product ? billingCategory(product, menuDisplay) : '',
    }));
  }, [products, totalSlots, menuDisplay]);

  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of products) {
      const cat = billingCategory(p, menuDisplay);
      if (cat) cats.add(cat);
    }
    return ['ALL', ...Array.from(cats)];
  }, [products, menuDisplay]);

  const visibleSlots = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q && selectedCategory === 'ALL') return productWithCodes;
    return productWithCodes.filter(({ product, code, category }) => {
      if (!product) return false;
      const catOk = selectedCategory === 'ALL' || category === selectedCategory;
      const qOk =
        !q ||
        product.name.toLowerCase().includes(q) ||
        (product.sku || '').toLowerCase().includes(q) ||
        (product.tamilName || '').toLowerCase().includes(q) ||
        (product.barcode || '').toLowerCase().includes(q) ||
        code.includes(q);
      return catOk && qOk;
    });
  }, [productWithCodes, search, selectedCategory]);

  // Refresh held bills from backend when authorized and panel is opened
  useEffect(() => {
    if (!showHeld || !live || readOnly || !isShiftOpen) return;
    let active = true;
    void (async () => {
      try {
        const tok = await live.token();
        if (!tok || !active) return;
        const res = await callCandidateCashier(tok, { op: 'state', shiftId: activeShift?.id });
        if (!res.ok || !active) return;
        const body = await res.json().catch(() => null);
        const rows = body?.result?.heldBills;
        if (Array.isArray(rows) && active) {
          setHeldBills(
            rows.map((h: Record<string, unknown>) => ({
              id: String(h.id ?? ''),
              label: typeof h.label === 'string' ? h.label : 'Held bill',
              createdAt: typeof h.createdAt === 'string' ? h.createdAt : undefined,
              lines: Array.isArray(h.lines)
                ? (h.lines as ServerHeldBill['lines'])
                : [],
            })),
          );
        }
      } catch {
        // leave current list untouched on transient failure
      }
    })();
    return () => {
      active = false;
    };
  }, [showHeld, live, readOnly, isShiftOpen, activeShift?.id]);

  const addProduct = useCallback((product: Product, code: string, qtyDelta = 1) => {
    setFeedback('');
    setSelectedLineId(product.id);
    setLines(prev => {
      const idx = prev.findIndex(l => l.product.id === product.id);
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx ? { ...l, qty: Math.max(1, l.qty + qtyDelta) } : l,
        );
      }
      return [
        ...prev,
        {
          product,
          qty: Math.max(1, qtyDelta),
          unitPricePaise: product.pricePaise,
          code,
        },
      ];
    });
  }, []);

  const updateLineQty = useCallback((productId: string, delta: number) => {
    setLines(prev =>
      prev
        .map(l => (l.product.id === productId ? { ...l, qty: l.qty + delta } : l))
        .filter(l => l.qty > 0),
    );
  }, []);

  const setLineQtyExact = useCallback((productId: string, qty: number) => {
    setLines(prev =>
      prev.map(l => (l.product.id === productId ? { ...l, qty } : l)),
    );
  }, []);

  const totalPaise = useMemo(
    () => lines.reduce((sum, l) => sum + l.unitPricePaise * l.qty, 0),
    [lines],
  );
  const totalItems = useMemo(() => lines.reduce((sum, l) => sum + l.qty, 0), [lines]);

  const handleHoldCart = useCallback(async () => {
    if (!live || lines.length === 0 || busy || pendingCash) return;
    if (readOnly) {
      setFeedback('Owner preview · Read only · No billing');
      return;
    }
    if (!isShiftOpen || !activeShift?.id) {
      setFeedback(ta ? 'திறந்த ஷிஃப்ட் இல்லை.' : 'Open an authorized shift before holding a bill.');
      return;
    }
    setBusy(true);
    try {
      const tok = await live.token();
      if (!tok) throw new Error('Session expired.');
      const res = await callCandidateCashier(tok, {
        op: 'hold',
        shiftId: activeShift.id,
        input: {
          label: `${orderType === 'DINE_IN' ? 'Dine In' : 'Takeaway'} · ${totalItems} item(s)`,
          orderType,
          discountPercent: 0,
          lines: lines.map(l => ({ productId: l.product.id, qty: l.qty, modifierIds: [], unitPricePaise: l.unitPricePaise })),
        },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(typeof err?.code === 'string' ? `Hold rejected (${err.code})` : `Hold failed (HTTP ${res.status})`);
      }
      setLines([]);
      setSelectedLineId(null);
      setFeedback(ta ? 'பில் சேவையகத்தில் நிறுத்தி வைக்கப்பட்டது.' : 'Bill held on server.');
      void live.refresh();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Unable to hold bill.');
    } finally {
      setBusy(false);
    }
  }, [live, lines, busy, pendingCash, readOnly, isShiftOpen, activeShift?.id, ta, orderType, totalItems]);

  const handleRetrieveBill = useCallback(async (held: ServerHeldBill) => {
    if (!live || readOnly || !isShiftOpen || !activeShift?.id || busy || pendingCash) return;
    if (lines.length > 0) {
      setFeedback(ta ? 'தற்போதைய பில்லை காலி செய்யவும்.' : 'Clear or hold current cart before retrieving.');
      return;
    }
    setBusy(true);
    try {
      const tok = await live.token();
      if (!tok) throw new Error('Session expired.');
      // Validate the entire saved cart against the current catalogue before
      // claiming it. Never silently lose an unavailable or malformed line.
      const byId=new Map(products.map((p,i)=>[p.id,{product:p,code:String(i+1).padStart(2,'0')}]));
      const restored:LiveCartLine[]=held.lines.map(hl=>{
        const match=byId.get(hl.productId),qty=hl.qty??hl.quantity;
        if(!match?.product||!match.product.available||!Number.isSafeInteger(qty)||qty!<=0||
           (hl.unitPricePaise!==undefined&&hl.unitPricePaise!==match.product.pricePaise))throw Error('Held bill has a changed product or price. Keep it held for review.');
        return {product:match.product,qty:qty!,unitPricePaise:match.product.pricePaise,code:match.code};
      });
      if(!restored.length)throw Error('Held bill is empty.');
      const res=await callCandidateCashier(tok,{op:'retrieve',shiftId:activeShift.id,input:{id:held.id}});
      const body=await res.json().catch(()=>null);
      if(!res.ok||body?.ok!==true||body.result?.id!==held.id)throw Error('Retrieve not confirmed. Refresh held bills before retrying.');
      setLines(restored);
      setHeldBills(prev => prev.filter(h => h.id !== held.id));
      setShowHeld(false);
      setFeedback(ta ? 'நிறுத்தி வைத்த பில் மீட்கப்பட்டது.' : 'Held bill retrieved.');
      void live.refresh();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Unable to retrieve held bill.');
    } finally {
      setBusy(false);
    }
  }, [live, readOnly, isShiftOpen, activeShift?.id, busy, pendingCash, lines.length, ta, products]);

  const resetAfterConfirmedBill = useCallback(() => {
    setLines([]);
    setSelectedLineId(null);
    setPaymentMode('CASH');
    setNumpad(createNumpadState());
    setShowKeypad(false);
    setSearch('');
  }, []);

  const verifyRegisterReadiness = useCallback(async () => {
    if (!live || readOnly || !isShiftOpen || !sessionUser) {
      setRegisterReady('error');
      setRegisterError('');
      return;
    }
    setRegisterReady('checking');
    setRegisterError('');
    try {
      const tok = await live.token();
      if (!tok) {
        setRegisterReady('error');
        setRegisterError('Session expired (HTTP 401). Sign out and continue with Google again. No payment was posted.');
        return;
      }
      const check = await checkRegisterReadiness(
        () => callCandidateCashier(tok, { op: 'state' }),
        { wake: () => fetchReleaseStatus(), maxAttempts: 3 },
      );
      if (check.ready) {
        setRegisterReady('ready');
        setRegisterError('');
      } else {
        setRegisterReady('error');
        setRegisterError(check.message);
      }
    } catch {
      setRegisterReady('error');
      setRegisterError('Unable to verify register readiness. Retry shortly. No payment was posted.');
    }
  }, [live, readOnly, isShiftOpen, sessionUser]);

  useEffect(() => {
    if (!live || readOnly || !shiftKnown || !isShiftOpen || !sessionUser) return;
    void verifyRegisterReadiness();
  }, [live, readOnly, shiftKnown, isShiftOpen, sessionUser, activeShift?.id, verifyRegisterReadiness]);

  const handleCheckout = useCallback(async () => {
    if (!live || lines.length === 0 || busy || posting.current || pendingCash || !sessionUser || !pendingKey) return;
    if (readOnly || !isShiftOpen || !activeShift?.id || paymentMode!=='CASH') {
      setFeedback('Only an authorized open shift can collect cash. Other payment methods remain on hold.');
      return;
    }
    posting.current=true;setBusy(true);
    try {await withCashLock(pendingKey,async()=>{
      if(localStorage.getItem(pendingKey)){setPendingCash(true);throw Error('Check the original cash bill before collecting again.');}
      const tok = await live.token();
      if (!tok) throw Error('Session expired (HTTP 401). Sign out and continue with Google again. No payment was posted.');
      const stateCheck = await checkRegisterReadiness(
        () => callCandidateCashier(tok, { op: 'state' }),
        { maxAttempts: 2 },
      );
      if (!stateCheck.ready) {
        setRegisterReady('error');
        setRegisterError(stateCheck.message);
        throw Error(stateCheck.message);
      }
      setRegisterReady('ready');
      setRegisterError('');
      const order=makeCashOrder(stateCheck.result,{uid:sessionUser.uid,branchId:sessionUser.branchId,shiftId:activeShift.id},lines,orderType,crypto.randomUUID());
      const serialized=JSON.stringify(order);
      // Re-read the scoped pending record immediately before posting. Preserve
      // the exact signed quote and transaction ID through a lost response.
      if(localStorage.getItem(pendingKey)){setPendingCash(true);throw Error('Another pending bill needs reconciliation.');}
      localStorage.setItem(pendingKey,serialized);setPendingCash(true);
      const res=await callCandidateCashier(tok,{op:'checkout',shiftId:order.shiftId,input:order});
      const body=await res.json().catch(()=>null);
      if(!res.ok||body?.ok!==true||!verifiedCashReceipt(order,body.result,sessionUser.branchId))throw Error('Checkout not confirmed. Check the original saved bill before collecting again.');
      if(localStorage.getItem(pendingKey)!==serialized)throw Error('Saved order changed. Verify bill history.');
      localStorage.removeItem(pendingKey);setPendingCash(false);
      resetAfterConfirmedBill();
      setFeedback('Cash bill confirmed · '+body.result.sale.billNumber);void live.refresh();
    });} catch(e){setFeedback(e instanceof Error?e.message:'Payment not confirmed. Check the original bill.');}
    finally{posting.current=false;setBusy(false);}
  },[live,lines,busy,pendingCash,sessionUser,pendingKey,readOnly,isShiftOpen,activeShift?.id,paymentMode,orderType,resetAfterConfirmedBill]);

  const checkPendingCash=useCallback(async(retry=false)=>{
    if(!live||readOnly||!pendingKey||!sessionUser||posting.current)return;
    posting.current=true;setBusy(true);
    try{await withCashLock(pendingKey,async()=>{
     const raw=localStorage.getItem(pendingKey);
     if(!raw){setPendingCash(false);return;}
     const order=JSON.parse(raw) as CheckoutInput;
     if(order.receiptContact||order.payments?.length!==1||order.payments[0].method!=='CASH')throw Error('Review the original transaction in register history.');
     const tok=await live.token();if(!tok)throw Error('Session expired.');
     const response=await callCandidateCashier(tok,{op:'reconcile',input:order});
     const body=await response.json().catch(()=>null);
     if(!response.ok||body?.ok!==true)throw Error('Original bill status is unavailable. Do not collect cash again.');
     let billNumber=verifiedReconciledCash(order,body.result,sessionUser.branchId);
     if(!billNumber&&body.result?.status==='UNACKNOWLEDGED'){
      if(!retry){setFeedback('No acknowledged bill found. Retry the original saved cash bill only; do not collect again.');return;}
      const res=await callCandidateCashier(tok,{op:'checkout',shiftId:order.shiftId,input:order});
      const result=await res.json().catch(()=>null);
      if(res.ok&&result?.ok===true&&verifiedCashReceipt(order,result.result,sessionUser.branchId))billNumber=result.result.sale.billNumber;
     }
     if(!billNumber||localStorage.getItem(pendingKey)!==raw)throw Error('Original bill not confirmed. Keep the saved order and check again.');
     localStorage.removeItem(pendingKey);setPendingCash(false);resetAfterConfirmedBill();
     setFeedback('Original cash bill confirmed · '+billNumber);void live.refresh();
    });}catch(e){setFeedback(e instanceof Error?e.message:'Cash bill status unavailable.');}
    finally{posting.current=false;setBusy(false);}
  },[live,readOnly,pendingKey,sessionUser,resetAfterConfirmedBill]);

  // Reconcile once per pending order/session once register state is ready; never repost automatically.
  const autoReconcileKey = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingCash || !pendingKey) { autoReconcileKey.current = null; return; }
    if (!live || readOnly || !sessionUser || !shiftKnown || busy || posting.current) return;
    let raw: string | null;
    try { raw = localStorage.getItem(pendingKey); } catch { return; }
    if (!raw || autoReconcileKey.current === raw) return;
    autoReconcileKey.current = raw;
    void checkPendingCash(false);
  }, [pendingCash, pendingKey, live, readOnly, sessionUser, shiftKnown, busy, checkPendingCash]);

  const handleKeyAction = useCallback(
    (key: string, code?: string) => {
      if (key === 'Enter') {
        const now = Date.now();
        if (now - lastEnterTsRef.current < 180) return;
        lastEnterTsRef.current = now;
      }
      if (key === 'Backspace') {
        setNumpad(prev => ({ ...prev, buffer: prev.buffer.slice(0, -1) }));
        return;
      }
      const { state: next, action } = handleNumpadKey(numpad, key, code);
      setNumpad(next);

      if (action.type === 'PRODUCT_CODE') {
        const match = productWithCodes.find(
          s => s.product && (s.code === action.code.padStart(2, '0') || String(s.slot) === action.code),
        );
        if (match?.product) {
          addProduct(match.product, match.code);
          setFeedback(`${match.product.name} added`);
        } else {
          setFeedback(`No product in slot #${action.code}`);
        }
      } else if (action.type === 'ADD_ITEM') {
        if (selectedLineId) updateLineQty(selectedLineId, 1);
      } else if (action.type === 'REMOVE_ITEM') {
        if (selectedLineId) updateLineQty(selectedLineId, -1);
      } else if (action.type === 'SET_QTY') {
        if (selectedLineId) {
          setLineQtyExact(selectedLineId, action.qty);
          setFeedback(`Quantity set to ${action.qty}`);
        }
      } else if (action.type === 'HOLD') {
        void handleHoldCart();
      } else if (action.type === 'RETRIEVE') {
        setShowHeld(v => !v);
      } else if (action.type === 'PAY_CASH') {
        setPaymentMode('CASH');
      } else if (action.type === 'PAY_UPI') {
        setFeedback('UPI payments remain on hold.');
      } else if (action.type === 'PAY_SPLIT') {
        setFeedback('Split payments remain on hold.');
      } else if (action.type === 'INVALID_CODE') {
        setFeedback(`Invalid entry: ${action.code}`);
      }
    },
    [numpad, productWithCodes, addProduct, selectedLineId, updateLineQty, setLineQtyExact, handleHoldCart],
  );

  // Physical keyboard / numpad binding (ignored when typing inside inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === 'F2' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        setShowKeypad(false);
        setNumpad(createNumpadState());
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const handled =
        /^[0-9+\-*/.]$/.test(e.key) ||
        ['Enter', 'Escape', 'Backspace'].includes(e.key) ||
        e.code.startsWith('Numpad');
      if (!handled) return;
      if (e.key === 'Enter' && e.repeat) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      handleKeyAction(e.key, e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKeyAction]);

  if (!live) return null;

  if (live.billingMenu.status === 'loading' && products.length === 0) {
    return (
      <div className="p-8 rounded-2xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-center space-y-2">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#6B1D2F] dark:text-[#EAB344]" />
        <p className="text-sm font-medium">{ta ? 'பில்லிங் மெனு ஏற்றப்படுகிறது…' : 'Loading authoritative billing menu…'}</p>
      </div>
    );
  }

  if (live.billingMenu.status === 'error' || live.billingMenu.status === 'forbidden' || live.billingMenu.status === 'expired') {
    return (
      <div role="alert" className="p-6 rounded-2xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 space-y-3">
        <div className="flex items-center gap-2 text-red-800 dark:text-red-300 font-semibold text-sm">
          <AlertTriangle className="w-4 h-4" />
          <span>{live.billingMenu.error || 'Billing menu unavailable'}</span>
        </div>
        <button
          type="button"
          onClick={() => void live.refresh()}
          className="px-4 py-2 rounded-lg bg-[#6B1D2F] text-white text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* Compact Shift & Policy Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#6B1D2F] dark:text-[#EAB344]">
            <Grid className="w-4 h-4" />
            {ta ? '4×6 காஷியர்' : '4×6 Cashier'}
          </span>
          <span className={`inline-flex items-center gap-1.5 font-medium ${isShiftOpen ? 'text-[#1E4D3B] dark:text-[#6EE7B7]' : 'text-amber-700 dark:text-amber-300'}`}>
            {isShiftOpen ? (
              <>Active register: {activeShift?.name || activeShift?.id}</>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                {!shiftKnown ? 'Shift status unavailable' : ta ? 'திறந்த ஷிஃப்ட் இல்லை' : 'No open shift (auto-open disabled)'}
              </>
            )}
          </span>
          <span className="text-[#6B5D57] dark:text-[#B6A9A2] font-mono-tabular">
            {products.length} SKUs
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHeld(v => !v)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] font-medium inline-flex items-center gap-1 hover:border-[#6B1D2F]"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            {ta ? 'நிறுத்திய பில்கள்' : 'Held'} ({live.workspace.data?.held ?? heldBills.length})
          </button>
          <button
            type="button"
            onClick={() => setShowKeypad(v => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-medium ${
              showKeypad
                ? 'bg-[#6B1D2F] text-white border-[#6B1D2F]'
                : 'border-[#E6DDD0] dark:border-[#2E2422]'
            }`}
          >
            {ta ? 'எண் விசைப்பலகை' : 'Keypad'}
          </button>
        </div>
      </div>

      <LiveShiftOpening />
      {readOnly && (
        <div
          role="status"
          className="rounded-xl border border-[#D99B26]/50 bg-[#D99B26]/15 px-3.5 py-2 text-xs font-medium text-[#231917] dark:text-[#F7F1E8] flex flex-wrap items-center justify-between gap-2"
        >
          <span className="font-semibold">Owner preview · Read only · No billing</span>
          <span className="text-[11px] opacity-80">
            {ta
              ? 'பட்டியல் மற்றும் விலையைப் பார்க்கலாம்; பில் மற்றும் ஷிஃப்ட் மாற்றங்கள் முடக்கப்பட்டுள்ளன.'
              : 'Grid browsing and keyboard lookup enabled; shift opening, hold and checkout posting are disabled.'}
          </span>
        </div>
      )}

      {/* Main 1024x768 Landscape 4:3 Cashier Split */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(360px,36%)] gap-3.5 items-start">
        {/* Left: Search + Categories + Configurable 4x6 (24-slot) Product Grid */}
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#6B5D57] absolute left-2.5 top-2.5" />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                enterKeyHint="go"
                onKeyDown={event => {
                  if (event.key === 'Escape') setSearch('');
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.repeat || busy) return;
                  event.preventDefault();
                  const query = search.trim().toLowerCase();
                  if (!query) return;
                  const matches = visibleSlots.filter(({ product, code }) =>
                    product && [product.sku, product.barcode, code, String(Number(code))]
                      .some(value => value?.toLowerCase() === query)
                  );
                  const item = matches.length === 1 ? matches[0] :
                    visibleSlots.length === 1 ? visibleSlots[0] : undefined;
                  if (!item?.product) return;
                  addProduct(item.product, item.code);
                  setSearch('');
                }}
                onFocus={() => setNumpad(createNumpadState())}
                onChange={e => setSearch(e.target.value)}
                placeholder={ta ? 'மெனு பொருள் அல்லது எண் தேடு…' : 'F2 · Name, SKU, barcode or slot #'}
                aria-label="Search billing menu"
                className="w-full rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pl-8 pr-2.5 py-2 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              {categories.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap border ${
                    selectedCategory === cat
                      ? 'bg-[#6B1D2F] text-white border-[#6B1D2F]'
                      : 'bg-white dark:bg-[#1D1716] border-[#E6DDD0] dark:border-[#2E2422]'
                  }`}
                >
                  {cat === 'ALL' ? (ta ? 'அனைத்தும்' : 'All') : cat}
                </button>
              ))}
            </div>
          </div>

          <div
            data-testid="cashier-4x6-grid"
            className={`grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 lg:max-xl:!grid-cols-3 gap-2 ${
              ({
                3: 'md:grid-cols-3',
                4: 'md:grid-cols-4',
                5: 'md:grid-cols-5',
                6: 'md:grid-cols-6',
                7: 'md:grid-cols-7',
                8: 'md:grid-cols-8',
              } as Record<number, string>)[gridCols] || 'md:grid-cols-6'
            }`}
          >
            {visibleSlots.map(({ slot, code, product }) =>
              product ? (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => addProduct(product, code)}
                  className="min-w-0 min-h-[84px] rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-2.5 text-left flex flex-col justify-between hover:border-[#6B1D2F] dark:hover:border-[#EAB344] active:scale-[0.98] transition shadow-xs"
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="font-mono-tabular text-[10px] font-bold text-[#6B5D57] dark:text-[#B6A9A2]">
                      #{code}
                    </span>
                    {product.sku && (
                      <span className="font-mono-tabular text-[9px] text-[#6B5D57]/70 truncate max-w-[54px]">
                        {product.sku}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold leading-tight line-clamp-2 text-[#231917] dark:text-[#F7F1E8] my-1">
                    {product.name}
                  </p>
                  <p className="font-mono-tabular text-sm font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                    {formatINR(product.pricePaise)}
                  </p>
                </button>
              ) : (
                <div
                  key={`empty_${slot}`}
                  aria-hidden="true"
                  className="min-h-[84px] rounded-xl border border-dashed border-[#E6DDD0]/80 dark:border-[#2E2422] bg-[#FAF6F0]/50 dark:bg-[#141010]/40 p-2 flex items-start"
                >
                  <span className="font-mono-tabular text-[10px] text-[#6B5D57]/40">#{code}</span>
                </div>
              ),
            )}
          </div>
        </div>

        {/* Right: Sticky 4:3 Landscape Checkout Panel with Permanently Visible Payment Footer */}
        <div ref={billRef} className="relative scroll-mt-20 lg:overflow-y-auto min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6.25rem)] rounded-2xl border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] p-3.5 shadow-sm flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-[#E6DDD0] dark:border-[#2E2422] pb-2">
            <div className="flex items-center gap-1.5">
              <ShoppingBag className="w-4 h-4 text-[#6B1D2F] dark:text-[#EAB344]" />
              <h2 className="font-display text-base font-bold">
                {ta ? 'பில்' : 'Current Bill'}
              </h2>
              <span className="font-mono-tabular text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
                ({totalItems})
              </span>
            </div>
            <div className="flex items-center gap-1">
              {(['DINE_IN', 'TAKEAWAY'] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setOrderType(t)}
                  className={`px-2 py-1 rounded text-[11px] font-medium ${
                    orderType === t
                      ? 'bg-[#1E4D3B] text-white'
                      : 'bg-[#FAF6F0] dark:bg-[#261E1D]'
                  }`}
                >
                  {t === 'DINE_IN' ? 'Dine In' : 'Takeaway'}
                </button>
              ))}
            </div>
          </div>

          {showHeld && (
            <div className="rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] bg-[#FAF6F0] dark:bg-[#261E1D] p-2.5 space-y-1.5 text-xs">
              <p className="font-semibold">{ta ? 'நிறுத்தி வைத்த பில்கள்' : 'Held bills'}</p>
              {heldBills.length === 0 ? (
                <p className="text-[#6B5D57] dark:text-[#B6A9A2]">
                  {(live.workspace.data?.held ?? 0) > 0
                    ? `${live.workspace.data?.held} server-held bill(s) exist on active register.`
                    : 'No held bills.'}
                </p>
              ) : (
                heldBills.map(h => (
                  <div key={h.id} className="flex items-center justify-between gap-2 bg-white dark:bg-[#1D1716] px-2 py-1.5 rounded-lg">
                    <span className="truncate">{h.label}</span>
                    <button
                      type="button"
                      disabled={readOnly || busy}
                      onClick={() => void handleRetrieveBill(h)}
                      className="text-[#1E4D3B] dark:text-[#6EE7B7] font-semibold disabled:opacity-40"
                    >
                      Retrieve
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Animated Checkout Cart Lines */}
          <MotionConfig reducedMotion="user">
            <div className="relative divide-y divide-[#E6DDD0]/60 dark:divide-[#2E2422] flex-1 min-h-[100px] max-h-52 lg:max-h-none overflow-y-auto overflow-x-hidden">
              <AnimatePresence initial={false} mode="popLayout">
                {lines.length === 0 ? (
                  <motion.p
                    key="live-cart-empty"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="py-8 text-center text-xs text-[#6B5D57] dark:text-[#B6A9A2]"
                  >
                    {ta
                      ? 'மெனு பொருட்களைத் தட்டவும் அல்லது எண் விசைப்பலகையில் குறியீட்டை உள்ளிடவும்.'
                      : 'Tap a slot or enter a slot # on the keypad to add items.'}
                  </motion.p>
                ) : (
                  lines.map(line => (
                    <motion.div
                      key={line.product.id}
                      layout="position"
                      initial={{ opacity: 0, x: 16, scale: 0.98 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{
                        opacity: 0,
                        x: -18,
                        scale: 0.96,
                        transition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
                      }}
                      transition={{
                        duration: 0.22,
                        ease: [0.22, 1, 0.36, 1],
                        layout: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
                      }}
                      onClick={() => setSelectedLineId(line.product.id)}
                      className={`w-full py-2 px-1 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#1D1716] cursor-pointer rounded ${
                        selectedLineId === line.product.id ? 'bg-[#FAF6F0] dark:bg-[#261E1D]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{line.product.name}</p>
                        <p className="font-mono-tabular text-[11px] text-[#6B5D57] dark:text-[#B6A9A2]">
                          #{line.code} · {formatINR(line.unitPricePaise)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 ml-auto shrink-0">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            updateLineQty(line.product.id, -1);
                          }}
                          aria-label={`Decrease quantity for ${line.product.name}`}
                          className="w-11 h-11 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] flex items-center justify-center active:scale-95"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          key={line.qty}
                          aria-label={`Quantity for ${line.product.name}`}
                          inputMode="numeric"
                          defaultValue={line.qty}
                          className="w-12 h-11 rounded-lg border bg-transparent text-center font-semibold"
                          onFocus={event => {
                            setSelectedLineId(line.product.id);
                            event.currentTarget.select();
                          }}
                          onKeyDown={event => {
                            if (event.key === 'Escape') event.currentTarget.value = String(line.qty);
                            if (event.key === 'Enter' || event.key === 'Escape') {
                              event.preventDefault();
                              event.currentTarget.blur();
                            }
                          }}
                          onBlur={event => {
                            const qty = parseQuantity(event.currentTarget.value);
                            event.currentTarget.value = String(qty && qty <= 999 ? qty : line.qty);
                            if (qty && qty <= 999 && qty !== line.qty) setLineQtyExact(line.product.id, qty);
                          }}
                        />
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            updateLineQty(line.product.id, 1);
                          }}
                          aria-label={`Increase quantity for ${line.product.name}`}
                          className="w-11 h-11 rounded-lg border border-[#E6DDD0] dark:border-[#2E2422] flex items-center justify-center active:scale-95"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <span className="w-16 text-right font-mono-tabular text-xs font-bold">
                          {formatINR(line.unitPricePaise * line.qty)}
                        </span>
                      </div>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
          </MotionConfig>

          {/* Compact Popup Numeric Keypad (never expands inline or covers payment footer) */}
          {showKeypad && (
            <div
              role="dialog"
              aria-label="Numeric keypad popup"
              data-testid="cashier-keypad-popup"
              className="fixed lg:absolute right-3 lg:right-2 bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-[142px] z-30 w-[236px] rounded-xl border border-[#6B1D2F]/30 dark:border-[#EAB344]/40 bg-[#FAF6F0] dark:bg-[#261E1D] p-2.5 shadow-xl space-y-1.5"
            >
              <div className="flex items-center justify-between text-[11px] px-1">
                <span className="font-semibold text-[#6B5D57] dark:text-[#B6A9A2]">
                  {numpad.mode === 'QTY' ? 'Enter Qty' : 'Slot #'}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                    {numpad.buffer || '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowKeypad(false)}
                    aria-label="Close numeric keypad"
                    className="w-5 h-5 rounded border border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] text-[10px] font-bold leading-none hover:border-[#6B1D2F]"
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {['7', '8', '9', '+', '4', '5', '6', '-', '1', '2', '3', '*', '0', 'Backspace', 'Escape', 'Enter'].map(k => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleKeyAction(k)}
                    aria-label={k === 'Backspace' ? 'Backspace' : k === 'Escape' ? 'Clear keypad' : k === 'Enter' ? 'Confirm keypad' : `Keypad ${k}`}
                    className={`h-9 rounded-lg text-xs font-mono-tabular font-bold border transition active:scale-95 flex items-center justify-center ${
                      k === 'Enter'
                        ? 'bg-[#1E4D3B] text-white border-[#1E4D3B]'
                        : k === 'Escape'
                          ? 'bg-white dark:bg-[#1D1716] text-red-700 dark:text-red-400 border-[#E6DDD0] dark:border-[#2E2422]'
                          : 'bg-white dark:bg-[#1D1716] border-[#E6DDD0] dark:border-[#2E2422] hover:border-[#6B1D2F]'
                    }`}
                  >
                    {k === 'Backspace' ? <Delete className="w-3.5 h-3.5" /> : k === 'Escape' ? 'C' : k === 'Enter' ? 'OK' : k}
                  </button>
                ))}
              </div>
            </div>
          )}

          {feedback && (
            <p role="status" className="text-[11px] font-medium text-[#6B1D2F] dark:text-[#EAB344]">
              {feedback}
            </p>
          )}

          {/* Permanently Visible Payment Footer */}
          <div
            data-testid="cashier-payment-footer"
            className="shrink-0 border-t border-[#E6DDD0] dark:border-[#2E2422] bg-white dark:bg-[#1D1716] pt-2.5 space-y-2"
          >
            {pendingCash && (
              <div
                role="alert"
                data-testid="pending-cash-recovery"
                className="flex flex-col gap-2 rounded-xl border border-amber-500 bg-amber-50/90 dark:bg-amber-950/40 p-2.5 text-xs text-amber-950 dark:text-amber-100"
              >
                <p className="font-semibold leading-snug">
                  {ta
                    ? 'நிலுவை ரொக்க பில். மீண்டும் பணம் வசூலிக்க வேண்டாம்.'
                    : 'Pending cash bill. Do not collect again.'}
                </p>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    className="w-full min-h-10 rounded-lg bg-[#6B1D2F] text-white px-3 py-2 font-semibold disabled:opacity-45"
                    type="button"
                    disabled={busy || readOnly}
                    onClick={() => void checkPendingCash(false)}
                  >
                    {busy ? 'Checking…' : 'Check original bill'}
                  </button>
                  <button
                    className="w-full min-h-10 rounded-lg border border-amber-700/50 dark:border-amber-400/50 bg-white dark:bg-[#1D1716] text-amber-950 dark:text-amber-100 px-3 py-2 font-medium disabled:opacity-45"
                    type="button"
                    disabled={busy || readOnly}
                    onClick={() => void checkPendingCash(true)}
                  >
                    Retry original saved bill
                  </button>
                </div>
              </div>
            )}
            {!readOnly && isShiftOpen && !pendingCash && registerReady === 'error' && registerError && (
              <div
                role="alert"
                data-testid="register-readiness-error"
                className="flex flex-col gap-2 rounded-xl border border-red-400 bg-red-50/90 dark:bg-red-950/40 p-2.5 text-xs text-red-950 dark:text-red-100"
              >
                <p className="leading-snug font-medium">{registerError}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void verifyRegisterReadiness()}
                  className="w-full min-h-9 rounded-lg border border-red-600/40 bg-white dark:bg-[#1D1716] px-3 py-1.5 font-semibold disabled:opacity-45"
                >
                  Recheck register
                </button>
              </div>
            )}
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-[#6B5D57] dark:text-[#B6A9A2]">
                {ta ? 'செலுத்த வேண்டிய மொத்தம்' : 'Payable Total'}
              </span>
              <span className="font-mono-tabular text-xl font-bold text-[#6B1D2F] dark:text-[#EAB344]">
                {formatINR(totalPaise)}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(['CASH', 'UPI', 'CARD', 'SPLIT'] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => m==='CASH'&&setPaymentMode(m)}
                  disabled={m!=='CASH'}
                  title={m==='CASH'?'Cash available when the shift is open':'Payment on hold'}
                  className={`py-2 rounded-lg text-[11px] font-semibold border ${
                    paymentMode === m
                      ? 'bg-[#6B1D2F] text-white border-[#6B1D2F]'
                      : 'border-[#E6DDD0] dark:border-[#2E2422]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => void handleHoldCart()}
                disabled={readOnly || !isShiftOpen || lines.length === 0 || busy || pendingCash}
                className="min-h-[42px] px-2.5 rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40"
              >
                <PauseCircle className="w-4 h-4" />
                Hold
              </button>
              <button
                type="button"
                onClick={() => setShowHeld(v => !v)}
                className="min-h-[42px] px-2.5 rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] text-xs font-semibold inline-flex items-center gap-1 hover:border-[#6B1D2F]"
              >
                <PlayCircle className="w-4 h-4" />
                Retrieve
              </button>
              <button
                type="button"
                onClick={() => {
                  setLines([]);
                  setSelectedLineId(null);
                }}
                disabled={lines.length === 0 || busy}
                aria-label="Clear bill"
                className="min-h-[42px] px-3 rounded-xl border border-[#E6DDD0] dark:border-[#2E2422] disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <div className="fixed bottom-0 inset-x-0 z-20 flex items-center gap-2 border-t bg-white dark:bg-[#1D1716] p-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] lg:contents">
                <button
                  type="button"
                  className="lg:hidden min-h-11 px-3 rounded-xl border font-semibold text-sm"
                  onClick={() => billRef.current?.scrollIntoView({ block: 'start' })}
                >
                  {ta ? 'பில்' : 'Review'} ({totalItems})
                </button>
              <button
                type="button"
                disabled={readOnly || !isShiftOpen || lines.length === 0 || busy || pendingCash || registerReady !== 'ready'}
                onClick={() => void handleCheckout()}
                className="min-h-[44px] lg:min-w-[130px] flex-1 rounded-xl bg-[#1E4D3B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                {paymentMode === 'CASH' ? <Banknote className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                {readOnly
                  ? 'Billing disabled (Preview)'
                  : !isShiftOpen
                    ? (shiftKnown ? 'Open shift first' : 'Check shift')
                    : registerReady === 'checking'
                      ? 'Checking register…'
                      : registerReady === 'error'
                        ? 'Register not ready'
                        : busy
                          ? 'Submitting…'
                          : `Collect cash ${formatINR(totalPaise)}`}
              </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
