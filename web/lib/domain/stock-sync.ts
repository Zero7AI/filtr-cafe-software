import {
  applyLatestPurchasePrices,
  calculatePacksAndCost,
  extractExplicitPackUnit,
  isLikelyNonIngredientHardware,
  isSafeAutomaticRateUpdate,
  LatestPriceUpdate,
  ManualRateOverrideMap,
  matchCatalogItem,
  normalizeCatalogItemUnit,
  normalizeSkuLinkKey,
  normalizeSkuMatchText,
  normalizeUnit,
  resolveCompatibleRecipeUnit,
  resolvePackUnitPrice,
  SkuInterRelationMap,
  SkuLinkTarget,
  SkuPriceHistoryMatrix,
} from './inventory';
import {
  calculateTotalUsableQty,
  KITCHEN_SEED_CATALOG,
  usesSealedOpenedMode,
} from './kitchen';
import {
  InventoryItem,
  InventoryOrder,
  InventoryOrderItem,
  InventoryOrderWithItems,
  InventoryUsage,
  KitchenInventoryEntry,
  KitchenInventoryItem,
} from './types';
import {
  getSupabaseAdmin,
  getSyncMetadataJson,
  setSyncMetadata,
} from '../supabase-server';

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export interface StockDeltaResult {
  inventoryItemId: number;
  itemName: string;
  deltaPacks: number;
  newStock: number;
}

/**
 * Applies POS order recipe consumption against live `inventory_items.current_stock`.
 * Looks up recipes by `menu_item_id` first, falling back to case-insensitive `menu_item_name` trim match.
 */
export async function applyOrderStockDeltaServer(
  orderItems: Array<{ menu_item_id?: number; item_name?: string; quantity: number }>,
  direction: 'DEDUCT' | 'RESTORE'
): Promise<StockDeltaResult[]> {
  const validItems = orderItems.filter((oi) => Number(oi.quantity || 0) > 0);
  if (validItems.length === 0) return [];

  const supabase = getSupabaseAdmin();
  const [usagesRes, itemsRes] = await Promise.all([
    supabase.from('inventory_usage').select('*'),
    supabase.from('inventory_items').select('*'),
  ]);

  const items = (itemsRes.data || []) as InventoryItem[];
  const usages = await normalizeAndHealRecipeUsagesServer(
    (usagesRes.data || []) as InventoryUsage[],
    items
  );
  if (usages.length === 0 || items.length === 0) return [];

  const invById = new Map<number, InventoryItem>(items.map((i) => [i.id, i]));
  const usagesByMenuId = new Map<number, InventoryUsage[]>();
  const usagesByMenuName = new Map<string, InventoryUsage[]>();

  for (const u of usages) {
    if (u.menu_item_id > 0) {
      const list = usagesByMenuId.get(u.menu_item_id) || [];
      list.push(u);
      usagesByMenuId.set(u.menu_item_id, list);
    }
    const cleanName = (u.menu_item_name || '').trim().toLowerCase();
    if (cleanName) {
      const list = usagesByMenuName.get(cleanName) || [];
      list.push(u);
      usagesByMenuName.set(cleanName, list);
    }
  }

  const packsDeltaByItem = new Map<number, number>();
  for (const oi of validItems) {
    const qty = Number(oi.quantity || 0);
    const menuId = Number(oi.menu_item_id || 0);
    const cleanName = (oi.item_name || '').trim().toLowerCase();

    const matchedUsages =
      (menuId > 0 ? usagesByMenuId.get(menuId) : undefined) ||
      (cleanName ? usagesByMenuName.get(cleanName) : undefined) ||
      [];

    for (const usage of matchedUsages) {
      const consumedQty = Number(usage.quantity_used || 0) * qty;
      if (consumedQty <= 0) continue;
      const master = invById.get(usage.inventory_item_id);
      if (!master) continue;
      const { packs } = calculatePacksAndCost(consumedQty, usage.unit, master);
      if (packs > 0) {
        packsDeltaByItem.set(
          master.id,
          (packsDeltaByItem.get(master.id) || 0) + packs
        );
      }
    }
  }

  const results: StockDeltaResult[] = [];
  for (const [invId, packs] of packsDeltaByItem.entries()) {
    const master = invById.get(invId);
    if (!master) continue;
    const current = Number(master.current_stock || 0);
    // Do not clamp unseeded (0-stock) items at 0 during POS deductions;
    // Kitchen Closing / Purchase In sets authoritative physical stock.
    if (direction === 'DEDUCT' && current <= 0) continue;
    const nextStock =
      direction === 'DEDUCT'
        ? Math.max(0, round4(current - packs))
        : round4(current + packs);

    const { error } = await supabase
      .from('inventory_items')
      .update({ current_stock: nextStock })
      .eq('id', invId);

    if (!error) {
      results.push({
        inventoryItemId: invId,
        itemName: master.name,
        deltaPacks: round4(direction === 'DEDUCT' ? -packs : packs),
        newStock: nextStock,
      });
    }
  }

  return results;
}

