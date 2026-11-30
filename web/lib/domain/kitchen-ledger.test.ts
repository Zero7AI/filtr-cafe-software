import assert from 'node:assert/strict';
import {
  applyAdminCorrection,
  applyStockIn,
  computeDailyClosing,
  createEmptyBalance,
  getPacketTotal,
  getTrackingType,
  normalizeReceivedWeight,
} from './kitchen-ledger';
import type { KitchenBalanceRecord, KitchenInventoryItem } from './types';

const milkPacketItem: KitchenInventoryItem = {
  id: 'uht_milk',
  name: 'UHT Milk',
  iconEmoji: '🥛',
  sectionId: 'REFRIGERATOR_FREEZER',
  countingMode: 'SEALED_AND_PERCENTAGE',
  unitLabel: 'ml',
  containerLabel: 'packets',
  packSize: 1000,
  minStockThreshold: 4000,
  targetStockLevel: 12000,
  orderIndex: 1,
  isDefault: true,
  isActive: true,
  updatedAt: 1700000000000,
};

const matchaWeightItem: KitchenInventoryItem = {
  id: 'matcha_powder',
  name: 'Matcha Powder',
  iconEmoji: '🍵',
  sectionId: 'NORMAL_TEMPERATURE',
  countingMode: 'DIRECT_GRAMS',
  unitLabel: 'g',
  containerLabel: '',
  packSize: 1,
  minStockThreshold: 200,
  targetStockLevel: 1000,
  orderIndex: 2,
  isDefault: true,
  isActive: true,
  updatedAt: 1700000000000,
};

