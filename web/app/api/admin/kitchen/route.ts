import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import {
  loadKitchenV2StateServer,
  recordAdminCorrectionV2Server,
  recordStockInBatchV2Server,
  recordStockInV2Server,
  submitDailyClosingV2Server,
} from '@/lib/domain/kitchen-store';
import {
  calculatePacksAndCost,
  computeIngredientUsage,
  extractExplicitPackUnit,
  matchCatalogItem,
} from '@/lib/domain/inventory';
import { getIstDateKey, getIstRangeBoundsMs } from '@/lib/domain/ist';
import {
  buildShiftId,
  calculateTotalUsableQty,
  computeReorderRecommendation,
  computeVarianceRows,
  convertQtyToTargetUnit,
  evaluateStockStatus,
  formatThreeTierRelation,
  KITCHEN_SEED_CATALOG,
  resolveCartonSpec,
  usesSealedOpenedMode,
} from '@/lib/domain/kitchen';
import {
  addPurchasedStockForLinesServer,
  getSkuLinksServer,
  matchBillLineToKitchenItem,
  matchKitchenNameToMasterCatalog,
  normalizeAndHealRecipeUsagesServer,
  round4,
  saveSkuLinkServer,
  syncKitchenCatalogToMasterServer,
  syncKitchenCountToInventoryMasterServer,
} from '@/lib/domain/stock-sync';
import {
  InventoryItem,
  InventoryOrderItem,
  InventoryUsage,
  KitchenAlertRule,
  KitchenInternalCategory,
  KitchenInternalUsageEntry,
  KitchenInventoryEntry,
  KitchenInventoryItem,
  KitchenInventoryShift,
} from '@/lib/domain/types';
import {
  fetchOrdersInRangeServer,
  getSupabaseAdmin,
  getSyncMetadataJson,
  setSyncMetadata,
} from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function loadCatalog(): Promise<KitchenInventoryItem[]> {
  const cloud = await getSyncMetadataJson<KitchenInventoryItem[]>(
    'kitchen_inv_catalog',
    []
  );
  if (Array.isArray(cloud) && cloud.length > 0) return cloud;
  return KITCHEN_SEED_CATALOG;
}

async function loadCarryoverFromPriorClosing(
  dateKey: string,
  shiftIndex: string[]
): Promise<{ fromDate: string | null; entries: KitchenInventoryEntry[] }> {
  const candidateIds = shiftIndex
    .filter((id) => id.endsWith('_CLOSING') && id.slice(0, 10) < dateKey)
    .sort((a, b) => b.localeCompare(a));

  let fromDate: string | null = null;
  const byItem = new Map<string, KitchenInventoryEntry>();

  for (const prevShiftId of candidateIds) {
    const prevShift = await getSyncMetadataJson<KitchenInventoryShift | null>(
      `kitchen_inv_shift_${prevShiftId}`,
      null
    );
    if (prevShift?.entries && prevShift.entries.length > 0) {
      if (!fromDate) {
        fromDate = prevShift.dateKey || prevShiftId.slice(0, 10);
      }
      for (const e of prevShift.entries) {
        if (!byItem.has(e.itemId)) {
          byItem.set(e.itemId, e);
        }
      }
    }
  }
  return { fromDate, entries: Array.from(byItem.values()) };
}

