'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  Skeleton,
  Table,
  Tabs,
  TextField,
} from '@heroui/react';
import {
  Bell,
  ClipboardCheck,
  Edit2,
  History,
  PackagePlus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import AdminModal from '@/components/admin/AdminModal';
import { useAdminContext } from '@/components/admin/AdminShell';
import { useToast } from '@/components/admin/ToastContext';
import { formatIstTime, getIstDateKey } from '@/lib/domain/ist';
import {
  defaultAlertRuleForItem,
  formatCompactQty,
  formatHumanUnitQty,
  KITCHEN_COUNTING_MODES,
  KITCHEN_SECTIONS,
  KitchenVarianceRow,
  usesSealedOpenedMode,
} from '@/lib/domain/kitchen';
import type { KitchenV2DailyRow, KitchenV2StatePayload } from '@/lib/domain/kitchen-store';
import {
  KitchenAlertRule,
  KitchenInventoryItem,
  KitchenSectionId,
} from '@/lib/domain/types';

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getWeightUnitOptions(baseUnit: string): string[] {
  const lower = (baseUnit || '').trim().toLowerCase();
  if (lower === 'g' || lower === 'gm' || lower === 'grams') return ['g', 'kg'];
  if (lower === 'kg') return ['kg', 'g'];
  if (lower === 'ml') return ['ml', 'L'];
  if (lower === 'l' || lower === 'liter' || lower === 'liters') return ['L', 'ml'];
  return [baseUnit || 'pcs'];
}

export default function AdminKitchenPage() {
  const { refreshTick } = useAdminContext();
  const { pushToast } = useToast();

  const [dateKey, setDateKey] = useState(getIstDateKey());
  const [tab, setTab] = useState<'OVERVIEW' | 'HISTORY' | 'CATALOG'>('OVERVIEW');
  const [overviewFilter, setOverviewFilter] = useState<'ALL' | 'PACKET' | 'WEIGHT' | 'LOW_OUT'>('ALL');
  const [overviewSearch, setOverviewSearch] = useState('');

  const [catalog, setCatalog] = useState<KitchenInventoryItem[]>([]);
  const [varianceRows, setVarianceRows] = useState<KitchenVarianceRow[]>([]);
  const [alertRules, setAlertRules] = useState<Record<string, KitchenAlertRule>>({});
  const [v2State, setV2State] = useState<KitchenV2StatePayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Catalog Item Create / Edit Modal
  const [itemModal, setItemModal] = useState(false);
  const [editItem, setEditItem] = useState<Partial<KitchenInventoryItem>>({});

  // Low-Stock Alert Modal
  const [alertModalItem, setAlertModalItem] = useState<KitchenInventoryItem | null>(null);
  const [alertThresholdInput, setAlertThresholdInput] = useState('');
  const [alertMinSealedInput, setAlertMinSealedInput] = useState('');
  const [alertSupplierInput, setAlertSupplierInput] = useState('');
  const [alertTierInput, setAlertTierInput] = useState<'1' | '2' | '3'>('2');
  const [alertNotifyEnabled, setAlertNotifyEnabled] = useState(true);
  const [savingAlert, setSavingAlert] = useState(false);

  // Standalone Stock IN Modal (Full Sealed Boxes/Packets OR Weight — no Purchase bill coupling)
  const [stockInModal, setStockInModal] = useState(false);
  const [stockInItemId, setStockInItemId] = useState('');
  const [stockInSealed, setStockInSealed] = useState('1');
  const [stockInWeight, setStockInWeight] = useState('');
  const [stockInUnit, setStockInUnit] = useState('g');
  const [stockInSupplier, setStockInSupplier] = useState('');
  const [stockInIdemKey, setStockInIdemKey] = useState('');
  const [savingStockIn, setSavingStockIn] = useState(false);

  // Admin Stock Correction Modal (Mandatory reason + immutable audit trail)
  const [correctionRow, setCorrectionRow] = useState<KitchenV2DailyRow | null>(null);
  const [corrSealed, setCorrSealed] = useState('0');
  const [corrHasUnsealed, setCorrHasUnsealed] = useState(false);
  const [corrWeight, setCorrWeight] = useState('0');
  const [corrReason, setCorrReason] = useState('');
  const [corrIdemKey, setCorrIdemKey] = useState('');
  const [savingCorrection, setSavingCorrection] = useState(false);

  const loadKitchen = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/kitchen?date=${dateKey}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const d = await res.json();
        setCatalog(d.catalog || []);
        setVarianceRows(d.varianceRows || []);
        setAlertRules(d.alertRules || {});
        setV2State(d.v2State || null);
      }
    } finally {
      setLoading(false);
    }
  }, [dateKey]);

  useEffect(() => {
    loadKitchen();
  }, [loadKitchen, refreshTick]);

  const varianceBySku = useMemo(
    () => new Map(varianceRows.map((v) => [v.item.id, v])),
    [varianceRows]
  );

  const overviewCounts = useMemo(() => {
    const rows = v2State?.rows || [];
    return {
      total: rows.length,
      packet: rows.filter((r) => r.trackingType === 'PACKET').length,
      weight: rows.filter((r) => r.trackingType === 'WEIGHT').length,
      low: rows.filter((r) => r.isLowStock).length,
    };
  }, [v2State]);

  const filteredV2Rows = useMemo(() => {
    const rows = v2State?.rows || [];
    const q = overviewSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !r.item.name.toLowerCase().includes(q) && !r.item.id.toLowerCase().includes(q)) {
        return false;
      }
      if (overviewFilter === 'PACKET') return r.trackingType === 'PACKET';
      if (overviewFilter === 'WEIGHT') return r.trackingType === 'WEIGHT';
      if (overviewFilter === 'LOW_OUT') return r.isLowStock;
      return true;
    });
  }, [v2State, overviewSearch, overviewFilter]);

  const openStockInModal = (vr?: KitchenV2DailyRow) => {
    const targetItem = vr?.item || catalog.find((c) => c.isActive) || catalog[0];
    setStockInItemId(targetItem?.id || '');
    setStockInSealed('1');
    setStockInWeight('');
    setStockInUnit(targetItem?.unitLabel || 'g');
    setStockInSupplier('');
    setStockInIdemKey(makeIdempotencyKey('adm_si'));
    setStockInModal(true);
  };

  const saveStockIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockInItemId || savingStockIn) return;
    const item = catalog.find((c) => c.id === stockInItemId);
    if (!item) return;

    const isPacket = usesSealedOpenedMode(item.countingMode);
    const sealedVal = isPacket ? Math.max(0, Math.floor(Number(stockInSealed || 0))) : 0;
    const weightVal = !isPacket ? Number(stockInWeight || 0) : 0;

    if (isPacket && sealedVal <= 0) {
      pushToast('Enter at least 1 sealed packet received.', 'error');
      return;
    }
    if (!isPacket && (!Number.isFinite(weightVal) || weightVal <= 0)) {
      pushToast('Weight received must be greater than 0.', 'error');
      return;
    }

    setSavingStockIn(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recordStockInV2',
          skuId: item.id,
          businessDate: dateKey,
          idempotencyKey: stockInIdemKey || makeIdempotencyKey('adm_si'),
          sealedReceived: isPacket ? sealedVal : 0,
          unsealedReceived: 0,
          weightReceived: !isPacket ? weightVal : 0,
          inputUnit: !isPacket ? stockInUnit : item.unitLabel,
          supplierName: stockInSupplier.trim() || 'Admin Stock In',
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(`Stock In added for ${item.name}`, 'success');
        setStockInModal(false);
        loadKitchen();
      } else {
        pushToast(d.error || 'Failed to add Stock In', 'error');
      }
    } finally {
      setSavingStockIn(false);
    }
  };

  const openCorrectionModal = (vr: KitchenV2DailyRow) => {
    setCorrectionRow(vr);
    setCorrSealed(String(vr.currentBalance.sealedQty));
    setCorrHasUnsealed(vr.currentBalance.unsealedQty === 1);
    setCorrWeight(String(vr.currentBalance.weightQty));
    setCorrReason('');
    setCorrIdemKey(makeIdempotencyKey('adm_corr'));
  };

  const saveAdminCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionRow || savingCorrection) return;
    if (!corrReason.trim()) {
      pushToast('Correction reason is mandatory.', 'error');
      return;
    }
    setSavingCorrection(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'adminStockCorrectionV2',
          skuId: correctionRow.item.id,
          businessDate: dateKey,
          idempotencyKey: corrIdemKey || makeIdempotencyKey('adm_corr'),
          sealedQty:
            correctionRow.trackingType === 'PACKET'
              ? Math.max(0, Math.floor(Number(corrSealed || 0)))
              : undefined,
          hasUnsealed:
            correctionRow.trackingType === 'PACKET' ? corrHasUnsealed : undefined,
          weightQty:
            correctionRow.trackingType === 'WEIGHT'
              ? Math.max(0, Number(corrWeight || 0))
              : undefined,
          reason: corrReason.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(`Corrected balance for ${correctionRow.item.name}`, 'success');
        setCorrectionRow(null);
        loadKitchen();
      } else {
        pushToast(d.error || 'Correction failed', 'error');
      }
    } finally {
      setSavingCorrection(false);
    }
  };

  const saveCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/kitchen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsertCatalogItem', item: editItem }),
    });
    if (res.ok) {
      pushToast('Saved kitchen item', 'success');
      setItemModal(false);
      loadKitchen();
    } else {
      pushToast('Failed to save item', 'error');
    }
  };

  const deleteCatalogItem = async (item: KitchenInventoryItem) => {
    if (!confirm(`Remove "${item.name}" from Kitchen Inventory?`)) return;
    const res = await fetch('/api/admin/kitchen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deleteCatalogItem', id: item.id }),
    });
    if (res.ok) {
      pushToast(`Removed ${item.name}`, 'success');
      loadKitchen();
    } else {
      pushToast('Failed to delete item', 'error');
    }
  };

  const openAlertRuleModal = (item: KitchenInventoryItem) => {
    const existing = alertRules[item.id];
    const def = defaultAlertRuleForItem(item);
    const vRow = varianceBySku.get(item.id);
    setAlertModalItem(item);
    setAlertThresholdInput(
      String(existing?.alertThresholdQty ?? def.alertThresholdQty ?? item.minStockThreshold)
    );
    setAlertMinSealedInput(
      existing?.alertMinSealedPacks !== undefined && existing?.alertMinSealedPacks !== null
        ? String(existing.alertMinSealedPacks)
        : def.alertMinSealedPacks !== null
          ? String(def.alertMinSealedPacks)
          : ''
    );
    setAlertSupplierInput(existing?.supplierName || vRow?.supplierName || '');
    setAlertTierInput(String(existing?.priorityTier ?? def.priorityTier ?? 2) as '1' | '2' | '3');
    setAlertNotifyEnabled(existing?.notifyEnabled ?? true);
  };

  const saveAlertRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertModalItem || savingAlert) return;
    setSavingAlert(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'saveAlertRule',
          kitchenItemId: alertModalItem.id,
          alertThresholdQty: Math.max(0, Number(alertThresholdInput || 0)),
          alertMinSealedPacks:
            alertMinSealedInput.trim() === ''
              ? null
              : Math.max(0, Math.round(Number(alertMinSealedInput))),
          supplierName: alertSupplierInput.trim(),
          priorityTier: Number(alertTierInput),
          notifyEnabled: alertNotifyEnabled,
        }),
      });
      if (res.ok) {
        pushToast(`Saved alert threshold for ${alertModalItem.name}`, 'success');
        setAlertModalItem(null);
        loadKitchen();
      } else {
        pushToast('Failed to save threshold', 'error');
      }
    } finally {
      setSavingAlert(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Clean Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          selectedKey={tab}
          onSelectionChange={(k) => setTab(String(k) as typeof tab)}
          variant="secondary"
          className="w-auto"
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label="Admin Kitchen Inventory Tabs">
              <Tabs.Tab id="OVERVIEW" className="text-xs px-3.5 font-semibold">
                Current Stock ({overviewCounts.total})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="HISTORY" className="text-xs px-3.5 font-semibold">
                Stock In Ledger &amp; History ({v2State?.stockInHistory.length || 0})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="CATALOG" className="text-xs px-3.5 font-semibold">
                3-Way Match &amp; Catalog ({catalog.length})
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            variant="secondary"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            aria-label="Kitchen ledger date"
            className="text-xs h-9"
          />
          <Link
            href="/staff/kitchen"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-accent/40 bg-accent/10 text-xs font-semibold text-accent hover:bg-accent/20"
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Staff Kitchen UI</span>
          </Link>
          <Button
            size="sm"
            variant="primary"
            className="bg-success text-white hover:opacity-90"
            onPress={() => openStockInModal()}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>+ Stock IN</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              setEditItem({
                name: '',
                iconEmoji: '📦',
                sectionId: 'NORMAL_TEMPERATURE',
                countingMode: 'SEALED_AND_PERCENTAGE',
                unitLabel: 'ml',
                containerLabel: 'packets',
                packSize: 1000,
                minStockThreshold: 2,
                targetStockLevel: 10,
                isActive: true,
              });
              setItemModal(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Item</span>
          </Button>
          <Button size="sm" isIconOnly variant="ghost" onPress={loadKitchen} aria-label="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : tab === 'OVERVIEW' ? (
        <Card className="border border-border/80">
          <Card.Content className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant={overviewFilter === 'ALL' ? 'primary' : 'outline'}
                  onPress={() => setOverviewFilter('ALL')}
                >
                  All ({overviewCounts.total})
                </Button>
                <Button
                  size="sm"
                  variant={overviewFilter === 'PACKET' ? 'primary' : 'outline'}
                  onPress={() => setOverviewFilter('PACKET')}
                >
                  Packet ({overviewCounts.packet})
                </Button>
                <Button
                  size="sm"
                  variant={overviewFilter === 'WEIGHT' ? 'primary' : 'outline'}
                  onPress={() => setOverviewFilter('WEIGHT')}
                >
                  Weight ({overviewCounts.weight})
                </Button>
                <Button
                  size="sm"
                  variant={overviewFilter === 'LOW_OUT' ? 'danger-soft' : 'outline'}
                  onPress={() => setOverviewFilter('LOW_OUT')}
                >
                  Low Stock ({overviewCounts.low})
                </Button>
              </div>
              <Input
                type="search"
                variant="secondary"
                placeholder="Search SKU..."
                value={overviewSearch}
                onChange={(e) => setOverviewSearch(e.target.value)}
                className="w-56 text-xs h-8"
              />
            </div>

            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Admin current kitchen stock">
                  <Table.Header>
                    <Table.Column isRowHeader>SKU</Table.Column>
                    <Table.Column>Type</Table.Column>
                    <Table.Column>Sealed</Table.Column>
                    <Table.Column>Unsealed</Table.Column>
                    <Table.Column>Available</Table.Column>
                    <Table.Column>Calc. Expected (Orders)</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column className="text-right">Actions</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredV2Rows.map((vr) => {
                      const availTotal =
                        vr.currentBalance.sealedQty + vr.currentBalance.unsealedQty;
                      const vRow = varianceBySku.get(vr.item.id);
                      const posUsed = vRow?.posExpectedUsed || 0;
                      const safePack = vr.item.packSize > 0 ? vr.item.packSize : 1;

                      let expectedPill: string | null = null;
                      if (posUsed > 0.01) {
                        if (vr.trackingType === 'PACKET') {
                          const baseAvailUnits =
                            vr.availableBeforeClosing.sealed * safePack +
                            vr.availableBeforeClosing.unsealed * safePack * 0.5;
                          const estRemPacks = Math.max(
                            0,
                            Math.round(((baseAvailUnits - posUsed) / safePack) * 10) / 10
                          );
                          expectedPill = `Est: ~${estRemPacks} pkts (−${formatHumanUnitQty(posUsed, vr.item.unitLabel)})`;
                        } else {
                          const estRemWeight = Math.max(
                            0,
                            Math.round((vr.availableBeforeClosing.weight - posUsed) * 100) / 100
                          );
                          expectedPill = `Est: ${formatHumanUnitQty(estRemWeight, vr.item.unitLabel)} (−${formatHumanUnitQty(posUsed, vr.item.unitLabel)})`;
                        }
                      }

                      return (
                        <Table.Row key={vr.item.id} id={`v2-${vr.item.id}`}>
                          <Table.Cell>
                            <p className="font-semibold whitespace-nowrap">
                              {vr.item.iconEmoji} {vr.item.name}
                            </p>
                            <p className="text-[11px] text-muted">
                              {vr.lastUpdatedBy
                                ? `Updated by ${vr.lastUpdatedBy}`
                                : vr.item.unitLabel}
                            </p>
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap">
                            <Chip
                              size="sm"
                              variant="soft"
                              color={vr.trackingType === 'PACKET' ? 'accent' : 'default'}
                            >
                              {vr.display.typeLabel}
                            </Chip>
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap tabular-nums text-xs font-bold">
                            {vr.trackingType === 'PACKET' ? (
                              <span
                                className={
                                  vr.currentBalance.sealedQty === 0
                                    ? 'text-danger'
                                    : 'text-foreground'
                                }
                              >
                                {vr.display.sealedLabel}
                              </span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap tabular-nums text-xs">
                            {vr.trackingType === 'PACKET' ? (
                              <Chip
                                size="sm"
                                variant="soft"
                                color={
                                  vr.currentBalance.unsealedQty === 1 ? 'warning' : 'default'
                                }
                              >
                                {vr.display.unsealedLabel}
                              </Chip>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap tabular-nums text-xs font-bold text-foreground">
                            {vr.trackingType === 'PACKET'
                              ? `${availTotal} pkts (${vr.currentBalance.sealedQty} sealed + ${vr.currentBalance.unsealedQty} unsealed)`
                              : vr.display.availableLabel}
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap text-xs">
                            {expectedPill ? (
                              <Chip size="sm" variant="soft" color="default" className="tabular-nums">
                                {expectedPill}
                              </Chip>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Chip
                                size="sm"
                                variant="soft"
                                color={vr.isLowStock ? 'danger' : 'success'}
                              >
                                {vr.isLowStock ? 'LOW STOCK' : 'OK'}
                              </Chip>
                              {vr.closingRecord?.status === 'FINAL' && (
                                <Chip size="sm" variant="soft" color="accent">
                                  CLOSED
                                </Chip>
                              )}
                            </div>
                          </Table.Cell>

                          <Table.Cell className="text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px] text-success border-success/40"
                                onPress={() => openStockInModal(vr)}
                              >
                                + IN
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px] text-warning border-warning/40"
                                onPress={() => openCorrectionModal(vr)}
                              >
                                <ShieldCheck className="h-3 w-3" />
                                <span>Correct</span>
                              </Button>
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          </Card.Content>
        </Card>
      ) : tab === 'HISTORY' ? (
        <div className="space-y-4">
          {/* Dedicated Chronological Stock In Ledger */}
          <Card className="border border-border/80">
            <Card.Header className="pb-2 flex flex-row items-center justify-between">
              <div>
                <p className="text-sm font-bold flex items-center gap-1.5">
                  <PackagePlus className="h-4 w-4 text-success" />
                  Stock In Ledger (When Stock Arrived • {v2State?.stockInHistory.length || 0} entries)
                </p>
                <p className="text-[11px] text-muted">
                  Standalone log of every physical Stock In recorded by Staff or Admin across dates.
                </p>
              </div>
              <Button size="sm" variant="outline" onPress={() => openStockInModal()}>
                <Plus className="h-3.5 w-3.5 text-success" />
                <span>Add IN</span>
              </Button>
            </Card.Header>
            <Card.Content className="p-3">
              {!v2State || v2State.stockInHistory.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">
                  No Stock In entries logged yet.
                </p>
              ) : (
                <Table variant="secondary">
                  <Table.ScrollContainer>
                    <Table.Content aria-label="Chronological Stock In ledger">
                      <Table.Header>
                        <Table.Column isRowHeader>Date &amp; Time</Table.Column>
                        <Table.Column>SKU</Table.Column>
                        <Table.Column>Quantity Added</Table.Column>
                        <Table.Column>Entered By</Table.Column>
                        <Table.Column>Supplier / Note</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {v2State.stockInHistory.map((tx) => (
                          <Table.Row key={tx.id} id={tx.id}>
                            <Table.Cell className="text-xs whitespace-nowrap tabular-nums">
                              {tx.businessDate} • {formatIstTime(tx.timestamp)}
                            </Table.Cell>
                            <Table.Cell className="text-xs font-semibold whitespace-nowrap">
                              {tx.skuName}
                            </Table.Cell>
                            <Table.Cell className="text-xs font-bold text-success whitespace-nowrap tabular-nums">
                              {tx.trackingType === 'PACKET'
                                ? `+${tx.sealedReceived} sealed`
                                : `+${tx.weightReceived} ${tx.unitLabel}`}
                            </Table.Cell>
                            <Table.Cell className="text-xs text-muted whitespace-nowrap">
                              {tx.staffName}
                            </Table.Cell>
                            <Table.Cell className="text-xs text-muted">
                              {tx.supplierName || '—'}
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Content>
                  </Table.ScrollContainer>
                </Table>
              )}
            </Card.Content>
          </Card>

          {/* Daily Consumption Summary */}
          <Card className="border border-border/80">
            <Card.Header className="pb-2">
              <p className="text-sm font-bold flex items-center gap-1.5">
                <ClipboardCheck className="h-4 w-4 text-accent" />
                Daily Consumption Summary ({dateKey})
              </p>
              <p className="text-[11px] text-muted">
                Opening (Carried Forward) + Stock In − Closing = Consumed. POS Est. Used shown separately for comparison.
              </p>
            </Card.Header>
            <Card.Content className="p-3">
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label="Daily consumption summary">
                    <Table.Header>
                      <Table.Column isRowHeader>SKU</Table.Column>
                      <Table.Column>Opening</Table.Column>
                      <Table.Column>Stock In (+)</Table.Column>
                      <Table.Column>Closing</Table.Column>
                      <Table.Column>Physical Consumed</Table.Column>
                      <Table.Column>POS Used (Ref)</Table.Column>
                      <Table.Column>Balance</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {(v2State?.rows || []).map((vr) => {
                        const posUsed = varianceBySku.get(vr.item.id)?.posExpectedUsed || 0;
                        return (
                          <Table.Row key={`cons-${vr.item.id}`} id={`cons-${vr.item.id}`}>
                            <Table.Cell className="font-semibold text-xs whitespace-nowrap">
                              {vr.item.iconEmoji} {vr.item.name}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap">
                              {vr.trackingType === 'PACKET'
                                ? `${vr.openingBalance.sealedQty}s + ${vr.openingBalance.unsealedQty}u`
                                : `${vr.openingBalance.weightQty} ${vr.item.unitLabel}`}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap text-success font-semibold">
                              {vr.trackingType === 'PACKET'
                                ? `+${vr.received.sealed}s`
                                : `+${vr.received.weight} ${vr.item.unitLabel}`}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap">
                              {vr.closingRecord ? (
                                <span className="font-semibold">
                                  {vr.trackingType === 'PACKET'
                                    ? `${vr.closingRecord.closingSealed}s + ${vr.closingRecord.closingUnsealed}u`
                                    : `${vr.closingRecord.closingWeight} ${vr.item.unitLabel}`}{' '}
                                  <span className="text-[10px] text-muted">
                                    ({vr.closingRecord.status})
                                  </span>
                                </span>
                              ) : (
                                <span className="text-muted">Pending</span>
                              )}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap font-bold text-warning">
                              {vr.consumptionQty !== null
                                ? vr.trackingType === 'PACKET'
                                  ? `${vr.consumptionQty} pkts`
                                  : `${vr.consumptionQty} ${vr.item.unitLabel}`
                                : '—'}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap text-muted">
                              {posUsed > 0.01
                                ? formatHumanUnitQty(posUsed, vr.item.unitLabel)
                                : '—'}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap font-bold">
                              {vr.display.availableLabel}
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </Card.Content>
          </Card>

          {/* Immutable Audit Log */}
          <Card className="border border-border/80">
            <Card.Header className="pb-2">
              <p className="text-sm font-bold flex items-center gap-1.5">
                <History className="h-4 w-4 text-accent" />
                Audit Trail ({v2State?.auditLog.length || 0} entries on {dateKey})
              </p>
              <p className="text-[11px] text-muted">
                Every Stock In, Daily Closing, and Admin Correction with actor, timestamp, delta, and reason.
              </p>
            </Card.Header>
            <Card.Content className="p-3 space-y-2 max-h-96 overflow-y-auto">
              {!v2State || v2State.auditLog.length === 0 ? (
                <p className="text-xs text-muted py-4 text-center">
                  No audit movements recorded on {dateKey}.
                </p>
              ) : (
                v2State.auditLog.map((aud) => (
                  <div
                    key={aud.id}
                    className="rounded-xl border border-separator bg-surface-secondary/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-foreground">
                        {aud.skuName}{' '}
                        <Chip
                          size="sm"
                          variant="soft"
                          color={
                            aud.actionType === 'STOCK_IN'
                              ? 'success'
                              : aud.actionType === 'ADMIN_CORRECTION'
                                ? 'warning'
                                : 'accent'
                          }
                        >
                          {aud.actionType}
                        </Chip>
                      </p>
                      <p className="text-[11px] text-muted mt-0.5">
                        {formatIstTime(aud.timestamp)} • {aud.actorName} ({aud.actorRole}) • {aud.reason}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-foreground">
                      {aud.deltaSummary}
                    </span>
                  </div>
                ))
              )}
            </Card.Content>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Web-Only 3-Way Match Audit Table (Purchases vs Stock In vs Physical/Expected) */}
          <Card className="border border-border/80">
            <Card.Header className="pb-2">
              <p className="text-sm font-bold">
                3-Way Reference Match ({dateKey}) — Read-Only Audit
              </p>
              <p className="text-[11px] text-muted">
                Compares Purchase Bills (pricing/COGS side) against Kitchen Stock In and POS-expected usage without modifying Kitchen Stock.
              </p>
            </Card.Header>
            <Card.Content className="p-3">
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label="3-way reference reconciliation">
                    <Table.Header>
                      <Table.Column isRowHeader>SKU</Table.Column>
                      <Table.Column>Purchase Bills ({dateKey})</Table.Column>
                      <Table.Column>Kitchen Stock In ({dateKey})</Table.Column>
                      <Table.Column>POS Est. Used</Table.Column>
                      <Table.Column>Physical Closing</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {(v2State?.rows || []).map((vr) => {
                        const refRow = varianceBySku.get(vr.item.id);
                        const purchaseQty = refRow?.purchasedInQty || 0;
                        const posUsed = refRow?.posExpectedUsed || 0;
                        return (
                          <Table.Row key={`3way-${vr.item.id}`} id={`3way-${vr.item.id}`}>
                            <Table.Cell className="text-xs font-semibold whitespace-nowrap">
                              {vr.item.iconEmoji} {vr.item.name}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap">
                              {purchaseQty > 0
                                ? formatHumanUnitQty(purchaseQty, vr.item.unitLabel)
                                : '—'}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap text-success font-semibold">
                              {vr.trackingType === 'PACKET'
                                ? vr.received.sealed > 0
                                  ? `+${vr.received.sealed} sealed`
                                  : '—'
                                : vr.received.weight > 0
                                  ? `+${vr.received.weight} ${vr.item.unitLabel}`
                                  : '—'}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap">
                              {posUsed > 0.01
                                ? formatHumanUnitQty(posUsed, vr.item.unitLabel)
                                : '—'}
                            </Table.Cell>
                            <Table.Cell className="text-xs tabular-nums whitespace-nowrap font-bold">
                              {vr.display.availableLabel}
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </Card.Content>
          </Card>

          {/* Clean Catalog & Alert Thresholds */}
          <Card className="border border-border/80">
            <Card.Header className="pb-2">
              <p className="text-sm font-bold">Kitchen SKUs &amp; Alert Thresholds ({catalog.length})</p>
              <p className="text-[11px] text-muted">
                Configure Packet vs Weight tracking modes, units, and low-stock alert rules.
              </p>
            </Card.Header>
            <Card.Content className="p-3">
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label="Kitchen SKU catalog">
                    <Table.Header>
                      <Table.Column isRowHeader>Item</Table.Column>
                      <Table.Column>Type</Table.Column>
                      <Table.Column>Unit / Mode</Table.Column>
                      <Table.Column className="text-right">Min / Target</Table.Column>
                      <Table.Column className="text-right">Actions</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {catalog.map((item) => {
                        const isPacket = usesSealedOpenedMode(item.countingMode);
                        return (
                          <Table.Row key={item.id} id={item.id}>
                            <Table.Cell className="font-semibold text-xs whitespace-nowrap">
                              {item.iconEmoji} {item.name}{' '}
                              {!item.isActive && (
                                <Chip size="sm" variant="soft" color="default">
                                  INACTIVE
                                </Chip>
                              )}
                            </Table.Cell>
                            <Table.Cell className="text-xs">
                              <Chip size="sm" variant="soft" color={isPacket ? 'accent' : 'default'}>
                                {isPacket ? 'Packet' : 'Weight'}
                              </Chip>
                            </Table.Cell>
                            <Table.Cell className="text-xs text-muted whitespace-nowrap">
                              {item.unitLabel} • {item.countingMode}
                            </Table.Cell>
                            <Table.Cell className="text-right text-xs tabular-nums">
                              {formatCompactQty(item.minStockThreshold)} / {formatCompactQty(item.targetStockLevel)}
                            </Table.Cell>
                            <Table.Cell className="text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  onPress={() => openAlertRuleModal(item)}
                                  aria-label={`Alert threshold for ${item.name}`}
                                >
                                  <Bell className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  onPress={() => {
                                    setEditItem({ ...item });
                                    setItemModal(true);
                                  }}
                                  aria-label={`Edit ${item.name}`}
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="text-danger"
                                  onPress={() => deleteCatalogItem(item)}
                                  aria-label={`Delete ${item.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </Card.Content>
          </Card>
        </div>
      )}

      {/* Standalone Stock In Modal (Full Sealed Boxes OR Weight — no Purchase bill creation) */}
      <AdminModal
        isOpen={stockInModal}
        onClose={() => setStockInModal(false)}
        title="Add Stock IN"
        subtitle="Adds received sealed packets or weight directly to Kitchen Stock & Ledger."
      >
        {(() => {
          const selItem = catalog.find((c) => c.id === stockInItemId);
          const isPacket = selItem ? usesSealedOpenedMode(selItem.countingMode) : true;
          const v2Row = v2State?.rows.find((r) => r.item.id === stockInItemId);
          return (
            <form onSubmit={saveStockIn} className="space-y-4">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Kitchen SKU</Label>
                <select
                  value={stockInItemId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setStockInItemId(nextId);
                    const nextItem = catalog.find((c) => c.id === nextId);
                    setStockInSealed('1');
                    setStockInWeight('');
                    setStockInUnit(nextItem?.unitLabel || 'g');
                    setStockInIdemKey(makeIdempotencyKey('adm_si'));
                  }}
                  className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
                >
                  {catalog
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.iconEmoji} {c.name} ({usesSealedOpenedMode(c.countingMode) ? 'Packet' : c.unitLabel})
                      </option>
                    ))}
                </select>
              </div>

              {v2Row && (
                <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3 text-xs">
                  <p className="text-muted">Current Balance</p>
                  <p className="font-bold text-foreground mt-0.5">{v2Row.display.availableLabel}</p>
                </div>
              )}

              {isPacket ? (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    Sealed Packets Received
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    variant="secondary"
                    value={stockInSealed}
                    onChange={(e) => setStockInSealed(e.target.value)}
                    className="font-bold tabular-nums"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2 space-y-1">
                    <Label className="text-xs font-medium">Weight / Qty Received</Label>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      variant="secondary"
                      value={stockInWeight}
                      onChange={(e) => setStockInWeight(e.target.value)}
                      placeholder="e.g. 500"
                      className="font-bold tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Unit</Label>
                    <select
                      value={stockInUnit}
                      onChange={(e) => setStockInUnit(e.target.value)}
                      className="w-full h-9 rounded-xl border border-border bg-surface-secondary px-2 text-xs font-bold text-foreground"
                    >
                      {getWeightUnitOptions(selItem?.unitLabel || 'g').map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-xs font-medium">Supplier / Note (Optional)</Label>
                <Input
                  type="text"
                  variant="secondary"
                  value={stockInSupplier}
                  onChange={(e) => setStockInSupplier(e.target.value)}
                  placeholder="e.g. Morning Dairy Delivery"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                className="bg-success text-white"
                fullWidth
                isDisabled={savingStockIn}
              >
                {savingStockIn ? 'Saving Stock In...' : 'SUBMIT STOCK IN'}
              </Button>
            </form>
          );
        })()}
      </AdminModal>

      {/* Admin Stock Correction Modal (Reason Mandatory) */}
      <AdminModal
        isOpen={Boolean(correctionRow)}
        onClose={() => setCorrectionRow(null)}
        title={correctionRow ? `Admin Correction — ${correctionRow.item.name}` : 'Admin Correction'}
        subtitle="Adjusts authoritative stock balance directly and appends to Audit Trail."
      >
        {correctionRow && (
          <form onSubmit={saveAdminCorrection} className="space-y-4">
            <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3 text-xs">
              <p className="text-muted">Current Balance</p>
              <p className="font-bold text-foreground mt-0.5">{correctionRow.display.availableLabel}</p>
            </div>

            {correctionRow.trackingType === 'PACKET' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Sealed Packets</Label>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    variant="secondary"
                    value={corrSealed}
                    onChange={(e) => setCorrSealed(e.target.value)}
                    className="font-bold tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Unsealed Present?</Label>
                  <Button
                    type="button"
                    variant={corrHasUnsealed ? 'primary' : 'outline'}
                    fullWidth
                    onPress={() => setCorrHasUnsealed((prev) => !prev)}
                  >
                    {corrHasUnsealed ? 'YES (1 Unsealed)' : 'NO (0 Unsealed)'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  Corrected Weight / Qty ({correctionRow.item.unitLabel})
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  variant="secondary"
                  value={corrWeight}
                  onChange={(e) => setCorrWeight(e.target.value)}
                  className="font-bold tabular-nums"
                />
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs font-medium">Mandatory Reason *</Label>
              <Input
                type="text"
                variant="secondary"
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder="e.g. Physical audit — 1 damaged packet discarded"
                required
              />
            </div>

            <Button type="submit" variant="primary" fullWidth isDisabled={savingCorrection}>
              {savingCorrection ? 'Saving...' : 'Confirm Admin Correction'}
            </Button>
          </form>
        )}
      </AdminModal>

      {/* Catalog Item Modal */}
      <AdminModal
        isOpen={itemModal}
        onClose={() => setItemModal(false)}
        title="Kitchen SKU Config"
      >
        <form onSubmit={saveCatalogItem} className="space-y-3">
          <div className="grid grid-cols-4 gap-2">
            <div className="col-span-3">
              <TextField
                value={editItem.name || ''}
                onChange={(v) => setEditItem({ ...editItem, name: v })}
                isRequired
                fullWidth
              >
                <Label className="text-xs font-medium">Item Name</Label>
                <Input variant="secondary" />
              </TextField>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Emoji</Label>
              <Input
                variant="secondary"
                value={editItem.iconEmoji || '📦'}
                onChange={(e) => setEditItem({ ...editItem, iconEmoji: e.target.value })}
                className="text-center"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Zone</Label>
              <select
                value={editItem.sectionId || 'NORMAL_TEMPERATURE'}
                onChange={(e) =>
                  setEditItem({ ...editItem, sectionId: e.target.value as KitchenSectionId })
                }
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                {KITCHEN_SECTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Tracking Mode</Label>
              <select
                value={editItem.countingMode || 'DIRECT_GRAMS'}
                onChange={(e) =>
                  setEditItem({
                    ...editItem,
                    countingMode: e.target.value as KitchenInventoryItem['countingMode'],
                  })
                }
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                {KITCHEN_COUNTING_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Unit (g / ml / pcs)</Label>
              <Input
                variant="secondary"
                value={editItem.unitLabel || 'g'}
                onChange={(e) => setEditItem({ ...editItem, unitLabel: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Min Threshold</Label>
              <Input
                type="number"
                step="0.01"
                variant="secondary"
                value={String(editItem.minStockThreshold ?? 1)}
                onChange={(e) =>
                  setEditItem({ ...editItem, minStockThreshold: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Target Level</Label>
              <Input
                type="number"
                step="0.01"
                variant="secondary"
                value={String(editItem.targetStockLevel ?? 2)}
                onChange={(e) =>
                  setEditItem({ ...editItem, targetStockLevel: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <Button type="submit" variant="primary" fullWidth>
            Save Kitchen Item
          </Button>
        </form>
      </AdminModal>

      {/* Alert Rule Modal */}
      <AdminModal
        isOpen={Boolean(alertModalItem)}
        onClose={() => setAlertModalItem(null)}
        title={alertModalItem ? `Low Stock Alert — ${alertModalItem.name}` : 'Low Stock Alert'}
      >
        {alertModalItem && (
          <form onSubmit={saveAlertRule} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  Min Weight / Units ({alertModalItem.unitLabel})
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  variant="secondary"
                  value={alertThresholdInput}
                  onChange={(e) => setAlertThresholdInput(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Min Sealed Packets</Label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  variant="secondary"
                  value={alertMinSealedInput}
                  onChange={(e) => setAlertMinSealedInput(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-medium">Preferred Supplier Note</Label>
              <Input
                type="text"
                variant="secondary"
                value={alertSupplierInput}
                onChange={(e) => setAlertSupplierInput(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={alertNotifyEnabled}
                onChange={(e) => setAlertNotifyEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-border"
              />
              <span>Highlight Low Stock Alert</span>
            </label>

            <Button type="submit" variant="primary" fullWidth isDisabled={savingAlert}>
              {savingAlert ? 'Saving...' : 'Save Threshold'}
            </Button>
          </form>
        )}
      </AdminModal>
    </div>
  );
}