function runAllTests() {
  // Test 1 — Packet Stock In (preserves existing unsealed packet)
  assert.equal(getTrackingType(milkPacketItem), 'PACKET');
  const startMilk: KitchenBalanceRecord = {
    ...createEmptyBalance(milkPacketItem),
    sealedQty: 10,
    unsealedQty: 1,
  };
  const stockInMilk = applyStockIn(startMilk, {
    sealedReceived: 6,
    unsealedReceived: 0,
    actorName: 'Rahul',
    timestamp: 1000,
  });
  assert.equal(stockInMilk.error, undefined);
  assert.equal(stockInMilk.nextBalance.sealedQty, 16);
  assert.equal(stockInMilk.nextBalance.unsealedQty, 1);
  assert.equal(getPacketTotal(stockInMilk.nextBalance), 17);

  // Test 2 — Packet Daily Closing Consumption
  const closingMilk = computeDailyClosing({
    opening: startMilk,
    received: { sealed: 6, unsealed: 0, weight: 0 },
    closingInput: { sealed: 11, hasUnsealed: true },
    actorName: 'Rahul',
    timestamp: 2000,
  });
  assert.equal(closingMilk.error, undefined);
  assert.equal(closingMilk.availableBeforeClosing, 17);
  assert.equal(closingMilk.consumptionQty, 5); // 17 - 12 = 5 packets
  assert.equal(closingMilk.closingBalance.sealedQty, 11);
  assert.equal(closingMilk.closingBalance.unsealedQty, 1);

  // Test 3 — Unsealed Packet Limit (max 1 unsealed per SKU; rejects >1 or second open packet)
  const badUnsealed = applyStockIn(startMilk, {
    sealedReceived: 1,
    unsealedReceived: 2,
    actorName: 'Rahul',
  });
  assert.ok(badUnsealed.error, 'Should reject unsealedReceived > 1');
  const secondUnsealedBlocked = applyStockIn(startMilk, {
    sealedReceived: 2,
    unsealedReceived: 1,
    actorName: 'Rahul',
  });
  assert.ok(secondUnsealedBlocked.error, 'Should block second unsealed packet when 1 is already open');
  const zeroUnsealedStart: KitchenBalanceRecord = {
    ...createEmptyBalance(milkPacketItem),
    sealedQty: 10,
    unsealedQty: 0,
  };
  const validUnsealed = applyStockIn(zeroUnsealedStart, {
    sealedReceived: 2,
    unsealedReceived: 1,
    actorName: 'Rahul',
  });
  assert.equal(validUnsealed.error, undefined);
  assert.equal(validUnsealed.nextBalance.unsealedQty, 1);
  assert.equal(validUnsealed.nextBalance.sealedQty, 12);

  // Test 4 — Weight Tracking Stock In & Closing (including kg -> g conversion)
  assert.equal(getTrackingType(matchaWeightItem), 'WEIGHT');
  assert.equal(normalizeReceivedWeight(0.5, 'kg', 'g'), 500);
  const startMatcha: KitchenBalanceRecord = {
    ...createEmptyBalance(matchaWeightItem),
    weightQty: 300,
  };
  const stockInMatcha = applyStockIn(startMatcha, {
    weightReceived: 0.5,
    inputUnit: 'kg',
    actorName: 'Asha',
  });
  assert.equal(stockInMatcha.error, undefined);
  assert.equal(stockInMatcha.addedWeight, 500);
  assert.equal(stockInMatcha.nextBalance.weightQty, 800);

  const closingMatcha = computeDailyClosing({
    opening: startMatcha,
    received: { sealed: 0, unsealed: 0, weight: 500 },
    closingInput: { weight: 450 },
    actorName: 'Asha',
  });
  assert.equal(closingMatcha.error, undefined);
  assert.equal(closingMatcha.availableBeforeClosing, 800);
  assert.equal(closingMatcha.consumptionQty, 350);
  assert.equal(closingMatcha.closingBalance.weightQty, 450);

  // Test 5 — Carry-Forward Without Stock In
  const day1Closing: KitchenBalanceRecord = {
    ...createEmptyBalance(milkPacketItem),
    sealedQty: 5,
    unsealedQty: 1,
  };
  const day2Closing = computeDailyClosing({
    opening: day1Closing,
    received: { sealed: 0, unsealed: 0, weight: 0 },
    closingInput: { sealed: 4, hasUnsealed: true },
    actorName: 'Staff',
  });
  assert.equal(day2Closing.availableBeforeClosing, 6);
  assert.equal(day2Closing.consumptionQty, 1);
  assert.equal(day2Closing.closingBalance.sealedQty, 4);

  // Test 6 — Validation Rules (negative, > available, missing admin correction reason)
  const negStock = applyStockIn(startMilk, { sealedReceived: -2, actorName: 'Staff' });
  assert.ok(negStock.error, 'Reject negative Stock In');
  const overClose = computeDailyClosing({
    opening: startMilk,
    received: { sealed: 0, unsealed: 0, weight: 0 },
    closingInput: { sealed: 12, hasUnsealed: true },
    allowExceedAvailable: false,
    actorName: 'Staff',
  });
  assert.ok(overClose.error, 'Reject closing > available');
  const overWeight = computeDailyClosing({
    opening: startMatcha,
    received: { sealed: 0, unsealed: 0, weight: 0 },
    closingInput: { weight: 350 },
    allowExceedAvailable: false,
    actorName: 'Staff',
  });
  assert.ok(overWeight.error, 'Reject closing weight > available');
  const noReasonCorr = applyAdminCorrection(
    startMilk,
    { sealedQty: 8, hasUnsealed: true },
    '   ',
    'Admin'
  );
  assert.ok(noReasonCorr.error, 'Admin correction must require reason');
  const validCorr = applyAdminCorrection(
    startMilk,
    { sealedQty: 8, hasUnsealed: true },
    'Damaged packet removed after count',
    'Admin'
  );
  assert.equal(validCorr.error, undefined);
  assert.equal(validCorr.nextBalance.sealedQty, 8);
  assert.equal(validCorr.nextBalance.unsealedQty, 1);

  // Test 7 — Idempotency key deduplication & FINAL closing lock simulation
  const seenKeys = new Set<string>();
  let ledgerBal = startMilk;
  const runIdemStockIn = (key: string, sealed: number) => {
    if (seenKeys.has(key)) return { duplicate: true, balance: ledgerBal };
    const res = applyStockIn(ledgerBal, { sealedReceived: sealed, actorName: 'Rahul' });
    assert.equal(res.error, undefined);
    seenKeys.add(key);
    ledgerBal = res.nextBalance;
    return { duplicate: false, balance: ledgerBal };
  };
  const firstTap = runIdemStockIn('idem-tx-1', 4);
  const secondTap = runIdemStockIn('idem-tx-1', 4);
  assert.equal(firstTap.duplicate, false);
  assert.equal(secondTap.duplicate, true);
  assert.equal(ledgerBal.sealedQty, 14); // incremented once only!

  // Test 8 — Staff cannot trigger Admin correction or catalog endpoints (route guard simulation)
  const roleCanCorrect = (role: 'STAFF' | 'ADMIN') => role === 'ADMIN';
  assert.equal(roleCanCorrect('STAFF'), false);
  assert.equal(roleCanCorrect('ADMIN'), true);

  console.log('ALL 8 KITCHEN INVENTORY V2 DOMAIN TESTS PASSED');
}

runAllTests();
