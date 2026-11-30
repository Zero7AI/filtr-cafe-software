import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import {
  applyLatestPurchasePrices,
  buildBillLedger,
  buildSkuPriceHistoryMatrix,
  isLikelyNonIngredientHardware,
  matchCatalogItem,
  normalizeCatalogItemUnit,
  normalizeUnit,
  resolvePackUnitPrice,
} from '@/lib/domain/inventory';
import {
  addPurchasedStockForLinesServer,
  matchKitchenNameToMasterCatalog,
  normalizeAndHealRecipeUsagesServer,
  persistLatestItemPricesServer,
  recordManualRateOverrideServer,
} from '@/lib/domain/stock-sync';
import {
  convertQtyToTargetUnit,
  usesSealedOpenedMode,
} from '@/lib/domain/kitchen';
import { getIstCompactDate } from '@/lib/domain/ist';
import {
  InventoryItem,
  InventoryOrderItem,
  InventoryUsage,
  KitchenInventoryItem,
} from '@/lib/domain/types';
import {
  fetchAllInventoryStateServer,
  parseUploadedReceiptAndSave,
  pushSkuPriceHistoryToWebhook,
  reprocessPendingWhatsappMessages,
} from '@/lib/domain/whatsapp-ai';
import {
  getSupabaseAdmin,
  getSyncMetadata,
  getSyncMetadataJson,
  setSyncMetadata,
} from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1UsUM0SLdDf4uHXhJuao96Twkd-Eq5Yxl4_VHM_sFw90/edit?gid=0#gid=0';

