import {
  formatCompactQty,
  usesSealedOpenedMode,
} from './kitchen';
import {
  KitchenAlertRule,
  KitchenBalanceRecord,
  KitchenInventoryEntry,
  KitchenInventoryItem,
  KitchenTrackingType,
} from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getTrackingType(item: Pick<KitchenInventoryItem, 'countingMode'>): KitchenTrackingType {
  return usesSealedOpenedMode(item.countingMode) ? 'PACKET' : 'WEIGHT';
}

export function getPacketTotal(b: Pick<KitchenBalanceRecord, 'sealedQty' | 'unsealedQty'>): number {
  return Math.max(0, Math.floor(Number(b.sealedQty || 0))) + (Number(b.unsealedQty || 0) > 0 ? 1 : 0);
}

export function createEmptyBalance(
  item: KitchenInventoryItem,
  actor = 'System',
  now = 0
): KitchenBalanceRecord {
  const trackingType = getTrackingType(item);
  return {
    skuId: item.id,
    trackingType,
    sealedQty: 0,
    unsealedQty: 0,
    weightQty: 0,
    unitLabel: trackingType === 'PACKET' ? (item.containerLabel || 'packets') : (item.unitLabel || 'g'),
    lastUpdatedAt: now,
    lastUpdatedBy: actor,
  };
}

export function balanceFromLegacyEntry(
  item: KitchenInventoryItem,
  entry: KitchenInventoryEntry
): KitchenBalanceRecord {
  const trackingType = getTrackingType(item);
  if (trackingType === 'PACKET') {
    const safePack = item.packSize > 0 ? item.packSize : 1;
    let sealed = Math.max(0, Math.floor(Number(entry.sealedQty || 0)));
    const hasOpen =
      Number(entry.openedQty || 0) > 0 || Number(entry.openedRemainingQty || 0) > 0.01;
    if (sealed === 0 && !hasOpen && entry.totalUsableQty > 0) {
      sealed = Math.max(0, Math.floor((entry.totalUsableQty + 1e-6) / safePack));
    }
    const remUnsealed: 0 | 1 =
      hasOpen || (entry.totalUsableQty - sealed * safePack > 0.01) ? 1 : 0;
    return {
      skuId: item.id,
      trackingType: 'PACKET',
      sealedQty: sealed,
      unsealedQty: remUnsealed,
      weightQty: 0,
      unitLabel: item.containerLabel || 'packets',
      lastUpdatedAt: Number(entry.checkedAt || 0),
      lastUpdatedBy: entry.checkedBy || 'Migrated',
    };
  }

  return {
    skuId: item.id,
    trackingType: 'WEIGHT',
    sealedQty: 0,
    unsealedQty: 0,
    weightQty: round2(Math.max(0, Number(entry.totalUsableQty || 0))),
    unitLabel: item.unitLabel || 'g',
    lastUpdatedAt: Number(entry.checkedAt || 0),
    lastUpdatedBy: entry.checkedBy || 'Migrated',
  };
}

export function normalizeReceivedWeight(
  rawQty: number,
  inputUnit: string | undefined,
  skuUnitLabel: string
): number {
  const fromU = (inputUnit || skuUnitLabel || '').trim().toLowerCase();
  const toU = (skuUnitLabel || '').trim().toLowerCase();
  if (fromU === toU || !fromU || !toU) return round2(rawQty);
  if (fromU === 'kg' && toU === 'g') return round2(rawQty * 1000);
  if (fromU === 'g' && toU === 'kg') return round2(rawQty / 1000);
  if (fromU === 'l' && toU === 'ml') return round2(rawQty * 1000);
  if (fromU === 'ml' && toU === 'l') return round2(rawQty / 1000);
  return round2(rawQty);
}

