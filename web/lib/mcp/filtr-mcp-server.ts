import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  buildMonthlySummary,
  computeMonthlyPayroll,
  DEFAULT_CHECKLIST_TASKS,
  formatWorkedDuration,
  isWithinOvernightWindowIst,
  normalizeStaffKey,
} from '@/lib/domain/attendance';
import {
  applyLatestPurchasePrices,
  buildBillLedger,
  buildSkuPriceHistoryMatrix,
  calculatePacksAndCost,
  computeIngredientUsage,
} from '@/lib/domain/inventory';
import {
  addDaysToDateKey,
  DateRangePreset,
  formatIstDateTime,
  formatIstTime,
  getIstDateKey,
  getIstDayBoundsMs,
  getIstMonthKey,
  getIstRangeBoundsMs,
  getPreviousMonthKey,
} from '@/lib/domain/ist';
import { buildFifoPendingQueue } from '@/lib/domain/kds';
import { loadKitchenV2StateServer } from '@/lib/domain/kitchen-store';
import { computePnlReport } from '@/lib/domain/pnl';
import {
  fetchEffectiveInventoryItemsServer,
  getSkuLinksServer,
  normalizeAndHealRecipeUsagesServer,
} from '@/lib/domain/stock-sync';
import {
  AttendanceLog,
  ChecklistCompletion,
  ChecklistTask,
  FixedCostRecord,
  InventoryItem,
  InventoryUsage,
  KdsItemClaim,
  MenuItem,
  StaffMemberProfile,
  StaffRosterMember,
  StoreGeofenceConfig,
} from '@/lib/domain/types';
import { fetchAllInventoryStateServer } from '@/lib/domain/whatsapp-ai';
import {
  fetchAllRegisteredDevices,
  fetchOrdersInRangeServer,
  getSupabaseAdmin,
  getSyncMetadataJson,
  mapOrderRowToOrderWithItems,
} from '@/lib/supabase-server';
import { MCP_TOOLS_CATALOG } from './tools-meta';

const RANGE_ENUM = z.enum([
  'TODAY',
  'YESTERDAY',
  'LAST_7_DAYS',
  'THIS_MONTH',
  'MONTH',
  'CUSTOM',
]);

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorResult(err: unknown) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: err instanceof Error ? err.message : String(err),
      },
    ],
  };
}