/**
 * Adds purchased bill line quantities (in master packs) to `inventory_items.current_stock`
 * and updates `default_price` using `resolvePackUnitPrice`.
 */
export async function addPurchasedStockForLinesServer(
  lines: Array<{
    item_name: string;
    quantity: number;
    unit: string;
    unit_price?: number;
    subtotal?: number;
  }>,
  providedCatalog?: InventoryItem[],
  providedSkuLinks?: SkuInterRelationMap
): Promise<StockDeltaResult[]> {
  if (!lines || lines.length === 0) return [];

  const supabase = getSupabaseAdmin();
  let catalog = providedCatalog;
  if (!catalog) {
    const { data } = await supabase
      .from('inventory_items')
      .select('*')
      .eq('is_active', true)
      .order('name');
    catalog = (data || []) as InventoryItem[];
  }
  if (catalog.length === 0) return [];

  const skuLinks = providedSkuLinks ?? (await getSkuLinksServer());

  const runningStock = new Map<number, number>(
    catalog.map((c) => [c.id, Number(c.current_stock || 0)])
  );
  const runningRate = new Map<number, number>(
    catalog.map((c) => [c.id, Number(c.default_price || 0)])
  );
  const addedPacks = new Map<number, number>();
  const matchedById = new Map<number, InventoryItem>();

  for (const line of lines) {
    const qty = Number(line.quantity || 0);
    if (qty <= 0 || !String(line.item_name || '').trim()) continue;
    const matched = matchCatalogItem(line.item_name, catalog, skuLinks);
    if (!matched) continue;

    matchedById.set(matched.id, matched);
    const { packs } = calculatePacksAndCost(qty, line.unit, matched);
    if (packs > 0) {
      runningStock.set(matched.id, round4((runningStock.get(matched.id) || 0) + packs));
      addedPacks.set(matched.id, round4((addedPacks.get(matched.id) || 0) + packs));
    }

    const rate = resolvePackUnitPrice(
      {
        order_id: '',
        item_name: line.item_name,
        quantity: qty,
        unit: line.unit,
        unit_price: Number(line.unit_price || 0),
        subtotal: Number(line.subtotal || qty * Number(line.unit_price || 0)),
      } as InventoryOrderItem,
      matched
    );
    if (rate > 0 && isSafeAutomaticRateUpdate(Number(matched.default_price || 0), rate)) {
      runningRate.set(matched.id, rate);
    }
  }

  const results: StockDeltaResult[] = [];
  for (const [invId, master] of matchedById.entries()) {
    const nextStock = round4(runningStock.get(invId) ?? Number(master.current_stock || 0));
    const nextRate = runningRate.get(invId) ?? Number(master.default_price || 0);
    const updatePayload: Record<string, number> = { current_stock: nextStock };
    if (nextRate > 0) updatePayload.default_price = nextRate;

    const { error } = await supabase
      .from('inventory_items')
      .update(updatePayload)
      .eq('id', invId);

    if (!error) {
      master.current_stock = nextStock;
      if (nextRate > 0) master.default_price = nextRate;
      results.push({
        inventoryItemId: invId,
        itemName: master.name,
        deltaPacks: addedPacks.get(invId) || 0,
        newStock: nextStock,
      });
    }
  }

  return results;
}

