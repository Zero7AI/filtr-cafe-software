import {
  KitchenCountingModeId,
  KitchenInternalUsageEntry,
  KitchenInventoryEntry,
  KitchenInventoryItem,
  KitchenSectionId,
  KitchenStockStatus,
} from './types';

export const DEFAULT_CARTON_SPECS: Record<
  string,
  { cartonSize: number; cartonLabel: string }
> = {
  custom_out_milk: { cartonSize: 12, cartonLabel: 'cartons' },
  df_french_fries: { cartonSize: 4, cartonLabel: 'cartons' },
  nt_condensed_milk: { cartonSize: 24, cartonLabel: 'cartons' },
  df_whipped_cream: { cartonSize: 12, cartonLabel: 'cartons' },
  nt_cranberry_juice: { cartonSize: 12, cartonLabel: 'cartons' },
  nt_water_bottle: { cartonSize: 24, cartonLabel: 'cases' },
};

export function resolveCartonSpec(item: KitchenInventoryItem): {
  cartonSize: number;
  cartonLabel: string;
} {
  if (item.cartonSize && item.cartonSize > 1) {
    return {
      cartonSize: Math.round(item.cartonSize),
      cartonLabel: (item.cartonLabel || 'cartons').trim() || 'cartons',
    };
  }
  const byId = DEFAULT_CARTON_SPECS[item.id];
  if (byId) return byId;
  const n = (item.name || '').toLowerCase();
  if (/\buht\s*milk|\bnandini\b.*\bmilk\b|\bmilk\s*tetrapak/i.test(n)) {
    return { cartonSize: 12, cartonLabel: 'cartons' };
  }
  if (/french\s*fries/i.test(n)) return { cartonSize: 4, cartonLabel: 'cartons' };
  if (/condensed\s*milk/i.test(n)) return { cartonSize: 24, cartonLabel: 'cartons' };
  if (/whipped\s*cream|whipping\s*cream/i.test(n)) {
    return { cartonSize: 12, cartonLabel: 'cartons' };
  }
  if (/cranberry\s*juice/i.test(n)) return { cartonSize: 12, cartonLabel: 'cartons' };
  if (/water\s*bottle/i.test(n)) return { cartonSize: 24, cartonLabel: 'cases' };
  return { cartonSize: 0, cartonLabel: 'cartons' };
}

export function formatThreeTierRelation(item: KitchenInventoryItem): string {
  const usesPacks = usesSealedOpenedMode(item.countingMode);
  const { cartonSize, cartonLabel } = resolveCartonSpec(item);
  const packWord = (item.containerLabel || 'packs').trim().replace(/s$/, '') || 'pack';
  const cWord = cartonLabel.replace(/s$/, '') || 'carton';
  const parts: string[] = [];
  if (cartonSize > 1 && usesPacks) {
    parts.push(`1 ${cWord} = ${cartonSize} ${item.containerLabel || 'packs'}`);
  }
  if (usesPacks && item.packSize > 1) {
    parts.push(`1 ${packWord} = ${formatHumanUnitQty(item.packSize, item.unitLabel)}`);
  } else {
    parts.push(`Unit: ${item.unitLabel}`);
  }
  return parts.join(' • ');
}

export interface KitchenSectionMeta {
  id: KitchenSectionId;
  title: string;
  shortTitle: string;
  iconEmoji: string;
  orderIndex: number;
}

export const KITCHEN_SECTIONS: KitchenSectionMeta[] = [
  {
    id: 'DEEP_FREEZER',
    title: 'Deep Freezer',
    shortTitle: 'Deep Freezer',
    iconEmoji: '❄️',
    orderIndex: 1,
  },
  {
    id: 'REFRIGERATOR_FREEZER',
    title: 'Refrigerator / Freezer',
    shortTitle: 'Fridge',
    iconEmoji: '🧊',
    orderIndex: 2,
  },
  {
    id: 'OUTSIDE_FREEZER',
    title: 'Outside Freezer',
    shortTitle: 'Outside Freezer',
    iconEmoji: '🌡️',
    orderIndex: 3,
  },
  {
    id: 'NORMAL_TEMPERATURE',
    title: 'Normal Temperature Storage',
    shortTitle: 'Normal Storage',
    iconEmoji: '🧺',
    orderIndex: 4,
  },
];