async function computeOverviewSnapshot(params: {
  range?: DateRangePreset;
  monthKey?: string;
  startDate?: string;
  endDate?: string;
}) {
  const range: DateRangePreset = params.range || 'TODAY';
  const monthKey = params.monthKey || getIstMonthKey();
  const { startMs, endMs, dateKeys } = getIstRangeBoundsMs(range, {
    monthKey,
    startDate: params.startDate,
    endDate: params.endDate,
  });

  const spanMs = Math.max(1, endMs - startMs + 1);
  const prevEndMs = startMs - 1;
  const prevStartMs = prevEndMs - spanMs + 1;
  const todayKey = getIstDateKey();
  const todayMonthKey = todayKey.slice(0, 7);
  const prevMonthKey = getPreviousMonthKey(todayMonthKey);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const supabase = getSupabaseAdmin();

  const [
    orders,
    prevOrders,
    effectiveInv,
    invState,
    invUsageRes,
    fixedCostsMap,
    waPendingRes,
    roster,
    monthLogs,
    prevMonthLogs,
    kitchenState,
  ] = await Promise.all([
    fetchOrdersInRangeServer(startMs, endMs),
    fetchOrdersInRangeServer(prevStartMs, prevEndMs),
    fetchEffectiveInventoryItemsServer(),
    fetchAllInventoryStateServer(),
    supabase.from('inventory_usage').select('*'),
    getSyncMetadataJson<Record<string, FixedCostRecord>>('fixed_costs_config', {}),
    supabase
      .from('whatsapp_messages')
      .select('id', { count: 'exact', head: true })
      .in('status', ['retry_pending', 'config_error']),
    getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []),
    getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${todayMonthKey}`, []),
    prevMonthKey !== todayMonthKey
      ? getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${prevMonthKey}`, [])
      : Promise.resolve([] as AttendanceLog[]),
    loadKitchenV2StateServer(todayKey),
  ]);

  let grossRevenue = 0;
  let paidRevenue = 0;
  let cashRevenue = 0;
  let upiRevenue = 0;
  let unpaidCount = 0;
  let activeKdsCount = 0;
  const itemStats = new Map<string, { qty: number; revenue: number }>();

  for (const owi of orders) {
    const o = owi.order;
    const amt = Number(o.total_amount || 0);
    grossRevenue += amt;
    if (o.is_paid) {
      paidRevenue += amt;
      if (o.payment_mode === 'UPI') upiRevenue += amt;
      else cashRevenue += amt;
    } else {
      unpaidCount++;
    }
    if (!o.is_made && !o.is_delivered) {
      activeKdsCount++;
    }
    for (const it of owi.items) {
      const prev = itemStats.get(it.item_name) || { qty: 0, revenue: 0 };
      prev.qty += Number(it.quantity || 0);
      prev.revenue += Number(it.subtotal || it.item_price * it.quantity || 0);
      itemStats.set(it.item_name, prev);
    }
  }

  const prevGrossRevenue = prevOrders.reduce(
    (sum, o) => sum + Number(o.order.total_amount || 0),
    0
  );
  const revenueDeltaPct =
    prevGrossRevenue > 0
      ? Math.round(((grossRevenue - prevGrossRevenue) / prevGrossRevenue) * 1000) / 10
      : null;

  const healedUsages = await normalizeAndHealRecipeUsagesServer(
    (invUsageRes.data || []) as InventoryUsage[],
    effectiveInv.items
  );
  const pnlReport = computePnlReport({
    range,
    monthKey,
    startDate: params.startDate,
    endDate: params.endDate,
    orders,
    inventoryItems: effectiveInv.items,
    usages: healedUsages,
    fixedCostsMap,
  });

  const rawMatrix = buildSkuPriceHistoryMatrix(invState.items, invState.orders);
  const combinedLogs = [...monthLogs, ...prevMonthLogs];
  const nowMs = Date.now();
  const onDutyStaff = combinedLogs
    .filter(
      (l) =>
        l.checkInTimestamp > 0 &&
        !l.checkOutTimestamp &&
        (l.dateKey === todayKey ||
          (l.dateKey === yesterdayKey &&
            isWithinOvernightWindowIst(l.checkInTimestamp, nowMs)))
    )
    .map((l) => ({
      staffName: l.staffName,
      dateKey: l.dateKey,
      checkInTimeIst: formatIstDateTime(l.checkInTimestamp),
    }));

  const lowKitchenRows = kitchenState.rows
    .filter((r) => r.isLowStock)
    .map((r) => ({
      skuId: r.item.id,
      name: r.item.name,
      currentDisplay: r.display.availableLabel,
      sealedQty: r.currentBalance.sealedQty,
      unsealedQty: r.currentBalance.unsealedQty,
      weightQty: r.currentBalance.weightQty,
      unitLabel: r.item.unitLabel,
    }));

  return {
    generatedAtIst: formatIstDateTime(Date.now()),
    range,
    dateKeys,
    todayKey,
    salesKpis: {
      grossRevenue: Math.round(grossRevenue * 100) / 100,
      paidRevenue: Math.round(paidRevenue * 100) / 100,
      unpaidRevenue: Math.round(Math.max(0, grossRevenue - paidRevenue) * 100) / 100,
      cashRevenue: Math.round(cashRevenue * 100) / 100,
      upiRevenue: Math.round(upiRevenue * 100) / 100,
      totalOrders: orders.length,
      unpaidCount,
      avgOrderValue: orders.length > 0 ? Math.round((grossRevenue / orders.length) * 100) / 100 : 0,
      activeKdsCount,
      revenueDeltaVsPrevPct: revenueDeltaPct,
    },
    pnlSnapshot: {
      netSales: pnlReport.netSales,
      gstAmount: pnlReport.gstAmount,
      recipeCogs: pnlReport.recipeCogs,
      grossProfit: pnlReport.grossProfit,
      grossMarginPct: pnlReport.grossMarginPct,
      proratedOverheadTotal: pnlReport.proratedOverhead.total,
      netOperatingProfit: pnlReport.netOperatingProfit,
      netMarginPct: pnlReport.netMarginPct,
      breakEvenDailySales: pnlReport.breakEvenDailySales,
      currentDailySalesRunRate: pnlReport.currentDailySalesRunRate,
    },
    topSellers: Array.from(itemStats.entries())
      .map(([name, st]) => ({ name, qty: st.qty, revenue: Math.round(st.revenue * 100) / 100 }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10),
    kitchenV2: {
      totalActiveSkus: kitchenState.rows.length,
      stockInsTodayCount: kitchenState.stockInTxs.length,
      closingsSavedTodayCount: kitchenState.closingRecords.filter((c) => c.status === 'FINAL').length,
      lowStockCount: lowKitchenRows.length,
      lowStockSkus: lowKitchenRows.slice(0, 20),
    },
    purchasePulse: {
      trackedPurchaseSkus: rawMatrix.rows.length,
      priceHikesCount: rawMatrix.rows.filter((r) => r.isPriceHike).length,
      pendingWhatsappBillsCount: waPendingRes.count || 0,
    },
    teamToday: {
      activeRosterCount: roster.filter((r) => r.isActive).length,
      onDutyNowCount: onDutyStaff.length,
      onDutyStaff,
    },
  };
}

