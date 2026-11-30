import {
  applyAdminCorrection,
  applyStockIn,
  balanceFromLegacyEntry,
  computeDailyClosing,
  createEmptyBalance,
  formatBalanceDisplay,
  formatBalanceSummary,
  getTrackingType,
  isBalanceLowStock,
} from './kitchen-ledger';
import { KITCHEN_SEED_CATALOG } from './kitchen';
import { getIstDateKey } from './ist';
import { matchCatalogItem } from './inventory';
import { getSkuLinksServer, matchKitchenNameToMasterCatalog, round4 } from './stock-sync';
import {
  InventoryItem,
  KitchenAlertRule,
  KitchenAuditEntry,
  KitchenBalanceRecord,
  KitchenClosingRecord,
  KitchenInventoryItem,
  KitchenInventoryShift,
  KitchenStockInTx,
} from './types';
import {
  getSupabaseAdmin,
  getSyncMetadataByPrefix,
  getSyncMetadataJson,
  setSyncMetadata,
} from '../supabase-server';

const V2_BALANCES_KEY = 'kitchen_inv_v2_balances';
const V2_IDEMPOTENCY_KEY = 'kitchen_inv_v2_idempotency';

const stockInKeyForDate = (dateKey: string) => `kitchen_inv_v2_stock_in_${dateKey}`;
const closingKeyForDate = (dateKey: string) => `kitchen_inv_v2_closing_${dateKey}`;
const auditKeyForDate = (dateKey: string) => `kitchen_inv_v2_audit_${dateKey}`;

interface IdempotencyRecord {
  key: string;
  actionType: 'STOCK_IN' | 'DAILY_CLOSING' | 'ADMIN_CORRECTION';
  skuId: string;
  businessDate: string;
  resultSummary: string;
  timestamp: number;
}

export interface KitchenV2DailyRow {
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
  consumptionQty: number | null;
  isLowStock: boolean;
  lastUpdatedAt: number;
  lastUpdatedBy: string;
}

export interface KitchenV2StatePayload {
  dateKey: string;
  activeItems: KitchenInventoryItem[];
  balancesBySku: Record<string, KitchenBalanceRecord>;
  rows: KitchenV2DailyRow[];
  stockInTxs: KitchenStockInTx[];
  stockInHistory: KitchenStockInTx[];
  closingRecords: KitchenClosingRecord[];
  auditLog: KitchenAuditEntry[];
  lowStockCount: number;
  availableDates: string[];
}

async function loadCatalogItemsServer(): Promise<KitchenInventoryItem[]> {
  const cloud = await getSyncMetadataJson<KitchenInventoryItem[]>('kitchen_inv_catalog', []);
  return Array.isArray(cloud) && cloud.length > 0 ? cloud : KITCHEN_SEED_CATALOG;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function loadAndBootstrapBalancesServer(
  catalog: KitchenInventoryItem[]
): Promise<Record<string, KitchenBalanceRecord>> {
  const existingMap = await getSyncMetadataJson<Record<string, KitchenBalanceRecord>>(
    V2_BALANCES_KEY,
    {}
  );
  const safeMap: Record<string, KitchenBalanceRecord> =
    existingMap && typeof existingMap === 'object' ? { ...existingMap } : {};

  const activeItems = catalog.filter((i) => i.isActive);
  const missingItems = activeItems.filter((i) => !safeMap[i.id]);
  if (missingItems.length === 0) {
    return safeMap;
  }

  // Non-destructive bootstrap: inspect historical shift index once and seed only missing SKUs
  const shiftIndex = await getSyncMetadataJson<string[]>('kitchen_inv_shift_index', []);
  const sortedShiftIds = [...(Array.isArray(shiftIndex) ? shiftIndex : [])]
    .sort()
    .reverse()
    .slice(0, 10);

  const shifts = await Promise.all(
    sortedShiftIds.map((sid) =>
      getSyncMetadataJson<KitchenInventoryShift | null>(`kitchen_inv_shift_${sid}`, null)
    )
  );

  for (const item of missingItems) {
    let seeded: KitchenBalanceRecord | null = null;
    for (const s of shifts) {
      if (!s || !Array.isArray(s.entries)) continue;
      const entry = s.entries.find((e) => e.itemId === item.id && e.isChecked);
      if (entry) {
        seeded = balanceFromLegacyEntry(item, entry);
        break;
      }
    }
    safeMap[item.id] = seeded || createEmptyBalance(item, 'Initial', 0);
  }

  await setSyncMetadata(V2_BALANCES_KEY, safeMap);
  return safeMap;
}

async function syncSingleBalanceToMasterServer(
  item: KitchenInventoryItem,
  balance: KitchenBalanceRecord
): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const [{ data: masterData }, skuLinks] = await Promise.all([
      supabase.from('inventory_items').select('*'),
      getSkuLinksServer(),
    ]);
    const masterItems = (masterData || []) as InventoryItem[];
    const master =
      matchKitchenNameToMasterCatalog(item.name, masterItems, skuLinks, item.id) ||
      matchCatalogItem(item.name, masterItems, skuLinks);
    if (!master) return;

    let nextPacks = 0;
    if (balance.trackingType === 'PACKET') {
      nextPacks = Math.max(0, balance.sealedQty + (balance.unsealedQty > 0 ? 1 : 0));
    } else {
      const mUnit = (master.unit || '').trim().toLowerCase();
      const std = master.standard_quantity > 0 ? master.standard_quantity : 1;
      const skuUnit = (balance.unitLabel || item.unitLabel || '').trim().toLowerCase();
      if (skuUnit === 'g' && (mUnit === 'kg' || mUnit === 'kgs')) {
        nextPacks = round4(balance.weightQty / 1000 / std);
      } else if (skuUnit === 'ml' && (mUnit === 'l' || mUnit === 'lt' || mUnit === 'ltr')) {
        nextPacks = round4(balance.weightQty / 1000 / std);
      } else {
        nextPacks = round4(balance.weightQty / std);
      }
    }

    await supabase
      .from('inventory_items')
      .update({ current_stock: Math.max(0, nextPacks) })
      .eq('id', master.id);
  } catch {
    // Best-effort mirror to inventory_items without blocking kitchen transaction
  }
}

