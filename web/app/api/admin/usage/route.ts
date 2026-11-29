import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import {
  calculatePacksAndCost,
  computeIngredientUsage,
} from '@/lib/domain/inventory';
import {
  fetchEffectiveInventoryItemsServer,
  formatLiveStockLabel,
  normalizeAndHealRecipeUsagesServer,
} from '@/lib/domain/stock-sync';
import {
  DateRangePreset,
  getIstMonthKey,
  getIstRangeBoundsMs,
} from '@/lib/domain/ist';
import { InventoryItem, InventoryUsage } from '@/lib/domain/types';
import {
  fetchOrdersInRangeServer,
  getSupabaseAdmin,
} from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const sp = request.nextUrl.searchParams;
    const rangeParam = (sp.get('range') || 'TODAY').toUpperCase() as DateRangePreset;
    const validRanges: DateRangePreset[] = [
      'TODAY',
      'YESTERDAY',
      'LAST_7_DAYS',
      'THIS_MONTH',
      'MONTH',
      'CUSTOM',
    ];
    const range: DateRangePreset = validRanges.includes(rangeParam) ? rangeParam : 'TODAY';

    const { startMs, endMs } = getIstRangeBoundsMs(range, {
      monthKey: sp.get('monthKey') || getIstMonthKey(),
      startDate: sp.get('start') || undefined,
      endDate: sp.get('end') || undefined,
    });

    const supabase = getSupabaseAdmin();
    const [orders, effectiveInv, usageRes] = await Promise.all([
      fetchOrdersInRangeServer(startMs, endMs),
      fetchEffectiveInventoryItemsServer(),
      supabase.from('inventory_usage').select('*').order('id'),
    ]);

    const items = effectiveInv.items;
    const usages = await normalizeAndHealRecipeUsagesServer(
      (usageRes.data || []) as InventoryUsage[],
      items
    );
    const report = computeIngredientUsage(orders, items, usages);

    const invById = new Map(items.map((i) => [i.id, i]));
    let totalEstimatedSpend = 0;

    const enrichedItems = report.items.map((row) => {
      const master = invById.get(row.inventoryItemId);
      const estimatedCost = master
        ? Math.round(calculatePacksAndCost(row.totalQuantity, row.unit, master).cost * 100) / 100
        : 0;
      totalEstimatedSpend += estimatedCost;
      return {
        ...row,
        category: master?.category || 'General',
        estimatedCost,
        currentStock: master ? Number(master.current_stock || 0) : 0,
        stockLabel: master ? formatLiveStockLabel(master) : '—',
        catalogUnit: master?.unit || row.unit,
      };
    });

    return NextResponse.json({
      ordersCount: report.ordersCount,
      items: enrichedItems,
      totalEstimatedSpend: Math.round(totalEstimatedSpend * 100) / 100,
      range,
      startMs,
      endMs,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load inventory usage' },
      { status: 500 }
    );
  }
}