/**
 * Formats pack-based `current_stock` into a human-readable remaining quantity label.
 */
export function formatLiveStockLabel(item: InventoryItem): string {
  const packs = Number(item.current_stock || 0);
  const std = item.standard_quantity > 0 ? item.standard_quantity : 1;
  const unit = (item.unit || 'pcs').trim();
  const fmt = (v: number) =>
    Math.abs(v - Math.round(v)) < 0.01 ? String(Math.round(v)) : String(Math.round(v * 100) / 100);

  if (Math.abs(std - 1) < 0.01) {
    return `${fmt(packs)} ${unit}`;
  }
  const totalBase = packs * std;
  return `${fmt(packs)} packs (${fmt(totalBase)} ${unit})`;
}

export async function persistLatestItemPricesServer(
  updates: Array<{ id: number; latestPrice: number }>
): Promise<void> {
  if (!updates || updates.length === 0) return;
  const supabase = getSupabaseAdmin();
  for (const u of updates) {
    if (u.id > 0 && u.latestPrice > 0) {
      await supabase
        .from('inventory_items')
        .update({ default_price: u.latestPrice })
        .eq('id', u.id);
    }
  }
}

export async function recordManualRateOverrideServer(
  itemId: number,
  price: number
): Promise<void> {
  if (!itemId || !Number.isFinite(price) || price <= 0) return;
  const existing = await getSyncMetadataJson<ManualRateOverrideMap>(
    'inventory_manual_rate_overrides',
    {}
  );
  const next: ManualRateOverrideMap = {
    ...(existing && typeof existing === 'object' ? existing : {}),
    [String(itemId)]: { price: round4(price), updatedAt: Date.now() },
  };
  await setSyncMetadata('inventory_manual_rate_overrides', next);
}

/**
 * Fetches `inventory_items` overlaid with each SKU's latest valid supplier purchase price
 * and persists safe price updates back to Supabase so Web & Android stay automatically synced.
 */
export async function fetchEffectiveInventoryItemsServer(options?: {
  persistUpdates?: boolean;
}): Promise<{
  items: InventoryItem[];
  orders: InventoryOrderWithItems[];
  matrix: SkuPriceHistoryMatrix;
  priceUpdates: LatestPriceUpdate[];
}> {
  const supabase = getSupabaseAdmin();
  const [itemsRes, ordersRes, manualOverrides, skuLinks] = await Promise.all([
    supabase.from('inventory_items').select('*').order('name'),
    supabase
      .from('inventory_orders')
      .select('*, inventory_order_items(*)')
      .order('timestamp', { ascending: true })
      .limit(1000),
    getSyncMetadataJson<ManualRateOverrideMap>(
      'inventory_manual_rate_overrides',
      {}
    ),
    getSkuLinksServer(),
  ]);

  const rawItems = (itemsRes.data || []) as InventoryItem[];
  const orders: InventoryOrderWithItems[] = (ordersRes.data || []).map(
    (row: Record<string, unknown>) => ({
      order: {
        order_id: String(row.order_id || ''),
        timestamp: Number(row.timestamp || 0),
        supplier_name: String(row.supplier_name || ''),
        total_amount: Number(row.total_amount || 0),
        notes: String(row.notes || ''),
        sync_status: String(row.sync_status || 'SYNCED'),
      } as InventoryOrder,
      items: Array.isArray(row.inventory_order_items)
        ? (row.inventory_order_items as InventoryOrderItem[])
        : [],
    })
  );

  const { items, updates, matrix } = applyLatestPurchasePrices(
    rawItems,
    orders,
    undefined,
    manualOverrides,
    skuLinks
  );
  if (options?.persistUpdates !== false && updates.length > 0) {
    await persistLatestItemPricesServer(updates).catch(() => {});
  }

  return { items, orders, matrix, priceUpdates: updates };
}

