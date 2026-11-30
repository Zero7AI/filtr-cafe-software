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
  AlertTriangle,
  ArrowUpDown,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  Coffee,
  Download,
  Edit2,
  History,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { KitchenV2DailyRow, KitchenV2StatePayload } from '@/lib/domain/kitchen-store';
import AdminModal from '@/components/admin/AdminModal';
import { useAdminContext } from '@/components/admin/AdminShell';
import KpiCard from '@/components/admin/KpiCard';
import { useToast } from '@/components/admin/ToastContext';
import { formatIstTime, getIstDateKey } from '@/lib/domain/ist';
import {
  buildKitchenAuditCsv,
  calculateTotalUsableQty,
  computeDiffSeverity,
  defaultAlertRuleForItem,
  formatCompactQty,
  formatHumanUnitQty,
  formatSealedAndOpenedBreakdown,
  formatThreeTierRelation,
  KITCHEN_COUNTING_MODES,
  KITCHEN_SECTIONS,
  KitchenReorderRecommendation,
  KitchenVarianceRow,
  usesSealedOpenedMode,
} from '@/lib/domain/kitchen';
import {
  InventoryItem,
  KitchenAlertRule,
  KitchenInternalCategory,
  KitchenInternalUsageEntry,
  KitchenInventoryItem,
  KitchenInventoryShift,
  KitchenSectionId,
} from '@/lib/domain/types';

interface StockInEventRow {
  orderId: string;
  timestamp: number;
  dateKey?: string;
  supplierName: string;
  itemName: string;
  kitchenItemId: string;
  quantity: number;
  unit: string;
  addedQty: number;
  addedPacks?: number;
  packLabel?: string;
  cartonSummary?: string;
  unitLabel: string;
  notes: string;
}

interface MenuQuickItem {
  id: number;
  name: string;
  category: string;
}

interface RelationSummaryRow {
  kitchenItemId: string;
  masterItemId: number | null;
  masterName: string | null;
  masterUnit: string | null;
  masterPackSize: number | null;
  linkedRecipesCount: number;
  relationLabel: string;
}