export async function loadKitchenV2StateServer(dateKeyRaw?: string): Promise<KitchenV2StatePayload> {
  const dateKey = dateKeyRaw || getIstDateKey();
  const catalog = await loadCatalogItemsServer();
  const activeItems = catalog.filter((i) => i.isActive);

  const [
    balancesBySku,
    stockInTxs,
    closingRecords,
    auditLog,
    alertRules,
    allClosingMeta,
    allStockInMeta,
    allAuditMeta,
  ] = await Promise.all([
    loadAndBootstrapBalancesServer(catalog),
    getSyncMetadataJson<KitchenStockInTx[]>(stockInKeyForDate(dateKey), []),
    getSyncMetadataJson<KitchenClosingRecord[]>(closingKeyForDate(dateKey), []),
    getSyncMetadataJson<KitchenAuditEntry[]>(auditKeyForDate(dateKey), []),
    getSyncMetadataJson<Record<string, KitchenAlertRule>>('kitchen_alert_rules', {}),
    getSyncMetadataByPrefix('kitchen_inv_v2_closing_'),
    getSyncMetadataByPrefix('kitchen_inv_v2_stock_in_'),
    getSyncMetadataByPrefix('kitchen_inv_v2_audit_'),
  ]);

  // Parse prior finalized closings strictly < dateKey for deterministic carry-forward
  const priorClosingsBySku = new Map<string, KitchenClosingRecord>();
  const sortedClosingDates = allClosingMeta
    .map((m) => ({
      date: m.key.replace('kitchen_inv_v2_closing_', ''),
      value: m.value,
    }))
    .filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.date) && m.date < dateKey)
    .sort((a, b) => (a.date > b.date ? -1 : 1));

  for (const cm of sortedClosingDates) {
    try {
      const parsed = JSON.parse(cm.value) as KitchenClosingRecord[];
      if (!Array.isArray(parsed)) continue;
      for (const rec of parsed) {
        if (rec.status === 'FINAL' && !priorClosingsBySku.has(rec.skuId)) {
          priorClosingsBySku.set(rec.skuId, rec);
        }
      }
    } catch {
      // ignore malformed historical slice
    }
  }

  // Group today's receipts & adjustments for each SKU
  const receivedBySku = new Map<string, { sealed: number; unsealed: number; weight: number }>();
  for (const tx of Array.isArray(stockInTxs) ? stockInTxs : []) {
    const prev = receivedBySku.get(tx.skuId) || { sealed: 0, unsealed: 0, weight: 0 };
    receivedBySku.set(tx.skuId, {
      sealed: prev.sealed + Number(tx.sealedReceived || 0),
      unsealed: Math.min(1, prev.unsealed + Number(tx.unsealedReceived || 0)),
      weight: round2(prev.weight + Number(tx.weightReceived || 0)),
    });
  }

  const closingBySku = new Map<string, KitchenClosingRecord>();
  for (const rec of Array.isArray(closingRecords) ? closingRecords : []) {
    const existing = closingBySku.get(rec.skuId);
    if (!existing || rec.status === 'FINAL' || rec.timestamp >= existing.timestamp) {
      closingBySku.set(rec.skuId, rec);
    }
  }

  const rows: KitchenV2DailyRow[] = activeItems.map((item) => {
    const trackingType = getTrackingType(item);
    const current = balancesBySku[item.id] || createEmptyBalance(item);
    const received = receivedBySku.get(item.id) || { sealed: 0, unsealed: 0, weight: 0 };
    const closingRec = closingBySku.get(item.id) || null;
    const priorClosing = priorClosingsBySku.get(item.id) || null;

    let openingBalance: KitchenBalanceRecord;
    if (closingRec && closingRec.status === 'FINAL') {
      openingBalance = {
        skuId: item.id,
        trackingType,
        sealedQty: closingRec.openingSealed,
        unsealedQty: closingRec.openingUnsealed,
        weightQty: closingRec.openingWeight,
        unitLabel: current.unitLabel,
        lastUpdatedAt: priorClosing?.timestamp || 0,
        lastUpdatedBy: priorClosing?.staffName || 'Carryover',
      };
    } else if (priorClosing) {
      openingBalance = {
        skuId: item.id,
        trackingType,
        sealedQty: priorClosing.closingSealed,
        unsealedQty: priorClosing.closingUnsealed,
        weightQty: priorClosing.closingWeight,
        unitLabel: current.unitLabel,
        lastUpdatedAt: priorClosing.timestamp,
        lastUpdatedBy: priorClosing.staffName,
      };
    } else {
      // No prior FINAL closing on record yet -> derive opening cleanly as current minus today's received
      openingBalance =
        trackingType === 'PACKET'
          ? {
              skuId: item.id,
              trackingType: 'PACKET',
              sealedQty: Math.max(0, current.sealedQty - received.sealed),
              unsealedQty: (Math.max(0, current.unsealedQty - received.unsealed) > 0 ? 1 : 0) as 0 | 1,
              weightQty: 0,
              unitLabel: current.unitLabel,
              lastUpdatedAt: 0,
              lastUpdatedBy: 'Opening',
            }
          : {
              skuId: item.id,
              trackingType: 'WEIGHT',
              sealedQty: 0,
              unsealedQty: 0,
              weightQty: round2(Math.max(0, current.weightQty - received.weight)),
              unitLabel: current.unitLabel,
              lastUpdatedAt: 0,
              lastUpdatedBy: 'Opening',
            };
    }

    const availableBeforeClosing =
      trackingType === 'PACKET'
        ? {
            sealed: openingBalance.sealedQty + received.sealed,
            unsealed: Math.min(1, openingBalance.unsealedQty + received.unsealed) as 0 | 1,
            weight: 0,
          }
        : {
            sealed: 0,
            unsealed: 0 as const,
            weight: round2(openingBalance.weightQty + received.weight),
          };

    const isLow = isBalanceLowStock(item, current, alertRules?.[item.id]);

    return {
      item,
      trackingType,
      currentBalance: current,
      display: formatBalanceDisplay(item, current),
      openingBalance,
      received,
      availableBeforeClosing,
      closingRecord: closingRec,
      consumptionQty: closingRec?.status === 'FINAL' ? closingRec.consumptionQty : null,
      isLowStock: isLow,
      lastUpdatedAt: current.lastUpdatedAt,
      lastUpdatedBy: current.lastUpdatedBy,
    };
  });

  const dateSet = new Set<string>([dateKey]);
  for (const m of [...allClosingMeta, ...allStockInMeta, ...allAuditMeta]) {
    const dk = m.key
      .replace('kitchen_inv_v2_closing_', '')
      .replace('kitchen_inv_v2_stock_in_', '')
      .replace('kitchen_inv_v2_audit_', '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) dateSet.add(dk);
  }
  const availableDates = Array.from(dateSet).sort().reverse();

  // Build full chronological Stock In ledger across recent dates
  const historyMap = new Map<string, KitchenStockInTx>();
  for (const sm of allStockInMeta) {
    try {
      const parsed = JSON.parse(sm.value) as KitchenStockInTx[];
      if (!Array.isArray(parsed)) continue;
      for (const tx of parsed) {
        if (tx && tx.id && !historyMap.has(tx.id)) {
          historyMap.set(tx.id, tx);
        }
      }
    } catch {
      // ignore malformed slice
    }
  }
  const stockInHistory = Array.from(historyMap.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 200);

  return {
    dateKey,
    activeItems,
    balancesBySku,
    rows,
    stockInTxs: Array.isArray(stockInTxs) ? [...stockInTxs].sort((a, b) => b.timestamp - a.timestamp) : [],
    stockInHistory,
    closingRecords: Array.isArray(closingRecords) ? closingRecords : [],
    auditLog: Array.isArray(auditLog) ? [...auditLog].sort((a, b) => b.timestamp - a.timestamp) : [],
    lowStockCount: rows.filter((r) => r.isLowStock).length,
    availableDates,
  };
}

