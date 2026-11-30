'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  LogOut,
  PackagePlus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type {
  KitchenBalanceRecord,
  KitchenClosingRecord,
  KitchenInventoryItem,
  KitchenStockInTx,
} from '@/lib/domain/types';

interface StaffRow {
  item: KitchenInventoryItem;
  trackingType: 'PACKET' | 'WEIGHT';
  currentBalance: KitchenBalanceRecord;
  display: {
    typeLabel: 'Packet' | 'Weight';
    sealedLabel: string;
    unsealedLabel: string;
    availableLabel: string;
  };
  openingBalance: KitchenBalanceRecord;
  received: { sealed: number; unsealed: number; weight: number };
  availableBeforeClosing: { sealed: number; unsealed: 0 | 1; weight: number };
  closingRecord: KitchenClosingRecord | null;
  isLowStock: boolean;
  lastUpdatedAt: number;
  lastUpdatedBy: string;
}

interface ClosingDraftInput {
  sealed: string;
  hasUnsealed: boolean;
  weight: string;
  touched: boolean;
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getWeightUnitOptions(baseUnit: string): string[] {
  const lower = (baseUnit || '').trim().toLowerCase();
  if (lower === 'g' || lower === 'gm' || lower === 'grams') return ['g', 'kg'];
  if (lower === 'kg') return ['kg', 'g'];
  if (lower === 'ml') return ['ml', 'L'];
  if (lower === 'l' || lower === 'liter' || lower === 'liters') return ['L', 'ml'];
  return [baseUnit || 'pcs'];
}

function convertToBaseWeight(val: number, inputUnit: string, baseUnit: string): number {
  const inU = inputUnit.trim().toLowerCase();
  const bU = (baseUnit || '').trim().toLowerCase();
  if ((bU === 'g' || bU === 'gm' || bU === 'grams') && inU === 'kg') return val * 1000;
  if (bU === 'kg' && (inU === 'g' || inU === 'gm' || inU === 'grams')) return val / 1000;
  if (bU === 'ml' && inU === 'l') return val * 1000;
  if (bU === 'l' && inU === 'ml') return val / 1000;
  return val;
}

export default function StaffKitchenPage() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [operatorName, setOperatorName] = useState('Kitchen Staff');
  const [role, setRole] = useState<'STAFF' | 'ADMIN'>('STAFF');

  // Login state
  const [loginName, setLoginName] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Operational state
  const [view, setView] = useState<'HOME' | 'STOCK_IN' | 'CLOSING'>('HOME');
  const [dateKey, setDateKey] = useState('');
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [stockInTxs, setStockInTxs] = useState<KitchenStockInTx[]>([]);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Stock In form state
  const [stockInSearch, setStockInSearch] = useState('');
  const [selectedSkuId, setSelectedSkuId] = useState('');
  const [sealedAdded, setSealedAdded] = useState('1');
  const [unsealedAdded, setUnsealedAdded] = useState<boolean>(false);
  const [weightAdded, setWeightAdded] = useState('');
  const [weightInputUnit, setWeightInputUnit] = useState('g');
  const [supplierNote, setSupplierNote] = useState('');
  const [stockInIdemKey, setStockInIdemKey] = useState(() => makeIdempotencyKey('si'));
  const [submittingStockIn, setSubmittingStockIn] = useState(false);

  // Daily Closing form state
  const [closingSearch, setClosingSearch] = useState('');
  const [closingInputs, setClosingInputs] = useState<Record<string, ClosingDraftInput>>({});
  const [closingIdemKey, setClosingIdemKey] = useState(() => makeIdempotencyKey('dc'));
  const [submittingClosing, setSubmittingClosing] = useState(false);
  const [confirmFinalOpen, setConfirmFinalOpen] = useState(false);

