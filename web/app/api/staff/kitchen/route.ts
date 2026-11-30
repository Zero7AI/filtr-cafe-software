import { NextRequest, NextResponse } from 'next/server';
import { getIstDateKey } from '@/lib/domain/ist';
import {
  loadKitchenV2StateServer,
  recordStockInBatchV2Server,
  recordStockInV2Server,
  submitDailyClosingV2Server,
} from '@/lib/domain/kitchen-store';
import { requireStaffOrAdmin } from '@/lib/staff-auth';

export const dynamic = 'force-dynamic';

const FORBIDDEN_STAFF_ACTIONS = new Set([
  'adminStockCorrection',
  'adminStockCorrectionV2',
  'upsertCatalogItem',
  'deleteCatalogItem',
  'saveAlertRule',
  'linkKitchenToMaster',
  'syncKitchenToMaster',
]);

export async function GET(request: NextRequest) {
  const auth = await requireStaffOrAdmin();
  if (!auth.ok) return auth.response;

  try {
    const dateKey = request.nextUrl.searchParams.get('date') || getIstDateKey();
    const v2 = await loadKitchenV2StateServer(dateKey);

    return NextResponse.json({
      dateKey: v2.dateKey,
      operatorName: auth.session.operatorName,
      role: auth.session.role,
      activeItems: v2.activeItems,
      balancesBySku: v2.balancesBySku,
      rows: v2.rows.map((r) => ({
        item: r.item,
        trackingType: r.trackingType,
        currentBalance: r.currentBalance,
        display: r.display,
        openingBalance: r.openingBalance,
        received: r.received,
        availableBeforeClosing: r.availableBeforeClosing,
        closingRecord: r.closingRecord,
        isLowStock: r.isLowStock,
        lastUpdatedAt: r.lastUpdatedAt,
        lastUpdatedBy: r.lastUpdatedBy,
      })),
      stockInTxs: v2.stockInTxs,
      closingRecords: v2.closingRecords,
      lowStockCount: v2.lowStockCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load staff kitchen view' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireStaffOrAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const action = String(body?.action || '').trim();

    if (FORBIDDEN_STAFF_ACTIONS.has(action)) {
      return NextResponse.json(
        { error: 'Admin permission required for stock corrections or catalog configuration.' },
        { status: 403 }
      );
    }

    const actorName =
      String(body?.staffName || '').trim() || auth.session.operatorName || 'Kitchen Staff';

    if (action === 'recordStockInBatch') {
      const items = Array.isArray(body?.items) ? body.items : [];
      const result = await recordStockInBatchV2Server({
        businessDate: body?.businessDate ? String(body.businessDate).trim() : undefined,
        idempotencyKey: String(body?.idempotencyKey || '').trim(),
        supplierName: body?.supplierName ? String(body.supplierName).trim() : '',
        staffName: actorName,
        actorRole: auth.session.role,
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
        balancesBySku: result.balancesBySku || {},
      });
    }

    if (action === 'recordStockIn') {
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
        staffName: actorName,
        actorRole: auth.session.role,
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

    if (action === 'saveClosingDraft' || action === 'submitDailyClosing') {
      const items = Array.isArray(body?.items) ? body.items : [];
      const result = await submitDailyClosingV2Server({
        businessDate: body?.businessDate ? String(body.businessDate).trim() : undefined,
        idempotencyKey: String(body?.idempotencyKey || '').trim(),
        status: action === 'saveClosingDraft' ? 'DRAFT' : 'FINAL',
        staffName: actorName,
        actorRole: auth.session.role,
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

    return NextResponse.json({ error: 'Unknown staff kitchen action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Staff kitchen action failed' },
      { status: 500 }
    );
  }
}