/**
 * Ensures every recipe row in `inventory_usage` uses a unit compatible with its master
 * `inventory_items.unit` (e.g. liquid `L` -> `ml`/`L`, count `pcs` -> `pcs`, weight/pack -> `g`/`kg`),
 * automatically patching any drifted rows back to Supabase so legacy clients can never break COGS.
 */
export async function normalizeAndHealRecipeUsagesServer(
  rawUsages: InventoryUsage[],
  items: InventoryItem[]
): Promise<InventoryUsage[]> {
  if (!rawUsages || rawUsages.length === 0) return [];
  const invById = new Map<number, InventoryItem>(items.map((i) => [i.id, i]));
  const supabase = getSupabaseAdmin();
  const healUpdates: Array<{ id: number; unit: string }> = [];

  const normalized = rawUsages.map((u) => {
    const inv = invById.get(u.inventory_item_id);
    if (!inv) return u;
    const safeUnit = resolveCompatibleRecipeUnit(u.unit, inv.unit);
    if ((u.unit || '').trim() !== safeUnit) {
      if (u.id > 0) {
        healUpdates.push({ id: u.id, unit: safeUnit });
      }
      return { ...u, unit: safeUnit };
    }
    return u;
  });

  if (healUpdates.length > 0) {
    await Promise.all(
      healUpdates.map((h) =>
        supabase.from('inventory_usage').update({ unit: h.unit }).eq('id', h.id)
      )
    ).catch(() => {});
  }

  return normalized;
}

export const SKU_LINKS_META_KEY = 'inventory_sku_links';

export async function getSkuLinksServer(): Promise<SkuInterRelationMap> {
  const raw = await getSyncMetadataJson<SkuInterRelationMap>(SKU_LINKS_META_KEY, {});
  return raw && typeof raw === 'object' ? raw : {};
}

export async function saveSkuLinkServer(
  rawSkuName: string,
  target: SkuLinkTarget
): Promise<SkuInterRelationMap> {
  const key = normalizeSkuLinkKey(rawSkuName);
  const existing = await getSkuLinksServer();
  if (!key) return existing;
  const next: SkuInterRelationMap = {
    ...existing,
    [key]: {
      ...target,
      updatedAt: Date.now(),
    },
  };
  await setSyncMetadata(SKU_LINKS_META_KEY, next);
  return next;
}

const KITCHEN_TO_MASTER_ALIASES: Array<[RegExp, string]> = [
  [/\buht\s*milk(\s*tetrapak)?\b/i, 'milk (nandini gold)'],
  [/\bcoffee\s*packets?\b/i, 'roasted coffee beans'],
  [/\bmelted\s*cheese\s*sauce\b/i, 'cheese sauce / dip'],
  [/\bthousand\s*island\s*sauce\b/i, 'veeba thousand island dressing 1kg'],
  [/\bhot\s*cups?\b/i, 'hot paper cup 8oz'],
  [/\bcold\s*cups?\b/i, 'drink packaging (350ml cup+lid+straw+tissue)'],
  [/\bsandwich\s*box(es)?\b/i, 'sandwich paper wrap / box'],
  [/\bfries\s*box(es)?\b/i, 'fries pouch / box'],
  [/\bperi\s*[-]?\s*peri\s*masala\b/i, 'peri peri seasoning'],
  [/\bhazelnut\s*monin(\s*syrup)?\b/i, 'monin hazelnut syrup'],
  [/\bvanilla\s*monin(\s*syrup)?\b/i, 'monin vanilla syrup'],
  [/\bcaramel\s*monin(\s*syrup)?\b/i, 'monin caramel syrup'],
  [/^ice$/i, 'ice cubes'],
  [/^paneer$/i, 'fresh paneer'],
  [/^bread$/i, 'sandwich bread'],
  [/^butter$/i, 'butter (nutralite)'],
  [/\boil\s*packets?\b/i, 'sunflower oil'],
  [/^ice\s*cream$/i, 'vanilla base ice cream'],
  [/\bwhipped\s*cream\b/i, 'whipping cream'],
  [/^cranberry\s*juice$/i, 'cranberry juice / drink'],
  [/^lemon\s*ice(d)?\s*tea$/i, 'lemon iced tea sachet'],
  [/^peach\s*ice(d)?\s*tea$/i, 'peach iced tea'],
  [/^honey$/i, 'honey'],
  [/^cinnamon$/i, 'cinnamon'],
  [/^banana$/i, 'banana'],
  [/^peanut\s*butter$/i, 'peanut butter'],
  [/^nutella(\s*spread)?$/i, 'nutella spread'],
  [/^(lotus\s*)?biscoff(\s*spread)?$/i, 'lotus biscoff spread'],
  [/^(black\s*)?olives$/i, 'olives'],
  [/^jalapenos?$/i, 'jalapeno'],
  [/^onion$/i, 'onion'],
  [/^cucumber$/i, 'cucumber'],
  [/^shimla\s*mirch$/i, 'shimla mirch'],
  [/^chaat\s*masala$/i, 'chaat masala'],
  [/\btomato\s*sauce\s*sachets?\b/i, 'tomato ketchup sachet'],
  [/\bsugar\s*sachets?\b/i, 'sugar sachet'],
];