export async function recordStockInV2Server(params: {
  skuId: string;
  businessDate?: string;
  idempotencyKey: string;
  sealedReceived?: number;
  unsealedReceived?: number;
  weightReceived?: number;
  inputUnit?: string;
  supplierName?: string;
  staffName: string;
  actorRole: 'STAFF' | 'ADMIN';
}): Promise<{
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  status?: number;
  balance?: KitchenBalanceRecord;
  tx?: KitchenStockInTx;
}> {
  const cleanIdem = (params.idempotencyKey || '').trim();
  if (!cleanIdem) {
    return { ok: false, status: 400, error: 'idempotencyKey is required.' };
  }

  const dateKey = params.businessDate || getIstDateKey();
  const [catalog, idemListRaw] = await Promise.all([
    loadCatalogItemsServer(),
    getSyncMetadataJson<IdempotencyRecord[]>(V2_IDEMPOTENCY_KEY, []),
  ]);
  const idemList = Array.isArray(idemListRaw) ? idemListRaw : [];
  const existingIdem = idemList.find((r) => r.key === cleanIdem);

  const balances = await loadAndBootstrapBalancesServer(catalog);
  const existingTxs = await getSyncMetadataJson<KitchenStockInTx[]>(stockInKeyForDate(dateKey), []);

  if (existingIdem) {
    const existingTx = existingTxs.find((t) => t.idempotencyKey === cleanIdem);
    return {
      ok: true,
      duplicate: true,
      balance: balances[params.skuId],
      tx: existingTx,
    };
  }

  const item = catalog.find((c) => c.id === params.skuId && c.isActive);
  if (!item) {
    return { ok: false, status: 404, error: 'Active kitchen SKU not found.' };
  }

  const current = balances[item.id] || createEmptyBalance(item);
  const now = Date.now();
  const applied = applyStockIn(current, {
    sealedReceived: params.sealedReceived,
    unsealedReceived: params.unsealedReceived,
    weightReceived: params.weightReceived,
    inputUnit: params.inputUnit,
    actorName: params.staffName,
    timestamp: now,
  });

  if (applied.error) {
    return { ok: false, status: 400, error: applied.error };
  }

  const tx: KitchenStockInTx = {
    id: `tx_${now}_${Math.random().toString(36).slice(2, 7)}`,
    idempotencyKey: cleanIdem,
    skuId: item.id,
    skuName: item.name,
    businessDate: dateKey,
    trackingType: current.trackingType,
    sealedReceived: current.trackingType === 'PACKET' ? Number(params.sealedReceived || 0) : 0,
    unsealedReceived: (current.trackingType === 'PACKET' && Number(params.unsealedReceived || 0) === 1 ? 1 : 0) as 0 | 1,
    weightReceived: applied.addedWeight,
    unitLabel: current.unitLabel,
    supplierName: (params.supplierName || '').trim(),
    staffName: params.staffName,
    timestamp: now,
  };

  const auditEntry: KitchenAuditEntry = {
    id: `aud_${now}_${Math.random().toString(36).slice(2, 7)}`,
    idempotencyKey: `aud_${cleanIdem}`,
    skuId: item.id,
    skuName: item.name,
    businessDate: dateKey,
    actionType: 'STOCK_IN',
    previousBalance: current,
    newBalance: applied.nextBalance,
    deltaSummary:
      current.trackingType === 'PACKET'
        ? `+${tx.sealedReceived} sealed${tx.unsealedReceived ? ' + 1 unsealed' : ''}`
        : `+${tx.weightReceived} ${tx.unitLabel}`,
    reason: tx.supplierName ? `Supplier: ${tx.supplierName}` : 'Supplier Stock In',
    actorName: params.staffName,
    actorRole: params.actorRole,
    timestamp: now,
  };

  const nextBalances = { ...balances, [item.id]: applied.nextBalance };
  const nextTxs = [tx, ...(Array.isArray(existingTxs) ? existingTxs : [])];
  const existingAudits = await getSyncMetadataJson<KitchenAuditEntry[]>(auditKeyForDate(dateKey), []);
  const nextAudits = [auditEntry, ...(Array.isArray(existingAudits) ? existingAudits : [])];
  const nextIdem: IdempotencyRecord[] = [
    {
      key: cleanIdem,
      actionType: 'STOCK_IN',
      skuId: item.id,
      businessDate: dateKey,
      resultSummary: formatBalanceSummary(applied.nextBalance),
      timestamp: now,
    },
    ...idemList.slice(0, 499),
  ];

  await Promise.all([
    setSyncMetadata(V2_BALANCES_KEY, nextBalances),
    setSyncMetadata(stockInKeyForDate(dateKey), nextTxs),
    setSyncMetadata(auditKeyForDate(dateKey), nextAudits),
    setSyncMetadata(V2_IDEMPOTENCY_KEY, nextIdem),
  ]);

  await syncSingleBalanceToMasterServer(item, applied.nextBalance);
  return { ok: true, duplicate: false, balance: applied.nextBalance, tx };
}