function mergeEffectiveOpeningEntries(
  carryoverEntries: KitchenInventoryEntry[],
  explicitOpeningEntries: KitchenInventoryEntry[]
): KitchenInventoryEntry[] {
  const merged = new Map<string, KitchenInventoryEntry>();
  for (const e of carryoverEntries) merged.set(e.itemId, e);
  for (const e of explicitOpeningEntries) merged.set(e.itemId, e);
  return Array.from(merged.values());
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const dateKey =
      request.nextUrl.searchParams.get('date') || getIstDateKey();

    const openingId = buildShiftId(dateKey, 'OPENING');
    const closingId = buildShiftId(dateKey, 'CLOSING');
    const { startMs, endMs } = getIstRangeBoundsMs('CUSTOM', {
      startDate: dateKey,
      endDate: dateKey,
    });
    const supabase = getSupabaseAdmin();

    const [
      catalog,
      shiftIndex,
      openingShift,
      closingShift,
      dayOrders,
      invItemsRes,
      invUsagesRes,
      purchaseOrdersRes,
      recentPurchaseOrdersRes,
      internalEntries,
      menuItemsRes,
      archivedMenuNames,
      alertRulesMapRaw,
      skuLinks,
    ] = await Promise.all([
      loadCatalog(),
      getSyncMetadataJson<string[]>('kitchen_inv_shift_index', []),
      getSyncMetadataJson<KitchenInventoryShift | null>(
        `kitchen_inv_shift_${openingId}`,
        null
      ),
      getSyncMetadataJson<KitchenInventoryShift | null>(
        `kitchen_inv_shift_${closingId}`,
        null
      ),
      fetchOrdersInRangeServer(startMs, endMs).catch(() => []),
      supabase.from('inventory_items').select('*'),
      supabase.from('inventory_usage').select('*'),
      supabase
        .from('inventory_orders')
        .select('order_id, timestamp, supplier_name, notes, inventory_order_items(*)')
        .gte('timestamp', startMs)
        .lte('timestamp', endMs),
      supabase
        .from('inventory_orders')
        .select('order_id, timestamp, supplier_name, notes, inventory_order_items(*)')
        .order('timestamp', { ascending: false })
        .limit(80),
      getSyncMetadataJson<KitchenInternalUsageEntry[]>(
        `kitchen_inv_internal_${dateKey}`,
        []
      ),
      supabase
        .from('menu_items')
        .select('id, name, category, is_available')
        .eq('is_available', true)
        .order('name'),
      getSyncMetadataJson<string[]>('menu_archived_items', []),
      getSyncMetadataJson<Record<string, KitchenAlertRule>>('kitchen_alert_rules', {}),
      getSkuLinksServer(),
    ]);

    const masterItems = (invItemsRes.data || []) as InventoryItem[];
    const recipeUsages = await normalizeAndHealRecipeUsagesServer(
      (invUsagesRes.data || []) as InventoryUsage[],
      masterItems
    );
    const usageReport = computeIngredientUsage(dayOrders, masterItems, recipeUsages);

    const posUsageByKitchenId = new Map<string, number>();
    if (usageReport.items.length > 0 && masterItems.length > 0) {
      const usageByInvId = new Map(usageReport.items.map((u) => [u.inventoryItemId, u]));
      for (const kItem of catalog) {
        const matchedMaster =
          matchKitchenNameToMasterCatalog(kItem.name, masterItems, skuLinks, kItem.id) ||
          matchCatalogItem(kItem.name, masterItems, skuLinks);
        if (!matchedMaster) continue;
        const used = usageByInvId.get(matchedMaster.id);
        if (!used) continue;
        posUsageByKitchenId.set(
          kItem.id,
          convertQtyToTargetUnit(used.totalQuantity, used.unit, kItem.unitLabel)
        );
      }
    }

    type MappedStockInEvent = {
      orderId: string;
      timestamp: number;
      dateKey: string;
      supplierName: string;
      itemName: string;
      kitchenItemId: string;
      quantity: number;
      unit: string;
      addedQty: number;
      addedPacks: number;
      packLabel: string;
      cartonSummary: string;
      unitLabel: string;
      notes: string;
    };
    const cartonUnits = new Set(['carton', 'cartons', 'crate', 'crates']);
    const packBillUnits = new Set([
      'pack', 'packs', 'pkt', 'pkts', 'packet', 'packets', 'box', 'boxes',
      'case', 'cases', 'tin', 'tins', 'can', 'cans', 'bottle', 'bottles', 'jar', 'jars',
    ]);
    const mapPurchaseLines = (
      orders: Array<{
        order_id?: string;
        timestamp?: number;
        supplier_name?: string;
        notes?: string;
        inventory_order_items?: InventoryOrderItem[];
      }>,
      accumulateForDay: boolean
    ): MappedStockInEvent[] => {
      const out: MappedStockInEvent[] = [];
      for (const po of orders) {
        const ts = Number(po.timestamp || 0);
        const evDateKey = getIstDateKey(ts || Date.now());
        for (const line of po.inventory_order_items || []) {
          const matchedKitchen = matchBillLineToKitchenItem(
            line.item_name,
            catalog,
            masterItems,
            skuLinks
          );
          if (!matchedKitchen) continue;
          const rawQty = Number(line.quantity || 0);
          if (rawQty <= 0) continue;
          const uLower = (line.unit || '').trim().toLowerCase();
          const kUnitLower = (matchedKitchen.unitLabel || '').trim().toLowerCase();
          const { cartonSize } = resolveCartonSpec(matchedKitchen);
          const safePack = matchedKitchen.packSize > 0 ? matchedKitchen.packSize : 1;
          const explicitPack =
            extractExplicitPackUnit(uLower) || extractExplicitPackUnit(line.item_name || '');
          let addedQty = rawQty;
          let addedPacks = rawQty / safePack;
          if (explicitPack) {
            addedQty =
              kUnitLower === 'kg' || kUnitLower === 'l'
                ? (rawQty * explicitPack.baseQty) / 1000
                : rawQty * explicitPack.baseQty;
            addedPacks = safePack > 1 ? addedQty / safePack : rawQty;
          } else if (cartonUnits.has(uLower) && cartonSize > 1) {
            addedPacks = rawQty * cartonSize;
            addedQty = addedPacks * safePack;
          } else if (packBillUnits.has(uLower) && safePack > 1) {
            addedPacks = rawQty;
            addedQty = rawQty * safePack;
          } else if (uLower !== kUnitLower) {
            addedQty = convertQtyToTargetUnit(rawQty, uLower, kUnitLower);
            addedPacks = addedQty / safePack;
          }
          const roundedPacks = Math.round(addedPacks * 100) / 100;
          const packLabel = matchedKitchen.containerLabel?.trim() || 'packs';
          const cartonSummary = '';
          if (accumulateForDay) {
            purchasedInCount++;
            const prev = purchasedInByKitchenId.get(matchedKitchen.id) || { qty: 0, packs: 0 };
            purchasedInByKitchenId.set(matchedKitchen.id, {
              qty: prev.qty + addedQty,
              packs: prev.packs + addedPacks,
            });
          }
          out.push({
            orderId: String(po.order_id || line.order_id || ''),
            timestamp: ts,
            dateKey: evDateKey,
            supplierName: String(po.supplier_name || 'Supplier'),
            itemName: matchedKitchen.name,
            kitchenItemId: matchedKitchen.id,
            quantity: rawQty,
            unit: line.unit || matchedKitchen.unitLabel,
            addedQty,
            addedPacks: roundedPacks,
            packLabel,
            cartonSummary,
            unitLabel: matchedKitchen.unitLabel,
            notes: String(po.notes || ''),
          });
        }
      }
      return out.sort((a, b) => b.timestamp - a.timestamp);
    };

    const purchasedInByKitchenId = new Map<string, { qty: number; packs: number }>();
    let purchasedInCount = 0;
    const stockInEvents = mapPurchaseLines(
      (purchaseOrdersRes.data || []) as Array<{
        order_id?: string;
        timestamp?: number;
        supplier_name?: string;
        notes?: string;
        inventory_order_items?: InventoryOrderItem[];
      }>,
      true
    );
    const recentStockInEvents = mapPurchaseLines(
      (recentPurchaseOrdersRes.data || []) as Array<{
        order_id?: string;
        timestamp?: number;
        supplier_name?: string;
        notes?: string;
        inventory_order_items?: InventoryOrderItem[];
      }>,
      false
    ).slice(0, 100);

    const carryover = await loadCarryoverFromPriorClosing(dateKey, shiftIndex);
    const effectiveOpeningEntries = mergeEffectiveOpeningEntries(
      carryover.entries,
      openingShift?.entries || []
    );
    const closingEntries = closingShift?.entries || [];

    const alertRulesMap = new Map<string, KitchenAlertRule>(
      Object.entries(alertRulesMapRaw || {})
    );
    const lastSupplierByKitchenId = new Map<string, string>();
    for (const ev of recentStockInEvents) {
      const sup = (ev.supplierName || '').trim();
      if (
        sup &&
        sup.toLowerCase() !== 'kitchen stock in' &&
        sup.toLowerCase() !== 'supplier' &&
        !lastSupplierByKitchenId.has(ev.kitchenItemId)
      ) {
        lastSupplierByKitchenId.set(ev.kitchenItemId, sup);
      }
    }

    const varianceRows = computeVarianceRows(
      catalog,
      effectiveOpeningEntries,
      closingEntries,
      posUsageByKitchenId,
      purchasedInByKitchenId,
      carryover.fromDate,
      internalEntries,
      alertRulesMap,
      lastSupplierByKitchenId
    );

    const reorderRecommendations = varianceRows
      .map((row) => {
        const currentStock = row.presentStockQty ?? row.openingQty;
        if (currentStock === null) return null;
        return computeReorderRecommendation(
          row.item,
          currentStock,
          alertRulesMap.get(row.item.id),
          row.closingSealedQty,
          lastSupplierByKitchenId.get(row.item.id) || ''
        );
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'RED' ? -1 : 1;
        if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
        return a.item.orderIndex - b.item.orderIndex;
      });

    const recipeCountByInvId = new Map<number, number>();
    for (const ru of recipeUsages) {
      recipeCountByInvId.set(
        ru.inventory_item_id,
        (recipeCountByInvId.get(ru.inventory_item_id) || 0) + 1
      );
    }
    const relationsSummary = catalog.map((kItem) => {
      const matchedMaster =
        matchKitchenNameToMasterCatalog(kItem.name, masterItems, skuLinks, kItem.id) ||
        matchCatalogItem(kItem.name, masterItems, skuLinks);
      const linkedRecipesCount = matchedMaster
        ? recipeCountByInvId.get(matchedMaster.id) || 0
        : 0;
      const tierStr = formatThreeTierRelation(kItem);
      const relationLabel = linkedRecipesCount > 0
        ? `${tierStr} • ${linkedRecipesCount} recipe${linkedRecipesCount === 1 ? '' : 's'}`
        : tierStr;
      return {
        kitchenItemId: kItem.id,
        masterItemId: matchedMaster?.id || null,
        masterName: matchedMaster?.name || null,
        masterUnit: matchedMaster?.unit || null,
        masterPackSize: matchedMaster?.standard_quantity ?? null,
        linkedRecipesCount,
        relationLabel,
      };
    });

    const archivedMenuSet = new Set(
      (archivedMenuNames || []).map((n) => String(n).trim().toLowerCase())
    );
    const v2State = await loadKitchenV2StateServer(dateKey);

    return NextResponse.json({
      dateKey,
      carryoverFromDate: carryover.fromDate,
      purchasedInCount,
      catalog,
      masterItems: masterItems.filter((i) => i.is_active !== false),
      skuLinks,
      shiftIndex,
      openingShift,
      closingShift,
      varianceRows,
      reorderRecommendations,
      alertRules: alertRulesMapRaw || {},
      internalEntries: [...internalEntries].sort((a, b) => b.timestamp - a.timestamp),
      stockInEvents,
      recentStockInEvents,
      menuItems: (menuItemsRes.data || []).filter(
        (m) => !archivedMenuSet.has(String(m.name || '').trim().toLowerCase())
      ),
      relationsSummary,
      v2State,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load kitchen inventory' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const action = String(body?.action || '');

    if (action === 'upsertCatalogItem') {
      const catalog = await loadCatalog();
      const incoming = body?.item as Partial<KitchenInventoryItem>;
      if (!incoming?.name?.trim()) {
        return NextResponse.json({ error: 'Item name required' }, { status: 400 });
      }
      const id =
        incoming.id?.trim() ||
        `custom_${incoming.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString().slice(-4)}`;

      const cartonSizeRaw = Math.max(0, Math.round(Number(incoming.cartonSize || 0)));
      const updatedItem: KitchenInventoryItem = {
        id,
        name: incoming.name.trim(),
        iconEmoji: incoming.iconEmoji?.trim() || '📦',
        sectionId: incoming.sectionId || 'NORMAL_TEMPERATURE',
        countingMode: incoming.countingMode || 'DIRECT_PIECES',
        unitLabel: incoming.unitLabel?.trim() || 'pcs',
        containerLabel: incoming.containerLabel?.trim() || '',
        packSize: Math.max(0.01, Number(incoming.packSize || 1)),
        ...(cartonSizeRaw > 1 ? { cartonSize: cartonSizeRaw } : {}),
        ...(incoming.cartonLabel?.trim()
          ? { cartonLabel: incoming.cartonLabel.trim() }
          : {}),
        minStockThreshold: Math.max(0, Number(incoming.minStockThreshold ?? 1)),
        targetStockLevel: Math.max(0, Number(incoming.targetStockLevel ?? 2)),
        orderIndex: Number(incoming.orderIndex ?? catalog.length + 1),
        isDefault: Boolean(incoming.isDefault),
        isActive: incoming.isActive !== false,
        updatedAt: Date.now(),
      };

      const nextCatalog = catalog.some((i) => i.id === id)
        ? catalog.map((i) => (i.id === id ? updatedItem : i))
        : [...catalog, updatedItem];

      await setSyncMetadata('kitchen_inv_catalog', nextCatalog);
      return NextResponse.json({ success: true, item: updatedItem });
    }

    if (action === 'deleteCatalogItem') {
      const id = String(body?.id || '').trim();
      if (!id) {
        return NextResponse.json({ error: 'Item id required' }, { status: 400 });
      }
      const catalog = await loadCatalog();
      const nextCatalog = catalog.filter((i) => i.id !== id);
      if (nextCatalog.length === catalog.length) {
        return NextResponse.json({ error: 'Kitchen item not found' }, { status: 404 });
      }
      await setSyncMetadata('kitchen_inv_catalog', nextCatalog);
      return NextResponse.json({ success: true, deletedId: id });
    }

    if (action === 'saveShift') {
      const dateKey = String(body?.dateKey || getIstDateKey());
      const shiftType = body?.shiftType === 'CLOSING' ? 'CLOSING' : 'OPENING';
      const shiftId = buildShiftId(dateKey, shiftType);
      const status = body?.status === 'SUBMITTED' ? 'SUBMITTED' : 'IN_PROGRESS';
      const staffName =
        String(body?.staffName || auth.session.operatorName || 'Admin').trim();
      const notes = String(body?.notes || '').trim();
      const catalog = await loadCatalog();
      const catalogById = new Map(catalog.map((c) => [c.id, c]));

      const rawEntries = Array.isArray(body?.entries) ? body.entries : [];
      const now = Date.now();
      const entries: KitchenInventoryEntry[] = rawEntries.map(
        (raw: Record<string, unknown>) => {
          const itemId = String(raw.itemId || '');
          const master = catalogById.get(itemId);
          const mode = String(
            raw.countingModeSnapshot || master?.countingMode || 'DIRECT_PIECES'
          );
          const packSize = Number(
            raw.packSizeSnapshot || master?.packSize || 1
          );
          const sealedQty = Math.max(0, Number(raw.sealedQty || 0));
          const openedQty = Math.max(0, Number(raw.openedQty || 0));
          const openedRemainingQty = Math.max(
            0,
            Number(raw.openedRemainingQty || 0)
          );
          const totalUsableQty = calculateTotalUsableQty(
            mode,
            packSize,
            sealedQty,
            openedQty,
            openedRemainingQty
          );
          const minThresh = master?.minStockThreshold ?? 1;
          const stockStatus = evaluateStockStatus(totalUsableQty, minThresh);

          return {
            shiftId,
            dateKey,
            shiftType,
            itemId,
            itemNameSnapshot: String(
              raw.itemNameSnapshot || master?.name || itemId
            ),
            sectionIdSnapshot: String(
              raw.sectionIdSnapshot || master?.sectionId || 'NORMAL_TEMPERATURE'
            ),
            unitLabelSnapshot: String(
              raw.unitLabelSnapshot || master?.unitLabel || 'pcs'
            ),
            countingModeSnapshot: mode,
            packSizeSnapshot: packSize,
            sealedQty,
            openedQty,
            openedRemainingQty,
            totalUsableQty,
            wastageQty: Math.max(0, Number(raw.wastageQty || 0)),
            wastageReason: String(raw.wastageReason || ''),
            stockStatus,
            isChecked: Boolean(raw.isChecked ?? true),
            checkedBy: String(raw.checkedBy || staffName),
            checkedAt: Number(raw.checkedAt || now),
          };
        }
      );

      const existingShift = await getSyncMetadataJson<KitchenInventoryShift | null>(
        `kitchen_inv_shift_${shiftId}`,
        null
      );

      const shiftPayload: KitchenInventoryShift = {
        id: shiftId,
        dateKey,
        shiftType,
        status,
        staffName,
        startedAt: existingShift?.startedAt || now,
        submittedAt: status === 'SUBMITTED' ? now : existingShift?.submittedAt || 0,
        lastUpdatedAt: now,
        notes,
        entries,
      };

      await setSyncMetadata(`kitchen_inv_shift_${shiftId}`, shiftPayload);
      const index = await getSyncMetadataJson<string[]>(
        'kitchen_inv_shift_index',
        []
      );
      const nextIndex = [shiftId, ...index.filter((id) => id !== shiftId)].slice(
        0,
        30
      );
      await setSyncMetadata('kitchen_inv_shift_index', nextIndex);
      await syncKitchenCountToInventoryMasterServer(entries, catalog).catch(() => 0);

      return NextResponse.json({ success: true, shift: shiftPayload });
    }

    if (action === 'quickUpdateStock') {
      const dateKey = String(body?.dateKey || getIstDateKey());
      const itemId = String(body?.itemId || '').trim();
      const staffName = String(body?.staffName || auth.session.operatorName || 'Admin').trim();
      if (!itemId) {
        return NextResponse.json({ error: 'itemId required' }, { status: 400 });
      }

      const [catalog, shiftIndex] = await Promise.all([
        loadCatalog(),
        getSyncMetadataJson<string[]>('kitchen_inv_shift_index', []),
      ]);
      const item = catalog.find((c) => c.id === itemId);
      if (!item) {
        return NextResponse.json({ error: 'Kitchen item not found' }, { status: 404 });
      }

      const shiftId = buildShiftId(dateKey, 'CLOSING');
      const existingShift = await getSyncMetadataJson<KitchenInventoryShift | null>(
        `kitchen_inv_shift_${shiftId}`,
        null
      );

      const baseEntries: KitchenInventoryEntry[] = existingShift?.entries || [];

      const sealedQty = Math.max(0, Number(body?.sealedQty || 0));
      const openedRemainingQty = Math.max(0, Number(body?.openedRemainingQty || 0));
      const openedQty =
        body?.openedQty !== undefined
          ? Math.max(0, Number(body.openedQty))
          : openedRemainingQty > 0
            ? 1
            : 0;
      const wastageQty = Math.max(0, Number(body?.wastageQty || 0));
      const wastageReason = String(body?.wastageReason || '').trim();
      const totalUsableQty = calculateTotalUsableQty(
        item.countingMode,
        item.packSize,
        sealedQty,
        openedQty,
        openedRemainingQty
      );
      const stockStatus = evaluateStockStatus(totalUsableQty, item.minStockThreshold);
      const now = Date.now();

      const updatedEntry: KitchenInventoryEntry = {
        shiftId,
        dateKey,
        shiftType: 'CLOSING',
        itemId: item.id,
        itemNameSnapshot: item.name,
        sectionIdSnapshot: item.sectionId,
        unitLabelSnapshot: item.unitLabel,
        countingModeSnapshot: item.countingMode,
        packSizeSnapshot: item.packSize,
        sealedQty,
        openedQty,
        openedRemainingQty,
        totalUsableQty,
        wastageQty,
        wastageReason,
        stockStatus,
        isChecked: true,
        checkedBy: staffName,
        checkedAt: now,
      };

      const entriesMap = new Map(baseEntries.map((e) => [e.itemId, e]));
      entriesMap.set(item.id, updatedEntry);
      const mergedEntries = Array.from(entriesMap.values());

      const shiftPayload: KitchenInventoryShift = {
        id: shiftId,
        dateKey,
        shiftType: 'CLOSING',
        status: existingShift?.status === 'SUBMITTED' ? 'SUBMITTED' : 'IN_PROGRESS',
        staffName: existingShift?.staffName || staffName,
        startedAt: existingShift?.startedAt || now,
        submittedAt: existingShift?.submittedAt || 0,
        lastUpdatedAt: now,
        notes: existingShift?.notes || '',
        entries: mergedEntries,
      };

      await setSyncMetadata(`kitchen_inv_shift_${shiftId}`, shiftPayload);
      const nextIndex = [shiftId, ...shiftIndex.filter((id) => id !== shiftId)].slice(0, 30);
      await setSyncMetadata('kitchen_inv_shift_index', nextIndex);
      await syncKitchenCountToInventoryMasterServer([updatedEntry], catalog).catch(() => 0);

      return NextResponse.json({ success: true, entry: updatedEntry });
    }

    if (action === 'syncLatestClosingToMaster') {
      const [catalog, shiftIndex] = await Promise.all([
        loadCatalog(),
        getSyncMetadataJson<string[]>('kitchen_inv_shift_index', []),
      ]);
      const closingIds = shiftIndex
        .filter((id) => id.endsWith('_CLOSING'))
        .sort((a, b) => b.localeCompare(a));

      for (const sid of closingIds) {
        const shift = await getSyncMetadataJson<KitchenInventoryShift | null>(
          `kitchen_inv_shift_${sid}`,
          null
        );
        if (shift?.entries && shift.entries.length > 0) {
          const syncedCount = await syncKitchenCountToInventoryMasterServer(
            shift.entries,
            catalog
          );
          return NextResponse.json({
            success: true,
            fromShift: sid,
            syncedCount,
          });
        }
      }
      return NextResponse.json({ success: true, fromShift: null, syncedCount: 0 });
    }

    if (action === 'addStockIn') {
      const dateKey = String(body?.dateKey || getIstDateKey());
      const itemId = String(body?.itemId || '').trim();
      const cartonsInQty = Math.max(0, Number(body?.cartonsInQty || 0));
      const sealedInQty = Math.max(0, Number(body?.sealedInQty || 0));
      const looseInQty = Math.max(0, Number(body?.looseInQty || 0));
      const ratePerPack = Math.max(0, Number(body?.ratePerPack || 0));
      const staffName = String(
        body?.staffName || auth.session.operatorName || 'Admin'
      ).trim();
      const supplierName =
        String(body?.supplierName || 'Kitchen Stock IN').trim() ||
        'Kitchen Stock IN';
      const notes =
        String(body?.notes || '').trim() ||
        `Kitchen IN by ${staffName}`;

      if (!itemId || (cartonsInQty <= 0 && sealedInQty <= 0 && looseInQty <= 0)) {
        return NextResponse.json(
          { error: 'Select an item and enter incoming quantity > 0' },
          { status: 400 }
        );
      }

      const supabase = getSupabaseAdmin();
      const [catalog, invRes] = await Promise.all([
        loadCatalog(),
        supabase.from('inventory_items').select('*'),
      ]);
      const item = catalog.find((c) => c.id === itemId);
      if (!item) {
        return NextResponse.json({ error: 'Kitchen item not found' }, { status: 404 });
      }
      const masterItems = (invRes.data || []) as InventoryItem[];
      const matchedMaster =
        matchKitchenNameToMasterCatalog(item.name, masterItems) ||
        matchCatalogItem(item.name, masterItems);

      const usesPacks = usesSealedOpenedMode(item.countingMode);
      const packSize = item.packSize > 0 ? item.packSize : 1;
      const { cartonSize } = resolveCartonSpec(item);
      const totalSealedIn =
        cartonsInQty > 0 && cartonSize > 1
          ? cartonsInQty * cartonSize + sealedInQty
          : sealedInQty;
      const addedQty = usesPacks
        ? totalSealedIn * packSize + looseInQty
        : looseInQty > 0
          ? looseInQty
          : totalSealedIn * packSize;

      const compactDate = dateKey.replace(/-/g, '');
      const likePrefix = `INV-${compactDate}-`;
      const { data: existingOrders } = await supabase
        .from('inventory_orders')
        .select('order_id')
        .like('order_id', `${likePrefix}%`);
      let maxSeq = 0;
      for (const row of existingOrders || []) {
        const seq = parseInt(String(row.order_id || '').split('-').pop() || '0', 10);
        if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
      }
      const orderId = `${likePrefix}${String(maxSeq + 1).padStart(3, '0')}`;
      const todayKey = getIstDateKey();
      const { endMs } = getIstRangeBoundsMs('CUSTOM', {
        startDate: dateKey,
        endDate: dateKey,
      });
      const ts = dateKey === todayKey ? Date.now() : endMs - 60_000;

      const usePackLine = usesPacks && packSize > 1 && looseInQty === 0 && totalSealedIn > 0;
      const lineQty = usePackLine ? totalSealedIn : addedQty;
      const lineUnit = usePackLine ? item.containerLabel || 'pack' : item.unitLabel;
      const totalAmount =
        ratePerPack > 0
          ? usePackLine
            ? Math.round(totalSealedIn * ratePerPack * 100) / 100
            : Math.round(
                (packSize > 1 ? addedQty / packSize : addedQty) * ratePerPack * 100
              ) / 100
          : 0;
      const unitPrice =
        ratePerPack > 0 && lineQty > 0
          ? Math.round((totalAmount / lineQty) * 100) / 100
          : 0;

      const { error: ordErr } = await supabase.from('inventory_orders').insert({
        order_id: orderId,
        timestamp: ts,
        supplier_name: supplierName,
        total_amount: totalAmount,
        notes,
        sync_status: 'SYNCED',
      });
      if (ordErr) {
        return NextResponse.json({ error: ordErr.message }, { status: 500 });
      }

      const lineItem: InventoryOrderItem = {
        order_id: orderId,
        item_name: matchedMaster?.name || item.name,
        quantity: lineQty,
        unit: lineUnit,
        unit_price: unitPrice,
        subtotal: totalAmount,
      };
      const { error: lineErr } = await supabase
        .from('inventory_order_items')
        .insert([lineItem]);
      if (lineErr) {
        return NextResponse.json({ error: lineErr.message }, { status: 500 });
      }

      await addPurchasedStockForLinesServer([lineItem], masterItems).catch(() => []);
      return NextResponse.json({
        success: true,
        orderId,
        itemName: item.name,
        addedQty,
        unit: item.unitLabel,
      });
    }

    if (action === 'logInternalUsage') {
      const dateKey = String(body?.dateKey || getIstDateKey());
      const rawCat = String(body?.category || 'STAFF').toUpperCase();
      const category: KitchenInternalCategory =
        rawCat === 'TESTING' || rawCat === 'SAMPLE' || rawCat === 'WASTAGE'
          ? (rawCat as KitchenInternalCategory)
          : 'STAFF';
      const sourceType: 'MENU_ITEM' | 'INGREDIENT' =
        body?.sourceType === 'MENU_ITEM' ? 'MENU_ITEM' : 'INGREDIENT';
      const staffName = String(
        body?.staffName || auth.session.operatorName || 'Admin'
      ).trim();
      const note = String(body?.note || '').trim();
      const now = Date.now();

      const supabase = getSupabaseAdmin();
      const [catalog, invRes, existingInternal] = await Promise.all([
        loadCatalog(),
        supabase.from('inventory_items').select('*'),
        getSyncMetadataJson<KitchenInternalUsageEntry[]>(
          `kitchen_inv_internal_${dateKey}`,
          []
        ),
      ]);
      const masterItems = (invRes.data || []) as InventoryItem[];
      const newEntries: KitchenInternalUsageEntry[] = [];
      const deductFromMaster: Array<{ master: InventoryItem; qty: number; unit: string }> = [];

      if (sourceType === 'MENU_ITEM') {
        const menuItemId = Number(body?.menuItemId || 0);
        const menuQty = Math.max(1, Number(body?.menuQty || 1));
        const [{ data: menuRow }, { data: rawUsages }] = await Promise.all([
          supabase.from('menu_items').select('id, name').eq('id', menuItemId).maybeSingle(),
          supabase.from('inventory_usage').select('*').eq('menu_item_id', menuItemId),
        ]);
        const menuName = String(menuRow?.name || body?.menuItemName || '').trim();
        const usages = await normalizeAndHealRecipeUsagesServer(
          (rawUsages || []) as InventoryUsage[],
          masterItems
        );
        if (usages.length === 0) {
          return NextResponse.json(
            { error: `No recipe ingredients configured for ${menuName || 'selected menu item'}` },
            { status: 400 }
          );
        }
        for (const ru of usages) {
          const master = masterItems.find((m) => m.id === ru.inventory_item_id);
          const rawQty = Math.max(0, Number(ru.quantity_used || 0) * menuQty);
          if (rawQty <= 0) continue;
          const kItem = catalog.find((k) => {
            if (master) {
              return (
                matchKitchenNameToMasterCatalog(k.name, masterItems)?.id === master.id ||
                matchCatalogItem(k.name, masterItems)?.id === master.id
              );
            }
            return k.name.trim().toLowerCase() === (ru.inventory_item_name || '').trim().toLowerCase();
          });
          if (kItem) {
            const kQty = convertQtyToTargetUnit(rawQty, ru.unit, kItem.unitLabel);
            newEntries.push({
              id: `int_${now}_${Math.random().toString(36).slice(2, 6)}`,
              dateKey,
              timestamp: now,
              category,
              sourceType: 'MENU_ITEM',
              menuItemName: menuName,
              menuQty,
              kitchenItemId: kItem.id,
              kitchenItemName: kItem.name,
              quantity: Math.round(kQty * 100) / 100,
              unitLabel: kItem.unitLabel,
              staffName,
              note,
            });
          }
          if (master) {
            deductFromMaster.push({ master, qty: rawQty, unit: ru.unit });
          }
        }
      } else {
        const kitchenItemId = String(body?.kitchenItemId || '').trim();
        const qty = Math.max(0, Number(body?.quantity || 0));
        const item = catalog.find((c) => c.id === kitchenItemId);
        if (!item || qty <= 0) {
          return NextResponse.json(
            { error: 'Select ingredient and enter quantity > 0' },
            { status: 400 }
          );
        }
        newEntries.push({
          id: `int_${now}_${Math.random().toString(36).slice(2, 6)}`,
          dateKey,
          timestamp: now,
          category,
          sourceType: 'INGREDIENT',
          kitchenItemId: item.id,
          kitchenItemName: item.name,
          quantity: Math.round(qty * 100) / 100,
          unitLabel: item.unitLabel,
          staffName,
          note,
        });
        const master =
          matchKitchenNameToMasterCatalog(item.name, masterItems) ||
          matchCatalogItem(item.name, masterItems);
        if (master) {
          deductFromMaster.push({ master, qty, unit: item.unitLabel });
        }
      }

      if (newEntries.length === 0) {
        return NextResponse.json(
          { error: 'No matching kitchen catalog ingredients found for this entry' },
          { status: 400 }
        );
      }

      const nextList = [...newEntries, ...(existingInternal || [])];
      await setSyncMetadata(`kitchen_inv_internal_${dateKey}`, nextList);

      for (const d of deductFromMaster) {
        const current = Number(d.master.current_stock || 0);
        if (current <= 0) continue;
        const { packs } = calculatePacksAndCost(d.qty, d.unit, d.master);
        if (packs > 0) {
          const nextStock = round4(Math.max(0, current - packs));
          await supabase
            .from('inventory_items')
            .update({ current_stock: nextStock })
            .eq('id', d.master.id);
        }
      }

      return NextResponse.json({
        success: true,
        entries: newEntries,
      });
    }

    if (action === 'deleteInternalUsage') {
      const dateKey = String(body?.dateKey || getIstDateKey());
      const entryId = String(body?.entryId || '').trim();
      if (!entryId) {
        return NextResponse.json({ error: 'entryId required' }, { status: 400 });
      }
      const existing = await getSyncMetadataJson<KitchenInternalUsageEntry[]>(
        `kitchen_inv_internal_${dateKey}`,
        []
      );
      const nextList = (existing || []).filter((e) => e.id !== entryId);
      await setSyncMetadata(`kitchen_inv_internal_${dateKey}`, nextList);
      return NextResponse.json({ success: true });
    }

    if (action === 'saveAlertRule') {
      const itemId = String(body?.kitchenItemId || body?.itemId || '').trim();
      if (!itemId) {
        return NextResponse.json({ error: 'kitchenItemId required' }, { status: 400 });
      }
      const existing = await getSyncMetadataJson<Record<string, KitchenAlertRule>>(
        'kitchen_alert_rules',
        {}
      );
      const minSealedRaw = body?.alertMinSealedPacks;
      const rule: KitchenAlertRule = {
        itemId,
        alertThresholdQty: Math.max(0, Number(body?.alertThresholdQty || 0)),
        alertMinSealedPacks:
          minSealedRaw === null || minSealedRaw === undefined || minSealedRaw === ''
            ? null
            : Math.max(0, Math.round(Number(minSealedRaw))),
        supplierName: String(body?.supplierName || '').trim(),
        notifyEnabled: body?.notifyEnabled !== false,
        priorityTier: [1, 2, 3].includes(Number(body?.priorityTier))
          ? Number(body?.priorityTier)
          : 2,
        updatedAt: Date.now(),
      };
      const nextRules = { ...(existing || {}), [itemId]: rule };
      await setSyncMetadata('kitchen_alert_rules', nextRules);
      return NextResponse.json({ success: true, rule, alertRules: nextRules });
    }

    if (action === 'linkKitchenToMaster') {
      const supabase = getSupabaseAdmin();
      const kitchenItemId = String(body?.kitchenItemId || '').trim();
      const masterItemId = Number(body?.masterItemId || 0);
      const catalog = await loadCatalog();
      const kItem = catalog.find((c) => c.id === kitchenItemId);
      if (!kItem) {
        return NextResponse.json({ error: 'Kitchen item not found' }, { status: 404 });
      }
      let targetMasterId = masterItemId;
      let targetMasterName = String(body?.masterItemName || '').trim();
      if (targetMasterId <= 0) {
        const [{ data: masterData }, skuLinks] = await Promise.all([
          supabase.from('inventory_items').select('*'),
          getSkuLinksServer(),
        ]);
        const res = await syncKitchenCatalogToMasterServer(
          catalog,
          (masterData || []) as InventoryItem[],
          skuLinks,
          [kitchenItemId]
        );
        const createdOrExisting =
          res.created[0] ||
          matchKitchenNameToMasterCatalog(
            kItem.name,
            (masterData || []) as InventoryItem[],
            skuLinks,
            kItem.id
          );
        if (createdOrExisting) {
          targetMasterId = createdOrExisting.id;
          targetMasterName = createdOrExisting.name;
        }
      } else if (!targetMasterName) {
        const { data: found } = await supabase
          .from('inventory_items')
          .select('name')
          .eq('id', targetMasterId)
          .maybeSingle();
        targetMasterName = String(found?.name || '');
      }

      if (targetMasterId > 0) {
        await saveSkuLinkServer(kItem.name, {
          masterItemId: targetMasterId,
          masterItemName: targetMasterName,
          kitchenItemId,
        });
      }
      return NextResponse.json({
        success: true,
        kitchenItemId,
        masterItemId: targetMasterId,
        masterItemName: targetMasterName,
      });
    }

    if (action === 'syncKitchenToMaster') {
      const supabase = getSupabaseAdmin();
      const [{ data: masterData }, catalog, skuLinks] = await Promise.all([
        supabase.from('inventory_items').select('*'),
        loadCatalog(),
        getSkuLinksServer(),
      ]);
      const result = await syncKitchenCatalogToMasterServer(
        catalog,
        (masterData || []) as InventoryItem[],
        skuLinks
      );
      return NextResponse.json({
        success: true,
        createdCount: result.created.length,
        createdNames: result.created.map((c) => c.name),
        skipped: result.skipped,
      });
    }

    if (action === 'recordStockInBatchV2') {
      const items = Array.isArray(body?.items) ? body.items : [];
      const result = await recordStockInBatchV2Server({
        businessDate: body?.businessDate ? String(body.businessDate).trim() : undefined,
        idempotencyKey: String(body?.idempotencyKey || '').trim(),
        supplierName: body?.supplierName ? String(body.supplierName).trim() : '',
        staffName: String(body?.staffName || auth.session.operatorName || 'Admin').trim(),
        actorRole: 'ADMIN',
        items: items.map((entry: Record<string, unknown>) => ({
          skuId: String(entry?.skuId || '').trim(),
          sealedReceived:
            entry?.sealedReceived !== undefined ? Number(entry.sealedReceived) : undefined,
          unsealedReceived:
            entry?.unsealedReceived !== undefined ? Number(entry.unsealedReceived) : undefined,
          weightReceived:
            entry?.weightReceived !== undefined ? Number(entry.weightReceived) : undefined,
          inputUnit: entry?.inputUnit ? String(entry.inputUnit).trim() : undefined,
        })),
      });
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || 'Batch Stock In failed' },
          { status: result.status || 400 }
        );
      }
      return NextResponse.json({
        success: true,
        duplicate: Boolean(result.duplicate),
        savedCount: result.savedCount || 0,
        txs: result.txs || [],
      });
    }

    if (action === 'recordStockInV2') {
      const result = await recordStockInV2Server({
        skuId: String(body?.skuId || '').trim(),
        businessDate: body?.businessDate ? String(body.businessDate).trim() : undefined,
        idempotencyKey: String(body?.idempotencyKey || '').trim(),
        sealedReceived:
          body?.sealedReceived !== undefined ? Number(body.sealedReceived) : undefined,
        unsealedReceived:
          body?.unsealedReceived !== undefined ? Number(body.unsealedReceived) : undefined,
        weightReceived:
          body?.weightReceived !== undefined ? Number(body.weightReceived) : undefined,
        inputUnit: body?.inputUnit ? String(body.inputUnit).trim() : undefined,
        supplierName: body?.supplierName ? String(body.supplierName).trim() : '',
        staffName: String(body?.staffName || auth.session.operatorName || 'Admin').trim(),
        actorRole: 'ADMIN',
      });
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || 'Stock In failed' },
          { status: result.status || 400 }
        );
      }
      return NextResponse.json({
        success: true,
        duplicate: Boolean(result.duplicate),
        balance: result.balance,
        tx: result.tx,
      });
    }

    if (action === 'submitDailyClosingV2' || action === 'saveClosingDraftV2') {
      const items = Array.isArray(body?.items) ? body.items : [];
      const result = await submitDailyClosingV2Server({
        businessDate: body?.businessDate ? String(body.businessDate).trim() : undefined,
        idempotencyKey: String(body?.idempotencyKey || '').trim(),
        status: action === 'saveClosingDraftV2' ? 'DRAFT' : 'FINAL',
        staffName: String(body?.staffName || auth.session.operatorName || 'Admin').trim(),
        actorRole: 'ADMIN',
        items: items.map((entry: Record<string, unknown>) => ({
          skuId: String(entry?.skuId || '').trim(),
          sealed: entry?.sealed !== undefined ? Number(entry.sealed) : undefined,
          hasUnsealed:
            entry?.hasUnsealed !== undefined ? Boolean(entry.hasUnsealed) : undefined,
          weight: entry?.weight !== undefined ? Number(entry.weight) : undefined,
        })),
      });
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || 'Daily Closing failed' },
          { status: result.status || 400 }
        );
      }
      return NextResponse.json({
        success: true,
        duplicate: Boolean(result.duplicate),
        savedCount: result.savedCount || 0,
        records: result.records || [],
      });
    }

    if (action === 'adminStockCorrectionV2') {
      const result = await recordAdminCorrectionV2Server({
        skuId: String(body?.skuId || '').trim(),
        businessDate: body?.businessDate ? String(body.businessDate).trim() : undefined,
        idempotencyKey: String(body?.idempotencyKey || '').trim(),
        sealedQty: body?.sealedQty !== undefined ? Number(body.sealedQty) : undefined,
        hasUnsealed:
          body?.hasUnsealed !== undefined ? Boolean(body.hasUnsealed) : undefined,
        weightQty: body?.weightQty !== undefined ? Number(body.weightQty) : undefined,
        reason: String(body?.reason || '').trim(),
        adminName: String(body?.adminName || auth.session.operatorName || 'Admin').trim(),
      });
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || 'Admin correction failed' },
          { status: result.status || 400 }
        );
      }
      return NextResponse.json({
        success: true,
        duplicate: Boolean(result.duplicate),
        balance: result.balance,
        audit: result.audit,
      });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Kitchen mutation failed' },
      { status: 500 }
    );
  }
}