export default function AdminKitchenPage() {
  const { refreshTick } = useAdminContext();
  const { pushToast } = useToast();

  const [dateKey, setDateKey] = useState(getIstDateKey());
  const [tab, setTab] = useState<'OVERVIEW' | 'VARIANCE' | 'MOVEMENTS' | 'REORDER' | 'CATALOG'>('OVERVIEW');
  const [overviewFilter, setOverviewFilter] = useState<'ALL' | 'HAS_SEALED' | 'NO_SEALED' | 'LOW_OUT'>('ALL');
  const [overviewSearch, setOverviewSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | KitchenSectionId>('ALL');
  const [catalog, setCatalog] = useState<KitchenInventoryItem[]>([]);
  const [masterItems, setMasterItems] = useState<InventoryItem[]>([]);
  const [linkModalItem, setLinkModalItem] = useState<KitchenInventoryItem | null>(null);
  const [linkMasterId, setLinkMasterId] = useState<number>(0);
  const [savingLink, setSavingLink] = useState(false);
  const [syncingRelations, setSyncingRelations] = useState(false);
  const [openingShift, setOpeningShift] = useState<KitchenInventoryShift | null>(null);
  const [closingShift, setClosingShift] = useState<KitchenInventoryShift | null>(null);
  const [carryoverFromDate, setCarryoverFromDate] = useState<string | null>(null);
  const [purchasedInCount, setPurchasedInCount] = useState(0);
  const [varianceRows, setVarianceRows] = useState<KitchenVarianceRow[]>([]);
  const [reorders, setReorders] = useState<KitchenReorderRecommendation[]>([]);
  const [alertRules, setAlertRules] = useState<Record<string, KitchenAlertRule>>({});
  const [majorFirstSort, setMajorFirstSort] = useState(true);
  const [internalEntries, setInternalEntries] = useState<KitchenInternalUsageEntry[]>([]);
  const [stockInEvents, setStockInEvents] = useState<StockInEventRow[]>([]);
  const [recentStockInEvents, setRecentStockInEvents] = useState<StockInEventRow[]>([]);
  const [menuItems, setMenuItems] = useState<MenuQuickItem[]>([]);
  const [relationsSummary, setRelationsSummary] = useState<RelationSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingMaster, setSyncingMaster] = useState(false);

  const [itemModal, setItemModal] = useState(false);
  const [editItem, setEditItem] = useState<Partial<KitchenInventoryItem>>({});

  // Physical Count Quick-Update Modal (Sealed Packs + Open Pack)
  const [countRow, setCountRow] = useState<KitchenVarianceRow | null>(null);
  const [sealedInput, setSealedInput] = useState('0');
  const [openRemInput, setOpenRemInput] = useState('0');
  const [wastageInput, setWastageInput] = useState('0');
  const [wastageReasonInput, setWastageReasonInput] = useState('');
  const [usedSubtractInput, setUsedSubtractInput] = useState('');
  const [savingCount, setSavingCount] = useState(false);

  // Per-SKU Alert Threshold & Supplier Modal
  const [alertModalRow, setAlertModalRow] = useState<KitchenVarianceRow | null>(null);
  const [alertThresholdInput, setAlertThresholdInput] = useState('');
  const [alertMinSealedInput, setAlertMinSealedInput] = useState('');
  const [alertSupplierInput, setAlertSupplierInput] = useState('');
  const [alertTierInput, setAlertTierInput] = useState<'1' | '2' | '3'>('2');
  const [alertNotifyEnabled, setAlertNotifyEnabled] = useState(true);
  const [savingAlert, setSavingAlert] = useState(false);

  // Stock IN (Received Stock) Modal
  const [stockInModal, setStockInModal] = useState(false);
  const [stockInItemId, setStockInItemId] = useState('');
  const [stockInSealed, setStockInSealed] = useState('1');
  const [stockInUnsealed, setStockInUnsealed] = useState(false);
  const [stockInLoose, setStockInLoose] = useState('0');
  const [stockInRate, setStockInRate] = useState('');
  const [stockInSupplier, setStockInSupplier] = useState('Kitchen Stock IN');
  const [savingStockIn, setSavingStockIn] = useState(false);

  // V2 Authoritative Ledger + Admin Stock Correction Modal
  const [v2State, setV2State] = useState<KitchenV2StatePayload | null>(null);
  const [correctionRow, setCorrectionRow] = useState<KitchenV2DailyRow | null>(null);
  const [corrSealed, setCorrSealed] = useState('0');
  const [corrHasUnsealed, setCorrHasUnsealed] = useState(false);
  const [corrWeight, setCorrWeight] = useState('0');
  const [corrReason, setCorrReason] = useState('');
  const [savingCorrection, setSavingCorrection] = useState(false);

  // Self / Testing / Sample Modal
  const [internalModal, setInternalModal] = useState(false);
  const [internalCategory, setInternalCategory] = useState<KitchenInternalCategory>('SAMPLE');
  const [internalSourceType, setInternalSourceType] = useState<'MENU_ITEM' | 'INGREDIENT'>('MENU_ITEM');
  const [internalMenuId, setInternalMenuId] = useState<number>(0);
  const [internalMenuQty, setInternalMenuQty] = useState('1');
  const [internalKitchenId, setInternalKitchenId] = useState('');
  const [internalRawQty, setInternalRawQty] = useState('100');
  const [internalNote, setInternalNote] = useState('');
  const [savingInternal, setSavingInternal] = useState(false);

  const loadKitchen = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/kitchen?date=${dateKey}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const d = await res.json();
        setCatalog(d.catalog || []);
        setMasterItems(d.masterItems || []);
        setOpeningShift(d.openingShift || null);
        setClosingShift(d.closingShift || null);
        setCarryoverFromDate(d.carryoverFromDate || null);
        setPurchasedInCount(Number(d.purchasedInCount || 0));
        setVarianceRows(d.varianceRows || []);
        setReorders(d.reorderRecommendations || []);
        setAlertRules(d.alertRules || {});
        setInternalEntries(d.internalEntries || []);
        setStockInEvents(d.stockInEvents || []);
        setRecentStockInEvents(d.recentStockInEvents || d.stockInEvents || []);
        setMenuItems(d.menuItems || []);
        setRelationsSummary(d.relationsSummary || []);
        setV2State(d.v2State || null);
      }
    } finally {
      setLoading(false);
    }
  }, [dateKey]);

  const openPhysicalCountModal = (row: KitchenVarianceRow) => {
    setCountRow(row);
    setUsedSubtractInput('');
    const usesPacks = usesSealedOpenedMode(row.item.countingMode);

    if (row.closingQty !== null) {
      if (usesPacks) {
        const totalSealed = Math.max(0, row.closingSealedQty ?? 0);
        setSealedInput(String(totalSealed));
        setOpenRemInput(String(row.closingOpenedRemainingQty ?? 0));
      } else {
        setSealedInput('0');
        setOpenRemInput(String(row.closingQty));
      }
      setWastageInput(String(row.wastageQty || 0));
      setWastageReasonInput(row.wastageReason || '');
    } else {
      // Pre-fill directly from Available Baseline (Opening Carryover + Stock IN) so staff simply subtract Used Today
      const prefillTotal = row.availableQty ?? row.openingQty ?? row.algoRemainingQty ?? 0;
      if (usesPacks) {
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

  const applyUsedSubtraction = (row: KitchenVarianceRow, nextUsedStr: string) => {
    setUsedSubtractInput(nextUsedStr);
    const usedNum = Number(nextUsedStr);
    if (!nextUsedStr.trim() || !Number.isFinite(usedNum) || usedNum < 0) return;
    const usesPacks = usesSealedOpenedMode(row.item.countingMode);
    const baselineQty = row.availableQty ?? row.openingQty ?? 0;
    const nextRemaining = Math.max(0, Math.round((baselineQty - usedNum) * 100) / 100);
    if (usesPacks) {
      const b = formatSealedAndOpenedBreakdown(row.item, nextRemaining);
      setSealedInput(String(b.sealed));
      setOpenRemInput(String(b.openedRemaining));
    } else {
      setSealedInput('0');
      setOpenRemInput(String(nextRemaining));
    }
  };

  const openAlertRuleModal = (row: KitchenVarianceRow) => {
    const existing = alertRules[row.item.id];
    const def = defaultAlertRuleForItem(row.item);
    setAlertModalRow(row);
    setAlertThresholdInput(String(existing?.alertThresholdQty ?? def.alertThresholdQty ?? row.item.minStockThreshold));
    setAlertMinSealedInput(
      existing?.alertMinSealedPacks !== undefined && existing?.alertMinSealedPacks !== null
        ? String(existing.alertMinSealedPacks)
        : def.alertMinSealedPacks !== null
          ? String(def.alertMinSealedPacks)
          : ''
    );
    setAlertSupplierInput(existing?.supplierName || row.supplierName || '');
    setAlertTierInput(String(existing?.priorityTier ?? def.priorityTier ?? 2) as '1' | '2' | '3');
    setAlertNotifyEnabled(existing?.notifyEnabled ?? true);
  };

  const saveAlertRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertModalRow || savingAlert) return;
    setSavingAlert(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'saveAlertRule',
          kitchenItemId: alertModalRow.item.id,
          alertThresholdQty: Math.max(0, Number(alertThresholdInput || 0)),
          alertMinSealedPacks: alertMinSealedInput.trim() === '' ? null : Math.max(0, Math.round(Number(alertMinSealedInput))),
          supplierName: alertSupplierInput.trim(),
          priorityTier: Number(alertTierInput),
          notifyEnabled: alertNotifyEnabled,
        }),
      });
      if (res.ok) {
        pushToast(`Saved alert rule & supplier for ${alertModalRow.item.name}`, 'success');
        setAlertModalRow(null);
        loadKitchen();
      } else {
        const d = await res.json().catch(() => ({}));
        pushToast(d.error || 'Failed to save alert rule', 'error');
      }
    } finally {
      setSavingAlert(false);
    }
  };

  const openStockInModal = (row?: KitchenVarianceRow) => {
    const firstId = row?.item.id || varianceRows[0]?.item.id || catalog[0]?.id || '';
    const item = catalog.find((c) => c.id === firstId);
    setStockInItemId(firstId);
    setStockInUnsealed(false);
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

  const openV2StockInModal = (v2Row: KitchenV2DailyRow) => {
    setStockInItemId(v2Row.item.id);
    setStockInUnsealed(false);
    if (v2Row.trackingType === 'PACKET') {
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

  const openCorrectionModal = (v2Row: KitchenV2DailyRow) => {
    setCorrectionRow(v2Row);
    setCorrSealed(String(v2Row.currentBalance.sealedQty));
    setCorrHasUnsealed(v2Row.currentBalance.unsealedQty === 1);
    setCorrWeight(String(v2Row.currentBalance.weightQty));
    setCorrReason('');
  };

  const saveAdminCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionRow || savingCorrection) return;
    if (!corrReason.trim()) {
      pushToast('Reason is mandatory for Admin Stock Correction.', 'error');
      return;
    }
    setSavingCorrection(true);
    try {
      const idemKey = `adm_corr_${correctionRow.item.id}_${Date.now()}`;
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'adminStockCorrectionV2',
          skuId: correctionRow.item.id,
          businessDate: dateKey,
          idempotencyKey: idemKey,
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
        pushToast(`Stock corrected for ${correctionRow.item.name}`, 'success');
        setCorrectionRow(null);
        loadKitchen();
      } else {
        pushToast(d.error || 'Correction failed', 'error');
      }
    } finally {
      setSavingCorrection(false);
    }
  };

  const saveStockIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockInItemId || savingStockIn) return;
    setSavingStockIn(true);
    try {
      const item = catalog.find((c) => c.id === stockInItemId);
      const isPacket = item ? usesSealedOpenedMode(item.countingMode) : false;
      const sealedVal = isPacket ? Math.max(0, Math.floor(Number(stockInSealed || 0))) : 0;
      const looseVal = Math.max(0, Number(stockInLoose || 0));

      const [resV2, resLegacy] = await Promise.all([
        fetch('/api/admin/kitchen', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'recordStockInV2',
            skuId: stockInItemId,
            businessDate: dateKey,
            idempotencyKey: `adm_si_${stockInItemId}_${Date.now()}`,
            sealedReceived: isPacket ? sealedVal : 0,
            unsealedReceived: isPacket && stockInUnsealed ? 1 : 0,
            weightReceived: !isPacket ? looseVal : 0,
            inputUnit: item?.unitLabel || 'pcs',
            supplierName: stockInSupplier.trim() || 'Kitchen Stock IN',
          }),
        }),
        fetch('/api/admin/kitchen', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'addStockIn',
            dateKey,
            itemId: stockInItemId,
            cartonsInQty: 0,
            sealedInQty: sealedVal,
            looseInQty: looseVal + (isPacket && stockInUnsealed && item ? item.packSize : 0),
            ratePerPack: Math.max(0, Number(stockInRate || 0)),
            supplierName: stockInSupplier.trim() || 'Kitchen Stock IN',
          }),
        }),
      ]);
      const dV2 = await resV2.json().catch(() => ({}));
      const d = await resLegacy.json().catch(() => ({}));
      if (resV2.ok || resLegacy.ok) {
        pushToast(
          `Stock IN saved for ${item?.name || 'Kitchen Stock'}`,
          'success'
        );
        setStockInModal(false);
        loadKitchen();
      } else {
        pushToast(dV2.error || d.error || 'Failed to log stock IN', 'error');
      }
    } finally {
      setSavingStockIn(false);
    }
  };

  const openInternalUsageModal = (row?: KitchenVarianceRow) => {
    setInternalCategory(row ? 'SAMPLE' : 'STAFF');
    if (row) {
      setInternalSourceType('INGREDIENT');
      setInternalKitchenId(row.item.id);
      setInternalRawQty(
        row.item.unitLabel === 'ml' ? '120' : row.item.unitLabel === 'g' ? '35' : '1'
      );
    } else {
      setInternalSourceType(menuItems.length > 0 ? 'MENU_ITEM' : 'INGREDIENT');
      setInternalMenuId(menuItems[0]?.id || 0);
      setInternalMenuQty('1');
      setInternalKitchenId(catalog[0]?.id || '');
      setInternalRawQty('100');
    }
    setInternalNote('');
    setInternalModal(true);
  };

  const saveInternalUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingInternal) return;
    setSavingInternal(true);
    try {
      const selectedMenu = menuItems.find((m) => m.id === internalMenuId);
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'logInternalUsage',
          dateKey,
          category: internalCategory,
          sourceType: internalSourceType,
          menuItemId: internalMenuId,
          menuItemName: selectedMenu?.name || '',
          menuQty: Math.max(1, Number(internalMenuQty || 1)),
          kitchenItemId: internalKitchenId,
          quantity: Math.max(0, Number(internalRawQty || 0)),
          note: internalNote.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `Logged ${internalCategory.toLowerCase()} usage (${(d.entries || []).length} ingredient${(d.entries || []).length === 1 ? '' : 's'})`,
          'success'
        );
        setInternalModal(false);
        loadKitchen();
      } else {
        pushToast(d.error || 'Failed to log internal usage', 'error');
      }
    } finally {
      setSavingInternal(false);
    }
  };

  const deleteInternalEntry = async (entryId: string) => {
    if (!confirm('Remove this Self / Sample / Testing log entry?')) return;
    const res = await fetch('/api/admin/kitchen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deleteInternalUsage', dateKey, entryId }),
    });
    if (res.ok) {
      pushToast('Removed internal usage entry', 'success');
      loadKitchen();
    } else {
      pushToast('Failed to delete entry', 'error');
    }
  };

  const downloadAuditCsv = () => {
    const csv = buildKitchenAuditCsv(dateKey, varianceRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FILTR_Kitchen_Audit_${dateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
    const base =
      sectionFilter === 'ALL'
        ? [...varianceRows]
        : varianceRows.filter((r) => r.item.sectionId === sectionFilter);
    if (!majorFirstSort) return base;
    return base.sort((a, b) => {
      const aAlert = a.latestStatus === 'RED' ? 0 : a.latestStatus === 'ORANGE' ? 1 : 2;
      const bAlert = b.latestStatus === 'RED' ? 0 : b.latestStatus === 'ORANGE' ? 1 : 2;
      if (aAlert !== bAlert) return aAlert - bAlert;
      if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
      const aFlow = (a.purchasedInQty || 0) + (a.totalOutQty || 0) + (a.consumedQty || 0);
      const bFlow = (b.purchasedInQty || 0) + (b.totalOutQty || 0) + (b.consumedQty || 0);
      if ((aFlow > 0) !== (bFlow > 0)) return aFlow > 0 ? -1 : 1;
      if (Math.abs(aFlow - bFlow) > 0.01) return bFlow - aFlow;
      return a.item.orderIndex - b.item.orderIndex;
    });
  }, [varianceRows, sectionFilter, majorFirstSort]);

  const syncAllKitchenToMaster = async () => {
    setSyncingRelations(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'syncKitchenToMaster' }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg =
          Number(d.createdCount || 0) > 0
            ? `Added ${d.createdCount} ingredients to Menu Master (${(d.createdNames || []).slice(0, 4).join(', ')})`
            : 'All recipe ingredients are already linked to Master';
        pushToast(msg, 'success');
        loadKitchen();
      } else {
        pushToast(d.error || 'Sync failed', 'error');
      }
    } finally {
      setSyncingRelations(false);
    }
  };

  const saveKitchenMasterLink = async (createIfEmpty: boolean) => {
    if (!linkModalItem) return;
    setSavingLink(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'linkKitchenToMaster',
          kitchenItemId: linkModalItem.id,
          masterItemId: createIfEmpty ? 0 : linkMasterId,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `Linked ${linkModalItem.name} -> ${d.masterItemName || 'Ingredient Master'}`,
          'success'
        );
        setLinkModalItem(null);
        loadKitchen();
      } else {
        pushToast(d.error || 'Failed to link item', 'error');
      }
    } finally {
      setSavingLink(false);
    }
  };

  const overviewRows = useMemo(() => {
    const q = overviewSearch.trim().toLowerCase();
    return filteredVariance
      .map((r) => {
        const usesPacks = usesSealedOpenedMode(r.item.countingMode);
        const qty = r.presentStockQty ?? r.openingQty ?? 0;
        const sealedCount = usesPacks
          ? r.closingQty !== null && r.closingSealedQty !== null && r.closingSealedQty !== undefined
            ? Math.max(0, Math.round(r.closingSealedQty * 100) / 100)
            : r.item.packSize > 0
              ? Math.max(0, Math.floor((qty + 1e-6) / r.item.packSize))
              : 0
          : 0;
        const openedCount = usesPacks
          ? r.closingQty !== null
            ? r.closingOpenedQty ?? 0
            : Math.max(0, qty - sealedCount * (r.item.packSize || 1)) > 0.01
              ? 1
              : 0
          : 0;
        const openedRem = usesPacks
          ? r.closingQty !== null
            ? r.closingOpenedRemainingQty ?? 0
            : Math.max(0, Math.round((qty - sealedCount * (r.item.packSize || 1)) * 100) / 100)
          : qty;
        return {
          row: r,
          usesPacks,
          qty,
          sealedCount,
          openedCount,
          openedRem,
          isLowOrOut: r.latestStatus === 'RED' || r.latestStatus === 'ORANGE' || qty <= 0.01,
        };
      })
      .filter((x) => {
        if (q && !x.row.item.name.toLowerCase().includes(q)) return false;
        if (overviewFilter === 'HAS_SEALED') return x.usesPacks && x.sealedCount > 0;
        if (overviewFilter === 'NO_SEALED') return x.usesPacks && x.sealedCount <= 0;
        if (overviewFilter === 'LOW_OUT') return x.isLowOrOut;
        return true;
      });
  }, [filteredVariance, overviewFilter, overviewSearch]);

  const overviewCounts = useMemo(() => {
    const packRows = filteredVariance.filter((r) => usesSealedOpenedMode(r.item.countingMode));
    let sealedAvailable = 0;
    let noSealed = 0;
    let lowOut = 0;
    for (const r of filteredVariance) {
      const qty = r.presentStockQty ?? r.openingQty ?? 0;
      if (r.latestStatus === 'RED' || r.latestStatus === 'ORANGE' || qty <= 0.01) lowOut++;
      if (usesSealedOpenedMode(r.item.countingMode)) {
        const sealed =
          r.closingQty !== null && r.closingSealedQty !== null && r.closingSealedQty !== undefined
            ? r.closingSealedQty
            : r.item.packSize > 0
              ? Math.floor((qty + 1e-6) / r.item.packSize)
              : 0;
        if (sealed > 0) sealedAvailable++;
        else noSealed++;
      }
    }
    return {
      total: filteredVariance.length,
      packTracked: packRows.length,
      sealedAvailable,
      noSealed,
      lowOut,
    };
  }, [filteredVariance]);

  const filteredV2Rows = useMemo(() => {
    if (!v2State?.rows) return [];
    const q = overviewSearch.trim().toLowerCase();
    return v2State.rows.filter((r) => {
      if (sectionFilter !== 'ALL' && r.item.sectionId !== sectionFilter) return false;
      if (q && !r.item.name.toLowerCase().includes(q) && !r.item.id.toLowerCase().includes(q)) {
        return false;
      }
      if (overviewFilter === 'HAS_SEALED') {
        return r.trackingType === 'PACKET' && r.currentBalance.sealedQty > 0;
      }
      if (overviewFilter === 'NO_SEALED') {
        return r.trackingType === 'PACKET' && r.currentBalance.sealedQty <= 0;
      }
      if (overviewFilter === 'LOW_OUT') {
        return r.isLowStock;
      }
      return true;
    });
  }, [v2State, sectionFilter, overviewSearch, overviewFilter]);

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

  const verifiedCount = useMemo(
    () => varianceRows.filter((r) => r.presentStockSource === 'VERIFIED').length,
    [varianceRows]
  );
  const liveAlgoCount = useMemo(
    () => varianceRows.filter((r) => r.presentStockSource === 'LIVE_ALGO').length,
    [varianceRows]
  );
  const diffAlertCount = useMemo(
    () => varianceRows.filter((r) => r.diffSeverity === 'HIGH' || r.diffSeverity === 'WARNING').length,
    [varianceRows]
  );
  const relationByKitchenId = useMemo(
    () => new Map(relationsSummary.map((r) => [r.kitchenItemId, r])),
    [relationsSummary]
  );

  return (
    <div className="space-y-5">
      {/* Live Stock, Stock IN, Self/Sample & Reorder KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Present Stock (Now)"
          value={`${verifiedCount} Verified / ${liveAlgoCount} Algo`}
          subtitle={
            carryoverFromDate
              ? `Carried from ${carryoverFromDate} closing • live POS deducted`
              : 'Log Stock IN or Closing counts'
          }
          badgeText={carryoverFromDate || undefined}
          badgeColor={verifiedCount > 0 || liveAlgoCount > 0 ? 'success' : 'warning'}
        />
        <KpiCard
          label={`Stock IN (${dateKey})`}
          value={`${purchasedInCount} Deliveries In`}
          subtitle="Added via + Stock IN or Purchase Bills"
          badgeColor={purchasedInCount > 0 ? 'success' : 'default'}
          icon={<Plus className="h-4 w-4" />}
        />
        <KpiCard
          label="Self / Testing / Samples"
          value={`${internalEntries.length} Logged`}
          subtitle="Staff drinks, dial-in cups, samples & spills"
          badgeColor={internalEntries.length > 0 ? 'warning' : 'default'}
          icon={<Coffee className="h-4 w-4" />}
        />
        <KpiCard
          label="Variance & Reorder"
          value={`${diffAlertCount} Diffs / ${reorders.length} Low`}
          subtitle="Physical vs Algo alerts & low-stock items"
          badgeColor={diffAlertCount > 0 || reorders.length > 0 ? 'warning' : 'success'}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
      </div>

      {/* Tabs + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          selectedKey={tab}
          onSelectionChange={(k) => setTab(String(k) as typeof tab)}
          variant="secondary"
          className="w-auto"
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label="Kitchen inventory tabs">
              <Tabs.Tab id="OVERVIEW" className="text-xs px-3.5 font-semibold">
                Stock Overview (Simple)
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="VARIANCE" className="text-xs px-3.5">
                Detailed Ledger
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="MOVEMENTS" className="text-xs px-3.5">
                Movements & Samples ({stockInEvents.length + internalEntries.length})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="REORDER" className="text-xs px-3.5">
                Reorder Alerts ({reorders.length})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="CATALOG" className="text-xs px-3.5">
                Relations & Catalog ({catalog.length})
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
            className="border-warning/50 text-warning"
            onPress={() => openInternalUsageModal()}
          >
            <Coffee className="h-3.5 w-3.5" />
            <span>+ Self / Sample / Test</span>
          </Button>
          <Button size="sm" variant="outline" onPress={downloadAuditCsv}>
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            isDisabled={syncingMaster}
            onPress={syncLatestClosingToMaster}
          >
            <RefreshCw className={`h-3.5 w-3.5 text-success ${syncingMaster ? 'animate-spin' : ''}`} />
            <span>{syncingMaster ? 'Syncing...' : 'Sync Master'}</span>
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
                cartonSize: 0,
                cartonLabel: 'cartons',
                minStockThreshold: 10,
                targetStockLevel: 30,
                isActive: true,
              });
              setItemModal(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Item</span>
          </Button>
        </div>
      </div>

      {/* Storage Zone Pills + Major-First Sort Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <Button
          size="sm"
          variant={majorFirstSort ? 'primary' : 'outline'}
          onPress={() => setMajorFirstSort((v) => !v)}
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          <span>{majorFirstSort ? 'Major & IN/OUT First' : 'Sort: By Zone'}</span>
        </Button>
      </div>

      {/* Red-Flag Order Alert Banner */}
      {reorders.length > 0 ? (
        <div className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="h-5 w-5 text-danger shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-danger">
                🚩 {reorders.filter((r) => r.status === 'RED').length} Urgent / {reorders.length} SKUs Need Ordering
              </p>
              <p className="text-xs text-foreground truncate">
                {reorders
                  .slice(0, 4)
                  .map(
                    (r) =>
                      `${r.item.name}${r.supplierName ? ` (${r.supplierName})` : ''}: ${r.alertReason}`
                  )
                  .join(' • ')}
                {reorders.length > 4 ? ` • +${reorders.length - 4} more` : ''}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="danger-soft"
            onPress={() => setTab('REORDER')}
          >
            View Supplier Order List ({reorders.length})
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'OVERVIEW' ? (
        <Card className="border border-border/80">
          <Card.Content className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={overviewFilter === 'ALL' ? 'primary' : 'outline'}
                  onPress={() => setOverviewFilter('ALL')}
                >
                  All ({overviewCounts.total})
                </Button>
                <Button
                  size="sm"
                  variant={overviewFilter === 'HAS_SEALED' ? 'primary' : 'outline'}
                  onPress={() => setOverviewFilter('HAS_SEALED')}
                >
                  Sealed Available ({overviewCounts.sealedAvailable})
                </Button>
                <Button
                  size="sm"
                  variant={overviewFilter === 'NO_SEALED' ? 'danger-soft' : 'outline'}
                  className={overviewFilter === 'NO_SEALED' ? '' : 'text-danger border-danger/30'}
                  onPress={() => setOverviewFilter('NO_SEALED')}
                >
                  0 Sealed Left ({overviewCounts.noSealed})
                </Button>
                <Button
                  size="sm"
                  variant={overviewFilter === 'LOW_OUT' ? 'danger-soft' : 'outline'}
                  onPress={() => setOverviewFilter('LOW_OUT')}
                >
                  Low / Out ({overviewCounts.lowOut})
                </Button>
              </div>
              <Input
                type="search"
                variant="secondary"
                value={overviewSearch}
                onChange={(e) => setOverviewSearch(e.target.value)}
                placeholder="Search item..."
                className="text-xs h-8 w-52"
                aria-label="Search kitchen stock"
              />
            </div>

            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Authoritative kitchen inventory ledger">
                  <Table.Header>
                    <Table.Column isRowHeader>SKU</Table.Column>
                    <Table.Column>Type</Table.Column>
                    <Table.Column>Sealed</Table.Column>
                    <Table.Column>Unsealed</Table.Column>
                    <Table.Column>Available</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column className="text-right">Actions</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {(filteredV2Rows.length > 0 ? filteredV2Rows : []).map((vr) => {
                      const availTotal = vr.currentBalance.sealedQty + vr.currentBalance.unsealedQty;
                      return (
                        <Table.Row key={vr.item.id} id={`v2-${vr.item.id}`}>
                          <Table.Cell>
                            <p className="font-semibold whitespace-nowrap">
                              {vr.item.iconEmoji} {vr.item.name}
                            </p>
                            <p className="text-[11px] text-muted">
                              {vr.lastUpdatedBy ? `Updated by ${vr.lastUpdatedBy}` : vr.item.unitLabel}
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
                              <span className={vr.currentBalance.sealedQty === 0 ? 'text-danger' : 'text-foreground'}>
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
                                color={vr.currentBalance.unsealedQty === 1 ? 'warning' : 'default'}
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
                                onPress={() => openV2StockInModal(vr)}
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

            <details className="mt-4 pt-3 border-t border-separator">
              <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-foreground">
                Show Detailed Physical Shift Breakdown (Legacy View — {overviewRows.length} SKUs)
              </summary>
              <div className="mt-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Simple admin kitchen stock overview">
                  <Table.Header>
                    <Table.Column isRowHeader>Item</Table.Column>
                    <Table.Column>Sealed Packets Left</Table.Column>
                    <Table.Column>Opened / Loose</Table.Column>
                    <Table.Column>Total Remaining</Table.Column>
                    <Table.Column className="text-right">Quick Action</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {overviewRows.map(({ row: r, usesPacks, qty, sealedCount, openedCount, openedRem }) => {
                      const packWord = (r.item.containerLabel || 'packets').trim() || 'packets';
                      const bd =
                        r.presentStockQty !== null || r.openingQty !== null
                          ? formatSealedAndOpenedBreakdown(
                              r.item,
                              qty,
                              r.closingQty !== null ? r.closingSealedQty : undefined,
                              r.closingQty !== null ? r.closingOpenedQty : undefined,
                              r.closingQty !== null ? r.closingOpenedRemainingQty : undefined
                            )
                          : null;

                      return (
                        <Table.Row key={r.item.id} id={`ov-${r.item.id}`}>
                          <Table.Cell>
                            <p className="font-semibold whitespace-nowrap">
                              {r.item.iconEmoji} {r.item.name}
                            </p>
                            <p className="text-[11px] text-muted">
                              {formatThreeTierRelation(r.item)}
                            </p>
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap">
                            {usesPacks ? (
                              sealedCount > 0 ? (
                                <Chip size="sm" variant="soft" color="success" className="font-bold tabular-nums">
                                  {formatCompactQty(sealedCount)} sealed {packWord}
                                </Chip>
                              ) : (
                                <Chip size="sm" variant="soft" color="danger" className="font-bold">
                                  0 SEALED LEFT
                                </Chip>
                              )
                            ) : (
                              <Chip
                                size="sm"
                                variant="soft"
                                color={qty <= 0 ? 'danger' : r.latestStatus === 'RED' ? 'danger' : 'default'}
                              >
                                {qty <= 0 ? 'OUT' : 'Loose / Direct'}
                              </Chip>
                            )}
                          </Table.Cell>

                          <Table.Cell className="text-xs whitespace-nowrap tabular-nums">
                            {usesPacks ? (
                              openedCount > 0 && openedRem > 0.01 ? (
                                <span className="font-medium text-foreground">
                                  {openedCount} open ({r.item.countingMode === 'SEALED_AND_PERCENTAGE' ? `${formatCompactQty(openedRem)}%` : formatHumanUnitQty(openedRem, r.item.unitLabel)})
                                </span>
                              ) : (
                                <span className="text-muted">None open</span>
                              )
                            ) : (
                              <span className="font-medium text-foreground">
                                {formatHumanUnitQty(qty, r.item.unitLabel)}
                              </span>
                            )}
                          </Table.Cell>

                          <Table.Cell className="whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold tabular-nums">
                                {bd
                                  ? r.item.countingMode === 'SEALED_AND_PERCENTAGE'
                                    ? bd.primaryLabel
                                    : formatHumanUnitQty(qty, r.item.unitLabel)
                                  : '—'}
                              </span>
                              <Chip
                                size="sm"
                                variant="soft"
                                color={
                                  r.presentStockSource === 'VERIFIED'
                                    ? 'success'
                                    : r.presentStockSource === 'LIVE_ALGO'
                                      ? 'accent'
                                      : 'default'
                                }
                              >
                                {r.presentStockSource === 'VERIFIED'
                                  ? 'VERIFIED'
                                  : r.presentStockSource === 'LIVE_ALGO'
                                    ? 'LIVE'
                                    : 'OPENING'}
                              </Chip>
                            </div>
                          </Table.Cell>

                          <Table.Cell className="text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px] text-success border-success/40"
                                onPress={() => openStockInModal(r)}
                              >
                                + IN
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px]"
                                onPress={() => openPhysicalCountModal(r)}
                              >
                                <Edit2 className="h-3 w-3" />
                                <span>Update</span>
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
              </div>
            </details>
          </Card.Content>
        </Card>
      ) : tab === 'VARIANCE' ? (
        <Card className="border border-border/80">
          <Card.Content className="p-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Kitchen shift variance">
                  <Table.Header>
                    <Table.Column isRowHeader>Item & Pack Relation</Table.Column>
                    <Table.Column>Opening (Carry)</Table.Column>
                    <Table.Column>Stock IN (+)</Table.Column>
                    <Table.Column>POS Consumed (−)</Table.Column>
                    <Table.Column>Self / Sample (−)</Table.Column>
                    <Table.Column>Present Stock (Live)</Table.Column>
                    <Table.Column>Closing Check</Table.Column>
                    <Table.Column className="text-right">Double-Check Diff</Table.Column>
                    <Table.Column className="text-right">Actions</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredVariance.map((r) => {
                      const usesPacks = usesSealedOpenedMode(r.item.countingMode);
                      const packWord = (r.item.containerLabel || 'packs').trim() || 'packs';
                      const rel = relationByKitchenId.get(r.item.id);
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
                      const presentBd =
                        r.presentStockQty !== null
                          ? formatSealedAndOpenedBreakdown(
                              r.item,
                              r.presentStockQty,
                              r.closingQty !== null ? r.closingSealedQty : undefined,
                              r.closingQty !== null ? r.closingOpenedQty : undefined,
                              r.closingQty !== null ? r.closingOpenedRemainingQty : undefined
                            )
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
                              {rel?.relationLabel || formatThreeTierRelation(r.item)}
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
                          </Table.Cell>

                          <Table.Cell>
                            {r.purchasedInQty > 0 ? (
                              <div>
                                {usesPacks && r.item.packSize > 1 ? (
                                  <>
                                    <p className="text-xs font-bold text-success tabular-nums">
                                      +{formatCompactQty(r.purchasedInPacks)} {packWord}
                                    </p>
                                    <p className="text-[10px] text-muted tabular-nums">
                                      +{formatHumanUnitQty(r.purchasedInQty, r.item.unitLabel)}
                                    </p>
                                  </>
                                ) : (
                                  <p className="text-xs font-bold text-success tabular-nums">
                                    +{formatHumanUnitQty(r.purchasedInQty, r.item.unitLabel)}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell>
                            {r.posExpectedUsed !== null && r.posExpectedUsed > 0 ? (
                              <div>
                                <p className="text-xs font-bold text-accent tabular-nums">
                                  −{formatHumanUnitQty(r.posExpectedUsed, r.item.unitLabel)}
                                </p>
                                {r.posExpectedPacks !== null && r.posExpectedPacks > 0 ? (
                                  <p className="text-[10px] text-muted tabular-nums">
                                    ({formatCompactQty(r.posExpectedPacks)} {packWord})
                                  </p>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell>
                            {r.internalUsedQty > 0 ? (
                              <div>
                                <p className="text-xs font-bold text-warning tabular-nums">
                                  −{formatHumanUnitQty(r.internalUsedQty, r.item.unitLabel)}
                                </p>
                                <p className="text-[10px] text-muted tabular-nums">
                                  {[
                                    r.internalBreakdown.staff > 0 ? `Staff` : '',
                                    r.internalBreakdown.testing > 0 ? `Test` : '',
                                    r.internalBreakdown.sample > 0 ? `Sample` : '',
                                    r.internalBreakdown.wastage > 0 ? `Waste` : '',
                                  ]
                                    .filter(Boolean)
                                    .join('/')}
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs text-muted">—</span>
                            )}
                          </Table.Cell>

                          <Table.Cell>
                            {presentBd ? (
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <p className="text-xs font-bold text-foreground tabular-nums">
                                    {presentBd.primaryLabel}
                                  </p>
                                  <Chip
                                    size="sm"
                                    variant="soft"
                                    color={r.presentStockSource === 'VERIFIED' ? 'success' : 'accent'}
                                  >
                                    {r.presentStockSource === 'VERIFIED' ? 'VERIFIED' : 'ALGO'}
                                  </Chip>
                                </div>
                                {presentBd.secondaryLabel ? (
                                  <p className="text-[10px] text-muted tabular-nums">
                                    {presentBd.secondaryLabel}
                                  </p>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted">Not set</span>
                            )}
                          </Table.Cell>

                          <Table.Cell>
                            {closeBd ? (
                              <div>
                                <p className="text-xs font-bold text-foreground tabular-nums">
                                  {closeBd.primaryLabel}
                                </p>
                                {r.consumedQty !== null ? (
                                  <p className="text-[10px] text-muted tabular-nums">
                                    Total Used: {formatHumanUnitQty(r.consumedQty, r.item.unitLabel)}
                                  </p>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-[11px] text-warning">Pending closing</span>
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

                          <Table.Cell className="text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-success/40 text-success px-2"
                                onPress={() => openStockInModal(r)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>IN</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-warning/40 text-warning px-2"
                                onPress={() => openInternalUsageModal(r)}
                              >
                                <Coffee className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onPress={() => openPhysicalCountModal(r)}
                              >
                                <ClipboardCheck className="h-3.5 w-3.5 text-accent" />
                                <span>Closing</span>
                              </Button>
                              <Button
                                size="sm"
                                isIconOnly
                                variant="outline"
                                className={
                                  r.latestStatus !== 'GREEN'
                                    ? 'border-danger/50 text-danger'
                                    : ''
                                }
                                onPress={() => openAlertRuleModal(r)}
                                aria-label={`Alert & Supplier rule for ${r.item.name}`}
                              >
                                <Bell className="h-3.5 w-3.5" />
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
      ) : tab === 'MOVEMENTS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="border border-border/80">
            <Card.Header className="pb-2 flex flex-row items-center justify-between">
              <div>
                <p className="text-sm font-bold">Stock IN Deliveries ({stockInEvents.length})</p>
                <p className="text-[11px] text-muted">Direct Kitchen IN + Purchase Bills on {dateKey}</p>
              </div>
              <Button size="sm" variant="outline" onPress={() => openStockInModal()}>
                <Plus className="h-3.5 w-3.5 text-success" />
                <span>Add IN</span>
              </Button>
            </Card.Header>
            <Card.Content className="p-3 space-y-2">
              {stockInEvents.length === 0 ? (
                <p className="text-xs text-muted py-4 text-center">No Stock IN deliveries recorded for {dateKey}.</p>
              ) : (
                stockInEvents.map((ev, i) => (
                  <div
                    key={`${ev.orderId}_${ev.kitchenItemId}_${i}`}
                    className="rounded-xl border border-separator bg-surface-secondary/40 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-foreground">
                        {ev.itemName}{' '}
                        <span className="text-success">
                          {ev.addedPacks && ev.addedPacks >= 0.01 && ev.packLabel
                            ? `+${formatCompactQty(ev.addedPacks)} ${ev.packLabel} (+${formatHumanUnitQty(ev.addedQty, ev.unitLabel)})`
                            : `+${formatHumanUnitQty(ev.addedQty, ev.unitLabel)}`}
                        </span>
                      </p>
                      <p className="text-[11px] text-muted">
                        {ev.dateKey || dateKey} • {formatIstTime(ev.timestamp)} • {ev.supplierName}
                        {ev.cartonSummary ? ` • ${ev.cartonSummary}` : ''}
                      </p>
                    </div>
                    <Chip size="sm" variant="soft" color="success">
                      {ev.quantity} {ev.unit}
                    </Chip>
                  </div>
                ))
              )}

              {recentStockInEvents.length > 0 && (
                <div className="pt-3 border-t border-separator space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    All Recent Dates Stock IN Log ({recentStockInEvents.length})
                  </p>
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {recentStockInEvents.map((ev, i) => (
                      <div
                        key={`all_${ev.orderId}_${ev.kitchenItemId}_${i}`}
                        className="rounded-lg border border-border/60 bg-background px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-foreground">
                            {ev.itemName}{' '}
                            <span className="text-success font-bold">
                              {ev.addedPacks && ev.addedPacks >= 0.01 && ev.packLabel
                                ? `+${formatCompactQty(ev.addedPacks)} ${ev.packLabel} (${formatHumanUnitQty(ev.addedQty, ev.unitLabel)})`
                                : `+${formatHumanUnitQty(ev.addedQty, ev.unitLabel)}`}
                            </span>
                          </p>
                          <p className="text-[10px] text-muted">
                            {ev.dateKey || getIstDateKey(ev.timestamp)} • {formatIstTime(ev.timestamp)} • {ev.supplierName}
                            {ev.cartonSummary ? ` • ${ev.cartonSummary}` : ''}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono text-muted shrink-0">
                          {ev.orderId}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card.Content>
          </Card>

          <Card className="border border-border/80">
            <Card.Header className="pb-2 flex flex-row items-center justify-between">
              <div>
                <p className="text-sm font-bold">Self / Testing / Samples ({internalEntries.length})</p>
                <p className="text-[11px] text-muted">Excluded from POS revenue but deducted from Algo Stock</p>
              </div>
              <Button size="sm" variant="outline" onPress={() => openInternalUsageModal()}>
                <Coffee className="h-3.5 w-3.5 text-warning" />
                <span>Log Drink / Sample</span>
              </Button>
            </Card.Header>
            <Card.Content className="p-3 space-y-2">
              {internalEntries.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">No Self, Testing, or Sample logs for {dateKey}.</p>
              ) : (
                internalEntries.map((ie) => (
                  <div
                    key={ie.id}
                    className="rounded-xl border border-separator bg-surface-secondary/40 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Chip size="sm" variant="soft" color={ie.category === 'WASTAGE' ? 'danger' : 'warning'}>
                          {ie.category}
                        </Chip>
                        <span className="font-bold text-foreground">
                          {ie.kitchenItemName} (−{formatHumanUnitQty(ie.quantity, ie.unitLabel)})
                        </span>
                      </div>
                      <p className="text-[11px] text-muted">
                        {ie.sourceType === 'MENU_ITEM' && ie.menuItemName
                          ? `${ie.menuQty || 1}× ${ie.menuItemName} • `
                          : ''}
                        By {ie.staffName} at {formatIstTime(ie.timestamp)}
                        {ie.note ? ` • "${ie.note}"` : ''}
                      </p>
                    </div>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="text-danger"
                      onPress={() => deleteInternalEntry(ie.id)}
                      aria-label="Delete internal usage entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))
              )}
            </Card.Content>
          </Card>

          {/* V2 Daily Consumption Report */}
          <Card className="border border-border/80 lg:col-span-2">
            <Card.Header className="pb-2 flex flex-row items-center justify-between">
              <div>
                <p className="text-sm font-bold flex items-center gap-1.5">
                  <ClipboardCheck className="h-4 w-4 text-accent" />
                  Daily Consumption Summary ({dateKey})
                </p>
                <p className="text-[11px] text-muted">
                  Opening + Stock In - Closing = Daily Consumption (auto carry-forward active)
                </p>
              </div>
            </Card.Header>
            <Card.Content className="p-3">
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label="V2 daily consumption summary">
                    <Table.Header>
                      <Table.Column isRowHeader>SKU</Table.Column>
                      <Table.Column>Opening</Table.Column>
                      <Table.Column>Stock In (+)</Table.Column>
                      <Table.Column>Closing</Table.Column>
                      <Table.Column>Consumed</Table.Column>
                      <Table.Column>Current Balance</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {(v2State?.rows || []).map((vr) => (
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
                              ? `+${vr.received.sealed}s${vr.received.unsealed ? ' +1u' : ''}`
                              : `+${vr.received.weight} ${vr.item.unitLabel}`}
                          </Table.Cell>
                          <Table.Cell className="text-xs tabular-nums whitespace-nowrap">
                            {vr.closingRecord ? (
                              <span className="font-semibold">
                                {vr.trackingType === 'PACKET'
                                  ? `${vr.closingRecord.closingSealed}s + ${vr.closingRecord.closingUnsealed}u`
                                  : `${vr.closingRecord.closingWeight} ${vr.item.unitLabel}`}{' '}
                                <span className="text-[10px] text-muted">({vr.closingRecord.status})</span>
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
                          <Table.Cell className="text-xs tabular-nums whitespace-nowrap font-bold">
                            {vr.display.availableLabel}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </Card.Content>
          </Card>

          {/* V2 Immutable Audit History */}
          <Card className="border border-border/80 lg:col-span-2">
            <Card.Header className="pb-2">
              <p className="text-sm font-bold flex items-center gap-1.5">
                <History className="h-4 w-4 text-accent" />
                Stock Audit Trail ({v2State?.auditLog.length || 0} entries on {dateKey})
              </p>
              <p className="text-[11px] text-muted">
                Every Stock In, Daily Closing, and Admin Correction is recorded with actor and reason.
              </p>
            </Card.Header>
            <Card.Content className="p-3 space-y-2 max-h-96 overflow-y-auto">
              {!v2State || v2State.auditLog.length === 0 ? (
                <p className="text-xs text-muted py-4 text-center">No audit movements recorded on {dateKey} yet.</p>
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
              <Card
                key={rec.item.id}
                className={`border ${rec.status === 'RED' ? 'border-danger/50 bg-danger/5' : 'border-warning/40 bg-warning/5'}`}
              >
                <Card.Content className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm truncate">
                      {rec.item.iconEmoji} {rec.item.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <Chip
                        size="sm"
                        variant="soft"
                        color={rec.status === 'RED' ? 'danger' : 'warning'}
                      >
                        {rec.status === 'RED' ? 'URGENT' : 'REORDER'}
                      </Chip>
                      <Button
                        size="sm"
                        isIconOnly
                        variant="ghost"
                        onPress={() => {
                          const matchRow = varianceRows.find((v) => v.item.id === rec.item.id);
                          if (matchRow) openAlertRuleModal(matchRow);
                        }}
                        aria-label={`Edit alert for ${rec.item.name}`}
                      >
                        <Bell className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-danger">{rec.alertReason}</p>
                  <p className="text-xs text-muted tabular-nums">
                    Supplier:{' '}
                    <strong className="text-foreground">
                      {rec.supplierName || 'Assign in Bell Alert'}
                    </strong>
                  </p>
                  <p className="text-xs text-muted tabular-nums">
                    Current: <strong className="text-foreground">{rec.currentStock}</strong> / Min:{' '}
                    <strong className="text-foreground">
                      {rec.minimumRequiredStock} {rec.item.unitLabel}
                    </strong>
                  </p>
                  <p className="text-xs font-bold text-accent tabular-nums">
                    Order: {rec.suggestedPurchaseQty} {rec.item.unitLabel}
                    {rec.suggestedPacksToOrder > 0
                      ? ` (${rec.suggestedPacksToOrder} ${rec.item.containerLabel || 'packs'})`
                      : ''}
                  </p>
                </Card.Content>
              </Card>
            ))}
          </div>
        )
      ) : (
        <Card className="border border-border/80">
          <Card.Content className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator bg-surface-secondary/40 p-3">
              <div>
                <p className="text-xs font-bold text-foreground">
                  4-Way Ingredient Interlinking (Bills ↔ Purchase Tracking ↔ Menu Recipes ↔ Kitchen)
                </p>
                <p className="text-[11px] text-muted">
                  Sync missing Kitchen ingredients (e.g. Honey, Cinnamon, Banana, Peach Ice Tea) into Menu Master so recipes & WhatsApp bills link automatically.
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                isDisabled={syncingRelations}
                onPress={syncAllKitchenToMaster}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{syncingRelations ? 'Syncing...' : 'Sync Missing to Menu Master'}</span>
              </Button>
            </div>
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Kitchen zone catalog & relations">
                  <Table.Header>
                    <Table.Column isRowHeader>Item</Table.Column>
                    <Table.Column>Zone</Table.Column>
                    <Table.Column>Pack Relation</Table.Column>
                    <Table.Column>Linked Master & Recipes</Table.Column>
                    <Table.Column className="text-right">Min / Target</Table.Column>
                    <Table.Column className="text-right">Actions</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredCatalog.map((item) => {
                      const rel = relationByKitchenId.get(item.id);
                      return (
                        <Table.Row key={item.id} id={item.id}>
                          <Table.Cell className="font-semibold">
                            {item.iconEmoji} {item.name}
                          </Table.Cell>
                          <Table.Cell className="text-xs text-muted">{item.sectionId}</Table.Cell>
                          <Table.Cell className="text-xs font-medium text-foreground">
                            {formatThreeTierRelation(item)}
                          </Table.Cell>
                          <Table.Cell className="text-xs">
                            {rel?.masterName ? (
                              <span className="text-success font-medium">
                                {rel.masterName} • {rel.linkedRecipesCount} recipes
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setLinkModalItem(item);
                                  setLinkMasterId(masterItems[0]?.id || 0);
                                }}
                                className="text-warning font-semibold underline hover:opacity-80"
                              >
                                Unlinked — Link / Create Master
                              </button>
                            )}
                          </Table.Cell>
                          <Table.Cell className="text-right text-xs tabular-nums">
                            {item.minStockThreshold} / {item.targetStockLevel}
                          </Table.Cell>
                          <Table.Cell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                onPress={() => {
                                  setLinkModalItem(item);
                                  setLinkMasterId(rel?.masterItemId || masterItems[0]?.id || 0);
                                }}
                                aria-label={`Link ${item.name} to Master`}
                              >
                                <Link2 className="h-3.5 w-3.5" />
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

      <AdminModal
        isOpen={!!linkModalItem}
        onClose={() => setLinkModalItem(null)}
        title={linkModalItem ? `Link "${linkModalItem.name}" to Ingredient Master` : 'Link Ingredient'}
        subtitle="Connects this Kitchen item to Menu Recipes, COGS, Purchase Tracking & WhatsApp Bills"
      >
        {linkModalItem ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Select Existing Ingredient Master SKU</Label>
              <select
                value={linkMasterId}
                onChange={(e) => setLinkMasterId(Number(e.target.value))}
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                <option value={0}>— Select Master Ingredient —</option>
                {masterItems.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.standard_quantity} {m.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                fullWidth
                isDisabled={savingLink || linkMasterId <= 0}
                onPress={() => saveKitchenMasterLink(false)}
              >
                {savingLink ? 'Linking...' : 'Link Selected Master SKU'}
              </Button>
              <Button
                variant="outline"
                fullWidth
                isDisabled={savingLink}
                onPress={() => saveKitchenMasterLink(true)}
              >
                {`Create "${linkModalItem.name}" in Menu Master & Auto-Link`}
              </Button>
            </div>
          </div>
        ) : null}
      </AdminModal>

      {/* Update Physical Count Modal */}
      <AdminModal
        isOpen={!!countRow}
        onClose={() => setCountRow(null)}
        title={countRow ? `${countRow.item.iconEmoji} ${countRow.item.name} — Closing Physical Check` : 'Closing Check'}
        subtitle={countRow ? formatThreeTierRelation(countRow.item) : ''}
      >
        {countRow ? (
          <form onSubmit={savePhysicalCount} className="space-y-4">
            <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3 text-xs space-y-1">
              <p className="font-bold text-foreground">
                Available Baseline (Carry + IN):{' '}
                {countRow.availableQty !== null
                  ? formatSealedAndOpenedBreakdown(countRow.item, countRow.availableQty).primaryLabel
                  : '0'}
              </p>
              <p className="text-muted">
                Carryover{' '}
                <strong>
                  {countRow.openingQty !== null
                    ? formatHumanUnitQty(countRow.openingQty, countRow.item.unitLabel)
                    : '0'}
                </strong>
                {' + IN '}
                <strong className="text-success">
                  {formatHumanUnitQty(countRow.purchasedInQty, countRow.item.unitLabel)}
                </strong>
                {' • POS '}
                <strong className="text-accent">
                  {formatHumanUnitQty(countRow.posExpectedUsed ?? 0, countRow.item.unitLabel)}
                </strong>
              </p>
            </div>

            {/* Quick Subtract Used Today from Available Baseline */}
            <div className="rounded-xl border border-accent/30 bg-accent/5 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-bold text-accent">
                  Quick Minus Used Today (−{countRow.item.unitLabel})
                </Label>
                <div className="flex items-center gap-1">
                  {usesSealedOpenedMode(countRow.item.countingMode) && countRow.item.packSize > 1 ? (
                    [1, 5, 10].map((pk) => (
                      <Button
                        key={pk}
                        size="sm"
                        variant="outline"
                        onPress={() => {
                          const prev = Number(usedSubtractInput || 0);
                          applyUsedSubtraction(countRow, String(prev + pk * countRow.item.packSize));
                        }}
                      >
                        −{pk} pk
                      </Button>
                    ))
                  ) : (
                    [1, 5, 10].map((n) => {
                      const step = countRow.item.unitLabel.toLowerCase() === 'g' || countRow.item.unitLabel.toLowerCase() === 'ml' ? n * 100 : n;
                      return (
                        <Button
                          key={n}
                          size="sm"
                          variant="outline"
                          onPress={() => {
                            const prev = Number(usedSubtractInput || 0);
                            applyUsedSubtraction(countRow, String(prev + step));
                          }}
                        >
                          −{step}
                        </Button>
                      );
                    })
                  )}
                </div>
              </div>
              <Input
                type="number"
                step="0.01"
                min="0"
                variant="secondary"
                value={usedSubtractInput}
                onChange={(e) => applyUsedSubtraction(countRow, e.target.value)}
                placeholder={`Enter used ${countRow.item.unitLabel} (e.g. 10 -> subtracts from Stock IN baseline)`}
              />
            </div>

            {usesSealedOpenedMode(countRow.item.countingMode) ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    Sealed {(countRow.item.containerLabel || 'Packs').trim()}
                  </Label>
                  <div className="flex items-center gap-1">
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
                    Open Pack (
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

      {/* Add Stock IN (Sealed Packs + Loose) Modal */}
      <AdminModal
        isOpen={stockInModal}
        onClose={() => setStockInModal(false)}
        title="Add Stock IN (Received)"
        subtitle="Adds incoming sealed packs or weight directly to Running Stock & Purchase Ledger"
      >
        {(() => {
          const selItem = catalog.find((c) => c.id === stockInItemId);
          const selRow = varianceRows.find((v) => v.item.id === stockInItemId);
          const usesPacks = selItem ? usesSealedOpenedMode(selItem.countingMode) : false;
          const packSize = selItem && selItem.packSize > 0 ? selItem.packSize : 1;
          const totalSealed = usesPacks ? Math.max(0, Number(stockInSealed || 0)) : 0;
          const lQty = Math.max(0, Number(stockInLoose || 0));
          const addedTotal = usesPacks
            ? totalSealed * packSize + lQty
            : lQty > 0
              ? lQty
              : totalSealed * packSize;
          const curAvail = selRow?.presentStockQty ?? selRow?.availableQty ?? selRow?.openingQty ?? 0;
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
                        {c.iconEmoji} {c.name} ({usesSealedOpenedMode(c.countingMode) && c.packSize > 1 ? `1 ${(c.containerLabel || 'pack').replace(/s$/, '')} = ${formatHumanUnitQty(c.packSize, c.unitLabel)}` : c.unitLabel})
                      </option>
                    ))}
                </select>
              </div>

              {selItem && usesPacks ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-medium">
                        Sealed {(selItem.containerLabel || 'Packs').trim()}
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
                        Unsealed Packet (+1 Optional)
                      </Label>
                      <Button
                        type="button"
                        variant={stockInUnsealed ? 'primary' : 'outline'}
                        fullWidth
                        onPress={() => setStockInUnsealed((prev) => !prev)}
                      >
                        {stockInUnsealed ? 'YES (+1 Unsealed)' : 'NO (Sealed Only)'}
                      </Button>
                    </div>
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
                    <p className="text-muted">
                      Current Stock: {formatSealedAndOpenedBreakdown(selItem, curAvail).primaryLabel}
                    </p>
                    <p className="font-bold text-foreground tabular-nums">
                      Adding +{formatHumanUnitQty(addedTotal, selItem.unitLabel)} →{' '}
                      <span className="text-success">
                        New: {formatSealedAndOpenedBreakdown(selItem, newAvail).primaryLabel}
                      </span>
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

      {/* Self / Testing / Sample Modal */}
      <AdminModal
        isOpen={internalModal}
        onClose={() => setInternalModal(false)}
        title="Log Self / Testing / Sample Usage"
        subtitle="Deducts non-POS drinks or ingredients from Live Algo Stock so Closing Variance stays accurate"
      >
        <form onSubmit={saveInternalUsage} className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {(['STAFF', 'TESTING', 'SAMPLE', 'WASTAGE'] as KitchenInternalCategory[]).map((cat) => (
              <Button
                key={cat}
                size="sm"
                variant={internalCategory === cat ? 'primary' : 'outline'}
                onPress={() => setInternalCategory(cat)}
              >
                {cat === 'STAFF'
                  ? 'Self / Staff'
                  : cat === 'TESTING'
                    ? 'Testing / Dial-in'
                    : cat === 'SAMPLE'
                      ? 'Customer Sample'
                      : 'Wastage / Spill'}
              </Button>
            ))}
          </div>

          <div className="flex gap-2">
            <Button
              size="sm"
              variant={internalSourceType === 'MENU_ITEM' ? 'primary' : 'outline'}
              onPress={() => setInternalSourceType('MENU_ITEM')}
            >
              By Menu Drink / Food
            </Button>
            <Button
              size="sm"
              variant={internalSourceType === 'INGREDIENT' ? 'primary' : 'outline'}
              onPress={() => setInternalSourceType('INGREDIENT')}
            >
              By Raw Ingredient
            </Button>
          </div>

          {internalSourceType === 'MENU_ITEM' ? (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs font-medium">Menu Item</Label>
                <select
                  value={internalMenuId}
                  onChange={(e) => setInternalMenuId(Number(e.target.value))}
                  aria-label="Menu item for internal usage"
                  className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
                >
                  {menuItems.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.category})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Cups / Qty</Label>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  variant="secondary"
                  value={internalMenuQty}
                  onChange={(e) => setInternalMenuQty(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs font-medium">Kitchen Ingredient</Label>
                <select
                  value={internalKitchenId}
                  onChange={(e) => setInternalKitchenId(e.target.value)}
                  aria-label="Ingredient for internal usage"
                  className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
                >
                  {catalog
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.iconEmoji} {c.name} ({c.unitLabel})
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  Qty ({catalog.find((c) => c.id === internalKitchenId)?.unitLabel || 'pcs'})
                </Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  variant="secondary"
                  value={internalRawQty}
                  onChange={(e) => setInternalRawQty(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs font-medium">Reason / Note (optional)</Label>
            <Input
              type="text"
              variant="secondary"
              value={internalNote}
              onChange={(e) => setInternalNote(e.target.value)}
              placeholder="e.g. Sample iced latte for guest / Espresso dial-in"
            />
          </div>

          <Button type="submit" variant="primary" fullWidth isDisabled={savingInternal}>
            {savingInternal ? 'Logging...' : 'Log Self / Testing / Sample'}
          </Button>
        </form>
      </AdminModal>

      {/* Per-SKU Alert Rule & Supplier Configuration Modal */}
      <AdminModal
        isOpen={!!alertModalRow}
        onClose={() => setAlertModalRow(null)}
        title={alertModalRow ? `🔔 ${alertModalRow.item.name} — Reorder Alert & Supplier` : 'Alert Rule'}
        subtitle="Configure red-flag trigger threshold, sealed-pack alert, and supplier"
      >
        {alertModalRow ? (
          <form onSubmit={saveAlertRule} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  Low Qty Alert ({alertModalRow.item.unitLabel})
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
                <Label className="text-xs font-medium">
                  Sealed Pack Trigger (optional)
                </Label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  variant="secondary"
                  value={alertMinSealedInput}
                  onChange={(e) => setAlertMinSealedInput(e.target.value)}
                  placeholder="e.g. 1 sealed left"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-medium">Preferred Supplier</Label>
              <Input
                type="text"
                variant="secondary"
                value={alertSupplierInput}
                onChange={(e) => setAlertSupplierInput(e.target.value)}
                placeholder="e.g. Amul Dairy / Metro Wholesale"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Priority (Major First Sort)</Label>
                <select
                  value={alertTierInput}
                  onChange={(e) => setAlertTierInput(e.target.value as '1' | '2' | '3')}
                  aria-label="Priority tier"
                  className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
                >
                  <option value="1">Tier 1 — Major Core</option>
                  <option value="2">Tier 2 — Standard</option>
                  <option value="3">Tier 3 — Low / Misc</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alertNotifyEnabled}
                    onChange={(e) => setAlertNotifyEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-border"
                  />
                  <span>Enable Red Flag Alert</span>
                </label>
              </div>
            </div>

            <Button type="submit" variant="primary" fullWidth isDisabled={savingAlert}>
              {savingAlert ? 'Saving...' : 'Save Alert Rule & Supplier'}
            </Button>
          </form>
        ) : null}
      </AdminModal>

      {/* Admin Stock Correction Modal (Reason Mandatory) */}
      <AdminModal
        isOpen={Boolean(correctionRow)}
        onClose={() => setCorrectionRow(null)}
        title={correctionRow ? `Admin Stock Correction — ${correctionRow.item.name}` : 'Admin Stock Correction'}
        subtitle="Directly sets authoritative live balance and writes an immutable audit log entry."
      >
        {correctionRow ? (
          <form onSubmit={saveAdminCorrection} className="space-y-4">
            <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3 text-xs">
              <p className="text-muted">Current Balance</p>
              <p className="font-bold text-foreground mt-0.5">{correctionRow.display.availableLabel}</p>
            </div>

            {correctionRow.trackingType === 'PACKET' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Corrected Sealed Packets</Label>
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
                  <Label className="text-xs font-medium">Unsealed Packet Present?</Label>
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
                  Corrected Weight / Quantity ({correctionRow.item.unitLabel})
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
              <Label className="text-xs font-medium">Mandatory Correction Reason *</Label>
              <Input
                type="text"
                variant="secondary"
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder="e.g. Audit recount — 1 spilled oat milk packet damaged"
                required
              />
            </div>

            <Button type="submit" variant="primary" fullWidth isDisabled={savingCorrection}>
              {savingCorrection ? 'Saving Correction...' : 'Confirm Admin Correction'}
            </Button>
          </form>
        ) : null}
      </AdminModal>
    </div>
  );
}