export async function submitDailyClosingV2Server(params: {
  businessDate?: string;
  idempotencyKey: string;
  status: 'DRAFT' | 'FINAL';
  staffName: string;
  actorRole: 'STAFF' | 'ADMIN';
  items: Array<{
    skuId: string;
    sealed?: number;
    hasUnsealed?: boolean;
    weight?: number;
  }>;
}): Promise<{
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  status?: number;
  savedCount?: number;
  records?: KitchenClosingRecord[];
}> {
  const cleanIdem = (params.idempotencyKey || '').trim();
  if (!cleanIdem) {
    return { ok: false, status: 400, error: 'idempotencyKey is required.' };
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    return { ok: false, status: 400, error: 'Enter at least one item count or weight before saving.' };
  }

  const dateKey = params.businessDate || getIstDateKey();
  const idemListRaw = await getSyncMetadataJson<IdempotencyRecord[]>(V2_IDEMPOTENCY_KEY, []);
  const idemList = Array.isArray(idemListRaw) ? idemListRaw : [];
  if (idemList.some((r) => r.key === cleanIdem)) {
    const existingClosings = await getSyncMetadataJson<KitchenClosingRecord[]>(
      closingKeyForDate(dateKey),
      []
    );
    return {
      ok: true,
      duplicate: true,
      savedCount: 0,
      records: existingClosings,
    };
  }

  const state = await loadKitchenV2StateServer(dateKey);
  const rowBySku = new Map(state.rows.map((r) => [r.item.id, r]));
  const existingClosings = [...state.closingRecords];
  const existingAudits = [...state.auditLog];
  const nextBalances = { ...state.balancesBySku };

  const now = Date.now();
  const newClosingMap = new Map(existingClosings.map((c) => [`${c.skuId}:${c.status}`, c]));
  const savedRecords: KitchenClosingRecord[] = [];
  const newAudits: KitchenAuditEntry[] = [];
  const syncTasks: Array<{ item: KitchenInventoryItem; balance: KitchenBalanceRecord }> = [];

  for (const input of params.items) {
    const row = rowBySku.get(input.skuId);
    if (!row) {
      return { ok: false, status: 404, error: `Unknown SKU: ${input.skuId}` };
    }

    // Prevent two conflicting FINAL closings for the same SKU and business date
    const alreadyFinal = newClosingMap.get(`${row.item.id}:FINAL`);
    if (alreadyFinal) {
      return {
        ok: false,
        status: 409,
        error: `${row.item.name} already has a finalized closing for ${dateKey}. Use Admin Correction to adjust.`,
      };
    }

    const calc = computeDailyClosing({
      opening: row.openingBalance,
      received: row.received,
      closingInput: {
        sealed: input.sealed,
        hasUnsealed: input.hasUnsealed,
        weight: input.weight,
      },
      allowExceedAvailable: false,
      actorName: params.staffName,
      timestamp: now,
    });

    if (calc.error) {
      return { ok: false, status: 400, error: `${row.item.name}: ${calc.error}` };
    }

    const rec: KitchenClosingRecord = {
      id: `cls_${dateKey}_${row.item.id}_${params.status}`,
      idempotencyKey: `${cleanIdem}_${row.item.id}`,
      skuId: row.item.id,
      skuName: row.item.name,
      businessDate: dateKey,
      trackingType: row.trackingType,
      openingSealed: row.openingBalance.sealedQty,
      openingUnsealed: row.openingBalance.unsealedQty,
      openingWeight: row.openingBalance.weightQty,
      receivedSealed: row.received.sealed,
      receivedUnsealed: row.received.unsealed,
      receivedWeight: row.received.weight,
      closingSealed: calc.closingBalance.sealedQty,
      closingUnsealed: calc.closingBalance.unsealedQty,
      closingWeight: calc.closingBalance.weightQty,
      consumptionQty: calc.consumptionQty,
      status: params.status,
      staffName: params.staffName,
      timestamp: now,
    };

    if (params.status === 'FINAL') {
      // Remove any stale DRAFT for this SKU once finalized
      newClosingMap.delete(`${row.item.id}:DRAFT`);
      newClosingMap.set(`${row.item.id}:FINAL`, rec);
      nextBalances[row.item.id] = calc.closingBalance;
      syncTasks.push({ item: row.item, balance: calc.closingBalance });

      newAudits.push({
        id: `aud_cls_${now}_${row.item.id}`,
        idempotencyKey: `aud_${cleanIdem}_${row.item.id}`,
        skuId: row.item.id,
        skuName: row.item.name,
        businessDate: dateKey,
        actionType: 'DAILY_CLOSING',
        previousBalance: row.currentBalance,
        newBalance: calc.closingBalance,
        deltaSummary:
          row.trackingType === 'PACKET'
            ? `Consumed ${calc.consumptionQty} pkt(s) • Closing: ${calc.closingBalance.sealedQty} sealed + ${calc.closingBalance.unsealedQty} unsealed`
            : `Consumed ${calc.consumptionQty} ${row.currentBalance.unitLabel} • Closing: ${calc.closingBalance.weightQty} ${row.currentBalance.unitLabel}`,
        reason: 'Daily physical closing',
        actorName: params.staffName,
        actorRole: params.actorRole,
        timestamp: now,
      });
    } else {
      newClosingMap.set(`${row.item.id}:DRAFT`, rec);
    }
    savedRecords.push(rec);
  }

  const nextClosingList = Array.from(newClosingMap.values());
  const nextAuditsList = [...newAudits, ...existingAudits];
  const writes: Array<Promise<unknown>> = [
    setSyncMetadata(closingKeyForDate(dateKey), nextClosingList),
  ];

  if (params.status === 'FINAL') {
    const nextIdem: IdempotencyRecord[] = [
      {
        key: cleanIdem,
        actionType: 'DAILY_CLOSING',
        skuId: savedRecords.map((r) => r.skuId).join(','),
        businessDate: dateKey,
        resultSummary: `Finalized ${savedRecords.length} SKU(s)`,
        timestamp: now,
      },
      ...idemList.slice(0, 499),
    ];
    writes.push(
      setSyncMetadata(V2_BALANCES_KEY, nextBalances),
      setSyncMetadata(auditKeyForDate(dateKey), nextAuditsList),
      setSyncMetadata(V2_IDEMPOTENCY_KEY, nextIdem)
    );
  }

  await Promise.all(writes);
  for (const st of syncTasks) {
    await syncSingleBalanceToMasterServer(st.item, st.balance);
  }

  return {
    ok: true,
    duplicate: false,
    savedCount: savedRecords.length,
    records: savedRecords,
  };
}