export function createFiltrAdminMcpServer(): McpServer {
  const server = new McpServer(
    {
      name: 'filtr-coffee-admin-mcp',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
      instructions:
        'Read-only Admin intelligence server for FILTR Coffee POS, KDS, P&L, Kitchen V2 Inventory, Purchases, Team Attendance/Payroll, and Customers. All dates default to IST (Asia/Kolkata). Passcodes and API keys are never exposed.',
    }
  );

  // 1. Store Overview
  server.registerTool(
    'get_store_overview',
    {
      title: 'Store Pulse & Overview',
      description:
        'Executive snapshot of FILTR Coffee across any IST date range: sales, cash/UPI split, unpaid bills, P&L snapshot, top items, low kitchen stock, purchase alerts, and on-duty staff.',
      inputSchema: {
        range: RANGE_ENUM.optional().describe('IST preset (default TODAY)'),
        monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM when range=MONTH'),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD when range=CUSTOM'),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD when range=CUSTOM'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const snapshot = await computeOverviewSnapshot(args);
        return jsonResult(snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 2. Query Orders
  server.registerTool(
    'query_orders',
    {
      title: 'Orders & Bills Search',
      description:
        'List and filter store orders/bills by IST date range, payment mode (CASH/UPI/UNPAID), kitchen status, or customer name/phone.',
      inputSchema: {
        range: RANGE_ENUM.optional().describe('IST range preset (default TODAY)'),
        monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        paymentMode: z.enum(['ALL', 'CASH', 'UPI', 'UNPAID']).optional().default('ALL'),
        onlyUnmade: z.boolean().optional().default(false),
        customerQuery: z.string().optional().describe('Filter by customer name, phone, or order_id'),
        limit: z.number().int().min(1).max(200).optional().default(50),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const range = args.range || 'TODAY';
        const { startMs, endMs, dateKeys } = getIstRangeBoundsMs(range, {
          monthKey: args.monthKey || getIstMonthKey(),
          startDate: args.startDate,
          endDate: args.endDate,
        });
        const allOrders = await fetchOrdersInRangeServer(startMs, endMs);
        const q = (args.customerQuery || '').trim().toLowerCase();

        const filtered = allOrders.filter(({ order }) => {
          if (args.paymentMode === 'UNPAID' && order.is_paid) return false;
          if (
            (args.paymentMode === 'CASH' || args.paymentMode === 'UPI') &&
            (!order.is_paid || order.payment_mode !== args.paymentMode)
          ) {
            return false;
          }
          if (args.onlyUnmade && order.is_made) return false;
          if (q) {
            const matches =
              order.customer_name.toLowerCase().includes(q) ||
              order.contact_number.toLowerCase().includes(q) ||
              order.order_id.toLowerCase().includes(q);
            if (!matches) return false;
          }
          return true;
        });

        const totalFilteredRevenue = filtered.reduce(
          (sum, x) => sum + Number(x.order.total_amount || 0),
          0
        );

        return jsonResult({
          range,
          dateKeys,
          matchedCount: filtered.length,
          totalMatchedRevenue: Math.round(totalFilteredRevenue * 100) / 100,
          returnedCount: Math.min(filtered.length, args.limit),
          orders: filtered.slice(0, args.limit).map(({ order, items }) => ({
            orderId: order.order_id,
            timeIst: formatIstDateTime(order.timestamp),
            customerName: order.customer_name,
            contactNumber: order.contact_number,
            totalAmount: order.total_amount,
            paymentMode: order.is_paid ? order.payment_mode : 'UNPAID',
            isMade: order.is_made,
            isDelivered: order.is_delivered,
            notes: order.notes,
            items: items.map((it) => ({
              name: it.item_name,
              qty: it.quantity,
              price: it.item_price,
              subtotal: it.subtotal,
            })),
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 3. Live KDS Queue
  server.registerTool(
    'get_live_kds_queue',
    {
      title: 'Live KDS Drink Queue',
      description:
        'Fetch live barista FIFO drink preparation queue, barista claim status (MAKING), and pending item counts.',
      inputSchema: {
        paidOnly: z.boolean().optional().default(false).describe('Only include paid orders'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const todayKey = getIstDateKey();
        const { startMs } = getIstDayBoundsMs(todayKey);
        const lookbackStart = startMs - 24 * 60 * 60 * 1000;
        const endMs = Date.now() + 60_000;
        const [orders, claims, roster] = await Promise.all([
          fetchOrdersInRangeServer(lookbackStart, endMs),
          getSyncMetadataJson<KdsItemClaim[]>('kds_claims_active', []),
          getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []),
        ]);
        const activeRoster = roster.filter((m) => m.isActive);
        const queue = buildFifoPendingQueue({
          orders,
          claims,
          roster: activeRoster,
          paidOnlyFilter: args.paidOnly,
          minTimestampMs: startMs,
        });
        return jsonResult({
          todayKey,
          pendingUnitsCount: queue.length,
          queue: queue.map((q) => ({
            ...q,
            orderedAtIst: formatIstTime(q.orderTimestamp),
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 4. P&L Report
  server.registerTool(
    'get_pnl_report',
    {
      title: 'Profit & Loss Report',
      description:
        'Compute Profit & Loss (gross sales, 5% GST, recipe COGS, prorated rent/electricity/salaries, gross & net profit, break-even daily sales).',
      inputSchema: {
        range: RANGE_ENUM.optional().default('THIS_MONTH'),
        monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const range = args.range || 'THIS_MONTH';
        const monthKey = args.monthKey || getIstMonthKey();
        const { startMs, endMs } = getIstRangeBoundsMs(range, {
          monthKey,
          startDate: args.startDate,
          endDate: args.endDate,
        });
        const supabase = getSupabaseAdmin();
        const [orders, effectiveInv, invUsageRes, fixedCostsMap] = await Promise.all([
          fetchOrdersInRangeServer(startMs, endMs),
          fetchEffectiveInventoryItemsServer(),
          supabase.from('inventory_usage').select('*'),
          getSyncMetadataJson<Record<string, FixedCostRecord>>('fixed_costs_config', {}),
        ]);
        const healedUsages = await normalizeAndHealRecipeUsagesServer(
          (invUsageRes.data || []) as InventoryUsage[],
          effectiveInv.items
        );
        const report = computePnlReport({
          range,
          monthKey,
          startDate: args.startDate,
          endDate: args.endDate,
          orders,
          inventoryItems: effectiveInv.items,
          usages: healedUsages,
          fixedCostsMap,
        });
        return jsonResult({ report });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 5. Menu & Recipes
  server.registerTool(
    'get_menu_and_recipes',
    {
      title: 'Menu & Recipe Costing',
      description:
        'Get active & archived menu items, prices, availability, linked ingredient recipes, and estimated unit recipe COGS/margin per item.',
      inputSchema: {
        category: z.string().optional().describe('Optional menu category filter'),
        includeArchived: z.boolean().optional().default(false),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const supabase = getSupabaseAdmin();
        const [menuRes, usageRes, effectiveInv, archivedNames] = await Promise.all([
          supabase.from('menu_items').select('*').order('category').order('name'),
          supabase.from('inventory_usage').select('*').order('id'),
          fetchEffectiveInventoryItemsServer(),
          getSyncMetadataJson<string[]>('menu_archived_items', []),
        ]);
        const archivedSet = new Set(archivedNames.map((n) => String(n).trim().toLowerCase()));
        const allMenu = (menuRes.data || []) as MenuItem[];
        const healedUsages = await normalizeAndHealRecipeUsagesServer(
          (usageRes.data || []) as InventoryUsage[],
          effectiveInv.items
        );
        const invById = new Map<number, InventoryItem>(effectiveInv.items.map((i) => [i.id, i]));
        const usagesByMenuId = new Map<number, InventoryUsage[]>();
        for (const u of healedUsages) {
          const arr = usagesByMenuId.get(u.menu_item_id) || [];
          arr.push(u);
          usagesByMenuId.set(u.menu_item_id, arr);
        }

        const catFilter = args.category?.trim().toLowerCase();
        const items = allMenu
          .filter((m) => {
            const isArch = archivedSet.has(String(m.name || '').trim().toLowerCase());
            if (!args.includeArchived && isArch) return false;
            if (catFilter && !String(m.category || '').toLowerCase().includes(catFilter)) {
              return false;
            }
            return true;
          })
          .map((m) => {
            const recipe = usagesByMenuId.get(m.id) || [];
            let unitCogs = 0;
            const ingredients = recipe.map((r) => {
              const master = invById.get(r.inventory_item_id);
              const cost = master
                ? Math.round(calculatePacksAndCost(r.quantity_used, r.unit, master).cost * 100) / 100
                : 0;
              unitCogs += cost;
              return {
                ingredientName: master?.name || r.inventory_item_name,
                qty: r.quantity_used,
                unit: r.unit,
                estimatedCost: cost,
              };
            });
            const exGstPrice = m.price / 1.05;
            const marginPct =
              exGstPrice > 0
                ? Math.round(((exGstPrice - unitCogs) / exGstPrice) * 1000) / 10
                : 0;
            return {
              id: m.id,
              name: m.name,
              category: m.category,
              price: m.price,
              isAvailable: m.is_available,
              archived: archivedSet.has(String(m.name || '').trim().toLowerCase()),
              estimatedUnitCogs: Math.round(unitCogs * 100) / 100,
              estimatedGrossMarginPct: marginPct,
              ingredients,
            };
          });

        return jsonResult({ count: items.length, items });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 6. Kitchen Inventory V2
  server.registerTool(
    'get_kitchen_inventory',
    {
      title: 'Kitchen V2 Stock & Consumption',
      description:
        'Live Kitchen Inventory V2 balances across all 48+ SKUs for any IST date: current sealed/unsealed packets & weight, opening carryover, Stock-In deliveries, Daily Closing consumption, low-stock alerts, and audit log.',
      inputSchema: {
        dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('IST date YYYY-MM-DD (default today)'),
        filterLowStockOnly: z.boolean().optional().default(false),
        search: z.string().optional().describe('Filter by SKU name or section'),
        includeLogs: z.boolean().optional().default(true),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const state = await loadKitchenV2StateServer(args.dateKey);
        const q = (args.search || '').trim().toLowerCase();
        const filteredRows = state.rows
          .filter((r) => {
            if (args.filterLowStockOnly && !r.isLowStock) return false;
            if (q) {
              const hit =
                r.item.name.toLowerCase().includes(q) ||
                r.item.id.toLowerCase().includes(q) ||
                r.item.sectionId.toLowerCase().includes(q);
              if (!hit) return false;
            }
            return true;
          })
          .map((r) => ({
            skuId: r.item.id,
            name: r.item.name,
            section: r.item.sectionId,
            trackingType: r.trackingType,
            unitLabel: r.item.unitLabel,
            currentDisplay: r.display.availableLabel,
            currentBalance: r.currentBalance,
            openingBalance: r.openingBalance,
            receivedToday: r.received,
            availableToday: r.availableBeforeClosing,
            closingStatus: r.closingRecord?.status || null,
            consumedToday: r.consumptionQty,
            isLowStock: r.isLowStock,
            lastUpdatedAtIst: r.lastUpdatedAt ? formatIstDateTime(r.lastUpdatedAt) : null,
            lastUpdatedBy: r.lastUpdatedBy || null,
          }));

        return jsonResult({
          dateKey: state.dateKey,
          availableDates: state.availableDates.slice(0, 30),
          totalSkus: state.rows.length,
          lowStockCount: state.rows.filter((r) => r.isLowStock).length,
          skus: filteredRows,
          stockInTxsToday: args.includeLogs ? state.stockInTxs : undefined,
          closingRecordsToday: args.includeLogs ? state.closingRecords : undefined,
          auditLogToday: args.includeLogs ? state.auditLog.slice(0, 100) : undefined,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 7. Purchase Bills, SKU Prices & WhatsApp
  server.registerTool(
    'get_purchase_bills_and_prices',
    {
      title: 'Purchase Ledger & Price Alerts',
      description:
        'Supplier purchase ledger, SKU purchase price history & price-hike alerts, master inventory catalog stock, and recent WhatsApp bill parsing messages.',
      inputSchema: {
        skuFilter: z.string().optional().describe('Optional filter on SKU name'),
        onlyPriceAlerts: z.boolean().optional().default(false),
        billsLimit: z.number().int().min(1).max(100).optional().default(25),
        whatsappLimit: z.number().int().min(0).max(50).optional().default(15),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const supabase = getSupabaseAdmin();
        const [invState, skuLinks, manualOverrides, waRes] = await Promise.all([
          fetchAllInventoryStateServer(),
          getSkuLinksServer(),
          getSyncMetadataJson<Record<string, { price: number; updatedAt: number }>>(
            'inventory_manual_rate_overrides',
            {}
          ),
          args.whatsappLimit > 0
            ? supabase
                .from('whatsapp_messages')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(args.whatsappLimit)
            : Promise.resolve({ data: [] }),
        ]);

        const rawMatrix = buildSkuPriceHistoryMatrix(invState.items, invState.orders, skuLinks);
        const { items, matrix } = applyLatestPurchasePrices(
          invState.items,
          invState.orders,
          rawMatrix,
          manualOverrides
        );
        const ledger = buildBillLedger(items, invState.orders, skuLinks);
        const q = (args.skuFilter || '').trim().toLowerCase();

        const priceRows = matrix.rows
          .filter((r) => {
            if (args.onlyPriceAlerts && !r.isPriceHike && !r.hasUnitAnomaly) return false;
            if (q && !r.skuName.toLowerCase().includes(q)) return false;
            return true;
          })
          .map((r) => ({
            skuName: r.skuName,
            unitWeightLabel: r.unitWeightLabel,
            latestPrice: r.latestPrice,
            firstPrice: r.firstPrice,
            priceChangeVsFirstPct: r.priceChangeVsFirstPct,
            isPriceHike: r.isPriceHike,
            hasUnitAnomaly: r.hasUnitAnomaly,
            billsCount: r.bills.length,
          }));

        return jsonResult({
          masterItemsCount: items.length,
          totalPurchaseBills: ledger.length,
          priceHistoryRows: priceRows,
          recentBills: ledger.slice(0, args.billsLimit),
          recentWhatsappMessages: (waRes.data || []).map((w: Record<string, unknown>) => ({
            id: w.id,
            from: w.from_number,
            type: w.message_type,
            status: w.status,
            body: w.message_body,
            inventoryOrderId: w.inventory_order_id,
            error: w.error_message,
            createdAt: w.created_at,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 8. Recipe Ingredient Usage
  server.registerTool(
    'get_ingredient_usage',
    {
      title: 'Recipe Ingredient Consumption',
      description:
        'Theoretical ingredient consumption derived from sold POS orders × recipes over any IST date range, with estimated COGS spend and master stock balance.',
      inputSchema: {
        range: RANGE_ENUM.optional().default('TODAY'),
        monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const range = args.range || 'TODAY';
        const monthKey = args.monthKey || getIstMonthKey();
        const { startMs, endMs, dateKeys } = getIstRangeBoundsMs(range, {
          monthKey,
          startDate: args.startDate,
          endDate: args.endDate,
        });
        const supabase = getSupabaseAdmin();
        const [orders, effectiveInv, usageRes] = await Promise.all([
          fetchOrdersInRangeServer(startMs, endMs),
          fetchEffectiveInventoryItemsServer(),
          supabase.from('inventory_usage').select('*').order('id'),
        ]);
        const healedUsages = await normalizeAndHealRecipeUsagesServer(
          (usageRes.data || []) as InventoryUsage[],
          effectiveInv.items
        );
        const report = computeIngredientUsage(orders, effectiveInv.items, healedUsages);
        const invById = new Map(effectiveInv.items.map((i) => [i.id, i]));
        let totalEstimatedSpend = 0;

        const items = report.items.map((row) => {
          const master = invById.get(row.inventoryItemId);
          const estimatedCost = master
            ? Math.round(calculatePacksAndCost(row.totalQuantity, row.unit, master).cost * 100) / 100
            : 0;
          totalEstimatedSpend += estimatedCost;
          return {
            ...row,
            category: master?.category || 'General',
            estimatedCost,
            currentStockPacks: master ? Number(master.current_stock || 0) : 0,
            catalogUnit: master?.unit || row.unit,
          };
        });

        return jsonResult({
          range,
          dateKeys,
          ordersCount: report.ordersCount,
          totalEstimatedSpend: Math.round(totalEstimatedSpend * 100) / 100,
          ingredients: items,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 9. Team, Attendance, Payroll, Checklists & Devices
  server.registerTool(
    'get_team_attendance_and_payroll',
    {
      title: 'Team Attendance, Payroll & Devices',
      description:
        'Full team overview: active staff roster, daily/monthly attendance & worked duration (including unclosed overnight shifts), prorated earned salary, leave deductions, bonuses, store checklist status, geofence config, and registered Android devices.',
      inputSchema: {
        monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM (default current IST month)'),
        dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD (default today IST)'),
        includeDevices: z.boolean().optional().default(true),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const todayKey = getIstDateKey();
        const dateKey = args.dateKey || todayKey;
        const monthKey = args.monthKey || dateKey.slice(0, 7) || getIstMonthKey();
        const prevMonth = getPreviousMonthKey(monthKey);
        const yesterdayKey = addDaysToDateKey(dateKey, -1);

        const [
          roster,
          monthLogs,
          prevMonthLogs,
          storeConfig,
          customTasks,
          completions,
          devices,
          profiles,
        ] = await Promise.all([
          getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []),
          getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${monthKey}`, []),
          prevMonth !== monthKey
            ? getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${prevMonth}`, [])
            : Promise.resolve([] as AttendanceLog[]),
          getSyncMetadataJson<StoreGeofenceConfig>('attendance_store_config', {
            latitude: 0,
            longitude: 0,
            radiusMeters: 100,
            storeLabel: 'FILTR Coffee',
            updatedAt: 0,
          }),
          getSyncMetadataJson<ChecklistTask[]>('checklist_custom_tasks', []),
          getSyncMetadataJson<ChecklistCompletion[]>(`checklist_state_${dateKey}`, []),
          args.includeDevices ? fetchAllRegisteredDevices() : Promise.resolve([]),
          getSyncMetadataJson<Record<string, StaffMemberProfile>>('attendance_staff_profiles', {}),
        ]);

        const combinedLogs = [...monthLogs, ...prevMonthLogs];
        const nowMs = Date.now();

        const team = roster.map((member) => {
          const monthlySummary = buildMonthlySummary(
            monthKey,
            member.name,
            monthLogs,
            member.joinedDateKey,
            todayKey,
            member.weeklyOffDayOfWeek
          );
          const profile = profiles?.[member.id] || null;
          const payroll = computeMonthlyPayroll(monthKey, monthlySummary, profile);
          const targetKey = normalizeStaffKey(member.name);
          const dayCell = monthlySummary.days.find((d) => d.dateKey === dateKey);
          const openOvernight = combinedLogs.find(
            (l) =>
              normalizeStaffKey(l.staffName) === targetKey &&
              l.dateKey === yesterdayKey &&
              l.checkInTimestamp > 0 &&
              !l.checkOutTimestamp &&
              isWithinOvernightWindowIst(l.checkInTimestamp, nowMs)
          );
          const effectiveLog = dayCell?.log || openOvernight || null;
          return {
            id: member.id,
            name: member.name,
            roleTitle: member.roleTitle,
            orgRole: member.orgRole || 'STAFF',
            isActive: member.isActive,
            joinedDateKey: member.joinedDateKey,
            dateStatus: dayCell?.status || 'ABSENT',
            pendingOvernightCheckoutFrom: openOvernight ? openOvernight.dateKey : null,
            activeShift: effectiveLog
              ? {
                  dateKey: effectiveLog.dateKey,
                  checkInIst: formatIstDateTime(effectiveLog.checkInTimestamp),
                  checkOutIst: effectiveLog.checkOutTimestamp
                    ? formatIstDateTime(effectiveLog.checkOutTimestamp)
                    : null,
                  workedDuration: effectiveLog.checkOutTimestamp
                    ? formatWorkedDuration(effectiveLog.workedMinutes)
                    : 'On Duty (Open)',
                }
              : null,
            monthlyAttendance: {
              presentDays: monthlySummary.presentDays,
              absentDays: monthlySummary.absentDays,
              completedShifts: monthlySummary.completedShifts,
              totalWorkedDuration: formatWorkedDuration(monthlySummary.totalWorkedMinutes),
              attendancePercent: monthlySummary.attendancePercent,
            },
            payroll,
          };
        });

        const allTasks: ChecklistTask[] = [
          ...DEFAULT_CHECKLIST_TASKS,
          ...customTasks.map((t) => ({ ...t, isDefault: false })),
        ];
        const completionMap = new Map(completions.map((c) => [c.taskId, c]));
        const doneCount = allTasks.filter((t) => completionMap.get(t.id)?.isCompleted).length;

        return jsonResult({
          todayKey,
          dateKey,
          monthKey,
          team,
          checklistSummary: {
            totalTasks: allTasks.length,
            completedCount: doneCount,
            completionPct: allTasks.length > 0 ? Math.round((doneCount / allTasks.length) * 100) : 0,
            pendingTasks: allTasks
              .filter((t) => !completionMap.get(t.id)?.isCompleted)
              .map((t) => ({ id: t.id, section: t.sectionName, title: t.title })),
          },
          storeGeofence: storeConfig,
          devices: args.includeDevices
            ? devices.map((d) => ({
                deviceId: d.device_id,
                operatorName: d.operator_name,
                linkedMemberName: d.linked_member_name,
                appRole: d.app_role,
                status: d.status,
                deviceModel: d.device_model,
                appVersionName: d.app_version_name,
                lastSeenIst: formatIstDateTime(d.last_seen_ms),
              }))
            : undefined,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 10. Customers CRM
  server.registerTool(
    'get_customers_crm',
    {
      title: 'Customers & Repeat Orders CRM',
      description:
        'List top/repeat customers ranked by total spend or search customers, plus inspect recent bills for a named customer.',
      inputSchema: {
        search: z.string().optional().describe('Search by customer name or phone'),
        customerNameExactForOrders: z
          .string()
          .optional()
          .describe('If provided, returns up to 50 recent orders for that customer'),
        limit: z.number().int().min(1).max(200).optional().default(50),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const supabase = getSupabaseAdmin();
        if (args.customerNameExactForOrders?.trim()) {
          const { data, error } = await supabase
            .from('orders')
            .select('*, order_items(*)')
            .ilike('customer_name', args.customerNameExactForOrders.trim())
            .order('timestamp', { ascending: false })
            .limit(50);
          if (error) return errorResult(error);
          const orders = (data || []).map((r) =>
            mapOrderRowToOrderWithItems(r as Record<string, unknown>)
          );
          return jsonResult({
            customer: args.customerNameExactForOrders.trim(),
            ordersCount: orders.length,
            orders: orders.map(({ order, items }) => ({
              orderId: order.order_id,
              timeIst: formatIstDateTime(order.timestamp),
              totalAmount: order.total_amount,
              paymentMode: order.is_paid ? order.payment_mode : 'UNPAID',
              items: items.map((i) => `${i.quantity}x ${i.item_name}`),
            })),
          });
        }

        const { data, error } = await supabase
          .from('customers')
          .select('*')
          .order('total_spent', { ascending: false })
          .limit(500);
        if (error) return errorResult(error);

        const q = (args.search || '').trim().toLowerCase();
        const customers = (data || []).filter((c: Record<string, unknown>) => {
          if (!q) return true;
          return (
            String(c.name || '').toLowerCase().includes(q) ||
            String(c.contact_number || '').toLowerCase().includes(q)
          );
        });

        return jsonResult({
          totalMatched: customers.length,
          customers: customers.slice(0, args.limit).map((c: Record<string, unknown>) => ({
            id: c.id,
            name: c.name,
            contactNumber: c.contact_number,
            totalOrders: c.total_orders,
            totalSpent: c.total_spent,
            lastOrderIst: c.last_order_timestamp
              ? formatIstDateTime(Number(c.last_order_timestamp))
              : null,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // Resource 1: Live Store Snapshot
  server.registerResource(
    'live_store_snapshot',
    'filtr://store/live-snapshot',
    {
      title: 'FILTR Coffee Live Store Snapshot (Today IST)',
      description: 'Live compact JSON summary of today sales, P&L, low stock, and team status.',
      mimeType: 'application/json',
    },
    async () => {
      const snapshot = await computeOverviewSnapshot({ range: 'TODAY' });
      return {
        contents: [
          {
            uri: 'filtr://store/live-snapshot',
            mimeType: 'application/json',
            text: JSON.stringify(snapshot, null, 2),
          },
        ],
      };
    }
  );

  // Resource 2: Data Catalog Guide
  server.registerResource(
    'data_catalog_guide',
    'filtr://store/data-catalog',
    {
      title: 'FILTR Coffee MCP Data Catalog',
      description: 'Reference guide for available tools, IST timezone conventions, and datasets.',
      mimeType: 'text/markdown',
    },
    async () => {
      const md = [
        '# FILTR Coffee Admin MCP Data Catalog',
        '',
        '- **Timezone:** Asia/Kolkata (IST, UTC+05:30). Dates use `YYYY-MM-DD`; months use `YYYY-MM`.',
        '- **Access:** Admin read-only (`readOnlyHint: true`). Passcodes and API keys are strictly excluded.',
        '',
        '## Available Tools',
        ...MCP_TOOLS_CATALOG.map(
          (t) => `- \`${t.name}\` (${t.category}): ${t.description} [${t.dataPoints}]`
        ),
      ].join('\n');
      return {
        contents: [
          {
            uri: 'filtr://store/data-catalog',
            mimeType: 'text/markdown',
            text: md,
          },
        ],
      };
    }
  );

  return server;
}