export function matchKitchenNameToMasterCatalog(
  kitchenItemName: string,
  masterItems: InventoryItem[],
  skuLinks?: SkuInterRelationMap,
  kitchenItemId?: string
): InventoryItem | undefined {
  const clean = (kitchenItemName || '').trim();
  if ((!clean && !kitchenItemId) || masterItems.length === 0) return undefined;

  if (skuLinks) {
    if (kitchenItemId) {
      const byKitchenId = Object.values(skuLinks).find(
        (l) => l.kitchenItemId === kitchenItemId && (l.masterItemId || l.masterItemName)
      );
      if (byKitchenId) {
        const hit =
          (byKitchenId.masterItemId
            ? masterItems.find((i) => i.id === byKitchenId.masterItemId)
            : undefined) ||
          (byKitchenId.masterItemName
            ? masterItems.find(
                (i) => i.name.trim().toLowerCase() === byKitchenId.masterItemName!.trim().toLowerCase()
              )
            : undefined);
        if (hit) return hit;
      }
    }
    const directLink = skuLinks[normalizeSkuLinkKey(clean)];
    if (directLink) {
      const hit =
        (directLink.masterItemId
          ? masterItems.find((i) => i.id === directLink.masterItemId)
          : undefined) ||
        (directLink.masterItemName
          ? masterItems.find(
              (i) => i.name.trim().toLowerCase() === directLink.masterItemName!.trim().toLowerCase()
            )
          : undefined);
      if (hit) return hit;
    }
  }

  const direct = matchCatalogItem(clean, masterItems, skuLinks);
  if (direct) return direct;
  for (const [pattern, targetName] of KITCHEN_TO_MASTER_ALIASES) {
    if (pattern.test(clean)) {
      const aliased = matchCatalogItem(targetName, masterItems, skuLinks);
      if (aliased) return aliased;
    }
  }
  return undefined;
}

