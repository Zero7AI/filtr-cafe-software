'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  LogOut,
  PackagePlus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type {
  KitchenClosingRecord,
  KitchenInventoryItem,
  KitchenStockInTx,
} from '@/lib/domain/types';

interface StaffRow {
  item: KitchenInventoryItem;
  trackingType: 'PACKET' | 'WEIGHT';
  currentBalance: {
    skuId: string;
    trackingType: 'PACKET' | 'WEIGHT';
    sealedQty: number;
    unsealedQty: 0 | 1;
    weightQty: number;
    unitLabel: string;
    lastUpdatedAt: number;
    lastUpdatedBy: string;
  };
  display: {
    typeLabel: 'Packet' | 'Weight';
    sealedLabel: string;
    unsealedLabel: string;
    availableLabel: string;
  };
  openingBalance: {
    sealedQty: number;
    unsealedQty: 0 | 1;
    weightQty: number;
  };
  received: { sealed: number; unsealed: number; weight: number };
  availableBeforeClosing: { sealed: number; unsealed: 0 | 1; weight: number };
  closingRecord: KitchenClosingRecord | null;
  isLowStock: boolean;
  lastUpdatedAt: number;
  lastUpdatedBy: string;
}

interface StockInDraftItem {
  sealed: number;
  weight: string;
  inputUnit: string;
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

  // POS-style Batch Stock In state (full sealed packets or weight directly on SKU cards)
  const [stockInSearch, setStockInSearch] = useState('');
  const [stockInDrafts, setStockInDrafts] = useState<Record<string, StockInDraftItem>>({});
  const [supplierNote, setSupplierNote] = useState('');
  const [stockInIdemKey, setStockInIdemKey] = useState(() => makeIdempotencyKey('si_batch'));
  const [submittingStockIn, setSubmittingStockIn] = useState(false);

  // Daily Closing state (sealed +/- stepper starting from available + YES/NO unsealed or weight)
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