export function applyStockIn(
  current: KitchenBalanceRecord,
  input: {
    sealedReceived?: number;
    unsealedReceived?: number;
    weightReceived?: number;
    inputUnit?: string;
    actorName?: string;
    timestamp?: number;
  }
): { nextBalance: KitchenBalanceRecord; addedWeight: number; error?: string } {
  const now = input.timestamp ?? Date.now();
  const actor = (input.actorName || 'Staff').trim() || 'Staff';

  if (current.trackingType === 'PACKET') {
    const sealedIn = Number(input.sealedReceived ?? 0);
    const unsealedIn = Number(input.unsealedReceived ?? 0);
    if (!Number.isFinite(sealedIn) || sealedIn < 0 || Math.floor(sealedIn) !== sealedIn) {
      return {
        nextBalance: current,
        addedWeight: 0,
        error: 'Sealed packets received must be a whole number (0 or more).',
      };
    }
    if (!Number.isFinite(unsealedIn) || (unsealedIn !== 0 && unsealedIn !== 1)) {
      return {
        nextBalance: current,
        addedWeight: 0,
        error: 'Unsealed packets received can only be 0 or 1.',
      };
    }
    if (sealedIn === 0 && unsealedIn === 0) {
      return {
        nextBalance: current,
        addedWeight: 0,
        error: 'Enter at least 1 packet received.',
      };
    }
    if (current.unsealedQty === 1 && unsealedIn === 1) {
      return {
        nextBalance: current,
        addedWeight: 0,
        error: '1 unsealed packet is already open (maximum 1 unsealed per SKU). Add sealed packets instead.',
      };
    }
    return {
      nextBalance: {
        ...current,
        sealedQty: current.sealedQty + sealedIn,
        unsealedQty: Math.min(1, current.unsealedQty + unsealedIn) as 0 | 1,
        lastUpdatedAt: now,
        lastUpdatedBy: actor,
      },
      addedWeight: 0,
    };
  }

  const rawWeight = Number(input.weightReceived ?? 0);
  if (!Number.isFinite(rawWeight) || rawWeight <= 0) {
    return {
      nextBalance: current,
      addedWeight: 0,
      error: 'Received quantity must be greater than 0.',
    };
  }
  const baseWeight = normalizeReceivedWeight(rawWeight, input.inputUnit, current.unitLabel);
  return {
    nextBalance: {
      ...current,
      weightQty: round2(current.weightQty + baseWeight),
      lastUpdatedAt: now,
      lastUpdatedBy: actor,
    },
    addedWeight: baseWeight,
  };
}

export function computeDailyClosing(params: {
  opening: KitchenBalanceRecord;
  received: { sealed: number; unsealed: number; weight: number };
  closingInput: {
    sealed?: number;
    hasUnsealed?: boolean;
    weight?: number;
  };
  allowExceedAvailable?: boolean;
  actorName?: string;
  timestamp?: number;
}): {
  closingBalance: KitchenBalanceRecord;
  availableBeforeClosing: number;
  consumptionQty: number;
  error?: string;
} {
  const { opening, received, closingInput, allowExceedAvailable = false } = params;
  const now = params.timestamp ?? Date.now();
  const actor = (params.actorName || 'Staff').trim() || 'Staff';

  if (opening.trackingType === 'PACKET') {
    const openingTotal = getPacketTotal(opening);
    const available = openingTotal + Math.max(0, received.sealed) + Math.max(0, received.unsealed);
    const sealedClosing = Number(closingInput.sealed ?? 0);
    const unsealedClosing: 0 | 1 = closingInput.hasUnsealed ? 1 : 0;

    if (!Number.isFinite(sealedClosing) || sealedClosing < 0 || Math.floor(sealedClosing) !== sealedClosing) {
      return {
        closingBalance: opening,
        availableBeforeClosing: available,
        consumptionQty: 0,
        error: 'Remaining sealed packets must be a whole number (0 or more).',
      };
    }

    const closingTotal = sealedClosing + unsealedClosing;
    if (!allowExceedAvailable && closingTotal > available) {
      return {
        closingBalance: opening,
        availableBeforeClosing: available,
        consumptionQty: 0,
        error: `Closing balance (${closingTotal}) exceeds available stock (${available}). Ask Admin to record an authorized adjustment if stock was miscounted.`,
      };
    }

    return {
      closingBalance: {
        ...opening,
        sealedQty: sealedClosing,
        unsealedQty: unsealedClosing,
        lastUpdatedAt: now,
        lastUpdatedBy: actor,
      },
      availableBeforeClosing: available,
      consumptionQty: Math.max(0, available - closingTotal),
    };
  }

  const available = round2(Math.max(0, opening.weightQty) + Math.max(0, received.weight));
  const closingWeight = round2(Number(closingInput.weight ?? 0));
  if (!Number.isFinite(closingWeight) || closingWeight < 0) {
    return {
      closingBalance: opening,
      availableBeforeClosing: available,
      consumptionQty: 0,
      error: 'Remaining weight cannot be negative.',
    };
  }
  if (!allowExceedAvailable && closingWeight > available + 0.001) {
    return {
      closingBalance: opening,
      availableBeforeClosing: available,
      consumptionQty: 0,
      error: `Closing weight (${formatCompactQty(closingWeight)} ${opening.unitLabel}) exceeds available (${formatCompactQty(available)} ${opening.unitLabel}). Record an Admin adjustment first.`,
    };
  }

  return {
    closingBalance: {
      ...opening,
      weightQty: closingWeight,
      lastUpdatedAt: now,
      lastUpdatedBy: actor,
    },
    availableBeforeClosing: available,
    consumptionQty: round2(Math.max(0, available - closingWeight)),
  };
}