export function matchBillLineToKitchenItem(
  rawLineName: string,
  catalog: KitchenInventoryItem[],
  masterItems: InventoryItem[] = [],
  skuLinks?: SkuInterRelationMap
): KitchenInventoryItem | undefined {
  const clean = (rawLineName || '').trim();
  if (!clean || catalog.length === 0) return undefined;

  if (skuLinks) {
    const rawKey = normalizeSkuLinkKey(clean);
    const normKey = normalizeSkuLinkKey(normalizeSkuMatchText(clean));
    const link = skuLinks[rawKey] || (normKey ? skuLinks[normKey] : undefined);
    if (link?.kitchenItemId) {
      const byId = catalog.find((k) => k.id === link.kitchenItemId);
      if (byId) return byId;
    }
  }

  const lower = clean.toLowerCase();
  const exact = catalog.find((k) => k.name.trim().toLowerCase() === lower);
  if (exact) return exact;

  const lineMaster =
    masterItems.length > 0 ? matchCatalogItem(clean, masterItems, skuLinks) : undefined;
  if (lineMaster) {
    const linked = catalog.find(
      (k) => matchKitchenNameToMasterCatalog(k.name, masterItems, skuLinks, k.id)?.id === lineMaster.id
    );
    if (linked) return linked;
  }

  const syntheticCatalog: InventoryItem[] = catalog.map((k, idx) => ({
    id: -(idx + 1),
    name: k.name,
    category: k.sectionId,
    unit: k.unitLabel || 'pcs',
    standard_quantity: k.packSize > 0 ? k.packSize : 1,
    default_price: 0,
    current_stock: 0,
    is_active: k.isActive,
  }));
  const directFuzzy = matchCatalogItem(clean, syntheticCatalog, skuLinks);
  if (directFuzzy) {
    return catalog.find((k) => k.name === directFuzzy.name);
  }

  const cleanNorm = normalizeSkuMatchText(clean);
  if (cleanNorm) {
    for (const k of catalog) {
      for (const [pattern, targetName] of KITCHEN_TO_MASTER_ALIASES) {
        if (pattern.test(k.name)) {
          const tNorm = normalizeSkuMatchText(targetName);
          if (tNorm && (cleanNorm === tNorm || cleanNorm.includes(tNorm) || tNorm.includes(cleanNorm))) {
            return k;
          }
        }
      }
    }
  }
  return undefined;
}

function inferIngredientCategoryFromName(name: string): string {
  const n = name.toLowerCase();
  if (/banana|onion|tomato|lemon|lime|mint|potato|corn|cucumber|shimla|capsicum|fruit|veg|chilli|ginger/.test(n)) {
    return 'Produce & Fresh';
  }
  if (/milk|cream|butter|cheese|paneer|curd|yogurt/.test(n)) {
    return 'Dairy & Liquids';
  }
  if (/syrup|honey|cinnamon|sauce|monin|caramel|hazelnut|vanilla|chocolate|nutella|biscoff|peanut|masala/.test(n)) {
    return 'Syrups & Sauces';
  }
  if (/coffee|bean|tea|matcha|espresso/.test(n)) {
    return 'Coffee & Tea';
  }
  if (/cup|lid|straw|tissue|box|pouch|fork|pack|glove|cap|bag/.test(n)) {
    return 'Packaging';
  }
  return 'General';
}

const NON_RECIPE_KITCHEN_IDS = new Set([
  'nt_dustbin_bags',
  'nt_tissue_paper',
  'nt_hand_wash',
  'nt_hand_sanitizer',
  'nt_gloves',
  'nt_shower_caps',
  'nt_spoons',
]);

export async function insertInventoryItemSafeServer(payload: {
  name: string;
  category: string;
  unit: string;
  standard_quantity: number;
  default_price: number;
  current_stock: number;
  is_active: boolean;
}): Promise<{ data: InventoryItem | null; error: string | null }> {
  const supabase = getSupabaseAdmin();
  const { data: maxRow } = await supabase
    .from('inventory_items')
    .select('id')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextId = Number(maxRow?.id || 0) + 1;
  const { data, error } = await supabase
    .from('inventory_items')
    .insert({ id: nextId, ...payload })
    .select('*')
    .maybeSingle();
  if (!error && data) return { data: data as InventoryItem, error: null };

  const { data: retryMax } = await supabase
    .from('inventory_items')
    .select('id')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  const retryId = Number(retryMax?.id || nextId) + 1;
  const retryRes = await supabase
    .from('inventory_items')
    .insert({ id: retryId, ...payload })
    .select('*')
    .maybeSingle();
  return {
    data: (retryRes.data as InventoryItem | null) ?? null,
    error: retryRes.error?.message ?? error?.message ?? null,
  };
}