      // Carry forward unsealed & saved closing states cleanly into Closing inputs
      setClosingInputs((prev) => {
        const next: Record<string, ClosingDraftInput> = { ...prev };
        for (const r of incomingRows) {
          const existing = next[r.item.id];
          if (existing?.touched) continue;
          if (r.closingRecord) {
            next[r.item.id] = {
              sealed:
                r.trackingType === 'PACKET'
                  ? String(r.currentBalance.sealedQty ?? r.closingRecord.closingSealed ?? 0)
                  : '',
              hasUnsealed: r.currentBalance.unsealedQty === 1,
              weight:
                r.trackingType === 'WEIGHT'
                  ? String(r.currentBalance.weightQty ?? r.closingRecord.closingWeight ?? 0)
                  : '',
              touched: false,
            };
          } else if (!existing) {
            next[r.item.id] = {
              sealed: '',
              hasUnsealed: r.currentBalance.unsealedQty === 1,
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

  // Selected items in POS-style Stock In grid
  const pendingStockInItems = useMemo(() => {
    const list: Array<{
      skuId: string;
      name: string;
      sealedReceived?: number;
      weightReceived?: number;
      inputUnit?: string;
    }> = [];
    for (const r of rows) {
      const draft = stockInDrafts[r.item.id];
      if (!draft) continue;
      if (r.trackingType === 'PACKET') {
        if (draft.sealed > 0) {
          list.push({
            skuId: r.item.id,
            name: r.item.name,
            sealedReceived: draft.sealed,
          });
        }
      } else {
        const w = Number(draft.weight);
        if (Number.isFinite(w) && w > 0) {
          list.push({
            skuId: r.item.id,
            name: r.item.name,
            weightReceived: w,
            inputUnit: draft.inputUnit || r.item.unitLabel,
          });
        }
      }
    }
    return list;
  }, [rows, stockInDrafts]);

  const adjustPacketStockIn = (r: StaffRow, delta: number) => {
    setStockInIdemKey(makeIdempotencyKey('si_batch'));
    setStockInDrafts((prev) => {
      const cur = prev[r.item.id] || {
        sealed: 0,
        weight: '',
        inputUnit: r.item.unitLabel || 'g',
      };
      const nextSealed = Math.max(0, cur.sealed + delta);
      return {
        ...prev,
        [r.item.id]: { ...cur, sealed: nextSealed },
      };
    });
  };

  const setPacketStockInExact = (r: StaffRow, raw: string) => {
    setStockInIdemKey(makeIdempotencyKey('si_batch'));
    const cleanNum = Math.max(0, Math.floor(Number(raw || 0)));
    setStockInDrafts((prev) => {
      const cur = prev[r.item.id] || {
        sealed: 0,
        weight: '',
        inputUnit: r.item.unitLabel || 'g',
      };
      return {
        ...prev,
        [r.item.id]: {
          ...cur,
          sealed: Number.isFinite(cleanNum) ? cleanNum : 0,
        },
      };
    });
  };

  const setWeightStockInDraft = (r: StaffRow, weight: string, inputUnit?: string) => {
    setStockInIdemKey(makeIdempotencyKey('si_batch'));
    setStockInDrafts((prev) => {
      const cur = prev[r.item.id] || {
        sealed: 0,
        weight: '',
        inputUnit: r.item.unitLabel || 'g',
      };
      return {
        ...prev,
        [r.item.id]: {
          ...cur,
          weight,
          inputUnit: inputUnit ?? cur.inputUnit,
        },
      };
    });
  };

  const handleSubmitBatchStockIn = async () => {
    if (submittingStockIn || pendingStockInItems.length === 0) return;
    setBanner(null);
    setSubmittingStockIn(true);
    try {
      const res = await fetch('/api/staff/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recordStockInBatch',
          businessDate: dateKey,
          idempotencyKey: stockInIdemKey,
          supplierName: supplierNote.trim(),
          staffName: operatorName,
          items: pendingStockInItems.map((i) => ({
            skuId: i.skuId,
            sealedReceived: i.sealedReceived,
            unsealedReceived: 0,
            weightReceived: i.weightReceived,
            inputUnit: i.inputUnit,
          })),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: d.error || 'Could not record Stock In' });
        return;
      }

      const count = pendingStockInItems.length;
      setStockInDrafts({});
      setSupplierNote('');
      setStockInIdemKey(makeIdempotencyKey('si_batch'));
      setBanner({
        type: 'success',
        text: `Stock In saved for ${count} SKU${count === 1 ? '' : 's'}. Balances updated automatically.`,
      });
      await loadStaffData();
    } catch {
      setBanner({
        type: 'error',
        text: 'Network error — tap Submit again safely (no duplicate will be added).',
      });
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
      const entry = closingInputs[r.item.id];
      if (!entry || !entry.touched) continue;

      if (r.trackingType === 'PACKET') {
        const hasSealedText = entry.sealed.trim() !== '';
        const sealedVal = hasSealedText ? Number(entry.sealed) : r.currentBalance.sealedQty;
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

  const stepClosingSealed = (r: StaffRow, delta: number) => {
    setClosingIdemKey(makeIdempotencyKey('dc'));
    setClosingInputs((prev) => {
      const existing = prev[r.item.id];
      const base =
        existing?.touched && existing.sealed.trim() !== ''
          ? Math.floor(Number(existing.sealed))
          : r.currentBalance.sealedQty;
      const maxSealed =
        r.availableBeforeClosing.sealed + r.availableBeforeClosing.unsealed;
      const nextVal = Math.max(0, Math.min(maxSealed, base + delta));
      return {
        ...prev,
        [r.item.id]: {
          sealed: String(nextVal),
          hasUnsealed: existing?.touched
            ? existing.hasUnsealed
            : r.currentBalance.unsealedQty === 1,
          weight: existing?.weight || '',
          touched: true,
        },
      };
    });
  };

  const handleSaveClosing = async (mode: 'DRAFT' | 'FINAL') => {
    if (submittingClosing) return;
    if (closingValidation.hasErrors) {
      setBanner({ type: 'error', text: 'Fix highlighted errors before saving.' });
      return;
    }
    if (closingValidation.validItems.length === 0) {
      setBanner({ type: 'error', text: 'Adjust or enter remaining stock for at least one SKU.' });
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
            : `Daily Closing finalized for ${d.savedCount} SKU(s). Carry-forward updated across Stock In & tomorrow.`,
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
    <div className="min-h-screen bg-neutral-950 text-white pb-36">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-neutral-800 bg-neutral-950/95 backdrop-blur px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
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
                    ? 'Stock In (Tap + / - per SKU)'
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

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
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

        {/* HOME SCREEN: ONLY TWO LARGE ACTIONS */}
        {view === 'HOME' && (
          <div className="max-w-lg mx-auto space-y-4 pt-2">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-4 flex items-center justify-between text-xs text-neutral-300">
              <span>SKUs: <strong className="text-white">{rows.length}</strong></span>
              <span>Stock In Today: <strong className="text-emerald-400">{stockInTxs.length}</strong></span>
              <span>Closed: <strong className="text-amber-300">{finalizedCount}/{rows.length}</strong></span>
            </div>

            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setStockInIdemKey(makeIdempotencyKey('si_batch'));
                setView('STOCK_IN');
              }}
              className="w-full rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/20 to-emerald-900/20 hover:from-emerald-500/30 p-6 text-left flex items-center justify-between gap-4 transition active:scale-[0.99]"
            >
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Full Packets or Weight Received
                </span>
                <h2 className="text-2xl font-extrabold text-white">STOCK IN</h2>
                <p className="text-xs text-neutral-300">
                  POS-style SKU grid — tap + / − on delivered items and submit once.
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
                  Enter remaining sealed + open packet (YES/NO) or weight remaining.
                </p>
              </div>
              <div className="h-14 w-14 rounded-2xl bg-amber-400 text-neutral-950 flex items-center justify-center shrink-0">
                <ClipboardCheck className="h-7 w-7" />
              </div>
            </button>
          </div>
        )}

        {/* POS-STYLE STOCK IN CARD GRID (Full Sealed Boxes/Packets OR Weight in g/kg/ml/L) */}
        {view === 'STOCK_IN' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={stockInSearch}
                onChange={(e) => setStockInSearch(e.target.value)}
                placeholder="Search SKU (Milk, French Fries, Matcha, Syrup...)"
                className="w-full h-11 rounded-2xl border border-neutral-800 bg-neutral-900 pl-10 pr-3 text-sm text-white focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredStockInRows.map((r) => {
                const draft = stockInDrafts[r.item.id] || {
                  sealed: 0,
                  weight: '',
                  inputUnit: r.item.unitLabel || 'g',
                };
                const weightVal = Number(draft.weight || 0);
                const isSelected =
                  r.trackingType === 'PACKET' ? draft.sealed > 0 : weightVal > 0;
                const baseAdded =
                  r.trackingType === 'PACKET'
                    ? draft.sealed
                    : convertToBaseWeight(
                        weightVal,
                        draft.inputUnit,
                        r.item.unitLabel
                      );

                return (
                  <div
                    key={r.item.id}
                    className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-950/25'
                        : 'border-neutral-800 bg-neutral-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">
                          {r.item.iconEmoji} {r.item.name}
                        </p>
                        <p className="text-[11px] text-neutral-400 mt-0.5">
                          Current:{' '}
                          <strong className="text-neutral-100">
                            {r.trackingType === 'PACKET'
                              ? `${r.currentBalance.sealedQty} sealed${r.currentBalance.unsealedQty === 1 ? ' + 1 unsealed' : ''}`
                              : `${r.currentBalance.weightQty} ${r.item.unitLabel}`}
                          </strong>
                        </p>
                      </div>
                      <span className="rounded-lg bg-neutral-800 px-2 py-0.5 text-[10px] font-bold text-neutral-300 shrink-0">
                        {r.display.typeLabel}
                      </span>
                    </div>

                    {r.trackingType === 'PACKET' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustPacketStockIn(r, -1)}
                            disabled={draft.sealed <= 0}
                            className="h-11 w-11 rounded-xl border border-neutral-700 bg-neutral-950 disabled:opacity-40 text-lg font-bold"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={draft.sealed > 0 ? String(draft.sealed) : ''}
                            onChange={(e) => setPacketStockInExact(r, e.target.value)}
                            placeholder="0"
                            aria-label={`${r.item.name} sealed packets`}
                            className="flex-1 min-w-0 h-11 rounded-xl border border-neutral-800 bg-neutral-950 text-center text-base font-extrabold text-white tabular-nums focus:outline-none focus:border-emerald-400"
                          />
                          <button
                            type="button"
                            onClick={() => adjustPacketStockIn(r, 1)}
                            className="h-11 w-11 rounded-xl bg-emerald-500 text-neutral-950 text-lg font-extrabold hover:bg-emerald-400"
                          >
                            +
                          </button>
                        </div>
                        {draft.sealed > 0 && (
                          <p className="text-[11px] font-semibold text-emerald-300 text-right">
                            New: {r.currentBalance.sealedQty + draft.sealed} sealed
                            {r.currentBalance.unsealedQty === 1 ? ' + 1 unsealed' : ''}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                            value={draft.weight}
                            onChange={(e) => setWeightStockInDraft(r, e.target.value)}
                            placeholder={`+ Qty (${r.item.unitLabel})`}
                            className="flex-1 h-11 rounded-xl border border-neutral-700 bg-neutral-950 px-3 text-sm font-bold text-white focus:outline-none focus:border-emerald-400"
                          />
                          <select
                            value={draft.inputUnit}
                            onChange={(e) =>
                              setWeightStockInDraft(r, draft.weight, e.target.value)
                            }
                            className="h-11 rounded-xl border border-neutral-700 bg-neutral-950 px-2.5 text-xs font-bold text-white"
                          >
                            {getWeightUnitOptions(r.item.unitLabel).map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>
                        {baseAdded > 0 && (
                          <p className="text-[11px] font-semibold text-emerald-300 text-right">
                            New:{' '}
                            {Math.round((r.currentBalance.weightQty + baseAdded) * 100) /
                              100}{' '}
                            {r.item.unitLabel}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Sticky Bottom Batch Submit Bar */}
            <div className="fixed bottom-0 inset-x-0 z-20 border-t border-neutral-800 bg-neutral-950/95 backdrop-blur p-3">
              <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={supplierNote}
                  onChange={(e) => setSupplierNote(e.target.value)}
                  placeholder="Optional supplier / note..."
                  className="h-11 flex-1 rounded-xl border border-neutral-800 bg-neutral-900 px-3 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  disabled={submittingStockIn || pendingStockInItems.length === 0}
                  onClick={handleSubmitBatchStockIn}
                  className="h-12 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-neutral-950 font-extrabold text-sm shrink-0 transition"
                >
                  {submittingStockIn
                    ? 'SAVING STOCK...'
                    : `SUBMIT STOCK IN (${pendingStockInItems.length})`}
                </button>
              </div>
            </div>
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
              Available balance carries over automatically from yesterday + today&apos;s Stock In. Adjust remaining sealed count (− / +) or weight for items counted today.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredClosingRows.map((r) => {
                const isFinal = r.closingRecord?.status === 'FINAL';
                const err = closingValidation.errorsBySku[r.item.id];
                const input = closingInputs[r.item.id] || {
                  sealed: '',
                  hasUnsealed: r.currentBalance.unsealedQty === 1,
                  weight: '',
                  touched: false,
                };

                return (
                  <div
                    key={r.item.id}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      err
                        ? 'border-red-500/60 bg-red-950/20'
                        : input.touched
                          ? 'border-amber-500/60 bg-neutral-900'
                          : isFinal
                            ? 'border-emerald-700/50 bg-neutral-900'
                            : 'border-neutral-800 bg-neutral-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm">
                          {r.item.iconEmoji} {r.item.name}
                        </p>
                        <p className="text-xs text-neutral-400 mt-0.5">
                          Current:{' '}
                          <strong className="text-neutral-100">
                            {r.trackingType === 'PACKET'
                              ? `${r.currentBalance.sealedQty} sealed + ${r.currentBalance.unsealedQty} unsealed`
                              : `${r.currentBalance.weightQty} ${r.item.unitLabel}`}
                          </strong>
                        </p>
                      </div>
                      {isFinal ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Saved
                        </span>
                      ) : r.closingRecord?.status === 'DRAFT' ? (
                        <span className="rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-300">
                          Draft
                        </span>
                      ) : (
                        <span className="rounded-lg bg-neutral-800 px-2 py-1 text-[10px] font-semibold text-neutral-400">
                          {r.display.typeLabel}
                        </span>
                      )}
                    </div>

                    {isFinal && r.closingRecord && (
                      <div className="rounded-xl bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-300 flex justify-between gap-2">
                        <span>
                          Saved today:{' '}
                          <strong>
                            {r.trackingType === 'PACKET'
                              ? `${r.closingRecord.closingSealed} sealed + ${r.closingRecord.closingUnsealed} unsealed`
                              : `${r.closingRecord.closingWeight} ${r.item.unitLabel}`}
                          </strong>
                        </span>
                        <span className="text-emerald-300 font-semibold shrink-0">
                          Used: {r.closingRecord.consumptionQty}
                        </span>
                      </div>
                    )}

                    {r.trackingType === 'PACKET' ? (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                            Remaining Sealed Packets
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => stepClosingSealed(r, -1)}
                              className="h-11 w-11 rounded-xl border border-neutral-700 bg-neutral-950 text-lg font-bold"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              value={input.touched ? input.sealed : String(r.currentBalance.sealedQty)}
                              onChange={(e) => {
                                const val = e.target.value;
                                setClosingIdemKey(makeIdempotencyKey('dc'));
                                setClosingInputs((prev) => ({
                                  ...prev,
                                  [r.item.id]: {
                                    ...(prev[r.item.id] || {
                                      hasUnsealed: r.currentBalance.unsealedQty === 1,
                                      weight: '',
                                    }),
                                    sealed: val,
                                    touched: true,
                                  },
                                }));
                              }}
                              placeholder={String(r.currentBalance.sealedQty)}
                              className="flex-1 min-w-0 h-11 rounded-xl border border-neutral-700 bg-neutral-950 text-center text-base font-bold text-white focus:outline-none focus:border-amber-400"
                            />
                            <button
                              type="button"
                              onClick={() => stepClosingSealed(r, 1)}
                              className="h-11 w-11 rounded-xl border border-neutral-700 bg-neutral-950 text-lg font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                            Unsealed Packet Open? (Max 1)
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setClosingIdemKey(makeIdempotencyKey('dc'));
                                setClosingInputs((prev) => ({
                                  ...prev,
                                  [r.item.id]: {
                                    ...(prev[r.item.id] || {
                                      sealed: String(r.currentBalance.sealedQty),
                                      weight: '',
                                    }),
                                    hasUnsealed: false,
                                    touched: true,
                                  },
                                }));
                              }}
                              className={`h-10 rounded-xl border text-xs font-bold ${
                                !input.hasUnsealed
                                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                  : 'border-neutral-700 bg-neutral-950 text-neutral-400'
                              }`}
                            >
                              NO (0)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setClosingIdemKey(makeIdempotencyKey('dc'));
                                setClosingInputs((prev) => ({
                                  ...prev,
                                  [r.item.id]: {
                                    ...(prev[r.item.id] || {
                                      sealed: String(r.currentBalance.sealedQty),
                                      weight: '',
                                    }),
                                    hasUnsealed: true,
                                    touched: true,
                                  },
                                }));
                              }}
                              className={`h-10 rounded-xl border text-xs font-bold ${
                                input.hasUnsealed
                                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                  : 'border-neutral-700 bg-neutral-950 text-neutral-400'
                              }`}
                            >
                              YES (1 Open)
                            </button>
                          </div>
                        </div>
                        {(() => {
                          const availTotal =
                            r.availableBeforeClosing.sealed + r.availableBeforeClosing.unsealed;
                          const curSealedVal = input.touched
                            ? Number(input.sealed.trim() === '' ? r.currentBalance.sealedQty : input.sealed)
                            : r.currentBalance.sealedQty;
                          const liveUsed =
                            availTotal - (curSealedVal + (input.hasUnsealed ? 1 : 0));
                          return input.touched && !err && (liveUsed > 0 || isFinal) ? (
                            <p className="text-[11px] font-bold text-amber-300 text-right">
                              {isFinal ? `Total Used today: ${liveUsed} pkts` : `Used: −${liveUsed} pkts`} → Remaining: {curSealedVal} sealed +{' '}
                              {input.hasUnsealed ? 1 : 0} unsealed
                            </p>
                          ) : null;
                        })()}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-semibold text-neutral-400">
                          Remaining Weight / Quantity
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                            value={input.touched ? input.weight : String(r.currentBalance.weightQty)}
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
                            placeholder={`${r.currentBalance.weightQty} ${r.item.unitLabel}`}
                            className="flex-1 h-11 rounded-xl border border-neutral-700 bg-neutral-950 px-3 text-base font-bold text-white focus:outline-none focus:border-amber-400"
                          />
                          <span className="h-11 px-3.5 rounded-xl border border-neutral-800 bg-neutral-950 flex items-center text-sm font-bold text-neutral-300">
                            {r.item.unitLabel}
                          </span>
                        </div>
                        {(() => {
                          const wNum = Number(input.weight);
                          const liveUsedW =
                            Math.round((r.availableBeforeClosing.weight - wNum) * 100) / 100;
                          return input.touched && input.weight.trim() !== '' && !err && (liveUsedW > 0 || isFinal) ? (
                            <p className="text-[11px] font-bold text-amber-300 text-right">
                              {isFinal ? `Total Used today: ${liveUsedW} ${r.item.unitLabel}` : `Used: −${liveUsedW} ${r.item.unitLabel}`}
                            </p>
                          ) : null;
                        })()}
                      </div>
                    )}

                    {err && <p className="text-xs font-semibold text-red-400">{err}</p>}
                  </div>
                );
              })}
            </div>

            {/* Sticky Bottom Bar */}
            <div className="fixed bottom-0 inset-x-0 z-20 border-t border-neutral-800 bg-neutral-950/95 backdrop-blur p-3">
              <div className="max-w-3xl mx-auto flex items-center gap-2">
                <button
                  type="button"
                  disabled={submittingClosing || closingValidation.validItems.length === 0 || closingValidation.hasErrors}
                  onClick={() => handleSaveClosing('DRAFT')}
                  className="h-12 px-4 rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 disabled:opacity-50 text-xs font-bold text-neutral-200 shrink-0"
                >
                  Save Draft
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
              Saving daily closing for{' '}
              <strong className="text-white">{closingValidation.validItems.length} SKU(s)</strong> on{' '}
              <strong className="text-white">{dateKey}</strong>. These counts carry forward automatically
              and can still be updated later if more stock is used.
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