export const KITCHEN_COUNTING_MODES: Array<{
  id: KitchenCountingModeId;
  label: string;
  usesSealedOpened: boolean;
}> = [
  { id: 'SEALED_AND_PERCENTAGE', label: 'Sealed + Opened (% left)', usesSealedOpened: true },
  { id: 'SEALED_AND_GRAMS', label: 'Sealed + Opened (grams)', usesSealedOpened: true },
  { id: 'SEALED_AND_ML', label: 'Sealed + Opened (ml)', usesSealedOpened: true },
  { id: 'SEALED_AND_PIECES', label: 'Sealed + Opened (pcs)', usesSealedOpened: true },
  { id: 'DIRECT_GRAMS', label: 'Total Remaining (grams)', usesSealedOpened: false },
  { id: 'DIRECT_ML', label: 'Total Remaining (ml)', usesSealedOpened: false },
  { id: 'DIRECT_PIECES', label: 'Total Pieces', usesSealedOpened: false },
];

export function usesSealedOpenedMode(mode: string): boolean {
  return (
    mode === 'SEALED_AND_PERCENTAGE' ||
    mode === 'SEALED_AND_GRAMS' ||
    mode === 'SEALED_AND_ML' ||
    mode === 'SEALED_AND_PIECES'
  );
}