export async function ensureBillLinesMasterCatalogServer(
  linePayloads: Array<{
    item_name: string;
    quantity: number;
    unit: string;
    unit_price?: number;
    subtotal?: number;
  }>,
  catalog: InventoryItem[],
  providedKitchenCatalog?: KitchenInventoryItem[],
  providedSkuLinks?: SkuInterRelationMap
): Promise<string[]> {
  const skuLinks = providedSkuLinks ?? (await getSkuLinksServer());
  const kitchenCatalog =
    providedKitchenCatalog && providedKitchenCatalog.length > 0
      ? providedKitchenCatalog
      : await getSyncMetadataJson<KitchenInventoryItem[]>(
          'kitchen_inv_catalog',
          KITCHEN_SEED_CATALOG
        );

  const createdNames: string[] = [];
  for (const line of linePayloads) {
    const rawName = (line.item_name || '').trim();
    if (!rawName || isLikelyNonIngredientHardware(rawName)) continue;

    const existing = matchCatalogItem(rawName, catalog, skuLinks);
    if (existing) continue;

    const customLink =
      skuLinks[normalizeSkuLinkKey(rawName)] ||
      skuLinks[normalizeSkuLinkKey(normalizeSkuMatchText(rawName))];
    const matchedKitchen = matchBillLineToKitchenItem(rawName, kitchenCatalog, catalog, skuLinks);
    const canonicalName =
      customLink?.masterItemName?.trim() || matchedKitchen?.name?.trim() || rawName;

    // Re-check canonical name against catalog in case another line just created it
    const existingByCanonical = matchCatalogItem(canonicalName, catalog, skuLinks);
    if (existingByCanonical) {
      if (rawName.toLowerCase() !== existingByCanonical.name.toLowerCase()) {
        await saveSkuLinkServer(rawName, {
          masterItemId: existingByCanonical.id,
          masterItemName: existingByCanonical.name,
          kitchenItemId: matchedKitchen?.id,
        }).catch(() => {});
      }
      continue;
    }

    const explicitPack = extractExplicitPackUnit(line.unit || '') || extractExplicitPackUnit(rawName);
    let unit = 'kg';
    let standardQuantity = 1;
    if (explicitPack) {
      unit = explicitPack.unit;
      standardQuantity = explicitPack.qty;
    } else if (matchedKitchen) {
      const kUnit = (matchedKitchen.unitLabel || 'pcs').trim();
      unit = normalizeCatalogItemUnit(kUnit, matchedKitchen.packSize || 1, canonicalName);
      standardQuantity = matchedKitchen.packSize > 0 ? matchedKitchen.packSize : 1;
    } else {
      unit = normalizeCatalogItemUnit(normalizeUnit(line.unit || 'kg'), 1, canonicalName);
    }

    const qty = Math.max(0.01, Number(line.quantity || 1));
    const total = Number(line.subtotal || 0);
    const unitPrice = Number(line.unit_price || 0);
    const perLinePrice = unitPrice > 0 ? unitPrice : total > 0 ? Math.round((total / qty) * 100) / 100 : 0;

    const { data: inserted } = await insertInventoryItemSafeServer({
      name: canonicalName,
      category: inferIngredientCategoryFromName(canonicalName),
      unit,
      standard_quantity: standardQuantity,
      default_price: Math.max(0, perLinePrice),
      current_stock: 0,
      is_active: true,
    });

    if (inserted) {
      const createdItem = inserted as InventoryItem;
      catalog.push(createdItem);
      createdNames.push(createdItem.name);
      if (
        rawName.toLowerCase() !== createdItem.name.toLowerCase() ||
        matchedKitchen
      ) {
        await saveSkuLinkServer(rawName, {
          masterItemId: createdItem.id,
          masterItemName: createdItem.name,
          kitchenItemId: matchedKitchen?.id,
        }).catch(() => {});
      }
    }
  }

  return createdNames;
}