async function generateNextPurchaseOrderId(
  supabase: ReturnType<typeof getSupabaseAdmin>
): Promise<string> {
  const datePrefix = getIstCompactDate();
  const likePrefix = `INV-${datePrefix}-`;
  const { data: existingOrders } = await supabase
    .from('inventory_orders')
    .select('order_id')
    .like('order_id', `${likePrefix}%`);

  let maxSeq = 0;
  for (const row of existingOrders || []) {
    const seq = parseInt(String(row.order_id || '').split('-').pop() || '0', 10);
    if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
  }
  return `${likePrefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

function inferItemCategory(name: string): string {
  const n = name.toLowerCase();
  if (/banana|onion|tomato|lemon|lime|mint|potato|corn|fruit|veg|chilli|ginger/.test(n)) {
    return 'Produce & Fresh';
  }
  if (/milk|cream|butter|cheese|paneer|curd|yogurt/.test(n)) {
    return 'Dairy & Liquids';
  }
  if (/syrup|honey|cinnamon|sauce|monin|caramel|hazelnut|vanilla|chocolate/.test(n)) {
    return 'Syrups & Sauces';
  }
  if (/coffee|bean|tea|matcha|espresso/.test(n)) {
    return 'Coffee & Tea';
  }
  if (/cup|lid|straw|tissue|box|pouch|fork|pack/.test(n)) {
    return 'Packaging';
  }
  return 'General';
}

async function ensureMissingCatalogSkus(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  linePayloads: InventoryOrderItem[],
  catalog: InventoryItem[]
): Promise<string[]> {
  const createdNames: string[] = [];
  for (const line of linePayloads) {
    const cleanName = (line.item_name || '').trim();
    if (!cleanName || isLikelyNonIngredientHardware(cleanName)) continue;
    if (matchCatalogItem(cleanName, catalog)) continue;

    const unit = normalizeCatalogItemUnit(normalizeUnit(line.unit || 'kg'), 1, cleanName);
    const { data: inserted } = await supabase
      .from('inventory_items')
      .insert({
        name: cleanName,
        category: inferItemCategory(cleanName),
        unit,
        standard_quantity: 1,
        default_price: Math.max(0, Number(line.unit_price || 0)),
        current_stock: 0,
        is_active: true,
      })
      .select('*')
      .maybeSingle();

    if (inserted) {
      catalog.push(inserted as InventoryItem);
      createdNames.push(cleanName);
    }
  }
  return createdNames;
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const supabase = getSupabaseAdmin();
    const [invState, waRes, sheetUrlRaw, webhookUrlRaw, manualOverrides] = await Promise.all([
      fetchAllInventoryStateServer(),
      supabase
        .from('whatsapp_messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(80),
      getSyncMetadata('google_sheets_url'),
      getSyncMetadata('google_sheets_webhook_url'),
      getSyncMetadataJson<Record<string, { price: number; updatedAt: number }>>(
        'inventory_manual_rate_overrides',
        {}
      ),
    ]);

    const { items: rawItems, orders } = invState;
    const rawMatrix = buildSkuPriceHistoryMatrix(rawItems, orders);
    const { items, updates, matrix: skuMatrix } = applyLatestPurchasePrices(
      rawItems,
      orders,
      rawMatrix,
      manualOverrides
    );
    if (updates.length > 0) {
      persistLatestItemPricesServer(updates).catch(() => {});
    }
    const billLedger = buildBillLedger(items, orders).reverse(); // newest first for UI ledger
    const whatsappMessages = waRes.data || [];
    const pendingWhatsappCount = whatsappMessages.filter(
      (m: { status?: string }) => m.status === 'retry_pending' || m.status === 'config_error'
    ).length;

    const totalBillSpend = Math.round(
      orders.reduce((s, o) => s + Number(o.order.total_amount || 0), 0) * 100
    ) / 100;
    const uniqueSuppliersCount = new Set(
      orders.map((o) => (o.order.supplier_name || '').trim().toLowerCase()).filter(Boolean)
    ).size;

    return NextResponse.json({
      items,
      skuMatrix,
      billLedger,
      totalBillSpend,
      billsCount: orders.length,
      uniqueSuppliersCount,
      googleSheetsUrl: (sheetUrlRaw || '').trim() || DEFAULT_SHEET_URL,
      googleSheetsWebhookConfigured: Boolean((webhookUrlRaw || '').trim()),
      whatsappMessages,
      pendingWhatsappCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load purchase tracking' },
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
    const supabase = getSupabaseAdmin();

    if (action === 'syncGoogleSheet') {
      const includeDates = body?.includeDateInCells !== false;
      const result = await pushSkuPriceHistoryToWebhook(includeDates);
      if (!result.synced) {
        return NextResponse.json({ error: result.reason }, { status: 400 });
      }
      return NextResponse.json({ success: true, count: result.count });
    }

    if (action === 'retryWhatsappPending') {
      const result = await reprocessPendingWhatsappMessages();
      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'scanUploadReceipt') {
      const base64 = String(body?.base64 || '').trim();
      const mimeType = String(body?.mimeType || 'image/jpeg').trim();
      const filename = String(body?.filename || 'receipt').trim();
      if (!base64) {
        return NextResponse.json({ error: 'Uploaded file content is empty' }, { status: 400 });
      }
      const result = await parseUploadedReceiptAndSave({ base64, mimeType, filename });
      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'createPurchaseBill') {
      const supplierName = String(body?.supplier_name || 'Supplier').trim() || 'Supplier';
      const notes = String(body?.notes || '').trim();
      const rawLines = Array.isArray(body?.items) ? body.items : [];
      if (rawLines.length === 0) {
        return NextResponse.json({ error: 'At least one item is required' }, { status: 400 });
      }

      const orderId = await generateNextPurchaseOrderId(supabase);
      const timestamp = Number(body?.timestamp || Date.now());

      const linePayloads: InventoryOrderItem[] = rawLines.map(
        (l: Record<string, unknown>) => {
          const qty = Math.max(0.01, Number(l.quantity || 1));
          const unitPrice = Math.max(0, Number(l.unit_price || 0));
          const subtotal = Number(l.subtotal ?? qty * unitPrice);
          return {
            order_id: orderId,
            item_name: String(l.item_name || '').trim(),
            quantity: qty,
            unit: String(l.unit || 'kg').trim() || 'kg',
            unit_price: unitPrice,
            subtotal,
          };
        }
      );

      const totalAmount = linePayloads.reduce((s, l) => s + l.subtotal, 0);

      const { error: ordErr } = await supabase.from('inventory_orders').insert({
        order_id: orderId,
        timestamp,
        supplier_name: supplierName,
        total_amount: totalAmount,
        notes,
        sync_status: 'SYNCED',
      });
      if (ordErr) return NextResponse.json({ error: ordErr.message }, { status: 500 });

      const { error: linesErr } = await supabase
        .from('inventory_order_items')
        .insert(linePayloads);
      if (linesErr) return NextResponse.json({ error: linesErr.message }, { status: 500 });

      const { data: catalogData } = await supabase.from('inventory_items').select('*');
      const catalog = (catalogData || []) as InventoryItem[];
      const autoCreatedSkus = await ensureMissingCatalogSkus(supabase, linePayloads, catalog);
      await addPurchasedStockForLinesServer(linePayloads, catalog).catch(() => []);

      pushSkuPriceHistoryToWebhook(true).catch(() => {});
      return NextResponse.json({ success: true, orderId, autoCreatedSkus });
    }

    if (action === 'deletePurchaseBill') {
      const orderId = String(body?.orderId || '').trim();
      if (!orderId) return NextResponse.json({ error: 'orderId required' }, { status: 400 });
      await supabase.from('inventory_order_items').delete().eq('order_id', orderId);
      const { error } = await supabase
        .from('inventory_orders')
        .delete()
        .eq('order_id', orderId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });

      pushSkuPriceHistoryToWebhook(true).catch(() => {});
      return NextResponse.json({ success: true });
    }

    if (action === 'upsertInventoryItem') {
      const id = Number(body?.id || 0);
      const name = String(body?.name || '').trim();
      const category = String(body?.category || 'General').trim() || 'General';
      const rawUnit = String(body?.unit || 'kg').trim() || 'kg';
      const standardQuantity = Math.max(0.01, Number(body?.standard_quantity || 1));
      const unit = normalizeCatalogItemUnit(rawUnit, standardQuantity, name);
      const defaultPrice = Math.max(0, Number(body?.default_price || 0));
      const isActive = body?.is_active !== false;

      if (!name) {
        return NextResponse.json({ error: 'Ingredient name is required' }, { status: 400 });
      }

      const alsoLogPurchase = Boolean(body?.alsoLogPurchase);
      const purchaseQty = Math.max(0.01, Number(body?.purchase_qty || 1));
      const supplierName = String(body?.supplier_name || 'Local Market').trim() || 'Local Market';
      const purchaseNotes = String(body?.notes || 'Manual Purchase Tracking entry').trim();

      let targetId = id;
      if (targetId <= 0) {
        const { data: existingItem } = await supabase
          .from('inventory_items')
          .select('id')
          .ilike('name', name)
          .limit(1)
          .maybeSingle();
        if (existingItem?.id) {
          targetId = Number(existingItem.id);
        }
      }

      let prevItem: InventoryItem | null = null;
      if (targetId > 0) {
        const { data: prevData } = await supabase
          .from('inventory_items')
          .select('*')
          .eq('id', targetId)
          .maybeSingle();
        if (prevData) prevItem = prevData as InventoryItem;
      }

      const hasExplicitStock =
        body?.current_stock !== undefined &&
        body?.current_stock !== null &&
        String(body?.current_stock).trim() !== '';
      const currentStock = hasExplicitStock
        ? Math.max(0, Number(body.current_stock || 0))
        : Math.max(0, Number(prevItem?.current_stock ?? 0));

      const payload = {
        name,
        category,
        unit,
        standard_quantity: standardQuantity,
        default_price: defaultPrice,
        current_stock: currentStock,
        is_active: isActive,
      };

      let savedItem: InventoryItem | null = null;
      if (targetId > 0) {
        const { data, error } = await supabase
          .from('inventory_items')
          .update(payload)
          .eq('id', targetId)
          .select('*')
          .single();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        savedItem = data as InventoryItem;
      } else {
        const { data, error } = await supabase
          .from('inventory_items')
          .insert(payload)
          .select('*')
          .single();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        savedItem = data as InventoryItem;
      }

      if (savedItem && prevItem) {
        if (
          defaultPrice > 0 &&
          Math.abs(defaultPrice - Number(prevItem.default_price || 0)) >= 0.01
        ) {
          await recordManualRateOverrideServer(savedItem.id, defaultPrice).catch(() => {});
        }

        if (prevItem.name.trim().toLowerCase() !== savedItem.name.trim().toLowerCase()) {
          await Promise.all([
            supabase
              .from('inventory_usage')
              .update({ inventory_item_name: savedItem.name })
              .eq('inventory_item_id', savedItem.id),
            supabase
              .from('inventory_order_items')
              .update({ item_name: savedItem.name })
              .ilike('item_name', prevItem.name.trim()),
          ]).catch(() => {});
        }

        if (
          (prevItem.unit || '').trim().toLowerCase() !==
          (savedItem.unit || '').trim().toLowerCase()
        ) {
          const { data: linked } = await supabase
            .from('inventory_usage')
            .select('*')
            .eq('inventory_item_id', savedItem.id);
          if (linked && linked.length > 0) {
            await normalizeAndHealRecipeUsagesServer(
              linked as InventoryUsage[],
              [savedItem]
            ).catch(() => {});
          }
        }

        if (
          Number(prevItem.standard_quantity || 1) !== Number(savedItem.standard_quantity || 1) ||
          (prevItem.unit || '').trim().toLowerCase() !==
            (savedItem.unit || '').trim().toLowerCase()
        ) {
          const catalog = await getSyncMetadataJson<KitchenInventoryItem[]>(
            'kitchen_inv_catalog',
            []
          );
          if (Array.isArray(catalog) && catalog.length > 0) {
            let catalogChanged = false;
            const unitGroup = (u: string): string => {
              const lower = (u || '').trim().toLowerCase();
              if (lower === 'g' || lower === 'kg') return 'weight';
              if (lower === 'ml' || lower === 'l') return 'liquid';
              return lower;
            };
            const nextCatalog = catalog.map((k) => {
              if (
                !usesSealedOpenedMode(k.countingMode) ||
                k.countingMode === 'SEALED_AND_PERCENTAGE'
              ) {
                return k;
              }
              const matched = matchKitchenNameToMasterCatalog(k.name, [
                savedItem!,
                prevItem!,
              ]);
              if (matched?.id !== savedItem!.id) return k;
              if (unitGroup(savedItem!.unit) !== unitGroup(k.unitLabel)) return k;
              const nextPack = convertQtyToTargetUnit(
                savedItem!.standard_quantity,
                savedItem!.unit,
                k.unitLabel
              );
              if (nextPack > 0 && Math.abs(nextPack - k.packSize) > 0.01) {
                catalogChanged = true;
                return { ...k, packSize: nextPack, updatedAt: Date.now() };
              }
              return k;
            });
            if (catalogChanged) {
              await setSyncMetadata('kitchen_inv_catalog', nextCatalog).catch(() => {});
            }
          }
        }
      }

      let loggedOrderId: string | null = null;
      if (alsoLogPurchase && defaultPrice > 0 && savedItem) {
        const orderId = await generateNextPurchaseOrderId(supabase);
        const subtotal = purchaseQty * defaultPrice;
        const { error: ordErr } = await supabase.from('inventory_orders').insert({
          order_id: orderId,
          timestamp: Date.now(),
          supplier_name: supplierName,
          total_amount: subtotal,
          notes: purchaseNotes,
          sync_status: 'SYNCED',
        });
        if (!ordErr) {
          const lineItem: InventoryOrderItem = {
            order_id: orderId,
            item_name: savedItem.name,
            quantity: purchaseQty,
            unit: savedItem.unit,
            unit_price: defaultPrice,
            subtotal: resolvePackUnitPrice(
              {
                order_id: orderId,
                item_name: savedItem.name,
                quantity: purchaseQty,
                unit: savedItem.unit,
                unit_price: defaultPrice,
                subtotal,
              },
              savedItem
            ) > 0
              ? subtotal
              : subtotal,
          };
          await supabase.from('inventory_order_items').insert([lineItem]);
          await addPurchasedStockForLinesServer([lineItem], [savedItem]).catch(() => []);
          pushSkuPriceHistoryToWebhook(true).catch(() => {});
          loggedOrderId = orderId;
        }
      }

      return NextResponse.json({
        success: true,
        item: savedItem,
        loggedOrderId,
        syncedCascade: Boolean(prevItem),
      });
    }

    if (action === 'toggleInventoryItem') {
      const id = Number(body?.id || 0);
      const isActive = Boolean(body?.is_active);
      if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
      const { error } = await supabase
        .from('inventory_items')
        .update({ is_active: isActive })
        .eq('id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ success: true });
    }

    if (action === 'deleteInventoryItem') {
      const id = Number(body?.id || 0);
      const forceUnlink = Boolean(body?.forceUnlink);
      if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

      const { count, error: countErr } = await supabase
        .from('inventory_usage')
        .select('id', { count: 'exact', head: true })
        .eq('inventory_item_id', id);
      if (countErr) {
        return NextResponse.json({ error: countErr.message }, { status: 500 });
      }
      const linkedRecipesCount = Number(count || 0);

      if (linkedRecipesCount > 0 && !forceUnlink) {
        return NextResponse.json(
          {
            deleted: false,
            requiresConfirm: true,
            linkedRecipesCount,
            error: `Used in ${linkedRecipesCount} menu recipe(s)`,
          },
          { status: 409 }
        );
      }

      if (linkedRecipesCount > 0 && forceUnlink) {
        const { error: unlinkErr } = await supabase
          .from('inventory_usage')
          .delete()
          .eq('inventory_item_id', id);
        if (unlinkErr) {
          return NextResponse.json({ error: unlinkErr.message }, { status: 500 });
        }
      }

      const { error: delErr } = await supabase
        .from('inventory_items')
        .delete()
        .eq('id', id);
      if (delErr) {
        return NextResponse.json({ error: delErr.message }, { status: 500 });
      }
      return NextResponse.json({
        success: true,
        deleted: true,
        unlinkedRecipes: linkedRecipesCount,
      });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Inventory mutation failed' },
      { status: 500 }
    );
  }
}
