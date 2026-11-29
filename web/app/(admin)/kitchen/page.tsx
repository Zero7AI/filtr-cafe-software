'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit2,
  Plus,
  RefreshCw,
  Refrigerator,
  Trash2,
} from 'lucide-react';
import AdminModal from '@/components/admin/AdminModal';
import { useAdminContext } from '@/components/admin/AdminShell';
import KpiCard from '@/components/admin/KpiCard';
import { useToast } from '@/components/admin/ToastContext';
import { formatIstTime, getIstDateKey } from '@/lib/domain/ist';
import {
  calculateTotalUsableQty,
  computeDiffSeverity,
  formatCompactQty,
  formatHumanUnitQty,
  formatSealedAndOpenedBreakdown,
  KITCHEN_COUNTING_MODES,
  KITCHEN_SECTIONS,
  KitchenReorderRecommendation,
  KitchenVarianceRow,
  usesSealedOpenedMode,
} from '@/lib/domain/kitchen';
import {
  KitchenInventoryItem,
  KitchenInventoryShift,
  KitchenSectionId,
} from '@/lib/domain/types';

export default function AdminKitchenPage() {
  const { refreshTick } = useAdminContext();
  const { pushToast } = useToast();

  const [dateKey, setDateKey] = useState(getIstDateKey());
  const [tab, setTab] = useState<'VARIANCE' | 'REORDER' | 'CATALOG'>('VARIANCE');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | KitchenSectionId>('ALL');
  const [catalog, setCatalog] = useState<KitchenInventoryItem[]>([]);
  const [openingShift, setOpeningShift] = useState<KitchenInventoryShift | null>(null);
  const [closingShift, setClosingShift] = useState<KitchenInventoryShift | null>(null);
  const [carryoverFromDate, setCarryoverFromDate] = useState<string | null>(null);
  const [purchasedInCount, setPurchasedInCount] = useState(0);
  const [varianceRows, setVarianceRows] = useState<KitchenVarianceRow[]>([]);
  const [reorders, setReorders] = useState<KitchenReorderRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingMaster, setSyncingMaster] = useState(false);

  const [itemModal, setItemModal] = useState(false);
  const [editItem, setEditItem] = useState<Partial<KitchenInventoryItem>>({});

  // Physical Count Quick-Update Modal
  const [countRow, setCountRow] = useState<KitchenVarianceRow | null>(null);
  const [sealedInput, setSealedInput] = useState('0');
  const [openRemInput, setOpenRemInput] = useState('0');
  const [wastageInput, setWastageInput] = useState('0');
  const [wastageReasonInput, setWastageReasonInput] = useState('');
  const [savingCount, setSavingCount] = useState(false);

  // Stock IN (Received Stock) Modal
  const [stockInModal, setStockInModal] = useState(false);
  const [stockInItemId, setStockInItemId] = useState('');
  const [stockInSealed, setStockInSealed] = useState('1');
  const [stockInLoose, setStockInLoose] = useState('0');
  const [stockInRate, setStockInRate] = useState('');
  const [stockInSupplier, setStockInSupplier] = useState('Kitchen Stock IN');
  const [savingStockIn, setSavingStockIn] = useState(false);

  const loadKitchen = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/kitchen?date=${dateKey}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const d = await res.json();
        setCatalog(d.catalog || []);
        setOpeningShift(d.openingShift || null);
        setClosingShift(d.closingShift || null);
        setCarryoverFromDate(d.carryoverFromDate || null);
        setPurchasedInCount(Number(d.purchasedInCount || 0));
        setVarianceRows(d.varianceRows || []);
        setReorders(d.reorderRecommendations || []);
      }
    } finally {
      setLoading(false);
    }
  }, [dateKey]);

  const openPhysicalCountModal = (row: KitchenVarianceRow) => {
    setCountRow(row);
    if (row.closingQty !== null) {
      if (usesSealedOpenedMode(row.item.countingMode)) {
        setSealedInput(String(row.closingSealedQty ?? 0));
        setOpenRemInput(String(row.closingOpenedRemainingQty ?? 0));
      } else {
        setSealedInput('0');
        setOpenRemInput(String(row.closingQty));
      }
      setWastageInput(String(row.wastageQty || 0));
      setWastageReasonInput(row.wastageReason || '');
    } else {
      // Pre-fill from Algorithmic Expected Remaining (Carryover + Stock IN - POS), never 0!
      const prefillTotal = row.algoRemainingQty ?? row.availableQty ?? row.openingQty ?? 0;
      if (usesSealedOpenedMode(row.item.countingMode)) {
        const b = formatSealedAndOpenedBreakdown(row.item, prefillTotal);
        setSealedInput(String(b.sealed));
        setOpenRemInput(String(b.openedRemaining));
      } else {
        setSealedInput('0');
        setOpenRemInput(String(prefillTotal));
      }
      setWastageInput('0');
      setWastageReasonInput('');
    }
  };

  const openStockInModal = (row?: KitchenVarianceRow) => {
    const firstId = row?.item.id || varianceRows[0]?.item.id || catalog[0]?.id || '';
    const item = catalog.find((c) => c.id === firstId);
    setStockInItemId(firstId);
    if (item && usesSealedOpenedMode(item.countingMode)) {
      setStockInSealed('1');
      setStockInLoose('0');
    } else {
      setStockInSealed('0');
      setStockInLoose('1');
    }
    setStockInRate('');
    setStockInSupplier('Kitchen Stock IN');
    setStockInModal(true);
  };

  const saveStockIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockInItemId || savingStockIn) return;
    setSavingStockIn(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'addStockIn',
          dateKey,
          itemId: stockInItemId,
          sealedInQty: Math.max(0, Number(stockInSealed || 0)),
          looseInQty: Math.max(0, Number(stockInLoose || 0)),
          ratePerPack: Math.max(0, Number(stockInRate || 0)),
          supplierName: stockInSupplier.trim() || 'Kitchen Stock IN',
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `Added +${formatHumanUnitQty(Number(d.addedQty || 0), d.unit || 'pcs')} to ${d.itemName || 'Kitchen Stock'} (${d.orderId})`,
          'success'
        );
        setStockInModal(false);
        loadKitchen();
      } else {
        pushToast(d.error || 'Failed to log stock IN', 'error');
      }
    } finally {
      setSavingStockIn(false);
    }
  };

  const savePhysicalCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!countRow || savingCount) return;
    setSavingCount(true);
    try {
      const usesPacks = usesSealedOpenedMode(countRow.item.countingMode);
      const sealedQty = usesPacks ? Math.max(0, Number(sealedInput || 0)) : 0;
      const openedRemainingQty = Math.max(0, Number(openRemInput || 0));
      const openedQty = usesPacks && openedRemainingQty > 0 ? 1 : 0;
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'quickUpdateStock',
          dateKey,
          itemId: countRow.item.id,
          sealedQty,
          openedQty,
          openedRemainingQty,
          wastageQty: Math.max(0, Number(wastageInput || 0)),
          wastageReason: wastageReasonInput.trim(),
        }),
      });
      if (res.ok) {
        pushToast(`Updated physical stock for ${countRow.item.name}`, 'success');
        setCountRow(null);
        loadKitchen();
      } else {
        const d = await res.json().catch(() => ({}));
        pushToast(d.error || 'Failed to update stock count', 'error');
      }
    } finally {
      setSavingCount(false);
    }
  };

  const syncLatestClosingToMaster = async () => {
    setSyncingMaster(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'syncLatestClosingToMaster' }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `Synced ${d.syncedCount || 0} ingredients to Master Stock${d.fromShift ? ` (from ${d.fromShift})` : ''}`,
          'success'
        );
        loadKitchen();
      } else {
        pushToast(d.error || 'Sync failed', 'error');
      }
    } finally {
      setSyncingMaster(false);
    }
  };

  useEffect(() => {
    loadKitchen();
  }, [loadKitchen, refreshTick]);

  const filteredVariance = useMemo(() => {
    if (sectionFilter === 'ALL') return varianceRows;
    return varianceRows.filter((r) => r.item.sectionId === sectionFilter);
  }, [varianceRows, sectionFilter]);

  const filteredCatalog = useMemo(() => {
    if (sectionFilter === 'ALL') return catalog;
    return catalog.filter((c) => c.sectionId === sectionFilter);
  }, [catalog, sectionFilter]);

  const filteredReorders = useMemo(() => {
    if (sectionFilter === 'ALL') return reorders;
    return reorders.filter((r) => r.item.sectionId === sectionFilter);
  }, [reorders, sectionFilter]);

  const saveCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/kitchen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsertCatalogItem', item: editItem }),
    });
    if (res.ok) {
      pushToast('Saved kitchen catalog item', 'success');
      setItemModal(false);
      loadKitchen();
    } else {
      pushToast('Failed to save item', 'error');
    }
  };

  const deleteCatalogItem = async (item: KitchenInventoryItem) => {
    if (!confirm(`Remove "${item.name}" from Kitchen Catalog?`)) return;
    const res = await fetch('/api/admin/kitchen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deleteCatalogItem', id: item.id }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      pushToast(`Removed ${item.name} from Kitchen Catalog`, 'success');
      loadKitchen();
    } else {
      pushToast(d.error || 'Failed to delete kitchen item', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Shift & Reorder Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label={`Baseline (${carryoverFromDate || dateKey})`}
          value={
            carryoverFromDate
              ? 'CARRIED OVER'
              : openingShift?.entries?.length
                ? openingShift.status
                : 'NOT STARTED'
          }
          subtitle={
            carryoverFromDate
              ? `Auto-carried from ${carryoverFromDate} closing • no re-entry needed`
              : openingShift?.entries?.length
                ? `By ${openingShift.staffName} • ${openingShift.entries.length} checked`
                : 'Enter initial baseline or + Stock IN'
          }
          badgeText={carryoverFromDate || undefined}
          badgeColor={
            carryoverFromDate || openingShift?.status === 'SUBMITTED' ? 'success' : 'warning'
          }
        />
        <KpiCard
          label={`Closing (${dateKey})`}
          value={
            closingShift?.entries?.length
              ? `${closingShift.entries.length} Counted`
              : closingShift?.status || 'NOT STARTED'
          }
          subtitle={
            closingShift?.entries?.length
              ? `Source of truth • ${closingShift.staffName}`
              : 'Update Closing count at day end'
          }
          badgeText={closingShift ? formatIstTime(closingShift.lastUpdatedAt) : undefined}
          badgeColor={closingShift?.entries?.length ? 'success' : 'default'}
        />
        <KpiCard
          label="Stock IN & Reorder"
          value={`${purchasedInCount} In / ${reorders.length} Low`}
          subtitle="Added via + Stock IN or Purchase Bills"
          badgeColor={reorders.length > 0 ? 'warning' : 'success'}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <KpiCard
          label="Zone Catalog SKUs"
          value={String(catalog.length)}
          subtitle="Across 4 temperature storage zones"
          icon={<Refrigerator className="h-4 w-4" />}
        />
      </div>

      {/* Tabs + Date + Add */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          selectedKey={tab}
          onSelectionChange={(k) => setTab(String(k) as typeof tab)}
          variant="secondary"
          className="w-auto"
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label="Kitchen inventory tabs">
              <Tabs.Tab id="VARIANCE" className="text-xs px-3.5">
                Dual Stock: Physical vs Algo
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="REORDER" className="text-xs px-3.5">
                Reorder Alerts ({reorders.length})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="CATALOG" className="text-xs px-3.5">
                Zone Catalog ({catalog.length})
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
            aria-label="Kitchen shift date"
            className="text-xs h-9"
          />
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
            isDisabled={syncingMaster}
            onPress={syncLatestClosingToMaster}
          >
            <RefreshCw className={`h-3.5 w-3.5 text-success ${syncingMaster ? 'animate-spin' : ''}`} />
            <span>{syncingMaster ? 'Syncing...' : 'Sync Stock to Master'}</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              setEditItem({
                name: '',
                iconEmoji: '📦',
                sectionId: 'NORMAL_TEMPERATURE',
                countingMode: 'DIRECT_PIECES',
                unitLabel: 'pcs',
                containerLabel: '',
                packSize: 1,
                minStockThreshold: 10,
                targetStockLevel: 30,
                isActive: true,
              });
              setItemModal(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Kitchen Item</span>
          </Button>
        </div>
      </div>

      {/* Storage Zone Pills */}
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant={sectionFilter === 'ALL' ? 'primary' : 'outline'}
          onPress={() => setSectionFilter('ALL')}
        >
          All Zones
        </Button>
        {KITCHEN_SECTIONS.map((s) => (
          <Button
            key={s.id}
            size="sm"
            variant={sectionFilter === s.id ? 'primary' : 'outline'}
            onPress={() => setSectionFilter(s.id)}
          >
            {s.iconEmoji} {s.shortTitle}
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'VARIANCE' ? (
        <Card className="border border-border/80">
          <Card.Content className="p-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Kitchen shift variance">
                  <Table.Header>
                    <Table.Column isRowHeader>Item & Pack</Table.Column>
                    <Table.Column>Prev Closing + IN</Table.Column>
                    <Table.Column>Algorithmic Left (POS)</Table.Column>
                    <Table.Column>Closing Check (Physical)</Table.Column>
                    <Table.Column className="text-right">Double-Check Diff</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column className="text-right">Stock IN / Closing</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredVariance.map((r) => {
                      const usesPacks = usesSealedOpenedMode(r.item.countingMode);
                      const packWord = (r.item.containerLabel || 'packs').trim() || 'packs';
                      const openBd =
                        r.openingQty !== null
                          ? formatSealedAndOpenedBreakdown(
                              r.item,
                              r.openingQty,
                              r.openingSealedQty,
                              r.openingOpenedQty,
                              r.openingOpenedRemainingQty
                            )
                          : null;
                      const algoBd =
                        r.algoRemainingQty !== null
                          ? formatSealedAndOpenedBreakdown(r.item, r.algoRemainingQty)
                          : null;
                      const closeBd =
                        r.closingQty !== null
                          ? formatSealedAndOpenedBreakdown(
                              r.item,
                              r.closingQty,
                              r.closingSealedQty,
                              r.closingOpenedQty,
                              r.closingOpenedRemainingQty
                            )
                          : null;

                      return (
                        <Table.Row key={r.item.id} id={r.item.id}>
                          <Table.Cell>
                            <p className="font-semibold whitespace-nowrap">
                              {r.item.iconEmoji} {r.item.name}
                            </p>
                            <p className="text-[11px] text-muted">
                              {usesPacks && r.item.packSize > 1
                                ? `1 ${packWord.replace(/s$/, '')} = ${formatHumanUnitQty(r.item.packSize, r.item.unitLabel)}`
                                : r.item.unitLabel}
                            </p>
                          </Table.Cell>

                          <Table.Cell>
                            {openBd ? (
                              <div>
                                <p className="text-xs font-medium tabular-nums">
                                  {openBd.primaryLabel}
                                </p>
                                {openBd.secondaryLabel ? (
                                  <p className="text-[10px] text-muted tabular-nums">
                                    {openBd.secondaryLabel}
                                  </p>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted">—</span>
                            )}
                            {r.purchasedInQty > 0 ? (
                              <p className="text-[11px] font-bold text-success tabular-nums mt-0.5">
                                + In:{' '}
                                {usesPacks && r.item.packSize > 1
                                  ? `${formatCompactQty(r.purchasedInPacks)} ${packWord} (${formatHumanUnitQty(r.purchasedInQty, r.item.unitLabel)})`
                                  : formatHumanUnitQty(r.purchasedInQty, r.item.unitLabel)}
                              </p>
                            ) : null}
                          </Table.Cell>

                          <Table.Cell>
                            {algoBd ? (
                              <div>
                                <p className="text-xs font-bold text-accent tabular-nums">
                                  {algoBd.primaryLabel}
                                </p>
                                <p className="text-[10px] text-muted tabular-nums">
                                  {r.posExpectedUsed !== null && r.posExpectedUsed > 0
                                    ? `−POS: ${
                                        r.posExpectedPacks !== null && r.posExpectedPacks > 0
                                          ? `${formatCompactQty(r.posExpectedPacks)} ${packWord} (${formatHumanUnitQty(r.posExpectedUsed, r.item.unitLabel)})`
                                          : formatHumanUnitQty(r.posExpectedUsed, r.item.unitLabel)
                                      }`
                                    : 'No POS orders yet'}
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs text-muted">
                                {r.posExpectedUsed !== null
                                  ? `−${formatHumanUnitQty(r.posExpectedUsed, r.item.unitLabel)}`
                                  : '—'}
                              </span>
                            )}
                          </Table.Cell>

                          <Table.Cell>
                            {closeBd ? (
                              <div>
                                <p className="text-xs font-bold text-foreground tabular-nums">
                                  {closeBd.primaryLabel}
                                </p>
                                {closeBd.secondaryLabel ? (
                                  <p className="text-[10px] text-muted tabular-nums">
                                    {closeBd.secondaryLabel}
                                  </p>
                                ) : null}
                                {r.consumedQty !== null ? (
                                  <p className="text-[10px] text-muted tabular-nums">
                                    Used: {formatHumanUnitQty(r.consumedQty, r.item.unitLabel)}
                                  </p>
                                ) : null}
                              </div>
                            ) : openBd ? (
                              <div>
                                <p className="text-xs text-muted tabular-nums">
                                  {openBd.primaryLabel}
                                </p>
                                <span className="text-[10px] text-warning">
                                  Pending closing count
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted">Not entered</span>
                            )}
                          </Table.Cell>

                          <Table.Cell className="text-right">
                            {r.doubleCheckDiff !== null ? (
                              <Chip
                                size="sm"
                                variant="soft"
                                color={
                                  r.diffSeverity === 'HIGH'
                                    ? 'danger'
                                    : r.diffSeverity === 'WARNING'
                                      ? 'warning'
                                      : 'success'
                                }
                              >
                                {Math.abs(r.doubleCheckDiff) < 0.01
                                  ? 'Exact ✓'
                                  : `${r.doubleCheckDiff > 0 ? '+' : '−'}${formatHumanUnitQty(Math.abs(r.doubleCheckDiff), r.item.unitLabel)}`}
                              </Chip>
                            ) : (
                              <span className="text-xs text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell>
                            <Chip
                              size="sm"
                              variant="soft"
                              color={
                                r.latestStatus === 'RED'
                                  ? 'danger'
                                  : r.latestStatus === 'ORANGE'
                                    ? 'warning'
                                    : 'success'
                              }
                            >
                              {r.latestStatus}
                            </Chip>
                          </Table.Cell>

                          <Table.Cell className="text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-success/40 text-success"
                                onPress={() => openStockInModal(r)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>IN</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onPress={() => openPhysicalCountModal(r)}
                              >
                                <ClipboardCheck className="h-3.5 w-3.5 text-accent" />
                                <span>Closing</span>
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
      ) : tab === 'REORDER' ? (
        filteredReorders.length === 0 ? (
          <Card className="border border-border/80">
            <Card.Content className="py-12 text-center flex flex-col items-center gap-2">
              <CheckCircle2 className="h-10 w-10 text-success" />
              <p className="text-sm font-bold">
                No kitchen items below threshold for {dateKey}
              </p>
            </Card.Content>
          </Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredReorders.map((rec) => (
              <Card key={rec.item.id} className="border border-border/80">
                <Card.Content className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">
                      {rec.item.iconEmoji} {rec.item.name}
                    </span>
                    <Chip
                      size="sm"
                      variant="soft"
                      color={rec.status === 'RED' ? 'danger' : 'warning'}
                    >
                      {rec.status === 'RED' ? 'URGENT' : 'REORDER'}
                    </Chip>
                  </div>
                  <p className="text-xs text-muted tabular-nums">
                    Current: <strong className="text-foreground">{rec.currentStock}</strong> / Min:{' '}
                    <strong className="text-foreground">
                      {rec.minimumRequiredStock} {rec.item.unitLabel}
                    </strong>
                  </p>
                  <p className="text-xs font-bold text-accent tabular-nums">
                    Suggested Order: {rec.suggestedPurchaseQty} {rec.item.unitLabel}
                    {rec.suggestedPacksToOrder > 0
                      ? ` (${rec.suggestedPacksToOrder} packs)`
                      : ''}
                  </p>
                </Card.Content>
              </Card>
            ))}
          </div>
        )
      ) : (
        <Card className="border border-border/80">
          <Card.Content className="p-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Kitchen zone catalog">
                  <Table.Header>
                    <Table.Column isRowHeader>Item</Table.Column>
                    <Table.Column>Zone</Table.Column>
                    <Table.Column>Counting Mode</Table.Column>
                    <Table.Column className="text-right">Pack Size</Table.Column>
                    <Table.Column className="text-right">Min</Table.Column>
                    <Table.Column className="text-right">Target</Table.Column>
                    <Table.Column className="text-right">Actions</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredCatalog.map((item) => (
                      <Table.Row key={item.id} id={item.id}>
                        <Table.Cell className="font-semibold">
                          {item.iconEmoji} {item.name}
                        </Table.Cell>
                        <Table.Cell className="text-xs text-muted">{item.sectionId}</Table.Cell>
                        <Table.Cell className="text-xs text-muted">{item.countingMode}</Table.Cell>
                        <Table.Cell className="text-right text-xs tabular-nums">
                          {item.packSize} {item.unitLabel}
                        </Table.Cell>
                        <Table.Cell className="text-right text-xs tabular-nums">
                          {item.minStockThreshold}
                        </Table.Cell>
                        <Table.Cell className="text-right text-xs tabular-nums">
                          {item.targetStockLevel}
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              onPress={() => {
                                setEditItem(item);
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
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          </Card.Content>
        </Card>
      )}

      <AdminModal
        isOpen={itemModal}
        onClose={() => setItemModal(false)}
        title="Kitchen Catalog Item"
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
              <Label className="text-xs font-medium">Storage Zone</Label>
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
              <Label className="text-xs font-medium">Counting Mode</Label>
              <select
                value={editItem.countingMode || 'DIRECT_PIECES'}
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
              <Label className="text-xs font-medium">Pack Size</Label>
              <Input
                type="number"
                step="0.01"
                variant="secondary"
                value={String(editItem.packSize ?? 1)}
                onChange={(e) => setEditItem({ ...editItem, packSize: Number(e.target.value) })}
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

      {/* Update Physical Count Modal (Sealed + Opened + Live Double-Check Preview) */}
      <AdminModal
        isOpen={!!countRow}
        onClose={() => setCountRow(null)}
        title={countRow ? `${countRow.item.iconEmoji} ${countRow.item.name} — Physical Count` : 'Physical Count'}
        subtitle={
          countRow
            ? usesSealedOpenedMode(countRow.item.countingMode) && countRow.item.packSize > 1
              ? `1 ${(countRow.item.containerLabel || 'pack').replace(/s$/, '')} = ${formatHumanUnitQty(countRow.item.packSize, countRow.item.unitLabel)}`
              : `Tracked in ${countRow.item.unitLabel}`
            : ''
        }
      >
        {countRow ? (
          <form onSubmit={savePhysicalCount} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3">
                <p className="text-muted">Opening + Purchased In</p>
                <p className="font-bold text-sm mt-0.5 tabular-nums">
                  {countRow.availableQty !== null
                    ? formatSealedAndOpenedBreakdown(countRow.item, countRow.availableQty).primaryLabel
                    : 'Not set yet'}
                </p>
              </div>
              <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3">
                <p className="text-muted">Algorithmic POS Expected</p>
                <p className="font-bold text-sm text-accent mt-0.5 tabular-nums">
                  {countRow.algoRemainingQty !== null
                    ? formatSealedAndOpenedBreakdown(countRow.item, countRow.algoRemainingQty).primaryLabel
                    : '—'}
                </p>
              </div>
            </div>

            {usesSealedOpenedMode(countRow.item.countingMode) ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    Sealed {(countRow.item.containerLabel || 'Packs').trim()}
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      isIconOnly
                      onPress={() =>
                        setSealedInput(String(Math.max(0, Number(sealedInput || 0) - 1)))
                      }
                      aria-label="Decrease sealed count"
                    >
                      −
                    </Button>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      variant="secondary"
                      value={sealedInput}
                      onChange={(e) => setSealedInput(e.target.value)}
                      className="text-center font-bold tabular-nums"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      isIconOnly
                      onPress={() => setSealedInput(String(Number(sealedInput || 0) + 1))}
                      aria-label="Increase sealed count"
                    >
                      +
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    Opened Pack Left (
                    {countRow.item.countingMode === 'SEALED_AND_PERCENTAGE'
                      ? '%'
                      : countRow.item.unitLabel}
                    )
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    variant="secondary"
                    value={openRemInput}
                    onChange={(e) => setOpenRemInput(e.target.value)}
                    className="font-bold tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  Remaining Quantity ({countRow.item.unitLabel})
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  variant="secondary"
                  value={openRemInput}
                  onChange={(e) => setOpenRemInput(e.target.value)}
                  className="font-bold tabular-nums"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  Wastage ({countRow.item.unitLabel})
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  variant="secondary"
                  value={wastageInput}
                  onChange={(e) => setWastageInput(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Wastage / Sample Note</Label>
                <Input
                  type="text"
                  variant="secondary"
                  value={wastageReasonInput}
                  onChange={(e) => setWastageReasonInput(e.target.value)}
                  placeholder="e.g. Sample coffee / Spill"
                />
              </div>
            </div>

            {(() => {
              const usesPacks = usesSealedOpenedMode(countRow.item.countingMode);
              const s = usesPacks ? Math.max(0, Number(sealedInput || 0)) : 0;
              const oRem = Math.max(0, Number(openRemInput || 0));
              const oCount = usesPacks && oRem > 0 ? 1 : 0;
              const nextTotal = calculateTotalUsableQty(
                countRow.item.countingMode,
                countRow.item.packSize,
                s,
                oCount,
                oRem
              );
              const previewBd = formatSealedAndOpenedBreakdown(
                countRow.item,
                nextTotal,
                s,
                oCount,
                oRem
              );
              const diff =
                countRow.algoRemainingQty !== null
                  ? nextTotal - countRow.algoRemainingQty
                  : null;
              const sev = computeDiffSeverity(countRow.item, diff, countRow.availableQty);
              return (
                <div className="rounded-xl border border-separator bg-surface-secondary/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="text-muted">New Physical Stock</p>
                    <p className="font-bold text-foreground tabular-nums">
                      {previewBd.primaryLabel}
                    </p>
                  </div>
                  {diff !== null && (
                    <Chip
                      size="sm"
                      variant="soft"
                      color={sev === 'HIGH' ? 'danger' : sev === 'WARNING' ? 'warning' : 'success'}
                    >
                      Diff vs Algo:{' '}
                      {Math.abs(diff) < 0.01
                        ? 'Exact ✓'
                        : `${diff > 0 ? '+' : '−'}${formatHumanUnitQty(Math.abs(diff), countRow.item.unitLabel)}`}
                    </Chip>
                  )}
                </div>
              );
            })()}

            <Button type="submit" variant="primary" fullWidth isDisabled={savingCount}>
              {savingCount ? 'Saving...' : 'Save Physical Count & Sync Stock'}
            </Button>
          </form>
        ) : null}
      </AdminModal>

      {/* Add Stock IN (Received Delivery) Modal */}
      <AdminModal
        isOpen={stockInModal}
        onClose={() => setStockInModal(false)}
        title="Add Stock IN (Received)"
        subtitle="Adds newly arrived stock to Running Kitchen Stock, Master Stock & Purchase Ledger"
      >
        {(() => {
          const selItem = catalog.find((c) => c.id === stockInItemId);
          const selRow = varianceRows.find((v) => v.item.id === stockInItemId);
          const usesPacks = selItem ? usesSealedOpenedMode(selItem.countingMode) : false;
          const packSize = selItem && selItem.packSize > 0 ? selItem.packSize : 1;
          const sQty = usesPacks ? Math.max(0, Number(stockInSealed || 0)) : 0;
          const lQty = Math.max(0, Number(stockInLoose || 0));
          const addedTotal = usesPacks
            ? sQty * packSize + lQty
            : lQty > 0
              ? lQty
              : sQty * packSize;
          const curAvail = selRow?.availableQty ?? selRow?.openingQty ?? 0;
          const newAvail = curAvail + addedTotal;

          return (
            <form onSubmit={saveStockIn} className="space-y-4">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Kitchen Item</Label>
                <select
                  value={stockInItemId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setStockInItemId(nextId);
                    const nextItem = catalog.find((c) => c.id === nextId);
                    if (nextItem && usesSealedOpenedMode(nextItem.countingMode)) {
                      setStockInSealed('1');
                      setStockInLoose('0');
                    } else {
                      setStockInSealed('0');
                      setStockInLoose('1');
                    }
                  }}
                  aria-label="Stock IN kitchen item"
                  className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
                >
                  {catalog
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.iconEmoji} {c.name} ({c.unitLabel}
                        {usesSealedOpenedMode(c.countingMode) && c.packSize > 1
                          ? `, 1 ${c.containerLabel || 'pack'} = ${formatHumanUnitQty(c.packSize, c.unitLabel)}`
                          : ''}
                        )
                      </option>
                    ))}
                </select>
              </div>

              {selItem && usesPacks ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">
                      Sealed {(selItem.containerLabel || 'Packs').trim()} Received
                    </Label>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      variant="secondary"
                      value={stockInSealed}
                      onChange={(e) => setStockInSealed(e.target.value)}
                      className="font-bold tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">
                      + Extra Loose ({selItem.unitLabel})
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      variant="secondary"
                      value={stockInLoose}
                      onChange={(e) => setStockInLoose(e.target.value)}
                      className="font-bold tabular-nums"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    Quantity Received ({selItem?.unitLabel || 'pcs'})
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    variant="secondary"
                    value={stockInLoose}
                    onChange={(e) => setStockInLoose(e.target.value)}
                    className="font-bold tabular-nums"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    Rate per {usesPacks && packSize > 1 ? (selItem?.containerLabel || 'Pack').replace(/s$/, '') : selItem?.unitLabel || 'Unit'} (₹ optional)
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    variant="secondary"
                    value={stockInRate}
                    onChange={(e) => setStockInRate(e.target.value)}
                    placeholder="Leave 0 if bill logged later"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Supplier / Source</Label>
                  <Input
                    type="text"
                    variant="secondary"
                    value={stockInSupplier}
                    onChange={(e) => setStockInSupplier(e.target.value)}
                    placeholder="e.g. SHRI-AMRAPUR"
                  />
                </div>
              </div>

              {selItem ? (
                <div className="rounded-xl border border-success/40 bg-success/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="text-muted">Running Stock Preview</p>
                    <p className="font-bold text-foreground tabular-nums">
                      {formatHumanUnitQty(curAvail, selItem.unitLabel)} +{' '}
                      <span className="text-success">
                        {formatHumanUnitQty(addedTotal, selItem.unitLabel)}
                      </span>{' '}
                      = {formatHumanUnitQty(newAvail, selItem.unitLabel)}
                    </p>
                  </div>
                  {usesPacks && packSize > 1 && (
                    <Chip size="sm" variant="soft" color="success">
                      {formatSealedAndOpenedBreakdown(selItem, newAvail).primaryLabel}
                    </Chip>
                  )}
                </div>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                className="bg-success text-white"
                fullWidth
                isDisabled={savingStockIn || addedTotal <= 0}
              >
                {savingStockIn ? 'Adding Stock IN...' : 'Add to Kitchen Stock IN'}
              </Button>
            </form>
          );
        })()}
      </AdminModal>
    </div>
  );
}