  const loadStaffData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/staff/kitchen', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setBanner({ type: 'error', text: d.error || 'Failed to load kitchen inventory' });
        return;
      }
      const d = await res.json();
      setDateKey(d.dateKey || '');
      setOperatorName(d.operatorName || 'Kitchen Staff');
      setRole(d.role || 'STAFF');
      const incomingRows: StaffRow[] = d.rows || [];
      setRows(incomingRows);
      setStockInTxs(d.stockInTxs || []);

      // Seed closingInputs from saved DRAFT/FINAL without overwriting unsaved edits
      setClosingInputs((prev) => {
        const next: Record<string, ClosingDraftInput> = { ...prev };
        for (const r of incomingRows) {
          const existing = next[r.item.id];
          if (existing?.touched) continue;
          if (r.closingRecord) {
            next[r.item.id] = {
              sealed:
                r.trackingType === 'PACKET'
                  ? String(r.closingRecord.closingSealed ?? 0)
                  : '',
              hasUnsealed: r.closingRecord.closingUnsealed === 1,
              weight:
                r.trackingType === 'WEIGHT'
                  ? String(r.closingRecord.closingWeight ?? 0)
                  : '',
              touched: false,
            };
          } else if (!existing) {
            next[r.item.id] = {
              sealed: '',
              hasUnsealed: false,
              weight: '',
              touched: false,
            };
          }
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/staff/auth', { cache: 'no-store' });
        const d = await res.json();
        if (d.authenticated) {
          setAuthenticated(true);
          setOperatorName(d.operatorName || 'Kitchen Staff');
          setRole(d.role || 'STAFF');
          await loadStaffData();
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, [loadStaffData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginPin.trim()) {
      setLoginError('Enter staff PIN');
      return;
    }
    setLoggingIn(true);
    setLoginError('');
    try {
      const res = await fetch('/api/staff/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: loginPin.trim(),
          staffName: loginName.trim() || 'Kitchen Staff',
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setLoginError(d.error || 'Incorrect PIN');
        return;
      }
      setAuthenticated(true);
      setOperatorName(d.operatorName || 'Kitchen Staff');
      setRole(d.role || 'STAFF');
      setLoginPin('');
      await loadStaffData();
    } catch {
      setLoginError('Network error — please try again');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/staff/auth', { method: 'DELETE' });
    setAuthenticated(false);
    setView('HOME');
    setRows([]);
  };

  const selectedRow = useMemo(
    () => rows.find((r) => r.item.id === selectedSkuId) || null,
    [rows, selectedSkuId]
  );

  const filteredStockInRows = useMemo(() => {
    const q = stockInSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.item.name.toLowerCase().includes(q) ||
        r.item.id.toLowerCase().includes(q)
    );
  }, [rows, stockInSearch]);

  const filteredClosingRows = useMemo(() => {
    const q = closingSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.item.name.toLowerCase().includes(q) ||
        r.item.id.toLowerCase().includes(q)
    );
  }, [rows, closingSearch]);

  const handleSubmitStockIn = async () => {
    if (!selectedRow || submittingStockIn) return;
    setBanner(null);

    const payload: Record<string, unknown> = {
      action: 'recordStockIn',
      skuId: selectedRow.item.id,
      businessDate: dateKey,
      idempotencyKey: stockInIdemKey,
      supplierName: supplierNote.trim(),
      staffName: operatorName,
    };

    if (selectedRow.trackingType === 'PACKET') {
      const sealedNum = Math.floor(Number(sealedAdded || 0));
      if (!Number.isFinite(sealedNum) || sealedNum < 0) {
        setBanner({ type: 'error', text: 'Sealed packets must be 0 or higher.' });
        return;
      }
      if (sealedNum === 0 && !unsealedAdded) {
        setBanner({ type: 'error', text: 'Enter at least 1 sealed or 1 unsealed packet received.' });
        return;
      }
      payload.sealedReceived = sealedNum;
      payload.unsealedReceived = unsealedAdded ? 1 : 0;
    } else {
      const weightNum = Number(weightAdded);
      if (!Number.isFinite(weightNum) || weightNum <= 0) {
        setBanner({ type: 'error', text: 'Weight received must be greater than 0.' });
        return;
      }
      payload.weightReceived = weightNum;
      payload.inputUnit = weightInputUnit;
    }

    setSubmittingStockIn(true);
    try {
      const res = await fetch('/api/staff/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: d.error || 'Could not record Stock In' });
        return;
      }

      const bal: KitchenBalanceRecord | undefined = d.balance;
      const summary =
        selectedRow.trackingType === 'PACKET' && bal
          ? `${bal.sealedQty} sealed + ${bal.unsealedQty} unsealed (${bal.sealedQty + bal.unsealedQty} total)`
          : bal
            ? `${bal.weightQty} ${bal.unitLabel}`
            : 'Updated';

      // Reset inputs only AFTER confirmed save + assign fresh key for next entry
      setSealedAdded('1');
      setUnsealedAdded(false);
      setWeightAdded('');
      setSupplierNote('');
      setStockInIdemKey(makeIdempotencyKey('si'));
      setBanner({
        type: 'success',
        text: `Stock In saved for ${selectedRow.item.name}. New Balance: ${summary}`,
      });
      await loadStaffData();
    } catch {
      setBanner({ type: 'error', text: 'Network error — tap Submit again safely (no duplicate will be added).' });
    } finally {
      setSubmittingStockIn(false);
    }
  };

  // Validate entered closing rows cleanly
  const closingValidation = useMemo(() => {
    const errorsBySku: Record<string, string> = {};
    const validItems: Array<{
      skuId: string;
      sealed?: number;
      hasUnsealed?: boolean;
      weight?: number;
    }> = [];

    for (const r of rows) {
      if (r.closingRecord?.status === 'FINAL') continue;
      const entry = closingInputs[r.item.id];
      if (!entry) continue;

      if (r.trackingType === 'PACKET') {
        const hasSealedText = entry.sealed.trim() !== '';
        if (!hasSealedText && !entry.hasUnsealed && !entry.touched) continue;
        const sealedVal = hasSealedText ? Number(entry.sealed) : 0;
        if (!Number.isFinite(sealedVal) || sealedVal < 0 || !Number.isInteger(sealedVal)) {
          errorsBySku[r.item.id] = 'Sealed count must be a whole number (0 or more).';
          continue;
        }
        const availTotal = r.availableBeforeClosing.sealed + r.availableBeforeClosing.unsealed;
        const enteredTotal = sealedVal + (entry.hasUnsealed ? 1 : 0);
        if (enteredTotal > availTotal) {
          errorsBySku[r.item.id] = `Entered (${enteredTotal}) exceeds available (${availTotal}).`;
          continue;
        }
        validItems.push({
          skuId: r.item.id,
          sealed: sealedVal,
          hasUnsealed: entry.hasUnsealed,
        });
      } else {
        if (entry.weight.trim() === '') continue;
        const w = Number(entry.weight);
        if (!Number.isFinite(w) || w < 0) {
          errorsBySku[r.item.id] = 'Remaining weight cannot be negative.';
          continue;
        }
        if (w > r.availableBeforeClosing.weight + 0.001) {
          errorsBySku[r.item.id] = `Exceeds available (${r.availableBeforeClosing.weight} ${r.item.unitLabel}).`;
          continue;
        }
        validItems.push({ skuId: r.item.id, weight: w });
      }
    }

    return {
      errorsBySku,
      hasErrors: Object.keys(errorsBySku).length > 0,
      validItems,
    };
  }, [rows, closingInputs]);

  const handleSaveClosing = async (mode: 'DRAFT' | 'FINAL') => {
    if (submittingClosing) return;
    if (closingValidation.hasErrors) {
      setBanner({ type: 'error', text: 'Fix the highlighted validation errors before saving.' });
      return;
    }
    if (closingValidation.validItems.length === 0) {
      setBanner({ type: 'error', text: 'Enter remaining count or weight for at least one SKU.' });
      return;
    }

    setBanner(null);
    setSubmittingClosing(true);
    try {
      const res = await fetch('/api/staff/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: mode === 'DRAFT' ? 'saveClosingDraft' : 'submitDailyClosing',
          businessDate: dateKey,
          idempotencyKey: closingIdemKey,
          staffName: operatorName,
          items: closingValidation.validItems,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: d.error || 'Failed to save closing' });
        return;
      }

      setConfirmFinalOpen(false);
      setClosingIdemKey(makeIdempotencyKey('dc'));
      setClosingInputs((prev) => {
        const cleaned: Record<string, ClosingDraftInput> = {};
        for (const [k, v] of Object.entries(prev)) {
          cleaned[k] = { ...v, touched: false };
        }
        return cleaned;
      });
      setBanner({
        type: 'success',
        text:
          mode === 'DRAFT'
            ? `Saved draft progress for ${d.savedCount} SKU(s).`
            : `Daily Closing finalized for ${d.savedCount} SKU(s). Opening balance carried forward.`,
      });
      await loadStaffData();
      if (mode === 'FINAL') setView('HOME');
    } catch {
      setBanner({ type: 'error', text: 'Network error — tap retry safely (idempotent).' });
    } finally {
      setSubmittingClosing(false);
    }
  };

  const finalizedCount = rows.filter((r) => r.closingRecord?.status === 'FINAL').length;
  const draftCount = rows.filter((r) => r.closingRecord?.status === 'DRAFT').length;

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <RefreshCw className="h-7 w-7 animate-spin mx-auto text-emerald-400" />
          <p className="text-sm text-neutral-400">Checking Kitchen Staff Session...</p>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded-3xl border border-neutral-800 bg-neutral-900 p-6 space-y-5 shadow-2xl"
        >
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" /> FILTR Kitchen Staff
            </span>
            <h1 className="text-xl font-bold tracking-tight pt-1">Staff Kitchen Login</h1>
            <p className="text-xs text-neutral-400">
              Enter Staff PIN to record Stock In or Daily Closing.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1">
                Staff Name (optional)
              </label>
              <input
                type="text"
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                placeholder="e.g. Rahul"
                className="w-full h-12 rounded-xl border border-neutral-700 bg-neutral-950 px-3.5 text-sm text-white focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1">
                Staff PIN *
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={loginPin}
                onChange={(e) => setLoginPin(e.target.value)}
                placeholder="Enter PIN"
                className="w-full h-12 rounded-xl border border-neutral-700 bg-neutral-950 px-3.5 text-base tracking-widest text-white focus:outline-none focus:border-emerald-400"
                autoFocus
              />
            </div>
          </div>

          {loginError && (
            <p className="text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
              {loginError}
            </p>
          )}

          <button
            type="submit"
            disabled={loggingIn}
            className="w-full h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-neutral-950 font-bold text-sm transition"
          >
            {loggingIn ? 'Unlocking...' : 'Open Kitchen Staff Mode'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-white pb-28">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-neutral-800 bg-neutral-950/95 backdrop-blur px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {view !== 'HOME' && (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setView('HOME');
                }}
                className="h-10 w-10 rounded-xl border border-neutral-800 bg-neutral-900 flex items-center justify-center shrink-0 hover:bg-neutral-800"
                aria-label="Back to Kitchen Home"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">
                {view === 'HOME'
                  ? 'FILTR Kitchen Staff'
                  : view === 'STOCK_IN'
                    ? 'Stock In (Receiving)'
                    : 'Daily Closing Count'}
              </p>
              <p className="text-[11px] text-neutral-400 truncate">
                {operatorName} • {dateKey || 'Today'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {role === 'ADMIN' && (
              <Link
                href="/kitchen"
                className="h-9 px-2.5 rounded-lg border border-neutral-700 bg-neutral-900 text-[11px] font-semibold text-neutral-300 flex items-center"
              >
                Admin
              </Link>
            )}
            <button
              type="button"
              onClick={loadStaffData}
              className="h-9 w-9 rounded-lg border border-neutral-800 bg-neutral-900 flex items-center justify-center text-neutral-300 hover:bg-neutral-800"
              aria-label="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 w-9 rounded-lg border border-neutral-800 bg-neutral-900 flex items-center justify-center text-neutral-400 hover:text-white"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-4">
        {banner && (
          <div
            className={`rounded-2xl border p-3.5 text-sm font-medium flex items-start gap-2.5 ${
              banner.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-red-500/40 bg-red-500/15 text-red-200'
            }`}
          >
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
            <span>{banner.text}</span>
          </div>
        )}

        {/* HOME SCREEN: ONLY TWO BIG ACTION BUTTONS */}
        {view === 'HOME' && (
          <div className="space-y-4 pt-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-4 flex items-center justify-between text-xs text-neutral-300">
              <span>Active Kitchen SKUs: <strong className="text-white">{rows.length}</strong></span>
              <span>Stock Ins Today: <strong className="text-emerald-400">{stockInTxs.length}</strong></span>
              <span>Closed: <strong className="text-amber-300">{finalizedCount}/{rows.length}</strong></span>
            </div>

            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setStockInIdemKey(makeIdempotencyKey('si'));
                setView('STOCK_IN');
              }}
              className="w-full rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/20 to-emerald-900/20 hover:from-emerald-500/30 p-6 text-left flex items-center justify-between gap-4 transition active:scale-[0.99]"
            >
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Supplier Delivery
                </span>
                <h2 className="text-2xl font-extrabold text-white">STOCK IN</h2>
                <p className="text-xs text-neutral-300">
                  Add received sealed packets or ingredient weight to live stock.
                </p>
              </div>
              <div className="h-14 w-14 rounded-2xl bg-emerald-500 text-neutral-950 flex items-center justify-center shrink-0">
                <PackagePlus className="h-7 w-7" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setClosingIdemKey(makeIdempotencyKey('dc'));
                setView('CLOSING');
              }}
              className="w-full rounded-3xl border border-amber-500/40 bg-gradient-to-br from-amber-500/20 to-amber-900/20 hover:from-amber-500/30 p-6 text-left flex items-center justify-between gap-4 transition active:scale-[0.99]"
            >
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  End-of-Day Count {draftCount > 0 ? `• ${draftCount} Draft` : ''}
                </span>
                <h2 className="text-2xl font-extrabold text-white">DAILY CLOSING</h2>
                <p className="text-xs text-neutral-300">
                  Enter remaining sealed + unsealed counts or remaining weight.
                </p>
              </div>
              <div className="h-14 w-14 rounded-2xl bg-amber-400 text-neutral-950 flex items-center justify-center shrink-0">
                <ClipboardCheck className="h-7 w-7" />
              </div>
            </button>
          </div>
        )}

        {/* STOCK IN SCREEN */}
        {view === 'STOCK_IN' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={stockInSearch}
                onChange={(e) => setStockInSearch(e.target.value)}
                placeholder="Search SKU (Milk, Beans, Matcha, Syrup...)"
                className="w-full h-11 rounded-2xl border border-neutral-800 bg-neutral-900 pl-10 pr-3 text-sm text-white focus:outline-none focus:border-emerald-400"
              />
            </div>

            {!selectedRow ? (
              <div className="space-y-2">
                {filteredStockInRows.map((r) => (
                  <button
                    key={r.item.id}
                    type="button"
                    onClick={() => {
                      setSelectedSkuId(r.item.id);
                      setSealedAdded('1');
                      setUnsealedAdded(false);
                      setWeightAdded('');
                      if (r.trackingType === 'WEIGHT') {
                        setWeightInputUnit(r.item.unitLabel || 'g');
                      }
                      setStockInIdemKey(makeIdempotencyKey('si'));
                      setBanner(null);
                    }}
                    className="w-full rounded-2xl border border-neutral-800 bg-neutral-900/90 hover:border-emerald-500/60 p-3.5 flex items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">
                        {r.item.iconEmoji} {r.item.name}
                      </p>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Available: <span className="text-neutral-200 font-medium">{r.display.availableLabel}</span>
                      </p>
                    </div>
                    <span className="rounded-lg bg-neutral-800 px-2.5 py-1 text-[11px] font-bold text-neutral-300 shrink-0">
                      {r.display.typeLabel}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-3xl border border-neutral-800 bg-neutral-900 p-5 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-block rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300 mb-1">
                      {selectedRow.display.typeLabel} Tracking
                    </span>
                    <h3 className="text-lg font-bold">
                      {selectedRow.item.iconEmoji} {selectedRow.item.name}
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Current Stock: <strong className="text-white">{selectedRow.display.availableLabel}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSkuId('')}
                    className="text-xs font-semibold text-emerald-400 hover:underline shrink-0"
                  >
                    Change SKU
                  </button>
                </div>

                {selectedRow.trackingType === 'PACKET' ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-300 mb-2">
                        Sealed Packets Received
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSealedAdded((prev) => String(Math.max(0, Math.floor(Number(prev || 0)) - 1)))
                          }
                          className="h-12 w-12 rounded-xl border border-neutral-700 bg-neutral-950 text-xl font-bold"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={sealedAdded}
                          onChange={(e) => {
                            setSealedAdded(e.target.value);
                            setStockInIdemKey(makeIdempotencyKey('si'));
                          }}
                          className="flex-1 h-12 rounded-xl border border-neutral-700 bg-neutral-950 text-center text-lg font-bold text-white focus:outline-none focus:border-emerald-400"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSealedAdded((prev) => String(Math.max(0, Math.floor(Number(prev || 0)) + 1)))
                          }
                          className="h-12 w-12 rounded-xl border border-neutral-700 bg-neutral-950 text-xl font-bold"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-300 mb-2">
                        Unsealed Packet Received? (Optional, max 1 in stock)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setUnsealedAdded(false);
                            setStockInIdemKey(makeIdempotencyKey('si'));
                          }}
                          className={`h-11 rounded-xl border text-xs font-bold ${
                            !unsealedAdded
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                              : 'border-neutral-700 bg-neutral-950 text-neutral-400'
                          }`}
                        >
                          NO (Sealed Only)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUnsealedAdded(true);
                            setStockInIdemKey(makeIdempotencyKey('si'));
                          }}
                          className={`h-11 rounded-xl border text-xs font-bold ${
                            unsealedAdded
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                              : 'border-neutral-700 bg-neutral-950 text-neutral-400'
                          }`}
                        >
                          YES (+1 Unsealed)
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl bg-neutral-950 border border-neutral-800 p-3 text-xs text-neutral-300 flex justify-between">
                      <span>New Balance After Submit:</span>
                      <strong className="text-emerald-300">
                        {selectedRow.currentBalance.sealedQty + Math.max(0, Math.floor(Number(sealedAdded || 0)))} sealed +{' '}
                        {unsealedAdded ? 1 : selectedRow.currentBalance.unsealedQty} unsealed
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-300 mb-2">
                        Weight / Quantity Received
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          inputMode="decimal"
                          value={weightAdded}
                          onChange={(e) => {
                            setWeightAdded(e.target.value);
                            setStockInIdemKey(makeIdempotencyKey('si'));
                          }}
                          placeholder="e.g. 500"
                          className="flex-1 h-12 rounded-xl border border-neutral-700 bg-neutral-950 px-3.5 text-lg font-bold text-white focus:outline-none focus:border-emerald-400"
                        />
                        <select
                          value={weightInputUnit}
                          onChange={(e) => {
                            setWeightInputUnit(e.target.value);
                            setStockInIdemKey(makeIdempotencyKey('si'));
                          }}
                          className="h-12 rounded-xl border border-neutral-700 bg-neutral-950 px-3 text-sm font-bold text-white"
                        >
                          {getWeightUnitOptions(selectedRow.item.unitLabel).map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {Number(weightAdded) > 0 && (
                      <div className="rounded-xl bg-neutral-950 border border-neutral-800 p-3 text-xs text-neutral-300 flex justify-between">
                        <span>New Balance After Submit:</span>
                        <strong className="text-emerald-300">
                          {Math.round(
                            (selectedRow.currentBalance.weightQty +
                              convertToBaseWeight(
                                Number(weightAdded),
                                weightInputUnit,
                                selectedRow.item.unitLabel
                              )) *
                              100
                          ) / 100}{' '}
                          {selectedRow.item.unitLabel}
                        </strong>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    Supplier / Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={supplierNote}
                    onChange={(e) => setSupplierNote(e.target.value)}
                    placeholder="e.g. Akshayakalpa morning delivery"
                    className="w-full h-11 rounded-xl border border-neutral-700 bg-neutral-950 px-3 text-sm text-white focus:outline-none focus:border-emerald-400"
                  />
                </div>

                {/* ONE primary button per screen */}
                <button
                  type="button"
                  disabled={submittingStockIn}
                  onClick={handleSubmitStockIn}
                  className="w-full h-13 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-neutral-950 font-extrabold text-base transition"
                >
                  {submittingStockIn ? 'SAVING STOCK...' : 'SUBMIT STOCK'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* DAILY CLOSING SCREEN */}
        {view === 'CLOSING' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={closingSearch}
                onChange={(e) => setClosingSearch(e.target.value)}
                placeholder="Filter SKUs..."
                className="w-full h-11 rounded-2xl border border-neutral-800 bg-neutral-900 pl-10 pr-3 text-sm text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <p className="text-[11px] text-neutral-400 px-1">
              Enter remaining physical stock for each item counted today. Blank items are skipped and carry forward automatically.
            </p>

            <div className="space-y-3">
              {filteredClosingRows.map((r) => {
                const isFinal = r.closingRecord?.status === 'FINAL';
                const err = closingValidation.errorsBySku[r.item.id];
                const input = closingInputs[r.item.id] || {
                  sealed: '',
                  hasUnsealed: false,
                  weight: '',
                  touched: false,
                };

                return (
                  <div
                    key={r.item.id}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      err
                        ? 'border-red-500/60 bg-red-950/20'
                        : isFinal
                          ? 'border-neutral-800 bg-neutral-900/50 opacity-85'
                          : 'border-neutral-800 bg-neutral-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm">
                          {r.item.iconEmoji} {r.item.name}
                        </p>
                        <p className="text-xs text-neutral-400 mt-0.5">
                          Available:{' '}
                          <strong className="text-neutral-100">
                            {r.trackingType === 'PACKET'
                              ? `${r.availableBeforeClosing.sealed} sealed + ${r.availableBeforeClosing.unsealed} unsealed`
                              : `${r.availableBeforeClosing.weight} ${r.item.unitLabel}`}
                          </strong>
                        </p>
                      </div>
                      {isFinal ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-300">
                          <Lock className="h-3 w-3" /> Finalized
                        </span>
                      ) : r.closingRecord?.status === 'DRAFT' ? (
                        <span className="rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-300">
                          Draft Saved
                        </span>
                      ) : (
                        <span className="rounded-lg bg-neutral-800 px-2 py-1 text-[11px] font-semibold text-neutral-400">
                          {r.display.typeLabel}
                        </span>
                      )}
                    </div>

                    {isFinal && r.closingRecord ? (
                      <div className="rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-300 flex justify-between">
                        <span>
                          Closing:{' '}
                          <strong>
                            {r.trackingType === 'PACKET'
                              ? `${r.closingRecord.closingSealed} sealed + ${r.closingRecord.closingUnsealed} unsealed`
                              : `${r.closingRecord.closingWeight} ${r.item.unitLabel}`}
                          </strong>
                        </span>
                        <span className="text-amber-300 font-semibold">
                          Used: {r.closingRecord.consumptionQty}
                        </span>
                      </div>
                    ) : r.trackingType === 'PACKET' ? (
                      <div className="grid grid-cols-2 gap-3 items-end">
                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                            Remaining Sealed
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={input.sealed}
                            onChange={(e) => {
                              const val = e.target.value;
                              setClosingIdemKey(makeIdempotencyKey('dc'));
                              setClosingInputs((prev) => ({
                                ...prev,
                                [r.item.id]: {
                                  ...(prev[r.item.id] || { hasUnsealed: false, weight: '' }),
                                  sealed: val,
                                  touched: true,
                                },
                              }));
                            }}
                            placeholder="0"
                            className="w-full h-11 rounded-xl border border-neutral-700 bg-neutral-950 px-3 text-base font-bold text-white focus:outline-none focus:border-amber-400"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                            Unsealed Packet?
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setClosingIdemKey(makeIdempotencyKey('dc'));
                                setClosingInputs((prev) => ({
                                  ...prev,
                                  [r.item.id]: {
                                    ...(prev[r.item.id] || { sealed: '', weight: '' }),
                                    hasUnsealed: false,
                                    touched: true,
                                  },
                                }));
                              }}
                              className={`h-11 rounded-xl border text-xs font-bold ${
                                !input.hasUnsealed
                                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                  : 'border-neutral-700 bg-neutral-950 text-neutral-400'
                              }`}
                            >
                              NO
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setClosingIdemKey(makeIdempotencyKey('dc'));
                                setClosingInputs((prev) => ({
                                  ...prev,
                                  [r.item.id]: {
                                    ...(prev[r.item.id] || { sealed: '', weight: '' }),
                                    hasUnsealed: true,
                                    touched: true,
                                  },
                                }));
                              }}
                              className={`h-11 rounded-xl border text-xs font-bold ${
                                input.hasUnsealed
                                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                  : 'border-neutral-700 bg-neutral-950 text-neutral-400'
                              }`}
                            >
                              YES
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                          Remaining Weight / Quantity
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                            value={input.weight}
                            onChange={(e) => {
                              const val = e.target.value;
                              setClosingIdemKey(makeIdempotencyKey('dc'));
                              setClosingInputs((prev) => ({
                                ...prev,
                                [r.item.id]: {
                                  ...(prev[r.item.id] || { sealed: '', hasUnsealed: false }),
                                  weight: val,
                                  touched: true,
                                },
                              }));
                            }}
                            placeholder={`0 (${r.item.unitLabel})`}
                            className="flex-1 h-11 rounded-xl border border-neutral-700 bg-neutral-950 px-3 text-base font-bold text-white focus:outline-none focus:border-amber-400"
                          />
                          <span className="h-11 px-3.5 rounded-xl border border-neutral-800 bg-neutral-950 flex items-center text-sm font-bold text-neutral-300">
                            {r.item.unitLabel}
                          </span>
                        </div>
                      </div>
                    )}

                    {err && <p className="text-xs font-semibold text-red-400">{err}</p>}
                  </div>
                );
              })}
            </div>

            {/* Sticky Bottom Bar */}
            <div className="fixed bottom-0 inset-x-0 z-20 border-t border-neutral-800 bg-neutral-950/95 backdrop-blur p-3">
              <div className="max-w-xl mx-auto flex items-center gap-2">
                <button
                  type="button"
                  disabled={submittingClosing || closingValidation.validItems.length === 0 || closingValidation.hasErrors}
                  onClick={() => handleSaveClosing('DRAFT')}
                  className="h-12 px-4 rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 disabled:opacity-50 text-xs font-bold text-neutral-200 shrink-0"
                >
                  Save Progress
                </button>
                <button
                  type="button"
                  disabled={submittingClosing || closingValidation.validItems.length === 0 || closingValidation.hasErrors}
                  onClick={() => setConfirmFinalOpen(true)}
                  className="flex-1 h-12 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-neutral-950 font-extrabold text-sm"
                >
                  Submit Daily Closing ({closingValidation.validItems.length})
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Finalize Confirmation Sheet */}
      {confirmFinalOpen && (
        <div className="fixed inset-0 z-30 bg-black/75 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-neutral-800 bg-neutral-900 p-5 space-y-4">
            <h3 className="text-lg font-bold">Finalize Daily Closing?</h3>
            <p className="text-xs text-neutral-300 leading-relaxed">
              Submitting final closing for{' '}
              <strong className="text-white">{closingValidation.validItems.length} SKU(s)</strong> on{' '}
              <strong className="text-white">{dateKey}</strong>. These counts become tomorrow&apos;s opening
              balance and lock for staff edits.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmFinalOpen(false)}
                className="flex-1 h-11 rounded-xl border border-neutral-700 bg-neutral-950 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingClosing}
                onClick={() => handleSaveClosing('FINAL')}
                className="flex-1 h-11 rounded-xl bg-amber-400 text-neutral-950 text-xs font-extrabold"
              >
                {submittingClosing ? 'Finalizing...' : 'Confirm Final Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
