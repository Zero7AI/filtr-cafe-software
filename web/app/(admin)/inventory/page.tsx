'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  SearchField,
  Skeleton,
  Switch,
  Table,
  Tabs,
  TextField,
} from '@heroui/react';
import {
  AlertTriangle,
  Download,
  Edit2,
  ExternalLink,
  IndianRupee,
  Link2,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import AdminModal from '@/components/admin/AdminModal';
import { useAdminContext } from '@/components/admin/AdminShell';
import { SkuPriceLineChart } from '@/components/admin/Charts';
import KpiCard from '@/components/admin/KpiCard';
import { useToast } from '@/components/admin/ToastContext';
import {
  BillLedgerRow,
  buildSkuPriceHistoryCsv,
  formatBillCell,
  SkuInterRelationMap,
  SkuPriceHistoryMatrix,
  SkuPriceHistoryRow,
} from '@/lib/domain/inventory';
import { formatInr } from '@/lib/domain/ist';
import { InventoryItem, KitchenInventoryItem, WhatsappMessage } from '@/lib/domain/types';

export default function AdminInventoryPage() {
  const { refreshTick } = useAdminContext();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'MATRIX' | 'LEDGER' | 'WHATSAPP' | 'MASTER'>('MATRIX');
  const [matrixFilter, setMatrixFilter] = useState<'ALL' | 'HIKES' | 'ANOMALIES'>('ALL');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [matrix, setMatrix] = useState<SkuPriceHistoryMatrix>({
    maxBillColumns: 0,
    rows: [],
  });
  const [ledger, setLedger] = useState<BillLedgerRow[]>([]);
  const [totalBillSpend, setTotalBillSpend] = useState(0);
  const [billsCount, setBillsCount] = useState(0);
  const [uniqueSuppliersCount, setUniqueSuppliersCount] = useState(0);
  const [googleSheetsUrl, setGoogleSheetsUrl] = useState(
    'https://docs.google.com/spreadsheets/d/1UsUM0SLdDf4uHXhJuao96Twkd-Eq5Yxl4_VHM_sFw90/edit?gid=0#gid=0'
  );
  const [webhookConfigured, setWebhookConfigured] = useState(false);
  const [waMessages, setWaMessages] = useState<WhatsappMessage[]>([]);
  const [pendingWaCount, setPendingWaCount] = useState(0);
  const [includeDates, setIncludeDates] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [retryingWa, setRetryingWa] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);

  // SKU Drill-down Modal
  const [selectedSku, setSelectedSku] = useState<SkuPriceHistoryRow | null>(null);

  // New Purchase Bill Modal
  const [billModal, setBillModal] = useState(false);
  const [supplierName, setSupplierName] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [billLines, setBillLines] = useState<
    Array<{ item_name: string; quantity: number; unit: string; unit_price: number }>
  >([{ item_name: '', quantity: 1, unit: 'kg', unit_price: 0 }]);

  // Ingredient Master Modal
  const [masterModal, setMasterModal] = useState(false);
  const [editMaster, setEditMaster] = useState<Partial<InventoryItem>>({});
  const [alsoLogPurchase, setAlsoLogPurchase] = useState(false);
  const [masterPurchaseQty, setMasterPurchaseQty] = useState('1');
  const [masterSupplierName, setMasterSupplierName] = useState('Local Market');
  const [skuLinks, setSkuLinks] = useState<SkuInterRelationMap>({});
  const [kitchenCatalog, setKitchenCatalog] = useState<KitchenInventoryItem[]>([]);
  const [linkModalTarget, setLinkModalTarget] = useState<{
    rawName: string;
    sampleUnit: string;
    samplePrice: number;
  } | null>(null);
  const [linkMasterId, setLinkMasterId] = useState<number>(0);
  const [linkKitchenId, setLinkKitchenId] = useState<string>('');
  const [createNewMasterName, setCreateNewMasterName] = useState('');
  const [savingLink, setSavingLink] = useState(false);
  const [syncingKitchenMaster, setSyncingKitchenMaster] = useState(false);

  const categoryChoices = useMemo(() => {
    const defaults = [
      'Produce & Fresh',
      'Dairy & Liquids',
      'Syrups & Sauces',
      'Coffee & Tea',
      'Bakery & Food',
      'Spices & Condiments',
      'Packaging',
      'General',
    ];
    const set = new Set<string>(defaults);
    for (const it of items) {
      if (it.category?.trim()) set.add(it.category.trim());
    }
    if (editMaster.category?.trim()) set.add(editMaster.category.trim());
    return Array.from(set);
  }, [items, editMaster.category]);

  const openNewMasterItemModal = () => {
    setEditMaster({
      name: '',
      category: 'Produce & Fresh',
      unit: 'kg',
      standard_quantity: 1,
      default_price: 0,
      current_stock: 0,
      is_active: true,
    });
    setAlsoLogPurchase(true);
    setMasterPurchaseQty('1');
    setMasterSupplierName('Local Market');
    setMasterModal(true);
  };

  const loadData = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/inventory', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setItems(d.items || []);
        setMatrix(d.skuMatrix || { maxBillColumns: 0, rows: [] });
        setLedger(d.billLedger || []);
        setTotalBillSpend(Number(d.totalBillSpend || 0));
        setBillsCount(Number(d.billsCount || 0));
        setUniqueSuppliersCount(Number(d.uniqueSuppliersCount || 0));
        if (d.googleSheetsUrl) setGoogleSheetsUrl(d.googleSheetsUrl);
        setWebhookConfigured(Boolean(d.googleSheetsWebhookConfigured));
        setWaMessages(d.whatsappMessages || []);
        setPendingWaCount(Number(d.pendingWhatsappCount || 0));
        setSkuLinks(d.skuLinks || {});
        setKitchenCatalog(d.kitchenCatalog || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const openLinkSkuModal = (rawName: string, sampleUnit = '', samplePrice = 0) => {
    const clean = rawName.trim();
    const existingLink = skuLinks[clean.toLowerCase().replace(/\s+/g, ' ')];
    const matchedMaster =
      items.find((i) => i.id === existingLink?.masterItemId) ||
      items.find((i) => i.name.trim().toLowerCase() === clean.toLowerCase());
    const matchedKitchen =
      kitchenCatalog.find((k) => k.id === existingLink?.kitchenItemId) ||
      kitchenCatalog.find((k) => clean.toLowerCase().includes(k.name.trim().toLowerCase()));

    setLinkModalTarget({ rawName: clean, sampleUnit, samplePrice });
    setLinkMasterId(matchedMaster?.id || 0);
    setLinkKitchenId(matchedKitchen?.id || '');
    setCreateNewMasterName(matchedMaster ? '' : matchedKitchen?.name || clean);
  };

  const submitLinkSkuRelation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkModalTarget) return;
    setSavingLink(true);
    try {
      const res = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'linkSkuRelation',
          rawSkuName: linkModalTarget.rawName,
          masterItemId: linkMasterId,
          createNewMasterName: linkMasterId <= 0 ? createNewMasterName.trim() : '',
          kitchenItemId: linkKitchenId,
          sampleUnit: linkModalTarget.sampleUnit,
          samplePrice: linkModalTarget.samplePrice,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `Linked "${linkModalTarget.rawName}" -> ${d.masterItemName || 'Ingredient Master'}`,
          'success'
        );
        setLinkModalTarget(null);
        setSelectedSku(null);
        loadData();
      } else {
        pushToast(d.error || 'Failed to save SKU link', 'error');
      }
    } finally {
      setSavingLink(false);
    }
  };

  const syncKitchenToMasterNow = async () => {
    setSyncingKitchenMaster(true);
    try {
      const res = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'syncKitchenToMaster' }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg =
          Number(d.createdCount || 0) > 0
            ? `Added ${d.createdCount} Kitchen items to Master (${(d.createdNames || []).slice(0, 4).join(', ')})`
            : 'All recipe ingredients are already in Ingredient Master';
        pushToast(msg, 'success');
        loadData();
      } else {
        pushToast(d.error || 'Sync failed', 'error');
      }
    } finally {
      setSyncingKitchenMaster(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const filteredMatrixRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matrix.rows.filter((r) => {
      if (matrixFilter === 'HIKES' && !r.isPriceHike) return false;
      if (matrixFilter === 'ANOMALIES' && !r.hasUnitAnomaly) return false;
      if (!q) return true;
      return (
        r.skuName.toLowerCase().includes(q) ||
        r.bills.some((b) => b.supplierName.toLowerCase().includes(q))
      );
    });
  }, [matrix.rows, matrixFilter, searchQuery]);

  const filteredLedgerRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ledger;
    return ledger.filter(
      (l) =>
        l.orderId.toLowerCase().includes(q) ||
        l.supplierName.toLowerCase().includes(q) ||
        l.matchedSkuName.toLowerCase().includes(q) ||
        l.rawItemName.toLowerCase().includes(q)
    );
  }, [ledger, searchQuery]);

  const filteredMasterItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const syncGoogleSheetNow = async () => {
    setSyncingSheet(true);
    try {
      const res = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'syncGoogleSheet',
          includeDateInCells: includeDates,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(`Synced ${d.count || matrix.rows.length} SKUs to live Google Sheet`, 'success');
      } else {
        pushToast(d.error || 'Sheet sync failed', 'error');
      }
    } finally {
      setSyncingSheet(false);
    }
  };

  const retryWhatsappPending = async () => {
    setRetryingWa(true);
    try {
      const res = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retryWhatsappPending' }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `Processed ${d.processedCount || 0} pending bill(s): ${d.savedCount || 0} saved!`,
          'success'
        );
        loadData();
      } else {
        pushToast(d.error || 'Retry trigger failed', 'error');
      }
    } finally {
      setRetryingWa(false);
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanningReceipt(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const res = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'scanUploadReceipt',
          base64,
          mimeType: file.type || 'image/jpeg',
          filename: file.name,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(
          `AI scanned ${file.name} -> ${d.orderId || 'Saved'}${d.isDuplicate ? ' (duplicate skipped)' : ''}`,
          'success'
        );
        loadData();
      } else {
        pushToast(d.error || 'AI scan failed', 'error');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setScanningReceipt(false);
    }
  };

  const downloadCsv = () => {
    const csv = buildSkuPriceHistoryCsv(matrix, includeDates);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'FILTR_SKU_Price_History.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const createPurchaseBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'createPurchaseBill',
        supplier_name: supplierName,
        notes: billNotes,
        items: billLines.map((l) => ({
          ...l,
          subtotal: l.quantity * l.unit_price,
        })),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      const autoList: string[] = Array.isArray(d.autoCreatedSkus) ? d.autoCreatedSkus : [];
      const extra = autoList.length > 0 ? ` • Added to Master: ${autoList.join(', ')}` : '';
      pushToast(`Purchase bill saved & SKU price history updated${extra}`, 'success');
      setBillModal(false);
      setSupplierName('');
      setBillNotes('');
      setBillLines([{ item_name: '', quantity: 1, unit: 'kg', unit_price: 0 }]);
      loadData();
    } else {
      pushToast(d.error || 'Failed to save bill', 'error');
    }
  };

  const deleteBill = async (orderId: string) => {
    if (!confirm(`Delete purchase bill ${orderId}?`)) return;
    const res = await fetch('/api/admin/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deletePurchaseBill', orderId }),
    });
    if (res.ok) {
      pushToast(`Deleted ${orderId}`, 'success');
      loadData();
    }
  };

  const saveMasterItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsertInventoryItem',
        ...editMaster,
        alsoLogPurchase,
        purchase_qty: Math.max(0.01, Number(masterPurchaseQty || 1)),
        supplier_name: masterSupplierName.trim() || 'Local Market',
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      const suffix = d.loggedOrderId ? ` & logged bill ${d.loggedOrderId}` : '';
      pushToast(`Saved ${editMaster.name}${suffix}`, 'success');
      setMasterModal(false);
      loadData();
    } else {
      pushToast(d.error || 'Failed to save ingredient', 'error');
    }
  };

  const toggleMasterActive = async (item: InventoryItem, isActive: boolean) => {
    const res = await fetch('/api/admin/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'toggleInventoryItem',
        id: item.id,
        is_active: isActive,
      }),
    });
    if (res.ok) {
      pushToast(`${item.name}: ${isActive ? 'Active' : 'Inactive'}`, 'success');
      loadData();
    }
  };

  const deleteMasterItem = async (it: InventoryItem) => {
    if (!confirm(`Delete "${it.name}" from Item Master?`)) return;
    const res = await fetch('/api/admin/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deleteInventoryItem',
        id: it.id,
        forceUnlink: false,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.status === 409 && d.requiresConfirm) {
      if (
        !confirm(
          `"${it.name}" is used in ${d.linkedRecipesCount} menu recipe(s). Unlink from those recipes and permanently delete it from Item Master?`
        )
      ) {
        return;
      }
      const forceRes = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'deleteInventoryItem',
          id: it.id,
          forceUnlink: true,
        }),
      });
      const fd = await forceRes.json().catch(() => ({}));
      if (forceRes.ok) {
        pushToast(
          `Deleted ${it.name} & unlinked ${fd.unlinkedRecipes || 0} recipe(s)`,
          'success'
        );
        loadData();
      } else {
        pushToast(fd.error || 'Failed to delete ingredient', 'error');
      }
      return;
    }

    if (res.ok) {
      pushToast(`Deleted ${it.name} from Item Master`, 'success');
      loadData();
    } else {
      pushToast(d.error || 'Failed to delete ingredient', 'error');
    }
  };

  const billColsCount = Math.max(1, matrix.maxBillColumns);
  const hikeCount = matrix.rows.filter((r) => r.isPriceHike).length;
  const anomalyCount = matrix.rows.filter((r) => r.hasUnitAnomaly).length;

  return (
    <div className="space-y-5">
      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Total Logged Procurement"
          value={formatInr(totalBillSpend)}
          subtitle={`${billsCount} bills • ${uniqueSuppliersCount} suppliers`}
          icon={<IndianRupee className="h-4 w-4" />}
        />
        <KpiCard
          label="Tracked SKUs & Price Hikes"
          value={`${matrix.rows.length} SKUs`}
          subtitle={`${hikeCount} SKUs up vs first bill`}
          badgeText={hikeCount > 0 ? `${hikeCount} Hikes` : 'Prices Stable'}
          badgeColor={hikeCount > 0 ? 'danger' : 'success'}
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <KpiCard
          label="CHECK UNIT Flags"
          value={String(anomalyCount)}
          subtitle=">3x / <0.3x unit jump excluded from %"
          badgeColor={anomalyCount > 0 ? 'warning' : 'success'}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <KpiCard
          label="WhatsApp Receipt Bot"
          value={pendingWaCount > 0 ? `${pendingWaCount} Pending` : 'Healthy'}
          subtitle={`${waMessages.length} recent webhook logs`}
          badgeColor={pendingWaCount > 0 ? 'danger' : 'success'}
          icon={<MessageSquare className="h-4 w-4" />}
        />
      </div>

      {/* Action Banner Card */}
      <Card className="border border-success/30">
        <Card.Content className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-success">
              Purchase Tracking • Live Google Sheets & Excel Matrix
            </p>
            <p className="text-xs text-muted mt-0.5">
              Click any SKU row in the matrix to inspect its full bill-by-bill rate trajectory.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a href={googleSheetsUrl} target="_blank" rel="noopener noreferrer">
              <Button size="sm" variant="primary">
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Live Sheet</span>
              </Button>
            </a>

            <a href={`/api/admin/inventory/export-xlsx?includeDates=${includeDates}`}>
              <Button size="sm" variant="outline">
                <Download className="h-3.5 w-3.5 text-success" />
                <span>Excel (.xlsx)</span>
              </Button>
            </a>

            <Button size="sm" variant="outline" onPress={downloadCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              isDisabled={!webhookConfigured || syncingSheet}
              onPress={syncGoogleSheetNow}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingSheet ? 'animate-spin' : ''}`} />
              <span>{syncingSheet ? 'Syncing...' : 'Sync Sheet'}</span>
            </Button>

            <label className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-400 cursor-pointer hover:bg-amber-500/25 transition">
              <Upload className="h-3.5 w-3.5" />
              <span>{scanningReceipt ? 'AI Scanning...' : 'Scan Bill (Photo / PDF)'}</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={scanningReceipt}
                onChange={handleReceiptUpload}
                className="hidden"
              />
            </label>

            <Button size="sm" variant="outline" onPress={openNewMasterItemModal}>
              <Package className="h-3.5 w-3.5 text-accent" />
              <span>Add Item</span>
            </Button>

            <Button size="sm" variant="primary" onPress={() => setBillModal(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Bill</span>
            </Button>
          </div>
        </Card.Content>
      </Card>

      {/* Tabs + Search + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          selectedKey={tab}
          onSelectionChange={(k) => setTab(String(k) as typeof tab)}
          variant="secondary"
          className="w-auto"
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label="Purchase tracking tabs">
              <Tabs.Tab id="MATRIX" className="text-xs px-3.5">
                SKU Price History ({matrix.rows.length})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="LEDGER" className="text-xs px-3.5">
                Bill Ledger ({ledger.length})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="WHATSAPP" className="text-xs px-3.5">
                WhatsApp Bot{pendingWaCount > 0 ? ` (${pendingWaCount})` : ''}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="MASTER" className="text-xs px-3.5">
                Ingredient Master ({items.length})
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        <div className="flex flex-wrap items-center gap-3">
          {tab === 'MATRIX' && (
            <>
              <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-0.5">
                {(
                  [
                    ['ALL', 'All'],
                    ['HIKES', `Hikes (${hikeCount})`],
                    ['ANOMALIES', `Check Unit (${anomalyCount})`],
                  ] as const
                ).map(([k, lbl]) => (
                  <Button
                    key={k}
                    size="sm"
                    variant={matrixFilter === k ? 'primary' : 'ghost'}
                    onPress={() => setMatrixFilter(k)}
                  >
                    {lbl}
                  </Button>
                ))}
              </div>
              <Switch isSelected={includeDates} onChange={setIncludeDates} size="sm">
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Label className="text-xs font-medium">Dates in Cells</Label>
                </Switch.Content>
              </Switch>
            </>
          )}

          {tab === 'MASTER' && (
            <Button size="sm" variant="outline" onPress={openNewMasterItemModal}>
              <Plus className="h-3.5 w-3.5 text-accent" />
              <span>Add Item</span>
            </Button>
          )}

          <SearchField
            value={searchQuery}
            onChange={setSearchQuery}
            variant="secondary"
            className="w-full sm:w-72"
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="Search SKU or supplier..." />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'MATRIX' ? (
        <Card className="border border-border/80">
          <Card.Content className="p-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="SKU Price History matrix">
                  <Table.Header>
                    <Table.Column isRowHeader>SKU Name</Table.Column>
                    <Table.Column>Unit / Weight</Table.Column>
                    <Table.Column className="text-right">Latest Price</Table.Column>
                    <Table.Column>vs First %</Table.Column>
                    {Array.from({ length: billColsCount }, (_, i) => (
                      <Table.Column key={i}>Bill {i + 1}</Table.Column>
                    ))}
                  </Table.Header>
                  <Table.Body
                    renderEmptyState={() => (
                      <div className="py-10 text-center text-xs text-muted">
                        No SKU pricing entries match this filter
                      </div>
                    )}
                  >
                    {filteredMatrixRows.map((r) => {
                      const pct = r.priceChangeVsFirstPct;
                      const pctText =
                        pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%` : '0.0%';
                      return (
                        <Table.Row
                          key={r.skuName}
                          id={r.skuName}
                          className="cursor-pointer"
                          onAction={() => setSelectedSku(r)}
                        >
                          <Table.Cell className="font-semibold whitespace-nowrap">
                            {r.skuName}
                          </Table.Cell>
                          <Table.Cell className="text-xs text-muted whitespace-nowrap">
                            {r.unitWeightLabel}
                          </Table.Cell>
                          <Table.Cell className="text-right font-bold tabular-nums whitespace-nowrap">
                            {formatInr(r.latestPrice, 2)}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap">
                            <Chip
                              size="sm"
                              variant="soft"
                              color={
                                pct !== null && pct > 0
                                  ? 'danger'
                                  : pct !== null && pct < 0
                                    ? 'success'
                                    : 'default'
                              }
                            >
                              {pctText}
                            </Chip>
                          </Table.Cell>
                          {Array.from({ length: billColsCount }, (_, idx) => {
                            const b = r.bills[idx];
                            return (
                              <Table.Cell
                                key={idx}
                                className={`font-mono text-xs whitespace-nowrap ${
                                  b?.isUnitAnomaly ? 'text-warning font-bold' : 'text-muted'
                                }`}
                              >
                                {b ? formatBillCell(b, includeDates) : '—'}
                              </Table.Cell>
                            );
                          })}
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          </Card.Content>
        </Card>
      ) : tab === 'LEDGER' ? (
        <Card className="border border-border/80">
          <Card.Content className="p-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Purchase bill ledger">
                  <Table.Header>
                    <Table.Column isRowHeader>Bill ID</Table.Column>
                    <Table.Column>Date</Table.Column>
                    <Table.Column>Supplier</Table.Column>
                    <Table.Column>Raw Item</Table.Column>
                    <Table.Column>Matched SKU</Table.Column>
                    <Table.Column>Qty</Table.Column>
                    <Table.Column className="text-right">Total</Table.Column>
                    <Table.Column className="text-right">Normalized</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column className="text-right">Action</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredLedgerRows.map((row, idx) => (
                      <Table.Row key={`${row.orderId}-${idx}`} id={`${row.orderId}-${idx}`}>
                        <Table.Cell className="font-mono text-xs font-bold text-accent whitespace-nowrap">
                          {row.orderId}
                        </Table.Cell>
                        <Table.Cell className="text-xs text-muted whitespace-nowrap">
                          {row.dateFormatted}
                        </Table.Cell>
                        <Table.Cell className="text-xs whitespace-nowrap">{row.supplierName}</Table.Cell>
                        <Table.Cell className="text-xs text-muted">{row.rawItemName}</Table.Cell>
                        <Table.Cell className="text-xs font-semibold">{row.matchedSkuName}</Table.Cell>
                        <Table.Cell className="text-xs whitespace-nowrap tabular-nums">
                          {row.quantity} {row.unit}
                        </Table.Cell>
                        <Table.Cell className="text-right text-xs font-semibold tabular-nums whitespace-nowrap">
                          {formatInr(row.subtotal, 2)}
                        </Table.Cell>
                        <Table.Cell className="text-right text-xs font-bold tabular-nums whitespace-nowrap">
                          {formatInr(row.normalizedPrice, 2)}
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap">
                          <Chip
                            size="sm"
                            variant="soft"
                            color={
                              row.statusLabel === 'CHECK UNIT'
                                ? 'warning'
                                : row.statusLabel === 'HARDWARE / EXCLUDED'
                                  ? 'default'
                                  : 'success'
                            }
                          >
                            {row.statusLabel}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              onPress={() =>
                                openLinkSkuModal(
                                  row.rawItemName,
                                  row.unit,
                                  row.unitPrice || row.normalizedPrice
                                )
                              }
                              aria-label={`Link ${row.rawItemName} to Master & Kitchen`}
                            >
                              <Link2 className="h-3.5 w-3.5 text-accent" />
                            </Button>
                            <Button
                              isIconOnly
                              size="sm"
                              variant="danger-soft"
                              onPress={() => deleteBill(row.orderId)}
                              aria-label="Delete purchase bill"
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
      ) : tab === 'WHATSAPP' ? (
        <div className="space-y-4">
          {pendingWaCount > 0 && (
            <Card className="border border-warning/40 bg-warning-soft">
              <Card.Content className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-warning">
                    {pendingWaCount} WhatsApp Bill(s) Waiting for Retry
                  </p>
                  <p className="text-xs text-muted">
                    Once Gemini API access is healthy, trigger automatic reprocessing for queued bills.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={retryingWa}
                  onPress={retryWhatsappPending}
                >
                  {retryingWa ? 'Retrying...' : 'Retry Pending Bills'}
                </Button>
              </Card.Content>
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {waMessages.map((m) => (
              <Card key={m.id} className="border border-border/80">
                <Card.Content className="p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">
                      {m.from_number} • {m.message_type}
                    </span>
                    <Chip
                      size="sm"
                      variant="soft"
                      color={
                        m.status === 'saved' || m.status === 'PROCESSED'
                          ? 'success'
                          : m.status === 'retry_pending' || m.status === 'config_error'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {m.status}
                    </Chip>
                  </div>
                  <p className="text-muted">{m.message_body || '(Media attachment)'}</p>
                  {m.inventory_order_id ? (
                    <p className="text-success font-mono font-semibold">
                      Linked Bill: {m.inventory_order_id}
                    </p>
                  ) : null}
                  {m.error_message ? (
                    <p className="text-danger">{m.error_message}</p>
                  ) : null}
                </Card.Content>
              </Card>
            ))}
          </div>
        </div>
      ) : (
        <Card className="border border-border/80">
          <Card.Content className="p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator bg-surface-secondary/40 px-3 py-2">
              <p className="text-xs text-muted">
                Missing Honey, Cinnamon, Banana, or sauces in Menu Recipes? Sync directly from Kitchen Catalog.
              </p>
              <Button
                size="sm"
                variant="outline"
                isDisabled={syncingKitchenMaster}
                onPress={syncKitchenToMasterNow}
              >
                <Link2 className="h-3.5 w-3.5 text-accent" />
                <span>
                  {syncingKitchenMaster ? 'Syncing...' : 'Sync Kitchen Ingredients -> Master'}
                </span>
              </Button>
            </div>
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Ingredient master catalog">
                  <Table.Header>
                    <Table.Column isRowHeader>Ingredient Name</Table.Column>
                    <Table.Column>Category</Table.Column>
                    <Table.Column>Standard Pack</Table.Column>
                    <Table.Column className="text-right">Stock</Table.Column>
                    <Table.Column className="text-right">Default Rate</Table.Column>
                    <Table.Column>Active</Table.Column>
                    <Table.Column className="text-right">Actions</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredMasterItems.map((it) => (
                      <Table.Row key={it.id} id={String(it.id)}>
                        <Table.Cell className="font-semibold">{it.name}</Table.Cell>
                        <Table.Cell className="text-xs text-muted">{it.category}</Table.Cell>
                        <Table.Cell className="text-xs tabular-nums">
                          {it.standard_quantity} {it.unit}
                        </Table.Cell>
                        <Table.Cell
                          className={`text-right text-xs font-semibold tabular-nums ${
                            Number(it.current_stock ?? 0) <= 0 ? 'text-danger' : 'text-foreground'
                          }`}
                        >
                          {(() => {
                            const packs = Math.round(Number(it.current_stock ?? 0) * 100) / 100;
                            const std = Number(it.standard_quantity || 1);
                            const totalQty = Math.round(packs * std * 100) / 100;
                            if (std === 1) {
                              return `${packs} ${it.unit}`;
                            }
                            return (
                              <div className="leading-tight">
                                <div>{packs} pks</div>
                                <div className="text-[10px] font-normal text-muted">
                                  ({totalQty} {it.unit})
                                </div>
                              </div>
                            );
                          })()}
                        </Table.Cell>
                        <Table.Cell className="text-right font-bold tabular-nums text-accent">
                          {formatInr(it.default_price, 2)}
                        </Table.Cell>
                        <Table.Cell>
                          <Switch
                            isSelected={it.is_active}
                            onChange={(val) => toggleMasterActive(it, val)}
                            size="sm"
                            aria-label={`Toggle ${it.name}`}
                          >
                            <Switch.Content>
                              <Switch.Control>
                                <Switch.Thumb />
                              </Switch.Control>
                            </Switch.Content>
                          </Switch>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              onPress={() => {
                                setAlsoLogPurchase(false);
                                setMasterPurchaseQty('1');
                                setMasterSupplierName('Local Market');
                                setEditMaster(it);
                                setMasterModal(true);
                              }}
                              aria-label={`Edit ${it.name}`}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              className="text-danger"
                              onPress={() => deleteMasterItem(it)}
                              aria-label={`Delete ${it.name}`}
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

      {/* SKU Drill-down Price Trajectory Modal */}
      <AdminModal
        isOpen={!!selectedSku}
        onClose={() => setSelectedSku(null)}
        title={selectedSku ? `SKU Trajectory — ${selectedSku.skuName}` : 'SKU Trajectory'}
        subtitle={
          selectedSku
            ? `${selectedSku.unitWeightLabel} • Latest: ${formatInr(selectedSku.latestPrice, 2)}`
            : ''
        }
        size="lg"
      >
        {selectedSku ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator bg-surface-secondary/40 px-3 py-2">
              <p className="text-xs text-muted">
                Not merged with the right Master ingredient or Kitchen item?
              </p>
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  openLinkSkuModal(
                    selectedSku.skuName,
                    selectedSku.unitWeightLabel,
                    selectedSku.latestPrice
                  )
                }
              >
                <Link2 className="h-3.5 w-3.5 text-accent" />
                <span>Link SKU to Master & Kitchen</span>
              </Button>
            </div>
            <SkuPriceLineChart
              data={selectedSku.bills
                .filter((b) => !b.isUnitAnomaly)
                .map((b) => ({
                  label: `B${b.billIndex} (${b.dateLabel})`,
                  price: b.price,
                }))}
              height={220}
            />

            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="SKU bill points">
                  <Table.Header>
                    <Table.Column isRowHeader>Bill #</Table.Column>
                    <Table.Column>Date</Table.Column>
                    <Table.Column>Supplier</Table.Column>
                    <Table.Column>Order ID</Table.Column>
                    <Table.Column className="text-right">Normalized Rate</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {selectedSku.bills.map((b) => (
                      <Table.Row key={b.billIndex} id={String(b.billIndex)}>
                        <Table.Cell className="font-semibold">Bill {b.billIndex}</Table.Cell>
                        <Table.Cell className="text-xs text-muted">{b.dateLabel}</Table.Cell>
                        <Table.Cell className="text-xs">{b.supplierName}</Table.Cell>
                        <Table.Cell className="font-mono text-xs text-muted">{b.orderId}</Table.Cell>
                        <Table.Cell className="text-right font-bold tabular-nums">
                          {b.isUnitAnomaly ? (
                            <Chip size="sm" variant="soft" color="warning">
                              CHECK UNIT ({formatInr(b.price, 2)})
                            </Chip>
                          ) : (
                            formatInr(b.price, 2)
                          )}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          </div>
        ) : null}
      </AdminModal>

      {/* New Purchase Bill Modal */}
      <AdminModal
        isOpen={billModal}
        onClose={() => setBillModal(false)}
        title="Record Purchase Bill"
        subtitle="Updates Bill Ledger and recalculates SKU Price History"
        size="lg"
      >
        <form onSubmit={createPurchaseBill} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField value={supplierName} onChange={setSupplierName} isRequired fullWidth>
              <Label className="text-xs font-medium">Supplier Name</Label>
              <Input variant="secondary" placeholder="e.g. Amrapur Dairy" />
            </TextField>
            <TextField value={billNotes} onChange={setBillNotes} fullWidth>
              <Label className="text-xs font-medium">Notes / Invoice #</Label>
              <Input variant="secondary" placeholder="Bill # / Date" />
            </TextField>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <Label className="text-xs font-medium">Bill Line Items</Label>
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  setBillLines((prev) => [
                    ...prev,
                    { item_name: '', quantity: 1, unit: 'kg', unit_price: 0 },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Line
              </Button>
            </div>

            <div className="grid grid-cols-12 gap-2 px-1 text-[11px] font-semibold text-muted">
              <span className="col-span-5">Ingredient (existing or new)</span>
              <span className="col-span-2">Qty</span>
              <span className="col-span-2">Unit</span>
              <span className="col-span-2">Rate (₹)</span>
              <span className="col-span-1" />
            </div>

            {billLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <Input
                  type="text"
                  list="inv-names"
                  variant="secondary"
                  value={line.item_name}
                  onChange={(e) =>
                    setBillLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, item_name: e.target.value } : l))
                    )
                  }
                  placeholder="e.g. Banana, Onion, Honey Cinnamon"
                  required
                  className="col-span-5 text-xs"
                />
                <Input
                  type="number"
                  step="0.01"
                  variant="secondary"
                  value={String(line.quantity)}
                  onChange={(e) =>
                    setBillLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, quantity: Number(e.target.value) } : l
                      )
                    )
                  }
                  className="col-span-2 text-xs tabular-nums"
                />
                <select
                  value={line.unit}
                  onChange={(e) =>
                    setBillLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, unit: e.target.value } : l))
                    )
                  }
                  aria-label="Bill line unit"
                  className="col-span-2 rounded-xl border border-border bg-surface-secondary px-2 py-2 text-xs text-foreground"
                >
                  {['kg', 'g', 'L', 'ml', 'pcs', 'pack'].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  step="0.01"
                  variant="secondary"
                  value={String(line.unit_price)}
                  onChange={(e) =>
                    setBillLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, unit_price: Number(e.target.value) } : l
                      )
                    )
                  }
                  placeholder="Rate"
                  className="col-span-2 text-xs tabular-nums"
                />
                <Button
                  isIconOnly
                  size="sm"
                  variant="danger-soft"
                  isDisabled={billLines.length <= 1}
                  onPress={() =>
                    setBillLines((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="Remove line"
                  className="col-span-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            <datalist id="inv-names">
              {items.map((it) => (
                <option key={it.id} value={it.name} />
              ))}
            </datalist>
            <p className="text-[11px] text-muted">
              Missing items (like Banana, Onion, or Honey Cinnamon) are automatically created in Ingredient Master & Recipes when saved.
            </p>
          </div>

          <Button type="submit" variant="primary" fullWidth>
            Save Purchase Bill (Total:{' '}
            {formatInr(
              billLines.reduce((s, l) => s + l.quantity * l.unit_price, 0)
            )}
            )
          </Button>
        </form>
      </AdminModal>

      {/* Master SKU / Quick Add Item Modal */}
      <AdminModal
        isOpen={masterModal}
        onClose={() => setMasterModal(false)}
        title={editMaster.id ? 'Edit Ingredient Master SKU' : 'Add New Item / Ingredient'}
        subtitle={
          editMaster.id
            ? 'Changes sync automatically to Menu Recipes, COGS, Price History & Kitchen Stock'
            : 'Adds item to Master & Recipes, and optionally logs your manual purchase price'
        }
      >
        <form onSubmit={saveMasterItem} className="space-y-3">
          <TextField
            value={editMaster.name || ''}
            onChange={(v) => setEditMaster({ ...editMaster, name: v })}
            isRequired
            fullWidth
          >
            <Label className="text-xs font-medium">Item / Ingredient Name</Label>
            <Input variant="secondary" placeholder="e.g. Banana, Onion, Honey Cinnamon" />
          </TextField>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Category</Label>
              <select
                value={editMaster.category || 'Produce & Fresh'}
                onChange={(e) => setEditMaster({ ...editMaster, category: e.target.value })}
                aria-label="Ingredient category"
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                {categoryChoices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Unit</Label>
              <select
                value={editMaster.unit || 'kg'}
                onChange={(e) => setEditMaster({ ...editMaster, unit: e.target.value })}
                aria-label="Ingredient unit"
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                {['kg', 'g', 'L', 'ml', 'pcs', 'slices', 'serving'].map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Standard Pack Size</Label>
              <Input
                type="number"
                step="0.01"
                variant="secondary"
                fullWidth
                value={String(editMaster.standard_quantity ?? 1)}
                onChange={(e) =>
                  setEditMaster({ ...editMaster, standard_quantity: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Rate per Pack (₹)</Label>
              <Input
                type="number"
                step="0.01"
                variant="secondary"
                fullWidth
                value={String(editMaster.default_price ?? 0)}
                onChange={(e) =>
                  setEditMaster({ ...editMaster, default_price: Number(e.target.value) })
                }
              />
            </div>
          </div>

          {editMaster.id ? (
            <div className="space-y-1">
              <Label className="text-xs font-medium">Current Stock (packs)</Label>
              <Input
                type="number"
                step="0.01"
                variant="secondary"
                fullWidth
                value={String(editMaster.current_stock ?? 0)}
                onChange={(e) =>
                  setEditMaster({ ...editMaster, current_stock: Number(e.target.value) })
                }
              />
              {Number(editMaster.standard_quantity || 1) !== 1 && (
                <p className="text-[11px] text-muted tabular-nums">
                  ={' '}
                  {Math.round(
                    Number(editMaster.current_stock ?? 0) *
                      Number(editMaster.standard_quantity || 1) *
                      100
                  ) / 100}{' '}
                  {editMaster.unit || 'pcs'} total usable
                </p>
              )}
            </div>
          ) : null}

          <div className="rounded-xl border border-separator bg-surface-secondary/40 p-3 space-y-2.5">
              <Switch
                isSelected={alsoLogPurchase}
                onChange={setAlsoLogPurchase}
                size="sm"
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Label className="text-xs font-medium">
                    Also log manual purchase into Price History & Stock
                  </Label>
                </Switch.Content>
              </Switch>

              {alsoLogPurchase && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">
                      Qty Bought ({editMaster.unit || 'kg'})
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      variant="secondary"
                      fullWidth
                      value={masterPurchaseQty}
                      onChange={(e) => setMasterPurchaseQty(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Supplier / Source</Label>
                    <Input
                      type="text"
                      variant="secondary"
                      fullWidth
                      value={masterSupplierName}
                      onChange={(e) => setMasterSupplierName(e.target.value)}
                      placeholder="e.g. Local Market"
                    />
                  </div>
                </div>
              )}
            </div>

          <Switch
            isSelected={editMaster.is_active !== false}
            onChange={(v) => setEditMaster({ ...editMaster, is_active: v })}
            size="sm"
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label className="text-xs font-medium">Active Ingredient</Label>
            </Switch.Content>
          </Switch>

          <Button type="submit" variant="primary" fullWidth>
            {editMaster.id ? 'Save Master SKU' : 'Save Item'}
          </Button>
        </form>
      </AdminModal>

      <AdminModal
        isOpen={!!linkModalTarget}
        onClose={() => setLinkModalTarget(null)}
        title="Link Bill SKU -> Ingredient Master & Kitchen"
        subtitle={
          linkModalTarget
            ? `Raw Bill Item: "${linkModalTarget.rawName}"`
            : 'Map variant names so Bills, Price History, Menu Recipes & Kitchen Stock stay synced'
        }
      >
        {linkModalTarget ? (
          <form onSubmit={submitLinkSkuRelation} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Map to Existing Ingredient Master</Label>
              <select
                value={linkMasterId}
                onChange={(e) => setLinkMasterId(Number(e.target.value))}
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                <option value={0}>+ Create New Master Ingredient Below</option>
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.standard_quantity} {it.unit})
                  </option>
                ))}
              </select>
            </div>

            {linkMasterId <= 0 ? (
              <TextField
                value={createNewMasterName}
                onChange={setCreateNewMasterName}
                isRequired
                fullWidth
              >
                <Label className="text-xs font-medium">
                  New Ingredient Master Name (used in Menu Recipes & SKU History)
                </Label>
                <Input variant="secondary" placeholder="e.g. Honey" />
              </TextField>
            ) : null}

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Also Link to Kitchen Inventory Item (Optional)</Label>
              <select
                value={linkKitchenId}
                onChange={(e) => setLinkKitchenId(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                <option value="">— No Kitchen Link —</option>
                {kitchenCatalog.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.iconEmoji} {k.name} ({k.packSize} {k.unitLabel})
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="primary" fullWidth isDisabled={savingLink}>
              {savingLink ? 'Saving Link...' : 'Save Inter-Relation & Refresh'}
            </Button>
          </form>
        ) : null}
      </AdminModal>
    </div>
  );
}