export async function syncKitchenCatalogToMasterServer(
  kitchenCatalog: KitchenInventoryItem[],
  existingMasterItems: InventoryItem[],
  skuLinks?: SkuInterRelationMap,
  targetKitchenIds?: string[]
): Promise<{ created: InventoryItem[]; skipped: number }> {
  const created: InventoryItem[] = [];
  let skipped = 0;

  for (const kItem of kitchenCatalog) {
    if (!kItem.isActive) continue;
    if (targetKitchenIds && targetKitchenIds.length > 0) {
      if (!targetKitchenIds.includes(kItem.id)) continue;
    } else if (NON_RECIPE_KITCHEN_IDS.has(kItem.id)) {
      skipped++;
      continue;
    }

    const already = matchKitchenNameToMasterCatalog(
      kItem.name,
      existingMasterItems,
      skuLinks,
      kItem.id
    );
    if (already) {
      skipped++;
      continue;
    }

    const packSize = kItem.packSize > 0 ? kItem.packSize : 1;
    const rawUnit = (kItem.unitLabel || 'pcs').trim().toLowerCase();
    let unit = normalizeCatalogItemUnit(rawUnit, packSize, kItem.name);
    let stdQty = packSize;
    if (rawUnit === 'tubs' || kItem.countingMode === 'SEALED_AND_PERCENTAGE') {
      unit = 'pack';
      stdQty = 1;
    }

    const { data: inserted } = await insertInventoryItemSafeServer({
      name: kItem.name,
      category: inferIngredientCategoryFromName(kItem.name),
      unit,
      standard_quantity: stdQty,
      default_price: 0,
      current_stock: 0,
      is_active: true,
    });

    if (inserted) {
      const item = inserted as InventoryItem;
      existingMasterItems.push(item);
      created.push(item);
    }
  }

  return { created, skipped };
}

export async function syncKitchenCountToInventoryMasterServer(
  entries: KitchenInventoryEntry[],
  catalog: KitchenInventoryItem[]
): Promise<number> {
  if (!entries || entries.length === 0) return 0;
  const supabase = getSupabaseAdmin();
  const [{ data }, skuLinks] = await Promise.all([
    supabase.from('inventory_items').select('*'),
    getSkuLinksServer(),
  ]);
  const masterItems = (data || []) as InventoryItem[];
  if (masterItems.length === 0) return 0;

  const catalogById = new Map(catalog.map((c) => [c.id, c]));
  let updated = 0;

  for (const entry of entries) {
    if (!entry.isChecked) continue;
    const kItem = catalogById.get(entry.itemId);
    const searchName = kItem?.name || entry.itemNameSnapshot || entry.itemId;
    const master = matchKitchenNameToMasterCatalog(
      searchName,
      masterItems,
      skuLinks,
      kItem?.id || entry.itemId
    );
    if (!master) continue;

    const mode = (kItem?.countingMode || entry.countingModeSnapshot || '').trim();
    const rawUnit = (kItem?.unitLabel || entry.unitLabelSnapshot || master.unit || 'pcs').trim();
    const packSize = kItem?.packSize && kItem.packSize > 0 ? kItem.packSize : entry.packSizeSnapshot || 1;

    let nextStock = 0;
    if (mode === 'SEALED_AND_PERCENTAGE') {
      const openFrac = entry.openedQty > 0 ? Math.max(0, Number(entry.openedRemainingQty || 0)) / 100 : 0;
      nextStock = round4(Math.max(0, Number(entry.sealedQty || 0) + openFrac));
    } else if (
      (master.unit || '').trim().toLowerCase() === 'slices' &&
      rawUnit.toLowerCase() === 'pcs'
    ) {
      nextStock = round4(Math.max(0, Number(entry.totalUsableQty || 0)));
    } else {
      const usableQty =
        kItem &&
        usesSealedOpenedMode(mode) &&
        entry.packSizeSnapshot > 0 &&
        Math.abs(entry.packSizeSnapshot - packSize) > 0.01
          ? calculateTotalUsableQty(
              mode,
              packSize,
              entry.sealedQty,
              entry.openedQty,
              entry.openedRemainingQty
            )
          : Math.max(0, Number(entry.totalUsableQty || 0));

      const { packs } = calculatePacksAndCost(usableQty, rawUnit, master);
      nextStock = round4(Math.max(0, packs));
    }

    const { error } = await supabase
      .from('inventory_items')
      .update({ current_stock: nextStock })
      .eq('id', master.id);
    if (!error) updated++;
  }

  return updated;
}