export async function recordAdminCorrectionV2Server(params: {
  skuId: string;
  businessDate?: string;
  idempotencyKey: string;
  sealedQty?: number;
  hasUnsealed?: boolean;
  weightQty?: number;
  reason: string;
  adminName: string;
}): Promise<{
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  status?: number;
  balance?: KitchenBalanceRecord;
  audit?: KitchenAuditEntry;
}> {
  const cleanIdem = (params.idempotencyKey || '').trim();
  if (!cleanIdem) {
    return { ok: false, status: 400, error: 'idempotencyKey is required.' };
  }

  const dateKey = params.businessDate || getIstDateKey();
  const [catalog, idemListRaw] = await Promise.all([
    loadCatalogItemsServer(),
    getSyncMetadataJson<IdempotencyRecord[]>(V2_IDEMPOTENCY_KEY, []),
  ]);
  const idemList = Array.isArray(idemListRaw) ? idemListRaw : [];
  const balances = await loadAndBootstrapBalancesServer(catalog);

  if (idemList.some((r) => r.key === cleanIdem)) {
    return { ok: true, duplicate: true, balance: balances[params.skuId] };
  }

  const item = catalog.find((c) => c.id === params.skuId);
  if (!item) {
    return { ok: false, status: 404, error: 'Kitchen SKU not found.' };
  }

  const current = balances[item.id] || createEmptyBalance(item);
  const now = Date.now();
  const corrected = applyAdminCorrection(
    current,
    {
      sealedQty: params.sealedQty,
      hasUnsealed: params.hasUnsealed,
      weightQty: params.weightQty,
    },
    params.reason,
    params.adminName,
    now
  );

  if (corrected.error) {
    return { ok: false, status: 400, error: corrected.error };
  }

  const audit: KitchenAuditEntry = {
    id: `aud_adj_${now}_${item.id}`,
    idempotencyKey: cleanIdem,
    skuId: item.id,
    skuName: item.name,
    businessDate: dateKey,
    actionType: 'ADMIN_CORRECTION',
    previousBalance: current,
    newBalance: corrected.nextBalance,
    deltaSummary: `${formatBalanceSummary(current)} -> ${formatBalanceSummary(corrected.nextBalance)}`,
    reason: params.reason.trim(),
    actorName: params.adminName,
    actorRole: 'ADMIN',
    timestamp: now,
  };

  const nextBalances = { ...balances, [item.id]: corrected.nextBalance };
  const existingAudits = await getSyncMetadataJson<KitchenAuditEntry[]>(auditKeyForDate(dateKey), []);
  const nextAudits = [audit, ...(Array.isArray(existingAudits) ? existingAudits : [])];
  const nextIdem: IdempotencyRecord[] = [
    {
      key: cleanIdem,
      actionType: 'ADMIN_CORRECTION',
      skuId: item.id,
      businessDate: dateKey,
      resultSummary: formatBalanceSummary(corrected.nextBalance),
      timestamp: now,
    },
    ...idemList.slice(0, 499),
  ];

  await Promise.all([
    setSyncMetadata(V2_BALANCES_KEY, nextBalances),
    setSyncMetadata(auditKeyForDate(dateKey), nextAudits),
    setSyncMetadata(V2_IDEMPOTENCY_KEY, nextIdem),
  ]);

  await syncSingleBalanceToMasterServer(item, corrected.nextBalance);
  return { ok: true, duplicate: false, balance: corrected.nextBalance, audit };
}