export function buildShiftId(dateKey: string, shiftType: 'OPENING' | 'CLOSING'): string {
  return `${dateKey}_${shiftType}`;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function calculateTotalUsableQty(
  countingMode: string,
  packSize: number,
  sealedQty: number,
  openedQty: number,
  openedRemainingQty: number
): number {
  const safePack = packSize > 0 ? packSize : 1.0;
  const safeSealed = Math.max(0, sealedQty);
  const safeOpened = Math.max(0, openedQty);
  const safeRem = Math.max(0, openedRemainingQty);

  let raw = safeRem;
  if (countingMode === 'SEALED_AND_PERCENTAGE') {
    const pctFraction = Math.min(100, Math.max(0, safeRem)) / 100.0;
    const openedPart = safeOpened > 0 ? safeOpened * safePack * pctFraction : 0;
    raw = safeSealed * safePack + openedPart;
  } else if (
    countingMode === 'SEALED_AND_GRAMS' ||
    countingMode === 'SEALED_AND_ML' ||
    countingMode === 'SEALED_AND_PIECES'
  ) {
    const openedPart = safeOpened > 0 ? safeRem : 0;
    raw = safeSealed * safePack + openedPart;
  }
  return round2(raw);
}

export function evaluateStockStatus(
  totalUsableQty: number,
  minStockThreshold: number
): KitchenStockStatus {
  const usable = Math.max(0, totalUsableQty);
  const minReq = Math.max(0, minStockThreshold);
  if (usable <= 0.0001) return 'RED';
  if (minReq > 0 && usable < minReq) return 'ORANGE';
  return 'GREEN';
}

export interface KitchenReorderRecommendation {
  item: KitchenInventoryItem;
  currentStock: number;
  minimumRequiredStock: number;
  suggestedPurchaseQty: number;
  suggestedPacksToOrder: number;
  status: KitchenStockStatus;
  orderStatusLabel: string;
}

export function computeReorderRecommendation(
  item: KitchenInventoryItem,
  currentStock: number
): KitchenReorderRecommendation | null {
  const status = evaluateStockStatus(currentStock, item.minStockThreshold);
  if (status === 'GREEN') return null;

  const target = Math.max(item.targetStockLevel, item.minStockThreshold * 1.5);
  const deficit = Math.max(target - Math.max(0, currentStock), item.minStockThreshold);
  const safePack = item.packSize > 0 ? item.packSize : 1.0;
  const packsNeeded = usesSealedOpenedMode(item.countingMode)
    ? Math.max(1, Math.ceil(deficit / safePack))
    : 0;
  const suggestedQty =
    packsNeeded > 0 ? round2(packsNeeded * safePack) : round2(deficit);

  return {
    item,
    currentStock: round2(Math.max(0, currentStock)),
    minimumRequiredStock: round2(item.minStockThreshold),
    suggestedPurchaseQty: suggestedQty,
    suggestedPacksToOrder: packsNeeded,
    status,
    orderStatusLabel:
      status === 'RED' ? 'URGENT — OUT OF STOCK' : 'REORDER SOON',
  };
}

export interface KitchenVarianceRow {
  item: KitchenInventoryItem;
  carryoverFromDate: string | null;
  cartonSize: number;
  cartonLabel: string;
  openingQty: number | null;
  openingSealedQty: number;
  openingOpenedQty: number;
  openingOpenedRemainingQty: number;
  purchasedInQty: number;
  purchasedInPacks: number;
  availableQty: number | null;
  closingQty: number | null;
  closingSealedQty: number | null;
  closingOpenedQty: number | null;
  closingOpenedRemainingQty: number | null;
  wastageQty: number;
  wastageReason: string;
  consumedQty: number | null;
  posExpectedUsed: number | null;
  posExpectedPacks: number | null;
  internalUsedQty: number;
  internalBreakdown: {
    staff: number;
    testing: number;
    sample: number;
    wastage: number;
  };
  algoRemainingQty: number | null;
  presentStockQty: number | null;
  presentStockSource: 'VERIFIED' | 'LIVE_ALGO' | 'UNSET';
  doubleCheckDiff: number | null;
  diffSeverity: 'NONE' | 'OK' | 'WARNING' | 'HIGH';
  unaccountedDiff: number | null;
  latestStatus: KitchenStockStatus;
}

export function formatCompactQty(v: number): string {
  const r = round2(v);
  return Math.abs(r - Math.round(r)) < 0.005 ? String(Math.round(r)) : String(r);
}

export function formatHumanUnitQty(qty: number, unitLabel: string): string {
  const safe = Math.max(0, round2(qty));
  const u = (unitLabel || 'pcs').trim();
  const lower = u.toLowerCase();
  if (lower === 'g' && safe >= 1000) return `${formatCompactQty(safe / 1000)} kg`;
  if (lower === 'ml' && safe >= 1000) return `${formatCompactQty(safe / 1000)} L`;
  return `${formatCompactQty(safe)} ${u}`;
}

export interface SealedOpenedBreakdown {
  sealed: number;
  openedCount: number;
  openedRemaining: number;
  cartons: number;
  loosePacks: number;
  cartonSummary: string;
  primaryLabel: string;
  secondaryLabel: string;
}

export function formatSealedAndOpenedBreakdown(
  item: KitchenInventoryItem,
  totalUsableQty: number,
  explicitSealed?: number | null,
  explicitOpenedQty?: number | null,
  explicitOpenedRem?: number | null
): SealedOpenedBreakdown {
  const safeTotal = Math.max(0, round2(totalUsableQty));
  const safePack = item.packSize > 0 ? item.packSize : 1;
  const packWord = (item.containerLabel || 'packs').trim() || 'packs';
  const { cartonSize, cartonLabel } = resolveCartonSpec(item);

  if (usesSealedOpenedMode(item.countingMode) && safePack > 0) {
    let sealed: number;
    let openedCount: number;
    let openedRemaining: number;
    if (explicitSealed !== undefined && explicitSealed !== null) {
      sealed = Math.max(0, Math.round(explicitSealed * 100) / 100);
      openedCount = Math.max(0, explicitOpenedQty ?? 0);
      openedRemaining = Math.max(0, round2(explicitOpenedRem ?? 0));
    } else {
      sealed = Math.max(0, Math.floor((safeTotal + 1e-6) / safePack));
      openedRemaining = round2(Math.max(0, safeTotal - sealed * safePack));
      openedCount = openedRemaining > 0.01 ? 1 : 0;
    }

    const cartons =
      cartonSize > 1 && sealed >= cartonSize ? Math.floor(sealed / cartonSize) : 0;
    const loosePacks = cartons > 0 ? round2(sealed - cartons * cartonSize) : sealed;
    const cartonSummary =
      cartons > 0
        ? loosePacks > 0.01
          ? `${cartons} ${cartonLabel} + ${formatCompactQty(loosePacks)} ${packWord}`
          : `${cartons} ${cartonLabel}`
        : '';

    const openPart =
      openedCount > 0 && openedRemaining > 0.01
        ? item.countingMode === 'SEALED_AND_PERCENTAGE'
          ? ` + ${openedCount} open (${formatCompactQty(openedRemaining)}%)`
          : ` + ${openedCount} open (${formatHumanUnitQty(openedRemaining, item.unitLabel)})`
        : '';

    const primaryLabel = `${formatCompactQty(sealed)} ${packWord}${openPart}`;
    const totalPart =
      item.countingMode !== 'SEALED_AND_PERCENTAGE' && safePack > 1
        ? `Total: ${formatHumanUnitQty(safeTotal, item.unitLabel)}`
        : '';
    const secondaryLabel = [cartonSummary, totalPart].filter(Boolean).join(' • ');

    return {
      sealed,
      openedCount,
      openedRemaining,
      cartons,
      loosePacks,
      cartonSummary,
      primaryLabel,
      secondaryLabel,
    };
  }

  return {
    sealed: 0,
    openedCount: 0,
    openedRemaining: safeTotal,
    cartons: 0,
    loosePacks: 0,
    cartonSummary: '',
    primaryLabel: formatHumanUnitQty(safeTotal, item.unitLabel),
    secondaryLabel: '',
  };
}

export function computeDiffSeverity(
  item: KitchenInventoryItem,
  diff: number | null,
  availableQty: number | null
): 'NONE' | 'OK' | 'WARNING' | 'HIGH' {
  if (diff === null) return 'NONE';
  const abs = Math.abs(diff);
  const u = (item.unitLabel || '').trim().toLowerCase();
  const unitTol = u === 'g' ? 25 : u === 'ml' ? 150 : u === 'kg' ? 0.025 : u === 'l' ? 0.15 : 2;
  const avail = Math.max(0, availableQty ?? 0);
  const pct = avail > 0 ? (abs / avail) * 100 : 0;
  if (abs <= unitTol || (avail > 0 && pct <= 5)) return 'OK';
  if (pct <= 15 || abs <= unitTol * 3) return 'WARNING';
  return 'HIGH';
}

export function convertQtyToTargetUnit(
  qty: number,
  fromUnitRaw: string,
  toUnitRaw: string
): number {
  const fromU = (fromUnitRaw || '').trim().toLowerCase();
  const toU = (toUnitRaw || '').trim().toLowerCase();
  if (!fromU || !toU || fromU === toU) return round2(qty);
  if (fromU === 'kg' && toU === 'g') return round2(qty * 1000);
  if (fromU === 'g' && toU === 'kg') return round2(qty / 1000);
  if (fromU === 'l' && toU === 'ml') return round2(qty * 1000);
  if (fromU === 'ml' && toU === 'l') return round2(qty / 1000);
  return round2(qty);
}

export function computeVarianceRows(
  items: KitchenInventoryItem[],
  openingEntries: KitchenInventoryEntry[],
  closingEntries: KitchenInventoryEntry[],
  posUsageByKitchenId?: Map<string, number>,
  purchasedInByKitchenId?: Map<string, { qty: number; packs: number }>,
  carryoverFromDate: string | null = null,
  internalEntries?: KitchenInternalUsageEntry[]
): KitchenVarianceRow[] {
  const openingByItem = new Map(openingEntries.map((e) => [e.itemId, e]));
  const closingByItem = new Map(closingEntries.map((e) => [e.itemId, e]));
  const internalByItem = new Map<
    string,
    { staff: number; testing: number; sample: number; wastage: number }
  >();
  for (const ie of internalEntries || []) {
    const cur = internalByItem.get(ie.kitchenItemId) || {
      staff: 0,
      testing: 0,
      sample: 0,
      wastage: 0,
    };
    const q = Math.max(0, Number(ie.quantity || 0));
    if (ie.category === 'STAFF') cur.staff += q;
    else if (ie.category === 'TESTING') cur.testing += q;
    else if (ie.category === 'SAMPLE') cur.sample += q;
    else cur.wastage += q;
    internalByItem.set(ie.kitchenItemId, cur);
  }

  return items
    .filter((i) => i.isActive)
    .map((item) => {
      const openEntry = openingByItem.get(item.id);
      const closeEntry = closingByItem.get(item.id);
      const { cartonSize, cartonLabel } = resolveCartonSpec(item);
      const openQty = openEntry
        ? usesSealedOpenedMode(item.countingMode) &&
          openEntry.packSizeSnapshot > 0 &&
          item.packSize > 0 &&
          Math.abs(openEntry.packSizeSnapshot - item.packSize) > 0.01
          ? calculateTotalUsableQty(
              item.countingMode,
              item.packSize,
              openEntry.sealedQty,
              openEntry.openedQty,
              openEntry.openedRemainingQty
            )
          : openEntry.totalUsableQty
        : null;
      const purchased = purchasedInByKitchenId?.get(item.id);
      const purchasedInQty = round2(purchased?.qty ?? 0);
      const purchasedInPacks = round2(purchased?.packs ?? 0);
      const availableQty =
        openQty !== null
          ? round2(openQty + purchasedInQty)
          : purchasedInQty > 0
            ? purchasedInQty
            : null;
      const closeQty = closeEntry ? closeEntry.totalUsableQty : null;
      const waste = closeEntry ? closeEntry.wastageQty : 0;
      const ibRaw = internalByItem.get(item.id) || {
        staff: 0,
        testing: 0,
        sample: 0,
        wastage: 0,
      };
      const internalBreakdown = {
        staff: round2(ibRaw.staff),
        testing: round2(ibRaw.testing),
        sample: round2(ibRaw.sample),
        wastage: round2(ibRaw.wastage + waste),
      };
      const internalUsedQty = round2(
        internalBreakdown.staff +
          internalBreakdown.testing +
          internalBreakdown.sample +
          internalBreakdown.wastage
      );

      const consumed =
        availableQty !== null && closeQty !== null
          ? round2(Math.max(0, availableQty - closeQty - waste))
          : null;
      const posVal = posUsageByKitchenId?.get(item.id);
      const posExpectedUsed = posVal !== undefined ? round2(posVal) : null;
      const posExpectedPacks =
        posExpectedUsed !== null && usesSealedOpenedMode(item.countingMode) && item.packSize > 0
          ? round2(posExpectedUsed / item.packSize)
          : null;
      const algoRemainingQty =
        availableQty !== null
          ? round2(Math.max(0, availableQty - (posExpectedUsed ?? 0) - internalUsedQty))
          : null;
      const presentStockQty =
        closeQty !== null ? closeQty : algoRemainingQty;
      const presentStockSource: 'VERIFIED' | 'LIVE_ALGO' | 'UNSET' =
        closeQty !== null
          ? 'VERIFIED'
          : algoRemainingQty !== null
            ? 'LIVE_ALGO'
            : 'UNSET';
      const doubleCheckDiff =
        closeQty !== null && algoRemainingQty !== null
          ? round2(closeQty - algoRemainingQty)
          : null;
      const diffSeverity = computeDiffSeverity(item, doubleCheckDiff, availableQty);
      const unaccountedDiff =
        consumed !== null && posExpectedUsed !== null
          ? round2(consumed - posExpectedUsed)
          : null;
      const latestStatus: KitchenStockStatus = closeEntry
        ? closeEntry.stockStatus
        : algoRemainingQty !== null
          ? evaluateStockStatus(algoRemainingQty, item.minStockThreshold)
          : openEntry
            ? evaluateStockStatus(openEntry.totalUsableQty, item.minStockThreshold)
            : 'GREEN';

      return {
        item,
        carryoverFromDate,
        cartonSize,
        cartonLabel,
        openingQty: openQty,
        openingSealedQty: openEntry?.sealedQty ?? 0,
        openingOpenedQty: openEntry?.openedQty ?? 0,
        openingOpenedRemainingQty: openEntry?.openedRemainingQty ?? 0,
        purchasedInQty,
        purchasedInPacks,
        availableQty,
        closingQty: closeQty,
        closingSealedQty: closeEntry ? closeEntry.sealedQty : null,
        closingOpenedQty: closeEntry ? closeEntry.openedQty : null,
        closingOpenedRemainingQty: closeEntry ? closeEntry.openedRemainingQty : null,
        wastageQty: round2(waste),
        wastageReason: closeEntry?.wastageReason || '',
        consumedQty: consumed,
        posExpectedUsed,
        posExpectedPacks,
        internalUsedQty,
        internalBreakdown,
        algoRemainingQty,
        presentStockQty,
        presentStockSource,
        doubleCheckDiff,
        diffSeverity,
        unaccountedDiff,
        latestStatus,
      };
    });
}

function escapeCsvCell(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[\r\n]+/g, ' ');
  if (cleaned.includes(',') || cleaned.includes('"')) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

export function buildKitchenAuditCsv(
  dateKey: string,
  rows: KitchenVarianceRow[]
): string {
  const headers = [
    'Date',
    'Item',
    'Zone',
    'Relation',
    'Opening Carryover',
    'Stock IN (+)',
    'POS Consumed (-)',
    'Self/Test/Sample (-)',
    'Present Stock',
    'Present Source',
    'Closing Physical',
    'Double-Check Diff',
    'Status',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    const rel = formatThreeTierRelation(r.item);
    const openStr =
      r.openingQty !== null ? formatHumanUnitQty(r.openingQty, r.item.unitLabel) : '';
    const inStr =
      r.purchasedInQty > 0
        ? formatHumanUnitQty(r.purchasedInQty, r.item.unitLabel)
        : '0';
    const posStr =
      r.posExpectedUsed !== null
        ? formatHumanUnitQty(r.posExpectedUsed, r.item.unitLabel)
        : '0';
    const intStr =
      r.internalUsedQty > 0
        ? formatHumanUnitQty(r.internalUsedQty, r.item.unitLabel)
        : '0';
    const presentStr =
      r.presentStockQty !== null
        ? formatSealedAndOpenedBreakdown(r.item, r.presentStockQty).primaryLabel
        : '';
    const closeStr =
      r.closingQty !== null
        ? formatSealedAndOpenedBreakdown(
            r.item,
            r.closingQty,
            r.closingSealedQty,
            r.closingOpenedQty,
            r.closingOpenedRemainingQty
          ).primaryLabel
        : '';
    const diffStr =
      r.doubleCheckDiff !== null
        ? `${r.doubleCheckDiff > 0 ? '+' : r.doubleCheckDiff < 0 ? '-' : ''}${formatHumanUnitQty(Math.abs(r.doubleCheckDiff), r.item.unitLabel)}`
        : '';

    lines.push(
      [
        dateKey,
        r.item.name,
        r.item.sectionId,
        rel,
        openStr,
        inStr,
        posStr,
        intStr,
        presentStr,
        r.presentStockSource,
        closeStr,
        diffStr,
        r.latestStatus,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

function seedItem(
  id: string,
  name: string,
  iconEmoji: string,
  sectionId: KitchenSectionId,
  countingMode: KitchenCountingModeId,
  unitLabel: string,
  containerLabel: string,
  packSize: number,
  minStockThreshold: number,
  targetStockLevel: number,
  orderIndex: number
): KitchenInventoryItem {
  return {
    id,
    name,
    iconEmoji,
    sectionId,
    countingMode,
    unitLabel,
    containerLabel,
    packSize,
    minStockThreshold,
    targetStockLevel,
    orderIndex,
    isDefault: true,
    isActive: true,
    updatedAt: 0,
  };
}

export const KITCHEN_SEED_CATALOG: KitchenInventoryItem[] = [
  // 1. DEEP FREEZER (6 items)
  seedItem('df_french_fries', 'French Fries', '🍟', 'DEEP_FREEZER', 'SEALED_AND_GRAMS', 'g', 'packets', 2500, 2500, 7500, 1),
  seedItem('df_ice_cream', 'Ice Cream', '🍨', 'DEEP_FREEZER', 'SEALED_AND_PERCENTAGE', 'tubs', 'tubs', 1, 1.5, 4, 2),
  seedItem('df_whipped_cream', 'Whipped Cream', '🥛', 'DEEP_FREEZER', 'SEALED_AND_ML', 'ml', 'packets', 1000, 1000, 3000, 3),
  seedItem('df_mozzarella_cheese', 'Mozzarella Cheese', '🧀', 'DEEP_FREEZER', 'SEALED_AND_GRAMS', 'g', 'packets', 1000, 1000, 2000, 4),
  seedItem('df_ice', 'Ice', '🧊', 'DEEP_FREEZER', 'DIRECT_GRAMS', 'g', '', 1, 2000, 5000, 5),
  seedItem('df_sweet_corn', 'Sweet Corn', '🌽', 'DEEP_FREEZER', 'SEALED_AND_GRAMS', 'g', 'packets', 1000, 1000, 2000, 6),

  // 2. REFRIGERATOR / FREEZER (8 items)
  seedItem('rf_paneer', 'Paneer', '🧈', 'REFRIGERATOR_FREEZER', 'DIRECT_GRAMS', 'g', '', 1, 500, 1500, 1),
  seedItem('rf_thousand_island_sauce', 'Thousand Island Sauce', '🥣', 'REFRIGERATOR_FREEZER', 'SEALED_AND_ML', 'ml', 'bottles', 1000, 500, 2000, 2),
  seedItem('rf_melted_cheese_sauce', 'Melted Cheese Sauce', '🧀', 'REFRIGERATOR_FREEZER', 'SEALED_AND_ML', 'ml', 'bottles', 1000, 500, 2000, 3),
  seedItem('rf_butter', 'Butter', '🧈', 'REFRIGERATOR_FREEZER', 'SEALED_AND_GRAMS', 'g', 'packets', 500, 500, 1500, 4),
  seedItem('rf_cucumber', 'Cucumber', '🥒', 'REFRIGERATOR_FREEZER', 'DIRECT_GRAMS', 'g', '', 1, 500, 1500, 5),
  seedItem('rf_shimla_mirch', 'Shimla Mirch', '🫑', 'REFRIGERATOR_FREEZER', 'DIRECT_GRAMS', 'g', '', 1, 400, 1000, 6),
  seedItem('rf_olives', 'Olives', '🫒', 'REFRIGERATOR_FREEZER', 'SEALED_AND_GRAMS', 'g', 'jars', 450, 300, 900, 7),
  seedItem('rf_jalapeno', 'Jalapeno', '🌶️', 'REFRIGERATOR_FREEZER', 'SEALED_AND_GRAMS', 'g', 'jars', 450, 300, 900, 8),

  // 4. NORMAL TEMPERATURE STORAGE (33 items)
  seedItem('nt_onion', 'Onion', '🧅', 'NORMAL_TEMPERATURE', 'DIRECT_GRAMS', 'g', '', 1, 1000, 3000, 1),
  seedItem('nt_peanut_butter', 'Peanut Butter', '🥜', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'jars', 1000, 500, 2000, 2),
  seedItem('nt_nutella_spread', 'Nutella Spread', '🍫', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'jars', 750, 400, 1500, 3),
  seedItem('nt_lotus_biscoff_spread', 'Lotus Biscoff Spread', '🍪', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'jars', 400, 300, 800, 4),
  seedItem('nt_honey', 'Honey', '🍯', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 500, 300, 1000, 5),
  seedItem('nt_peach_ice_tea', 'Peach Ice Tea', '🍑', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 500, 500, 1500, 6),
  seedItem('nt_lemon_ice_tea', 'Lemon Ice Tea', '🍋', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 500, 500, 1500, 7),
  seedItem('nt_chaat_masala', 'Chaat Masala', '🧂', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 100, 100, 300, 8),
  seedItem('nt_hot_cups', 'Hot Cups', '☕', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 50, 200, 9),
  seedItem('nt_cold_cups', 'Cold Cups', '🥤', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 50, 200, 10),
  seedItem('nt_cinnamon', 'Cinnamon', '🪵', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 100, 100, 300, 11),
  seedItem('nt_condensed_milk', 'Condensed Milk', '🥛', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 210, 800, 2100, 12),
  seedItem('nt_dustbin_bags', 'Dustbin Bags', '🗑️', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 15, 50, 13),
  seedItem('nt_bread', 'Bread', '🍞', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 20, 60, 14),
  seedItem('nt_coffee_packets', 'Coffee Packets', '☕', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 1000, 1000, 3000, 15),
  seedItem('nt_tissue_paper', 'Tissue Paper', '🧻', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 100, 500, 16),
  seedItem('nt_sandwich_boxes', 'Sandwich Boxes', '🥪', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 30, 100, 17),
  seedItem('nt_fries_boxes', 'Fries Boxes', '🍟', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 30, 100, 18),
  seedItem('nt_hand_wash', 'Hand Wash', '🧼', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 500, 300, 1000, 19),
  seedItem('nt_hand_sanitizer', 'Hand Sanitizer', '🧴', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 500, 300, 1000, 20),
  seedItem('nt_cranberry_juice', 'Cranberry Juice', '🧃', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 1000, 1000, 3000, 21),
  seedItem('nt_peri_peri_masala', 'Peri Peri Masala', '🌶️', 'NORMAL_TEMPERATURE', 'SEALED_AND_GRAMS', 'g', 'packets', 250, 200, 500, 22),
  seedItem('nt_hazelnut_monin_syrup', 'Hazelnut Monin Syrup', '🌰', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 700, 500, 1400, 23),
  seedItem('nt_vanilla_monin_syrup', 'Vanilla Monin Syrup', '🌼', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 700, 500, 1400, 24),
  seedItem('nt_caramel_monin_syrup', 'Caramel Monin Syrup', '🍮', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'bottles', 700, 500, 1400, 25),
  seedItem('nt_tomato_sauce_sachets', 'Tomato Sauce Sachets', '🍅', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 50, 200, 26),
  seedItem('nt_sugar_sachets', 'Sugar Sachets', '🍬', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 50, 200, 27),
  seedItem('nt_oil_packets', 'Oil Packets', '🫗', 'NORMAL_TEMPERATURE', 'SEALED_AND_ML', 'ml', 'packets', 1000, 1000, 3000, 28),
  seedItem('nt_banana', 'Banana', '🍌', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 6, 18, 29),
  seedItem('nt_gloves', 'Gloves', '🧤', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 20, 100, 30),
  seedItem('nt_shower_caps', 'Shower Caps', '🧢', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 20, 100, 31),
  seedItem('nt_straws', 'Straws', '🥤', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 50, 200, 32),
  seedItem('nt_spoons', 'Spoons', '🥄', 'NORMAL_TEMPERATURE', 'DIRECT_PIECES', 'pcs', '', 1, 50, 200, 33),
];