export function applyAdminCorrection(
  current: KitchenBalanceRecord,
  target: {
    sealedQty?: number;
    hasUnsealed?: boolean;
    weightQty?: number;
  },
  reason: string,
  adminName: string,
  timestamp = Date.now()
): { nextBalance: KitchenBalanceRecord; error?: string } {
  const cleanReason = (reason || '').trim();
  if (cleanReason.length < 3) {
    return {
      nextBalance: current,
      error: 'A clear reason (e.g. Damaged, Expired, Miscounted) is required for stock corrections.',
    };
  }
  const actor = (adminName || 'Admin').trim() || 'Admin';

  if (current.trackingType === 'PACKET') {
    const sealed = Number(target.sealedQty ?? current.sealedQty);
    if (!Number.isFinite(sealed) || sealed < 0 || Math.floor(sealed) !== sealed) {
      return {
        nextBalance: current,
        error: 'Sealed packets must be a whole number (0 or more).',
      };
    }
    return {
      nextBalance: {
        ...current,
        sealedQty: sealed,
        unsealedQty: target.hasUnsealed ? 1 : 0,
        lastUpdatedAt: timestamp,
        lastUpdatedBy: actor,
      },
    };
  }

  const weight = round2(Number(target.weightQty ?? current.weightQty));
  if (!Number.isFinite(weight) || weight < 0) {
    return {
      nextBalance: current,
      error: 'Weight cannot be negative.',
    };
  }
  return {
    nextBalance: {
      ...current,
      weightQty: weight,
      lastUpdatedAt: timestamp,
      lastUpdatedBy: actor,
    },
  };
}

export function formatBalanceDisplay(
  item: KitchenInventoryItem,
  b: KitchenBalanceRecord
): {
  typeLabel: 'Packet' | 'Weight';
  sealedLabel: string;
  unsealedLabel: string;
  availableLabel: string;
} {
  if (b.trackingType === 'PACKET') {
    const total = getPacketTotal(b);
    const word = (item.containerLabel || 'packets').trim() || 'packets';
    const singular = word.replace(/s$/, '') || 'packet';
    return {
      typeLabel: 'Packet',
      sealedLabel: String(b.sealedQty),
      unsealedLabel: b.unsealedQty > 0 ? `1 ${singular}` : '0',
      availableLabel: `${total} ${total === 1 ? singular : word}`,
    };
  }

  const unit = (b.unitLabel || item.unitLabel || 'g').trim();
  return {
    typeLabel: 'Weight',
    sealedLabel: '—',
    unsealedLabel: '—',
    availableLabel: `${formatCompactQty(b.weightQty)} ${unit}`,
  };
}

export function formatBalanceSummary(b: KitchenBalanceRecord): string {
  if (b.trackingType === 'PACKET') {
    const total = getPacketTotal(b);
    return `${b.sealedQty} sealed + ${b.unsealedQty} unsealed (${total} total)`;
  }
  return `${formatCompactQty(b.weightQty)} ${b.unitLabel}`;
}

export function isBalanceLowStock(
  item: KitchenInventoryItem,
  b: KitchenBalanceRecord,
  rule?: KitchenAlertRule
): boolean {
  if (b.trackingType === 'PACKET') {
    if (rule?.alertMinSealedPacks !== null && rule?.alertMinSealedPacks !== undefined) {
      return b.sealedQty <= rule.alertMinSealedPacks;
    }
    const safePack = item.packSize > 0 ? item.packSize : 1;
    const approxQty = getPacketTotal(b) * safePack;
    const thresh = rule?.alertThresholdQty ?? item.minStockThreshold;
    return thresh > 0 ? approxQty <= thresh : b.sealedQty <= 0;
  }
  const thresh = rule?.alertThresholdQty ?? item.minStockThreshold;
  return thresh > 0 ? b.weightQty <= thresh : b.weightQty <= 0;
}