export async function recordStockInBatchV2Server(params: {
  businessDate?: string;
  idempotencyKey: string;
  supplierName?: string;
  staffName: string;
  actorRole: 'STAFF' | 'ADMIN';
  items: Array<{
    skuId: string;
    sealedReceived?: number;
    unsealedReceived?: number;
    weightReceived?: number;
    inputUnit?: string;
  }>;
}): Promise<{
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  status?: number;
  savedCount?: number;
  txs?: KitchenStockInTx[];
  balancesBySku?: Record<string, KitchenBalanceRecord>;
}> {
  const cleanIdem = (params.idempotencyKey || '').trim();
  if (!cleanIdem) {
    return { ok: false, status: 400, error: 'idempotencyKey is required.' };
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    return { ok: false, status: 400, error: 'Select at least one SKU to add stock.' };
  }

  const dateKey = params.businessDate || getIstDateKey();
  const [catalog, idemListRaw] = await Promise.all([
    loadCatalogItemsServer(),
    getSyncMetadataJson<IdempotencyRecord[]>(V2_IDEMPOTENCY_KEY, []),
  ]);
  const idemList = Array.isArray(idemListRaw) ? idemListRaw : [];
  const balances = await loadAndBootstrapBalancesServer(catalog);

  if (idemList.some((r) => r.key === cleanIdem)) {
    return { ok: true, duplicate: true, savedCount: 0, txs: [], balancesBySku: balances };
  }

  const catalogMap = new Map(catalog.filter((c) => c.isActive).map((c) => [c.id, c]));
  const nextBalances = { ...balances };
  const newTxs: KitchenStockInTx[] = [];
  const newAudits: KitchenAuditEntry[] = [];
  const now = Date.now();

  for (let idx = 0; idx < params.items.length; idx++) {
    const line = params.items[idx];
    const item = catalogMap.get(line.skuId);
    if (!item) {
      return { ok: false, status: 404, error: `Active SKU not found: ${line.skuId}` };
    }
    const current = nextBalances[item.id] || createEmptyBalance(item);
    const applied = applyStockIn(current, {
      sealedReceived: line.sealedReceived,
      unsealedReceived: line.unsealedReceived,
      weightReceived: line.weightReceived,
      inputUnit: line.inputUnit,
      actorName: params.staffName,
      timestamp: now + idx,
    });
    if (applied.error) {
      return { ok: false, status: 400, error: `${item.name}: ${applied.error}` };
    }

    const tx: KitchenStockInTx = {
      id: `tx_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      idempotencyKey: `${cleanIdem}_${item.id}`,
      skuId: item.id,
      skuName: item.name,
      businessDate: dateKey,
      trackingType: current.trackingType,
      sealedReceived: current.trackingType === 'PACKET' ? Number(line.sealedReceived || 0) : 0,
      unsealedReceived:
        current.trackingType === 'PACKET' && Number(line.unsealedReceived || 0) === 1 ? 1 : 0,
      weightReceived: applied.addedWeight,
      unitLabel: current.unitLabel,
      supplierName: (params.supplierName || '').trim(),
      staffName: params.staffName,
      timestamp: now + idx,
    };
    const audit: KitchenAuditEntry = {
      id: `aud_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      idempotencyKey: `aud_${cleanIdem}_${item.id}`,
      skuId: item.id,
      skuName: item.name,
      businessDate: dateKey,
      actionType: 'STOCK_IN',
      previousBalance: current,
      newBalance: applied.nextBalance,
      deltaSummary:
        current.trackingType === 'PACKET'
          ? `+${tx.sealedReceived} sealed${tx.unsealedReceived ? ' + 1 unsealed' : ''}`
          : `+${tx.weightReceived} ${tx.unitLabel}`,
      reason: tx.supplierName ? `Supplier: ${tx.supplierName}` : 'Kitchen Stock In',
      actorName: params.staffName,
      actorRole: params.actorRole,
      timestamp: now + idx,
    };
    nextBalances[item.id] = applied.nextBalance;
    newTxs.push(tx);
    newAudits.push(audit);
  }

  const [existingTxs, existingAudits] = await Promise.all([
    getSyncMetadataJson<KitchenStockInTx[]>(stockInKeyForDate(dateKey), []),
    getSyncMetadataJson<KitchenAuditEntry[]>(auditKeyForDate(dateKey), []),
  ]);

  const mergedTxs = [...newTxs.reverse(), ...(Array.isArray(existingTxs) ? existingTxs : [])];
  const mergedAudits = [
    ...newAudits.reverse(),
    ...(Array.isArray(existingAudits) ? existingAudits : []),
  ];
  const nextIdem: IdempotencyRecord[] = [
    {
      key: cleanIdem,
      actionType: 'STOCK_IN',
      skuId: newTxs.map((t) => t.skuId).join(','),
      businessDate: dateKey,
      resultSummary: `Batch Stock In ${newTxs.length} SKU(s)`,
      timestamp: now,
    },
    ...idemList.slice(0, 499),
  ];

  await Promise.all([
    setSyncMetadata(V2_BALANCES_KEY, nextBalances),
    setSyncMetadata(stockInKeyForDate(dateKey), mergedTxs),
    setSyncMetadata(auditKeyForDate(dateKey), mergedAudits),
    setSyncMetadata(V2_IDEMPOTENCY_KEY, nextIdem),
  ]);

  return {
    ok: true,
    duplicate: false,
    savedCount: newTxs.length,
    txs: newTxs,
    balancesBySku: nextBalances,
  };
}
