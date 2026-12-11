'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Cloud,
  Coffee,
  Flame,
  Info,
  LayoutDashboard,
  Maximize2,
  Menu,
  Mic,
  Minus,
  Package,
  PackagePlus,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Smartphone,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { formatIstTime } from '@/lib/domain/ist';
import { KITCHEN_SECTIONS, type KitchenReorderRecommendation } from '@/lib/domain/kitchen';
import type {
  KdsQueueUnitItem,
  KitchenInventoryItem,
  KitchenSectionId,
  MenuItem,
  OrderWithItems,
  StaffRosterMember,
} from '@/lib/domain/types';

type PrimaryTab = 'BILLING' | 'ORDERS' | 'KDS' | 'INVENTORY';
type SecondaryScreen = 'DASHBOARD' | 'ITEM_MASTER' | 'SETTINGS' | null;
type InventorySubTab = 'ADMIN_STOCK' | 'STOCK_IN' | 'CLOSING';
type OrderFilter = 'ALL' | 'UNCOMPLETED' | 'PAID' | 'UNPAID' | 'COMPLETED';

interface CartEntry {
  item: MenuItem;
  quantity: number;
}

interface KitchenV2Row {
  item: KitchenInventoryItem;
  trackingType: 'PACKET' | 'WEIGHT';
  currentBalance: {
    skuId: string;
    trackingType: 'PACKET' | 'WEIGHT';
    sealedQty: number;
    unsealedQty: 0 | 1;
    weightQty: number;
    unitLabel: string;
    lastUpdatedAt: number;
    lastUpdatedBy: string;
  };
  display: {
    typeLabel: 'Packet' | 'Weight';
    sealedLabel: string;
    unsealedLabel: string;
    availableLabel: string;
  };
  isLowStock?: boolean;
}

interface OverviewSnapshot {
  kpis?: {
    grossRevenue?: number;
    paidRevenue?: number;
    unpaidRevenue?: number;
    cashRevenue?: number;
    upiRevenue?: number;
    totalOrders?: number;
    unpaidCount?: number;
    avgOrderValue?: number;
    activeKdsCount?: number;
  };
  topItems?: Array<{ name: string; quantity: number; revenue: number }>;
  kitchen?: {
    openingStatus?: string;
    openingBy?: string;
    closingStatus?: string;
    closingBy?: string;
    reorderCount?: number;
  };
}

interface StockInDraft {
  sealed: number;
  weight: string;
  inputUnit: string;
}

interface ClosingDraft {
  sealed: number;
  hasUnsealed: boolean;
  weight: string;
  touched: boolean;
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function getWeightUnitOptions(baseUnit: string): string[] {
  const lower = (baseUnit || '').trim().toLowerCase();
  if (lower === 'g' || lower === 'gm' || lower === 'grams') return ['g', 'kg'];
  if (lower === 'kg') return ['kg', 'g'];
  if (lower === 'ml') return ['ml', 'L'];
  if (lower === 'l' || lower === 'liter' || lower === 'liters') return ['L', 'ml'];
  return [baseUnit || 'pcs'];
}

function formatShortOrderId(orderId: string): string {
  const parts = String(orderId || '').split('-');
  return parts.length >= 3 ? `#${parts[parts.length - 1]}` : orderId;
}

function formatInr(val: number): string {
  return `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;
}

export default function MobileAppSimulator() {
  // Desktop simulator controls
  const [isStaffMode, setIsStaffMode] = useState(false);
  const [viewportMode, setViewportMode] = useState<'PHONE' | 'WIDE'>('PHONE');

  // Navigation inside the phone
  const [activeTab, setActiveTab] = useState<PrimaryTab>('BILLING');
  const [secondaryScreen, setSecondaryScreen] = useState<SecondaryScreen>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [phoneToast, setPhoneToast] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Live data states
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);

  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);

  const [kdsQueue, setKdsQueue] = useState<KdsQueueUnitItem[]>([]);
  const [kdsRoster, setKdsRoster] = useState<StaffRosterMember[]>([]);
  const [kdsLoading, setKdsLoading] = useState(true);
  const [kdsPaidOnly, setKdsPaidOnly] = useState(false);
  const [selectedBarista, setSelectedBarista] = useState('Barista');

  const [overview, setOverview] = useState<OverviewSnapshot | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [kitchenDateKey, setKitchenDateKey] = useState('');
  const [kitchenRows, setKitchenRows] = useState<KitchenV2Row[]>([]);
  const [reorders, setReorders] = useState<KitchenReorderRecommendation[]>([]);
  const [kitchenLoading, setKitchenLoading] = useState(true);

  // Billing (POS) state
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [cart, setCart] = useState<Record<number, CartEntry>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'UNPAID'>('UPI');
  const [placingOrder, setPlacingOrder] = useState(false);

  // Orders state
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('UNCOMPLETED');
  const [orderSearch, setOrderSearch] = useState('');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  // Inventory state
  const [invSubTab, setInvSubTab] = useState<InventorySubTab>('ADMIN_STOCK');
  const [invSection, setInvSection] = useState<'ALL' | KitchenSectionId>('ALL');
  const [invSearch, setInvSearch] = useState('');
  const [stockInDrafts, setStockInDrafts] = useState<Record<string, StockInDraft>>({});
  const [closingDrafts, setClosingDrafts] = useState<Record<string, ClosingDraft>>({});
  const [submittingInv, setSubmittingInv] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<KitchenV2Row | null>(null);
  const [corrSealed, setCorrSealed] = useState('0');
  const [corrUnsealed, setCorrUnsealed] = useState(false);
  const [corrWeight, setCorrWeight] = useState('0');
  const [corrReason, setCorrReason] = useState('');

  // Item Master state
  const [itemMasterSearch, setItemMasterSearch] = useState('');
  const [togglingItemId, setTogglingItemId] = useState<number | null>(null);

  // Settings state
  const [autoRefresh, setAutoRefresh] = useState(true);

  const showToast = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setPhoneToast({ text, type });
  }, []);

  useEffect(() => {
    if (!phoneToast) return;
    const t = setTimeout(() => setPhoneToast(null), 3000);
    return () => clearTimeout(t);
  }, [phoneToast]);

  // Switch inventory sub-tab cleanly when toggling Admin/Staff mode
  useEffect(() => {
    if (isStaffMode) {
      setSecondaryScreen(null);
      if (invSubTab === 'ADMIN_STOCK') {
        setInvSubTab('STOCK_IN');
      }
    } else {
      if (invSubTab !== 'ADMIN_STOCK' && activeTab !== 'INVENTORY') {
        setInvSubTab('ADMIN_STOCK');
      }
    }
  }, [isStaffMode, invSubTab, activeTab]);

  // Fetchers
  const loadMenu = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/menu', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setMenuItems(data.menuItems || []);
      }
    } finally {
      setMenuLoading(false);
    }
  }, []);

  const loadOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/orders?range=TODAY', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders || []);
      }
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const loadKds = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/kds?paidOnly=${kdsPaidOnly}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setKdsQueue(data.queue || []);
        const activeRoster: StaffRosterMember[] = data.roster || [];
        setKdsRoster(activeRoster);
        if (activeRoster.length > 0) {
          setSelectedBarista((prev) =>
            prev === 'Barista' ? activeRoster[0].name : prev
          );
        }
      }
    } finally {
      setKdsLoading(false);
    }
  }, [kdsPaidOnly]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await fetch('/api/admin/overview?range=TODAY', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setOverview(data);
      }
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadKitchen = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/kitchen', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setKitchenDateKey(data.dateKey || '');
        const rows: KitchenV2Row[] = data.v2State?.rows || [];
        setKitchenRows(rows);
        setReorders(data.reorderRecommendations || []);
        setClosingDrafts((prev) => {
          const next = { ...prev };
          for (const r of rows) {
            if (!next[r.item.id] || !next[r.item.id].touched) {
              next[r.item.id] = {
                sealed: r.currentBalance.sealedQty,
                hasUnsealed: r.currentBalance.unsealedQty === 1,
                weight: String(r.currentBalance.weightQty || 0),
                touched: false,
              };
            }
          }
          return next;
        });
      }
    } finally {
      setKitchenLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMenu();
    loadOrders();
    loadKds();
    loadKitchen();
  }, [loadMenu, loadOrders, loadKds, loadKitchen]);

  useEffect(() => {
    if (secondaryScreen === 'DASHBOARD') {
      loadOverview();
    }
  }, [secondaryScreen, loadOverview]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      loadOrders();
      loadKds();
    }, 10000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadOrders, loadKds]);

  const handleToggleAiListening = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('filtr:toggle-ai-feedback'));
    }
    showToast('AI Listening Mode toggled', 'info');
  };

  // Menu derived
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const m of menuItems) {
      if (m.is_available !== false && m.category) {
        set.add(m.category.toUpperCase());
      }
    }
    return ['ALL', ...Array.from(set)];
  }, [menuItems]);

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((m) => {
      if (m.is_available === false) return false;
      if (selectedCategory !== 'ALL' && m.category.toUpperCase() !== selectedCategory) {
        return false;
      }
      if (q && !m.name.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menuItems, menuSearch, selectedCategory]);

  // Cart helpers
  const cartItems = useMemo(() => Object.values(cart), [cart]);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, entry) => sum + entry.quantity, 0),
    [cartItems]
  );
  const cartTotal = useMemo(
    () => cartItems.reduce((sum, entry) => sum + entry.item.price * entry.quantity, 0),
    [cartItems]
  );

  const adjustCart = (item: MenuItem, delta: number) => {
    setCart((prev) => {
      const existing = prev[item.id];
      const nextQty = (existing?.quantity || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return { ...prev, [item.id]: { item, quantity: nextQty } };
    });
  };

  const placeOrder = async () => {
    if (cartItems.length === 0 || placingOrder) return;
    setPlacingOrder(true);
    try {
      const idRes = await fetch('/api/pos?action=nextOrderId', { cache: 'no-store' });
      const idData = await idRes.json().catch(() => ({}));
      const orderId = idData.orderId || `FLT-${Date.now()}`;
      const now = Date.now();
      const isPaid = paymentMode !== 'UNPAID';

      const res = await fetch('/api/pos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'createOrder',
          order: {
            order_id: orderId,
            customer_name: customerName.trim() || 'Walk-in',
            contact_number: contactNumber.trim(),
            total_amount: cartTotal,
            timestamp: now,
            is_made: false,
            is_paid: isPaid,
            is_delivered: false,
            payment_mode: paymentMode,
            notes: 'Placed from Mobile Simulator',
            completed_timestamp: 0,
          },
          items: cartItems.map((entry) => ({
            menu_item_id: entry.item.id,
            item_name: entry.item.name,
            item_price: entry.item.price,
            quantity: entry.quantity,
            subtotal: entry.item.price * entry.quantity,
            completed_quantity: 0,
            completed_timestamp: 0,
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success !== false) {
        showToast(`Order ${formatShortOrderId(orderId)} placed`, 'success');
        setCart({});
        setCustomerName('');
        setContactNumber('');
        setCartOpen(false);
        loadOrders();
        loadKds();
      } else {
        showToast(data.error || 'Failed to place order', 'error');
      }
    } finally {
      setPlacingOrder(false);
    }
  };

  // Orders derived & actions
  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((ow) => {
      const o = ow.order;
      if (orderFilter === 'UNCOMPLETED' && o.is_made && o.is_delivered) return false;
      if (orderFilter === 'COMPLETED' && !(o.is_made && o.is_delivered)) return false;
      if (orderFilter === 'PAID' && !o.is_paid) return false;
      if (orderFilter === 'UNPAID' && o.is_paid) return false;
      if (
        q &&
        !o.order_id.toLowerCase().includes(q) &&
        !(o.customer_name || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, orderFilter, orderSearch]);

  const uncompletedOrdersCount = useMemo(
    () => orders.filter((ow) => !ow.order.is_made || !ow.order.is_delivered).length,
    [orders]
  );

  const updateOrderFlag = async (
    orderId: string,
    updates: Record<string, unknown>,
    successMsg: string
  ) => {
    setUpdatingOrderId(orderId);
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'updateOrder',
          orderId,
          updates,
        }),
      });
      if (res.ok) {
        showToast(successMsg, 'success');
        loadOrders();
        loadKds();
      } else {
        showToast('Failed to update order', 'error');
      }
    } finally {
      setUpdatingOrderId(null);
    }
  };

  // KDS action
  const sendKdsAction = async (
    unit: KdsQueueUnitItem,
    action: 'CLAIM' | 'COMPLETE' | 'RELEASE'
  ) => {
    const res = await fetch('/api/admin/kds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        orderId: unit.orderId,
        itemId: unit.itemId,
        itemName: unit.itemName,
        unitIndex: unit.unitIndex,
        staffName: selectedBarista || 'Barista',
      }),
    });
    if (res.ok) {
      showToast(
        action === 'CLAIM'
          ? `Claimed ${unit.itemName}`
          : action === 'COMPLETE'
            ? `Completed ${unit.itemName}`
            : `Released ${unit.itemName}`,
        'success'
      );
      loadKds();
      loadOrders();
    } else {
      showToast('KDS update failed', 'error');
    }
  };

  // Inventory derived & actions
  const filteredKitchenRows = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return kitchenRows.filter((r) => {
      if (invSection !== 'ALL' && r.item.sectionId !== invSection) return false;
      if (
        q &&
        !r.item.name.toLowerCase().includes(q) &&
        !(r.item.sectionId || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [kitchenRows, invSection, invSearch]);

  const reorderMap = useMemo(() => {
    const map = new Map<string, KitchenReorderRecommendation>();
    for (const r of reorders) {
      map.set(r.item.id, r);
    }
    return map;
  }, [reorders]);

  const stockInPendingCount = useMemo(() => {
    return Object.values(stockInDrafts).filter(
      (d) => d.sealed > 0 || Number(d.weight || 0) > 0
    ).length;
  }, [stockInDrafts]);

  const submitStockInBatch = async () => {
    const entries = Object.entries(stockInDrafts)
      .map(([skuId, draft]) => {
        const row = kitchenRows.find((r) => r.item.id === skuId);
        if (!row) return null;
        if (row.trackingType === 'PACKET') {
          if (draft.sealed <= 0) return null;
          return {
            skuId,
            sealedReceived: draft.sealed,
            unsealedReceived: 0,
            inputUnit: row.item.unitLabel,
          };
        }
        const w = Number(draft.weight || 0);
        if (!Number.isFinite(w) || w <= 0) return null;
        return {
          skuId,
          weightReceived: w,
          inputUnit: draft.inputUnit || row.item.unitLabel,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (entries.length === 0 || submittingInv) return;
    setSubmittingInv(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recordStockInBatchV2',
          businessDate: kitchenDateKey || undefined,
          idempotencyKey: makeIdempotencyKey('mob_si'),
          supplierName: isStaffMode ? 'Staff Stock In' : 'Admin Stock In',
          staffName: isStaffMode ? 'Staff' : 'Admin',
          items: entries,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(`Stock In saved (${data.savedCount || entries.length} SKUs)`, 'success');
        setStockInDrafts({});
        loadKitchen();
      } else {
        showToast(data.error || 'Stock In failed', 'error');
      }
    } finally {
      setSubmittingInv(false);
    }
  };

  const submitClosingBatch = async () => {
    if (kitchenRows.length === 0 || submittingInv) return;
    const items = kitchenRows.map((r) => {
      const draft = closingDrafts[r.item.id];
      if (r.trackingType === 'PACKET') {
        return {
          skuId: r.item.id,
          sealed: draft ? draft.sealed : r.currentBalance.sealedQty,
          hasUnsealed: draft ? draft.hasUnsealed : r.currentBalance.unsealedQty === 1,
        };
      }
      return {
        skuId: r.item.id,
        weight: Number(draft?.weight ?? r.currentBalance.weightQty) || 0,
      };
    });

    setSubmittingInv(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submitDailyClosingV2',
          businessDate: kitchenDateKey || undefined,
          idempotencyKey: makeIdempotencyKey('mob_close'),
          staffName: isStaffMode ? 'Staff' : 'Admin',
          items,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(`Closing Stock submitted (${data.savedCount || items.length} SKUs)`, 'success');
        loadKitchen();
      } else {
        showToast(data.error || 'Closing Stock failed', 'error');
      }
    } finally {
      setSubmittingInv(false);
    }
  };

  const saveAdminCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget || !corrReason.trim() || submittingInv) return;
    setSubmittingInv(true);
    try {
      const res = await fetch('/api/admin/kitchen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'adminStockCorrectionV2',
          skuId: correctionTarget.item.id,
          businessDate: kitchenDateKey || undefined,
          idempotencyKey: makeIdempotencyKey('mob_corr'),
          sealedQty:
            correctionTarget.trackingType === 'PACKET'
              ? Math.max(0, Math.floor(Number(corrSealed || 0)))
              : undefined,
          hasUnsealed:
            correctionTarget.trackingType === 'PACKET' ? corrUnsealed : undefined,
          weightQty:
            correctionTarget.trackingType === 'WEIGHT'
              ? Math.max(0, Number(corrWeight || 0))
              : undefined,
          reason: corrReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(`Adjusted ${correctionTarget.item.name}`, 'success');
        setCorrectionTarget(null);
        loadKitchen();
      } else {
        showToast(data.error || 'Correction failed', 'error');
      }
    } finally {
      setSubmittingInv(false);
    }
  };

  // Item Master toggle availability
  const toggleItemAvailability = async (item: MenuItem) => {
    setTogglingItemId(item.id);
    try {
      const res = await fetch('/api/admin/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsertMenuItem',
          id: item.id,
          name: item.name,
          category: item.category,
          price: item.price,
          description: item.description || '',
          is_available: item.is_available === false,
        }),
      });
      if (res.ok) {
        showToast(
          `${item.name} marked ${item.is_available === false ? 'Available' : 'Unavailable'}`,
          'success'
        );
        loadMenu();
      } else {
        showToast('Failed to update item', 'error');
      }
    } finally {
      setTogglingItemId(null);
    }
  };

  const lowStockCount = useMemo(
    () => reorders.filter((r) => r.status === 'RED' || r.status === 'ORANGE').length,
    [reorders]
  );

  const selectPrimaryTab = (tab: PrimaryTab) => {
    setSecondaryScreen(null);
    setActiveTab(tab);
    setDrawerOpen(false);
  };

  return (
    <div className="flex flex-col items-center gap-4 pb-8">
      {/* Compact Desktop Control Bar */}
      <div className="w-full max-w-[960px] rounded-2xl border border-border bg-content1 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Admin / Staff Mode Toggle */}
          <div className="inline-flex rounded-xl bg-default-100 p-1 border border-border/60">
            <button
              type="button"
              onClick={() => setIsStaffMode(false)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                !isStaffMode
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-default-600 hover:text-foreground'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Admin Mode (POS)
            </button>
            <button
              type="button"
              onClick={() => setIsStaffMode(true)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                isStaffMode
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-default-600 hover:text-foreground'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Staff Mode
            </button>
          </div>

          {/* Phone / Wide Toggle */}
          <div className="inline-flex rounded-xl bg-default-100 p-1 border border-border/60">
            <button
              type="button"
              onClick={() => setViewportMode('PHONE')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewportMode === 'PHONE'
                  ? 'bg-foreground text-background shadow-sm'
                  : 'text-default-600 hover:text-foreground'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              390×844
            </button>
            <button
              type="button"
              onClick={() => setViewportMode('WIDE')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewportMode === 'WIDE'
                  ? 'bg-foreground text-background shadow-sm'
                  : 'text-default-600 hover:text-foreground'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Wide
            </button>
          </div>
        </div>

        {/* Quick Walkthrough Tip */}
        <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300">
          <Info className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span>
            Tip: Click the top-bar <strong className="font-semibold">AI Feedback</strong> mic to record a walkthrough with click markers.
          </span>
        </div>
      </div>

      {/* Centered Mobile Phone / Wide Frame */}
      <div
        className={`relative flex flex-col overflow-hidden bg-zinc-950 text-zinc-100 shadow-2xl transition-all duration-300 ${
          viewportMode === 'PHONE'
            ? 'w-[390px] h-[844px] rounded-[42px] border-[8px] border-zinc-800 ring-1 ring-zinc-700/60'
            : 'w-full max-w-[920px] h-[844px] rounded-2xl border border-zinc-800'
        }`}
      >
        {/* Android Status Bar */}
        <div className="flex items-center justify-between bg-zinc-950 px-5 pt-2 pb-1 text-[10px] font-medium text-zinc-400 select-none shrink-0">
          <span>9:41</span>
          {viewportMode === 'PHONE' && (
            <div className="h-3.5 w-20 rounded-full bg-zinc-900 border border-zinc-800/80" />
          )}
          <div className="flex items-center gap-1.5">
            <span>5G</span>
            <span>94%</span>
          </div>
        </div>

        {/* Android-Style Dark Top Bar */}
        <header className="flex items-center justify-between bg-zinc-900 border-b border-zinc-800 px-2.5 py-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation drawer"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-zinc-800 active:scale-95 transition"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="flex items-center gap-1.5 truncate">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  isStaffMode ? 'bg-emerald-400' : 'bg-amber-500'
                }`}
              />
              <span className="text-sm font-bold tracking-wide text-white truncate">
                {isStaffMode ? 'FILTR STAFF' : 'FILTR POS'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Item Master icon (Admin) */}
            {!isStaffMode && (
              <button
                type="button"
                onClick={() =>
                  setSecondaryScreen((prev) =>
                    prev === 'ITEM_MASTER' ? null : 'ITEM_MASTER'
                  )
                }
                title="Item Master"
                aria-label="Item Master"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  secondaryScreen === 'ITEM_MASTER'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <BookOpen className="h-4 w-4" />
              </button>
            )}

            {/* Dashboard icon (Admin) */}
            {!isStaffMode && (
              <button
                type="button"
                onClick={() =>
                  setSecondaryScreen((prev) =>
                    prev === 'DASHBOARD' ? null : 'DASHBOARD'
                  )
                }
                title="Dashboard"
                aria-label="Dashboard"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  secondaryScreen === 'DASHBOARD'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <BarChart3 className="h-4 w-4" />
              </button>
            )}

            {/* Cloud status pill */}
            <div
              title="Cloud Connected"
              className="flex items-center justify-center rounded-full bg-emerald-600 px-2 py-1 text-white"
            >
              <Cloud className="h-3 w-3" />
            </div>

            {/* AI Listening Mic button */}
            {!isStaffMode && (
              <button
                type="button"
                onClick={handleToggleAiListening}
                title="AI Listening Mode (Toggle AI Feedback Recorder)"
                aria-label="AI Listening Mic"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 active:scale-95 transition"
              >
                <Mic className="h-4 w-4" />
              </button>
            )}

            {/* Settings icon */}
            <button
              type="button"
              onClick={() =>
                setSecondaryScreen((prev) =>
                  prev === 'SETTINGS' ? null : 'SETTINGS'
                )
              }
              title="Settings"
              aria-label="Settings"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                secondaryScreen === 'SETTINGS'
                  ? 'bg-amber-500/20 text-amber-400'
                  : 'text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* In-Phone Toast */}
        {phoneToast && (
          <div className="pointer-events-none absolute top-20 left-3 right-3 z-40 flex justify-center">
            <div
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium shadow-lg border ${
                phoneToast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-700 text-emerald-200'
                  : phoneToast.type === 'error'
                    ? 'bg-rose-950/95 border-rose-700 text-rose-200'
                    : 'bg-zinc-900/95 border-zinc-700 text-zinc-100'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{phoneToast.text}</span>
            </div>
          </div>
        )}

        {/* Main Scrollable App Body */}
        <main className="relative flex-1 overflow-y-auto bg-zinc-950 px-3 py-3">
          {/* SECONDARY SCREENS */}
          {secondaryScreen === 'DASHBOARD' && (
            <div className="space-y-3 pb-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-white">Store Dashboard</h2>
                  <p className="text-[11px] text-zinc-400">Today&apos;s live snapshot</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={loadOverview}
                    className="rounded-lg bg-zinc-900 border border-zinc-800 p-1.5 text-zinc-300 hover:text-white"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSecondaryScreen(null)}
                    className="rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-300"
                  >
                    Back
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400">Gross Revenue</p>
                  <p className="mt-1 text-lg font-bold text-amber-400">
                    {formatInr(overview?.kpis?.grossRevenue || 0)}
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    {overview?.kpis?.totalOrders || 0} orders
                  </p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400">Avg Order</p>
                  <p className="mt-1 text-lg font-bold text-white">
                    {formatInr(overview?.kpis?.avgOrderValue || 0)}
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    Unpaid: {overview?.kpis?.unpaidCount || 0}
                  </p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400">UPI / Cash</p>
                  <p className="mt-1 text-xs font-semibold text-emerald-400">
                    UPI {formatInr(overview?.kpis?.upiRevenue || 0)}
                  </p>
                  <p className="text-xs font-semibold text-zinc-300">
                    Cash {formatInr(overview?.kpis?.cashRevenue || 0)}
                  </p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400">KDS & Stock</p>
                  <p className="mt-1 text-xs font-semibold text-amber-300">
                    {overview?.kpis?.activeKdsCount || kdsQueue.length} active KDS
                  </p>
                  <p className="text-xs font-semibold text-rose-400">
                    {overview?.kitchen?.reorderCount ?? lowStockCount} low SKUs
                  </p>
                </div>
              </div>

              {overview?.topItems && overview.topItems.length > 0 && (
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3 space-y-2">
                  <p className="text-xs font-semibold text-zinc-200">Top Selling Today</p>
                  {overview.topItems.slice(0, 5).map((it) => (
                    <div
                      key={it.name}
                      className="flex items-center justify-between text-xs border-b border-zinc-800/70 pb-1.5 last:border-0 last:pb-0"
                    >
                      <span className="text-zinc-300 truncate pr-2">
                        {it.name} <span className="text-zinc-500">×{it.quantity}</span>
                      </span>
                      <span className="font-semibold text-amber-400 shrink-0">
                        {formatInr(it.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {secondaryScreen === 'ITEM_MASTER' && (
            <div className="space-y-3 pb-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-white">Item Master</h2>
                  <p className="text-[11px] text-zinc-400">{menuItems.length} active menu items</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSecondaryScreen(null)}
                  className="rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-300"
                >
                  Back
                </button>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={itemMasterSearch}
                  onChange={(e) => setItemMasterSearch(e.target.value)}
                  placeholder="Search menu items..."
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="space-y-2">
                {menuItems
                  .filter(
                    (m) =>
                      !itemMasterSearch.trim() ||
                      m.name.toLowerCase().includes(itemMasterSearch.toLowerCase()) ||
                      m.category.toLowerCase().includes(itemMasterSearch.toLowerCase())
                  )
                  .map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-xl bg-zinc-900 border border-zinc-800 p-2.5"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="text-xs font-semibold text-white truncate">{item.name}</p>
                        <p className="text-[10px] text-zinc-400">
                          {item.category} · {formatInr(item.price)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={togglingItemId === item.id}
                        onClick={() => toggleItemAvailability(item)}
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold transition shrink-0 ${
                          item.is_available !== false
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                        }`}
                      >
                        {item.is_available !== false ? 'Available' : 'Hidden'}
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {secondaryScreen === 'SETTINGS' && (
            <div className="space-y-3 pb-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">App Settings</h2>
                <button
                  type="button"
                  onClick={() => setSecondaryScreen(null)}
                  className="rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-300"
                >
                  Back
                </button>
              </div>
              <div className="rounded-xl bg-zinc-900 border border-zinc-800 divide-y divide-zinc-800">
                <div className="flex items-center justify-between p-3">
                  <div>
                    <p className="text-xs font-semibold text-white">Operator Mode</p>
                    <p className="text-[10px] text-zinc-400">
                      {isStaffMode ? 'Staff Mode (Restricted)' : 'Admin Mode (Full POS)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsStaffMode((v) => !v)}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    Switch
                  </button>
                </div>
                <div className="flex items-center justify-between p-3">
                  <div>
                    <p className="text-xs font-semibold text-white">Live Auto-Refresh</p>
                    <p className="text-[10px] text-zinc-400">Poll Orders & KDS every 10s</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAutoRefresh((v) => !v)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      autoRefresh
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {autoRefresh ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="flex items-center justify-between p-3">
                  <div>
                    <p className="text-xs font-semibold text-white">AI Feedback Recorder</p>
                    <p className="text-[10px] text-zinc-400">Record screen + voice walkthrough</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleAiListening}
                    className="flex items-center gap-1 rounded-lg bg-rose-500/20 border border-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-rose-300"
                  >
                    <Mic className="h-3 w-3" />
                    Toggle
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PRIMARY TAB: BILLING (POS) */}
          {!secondaryScreen && activeTab === 'BILLING' && (
            <div className="space-y-3 pb-16">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Search coffee, snacks, cold brews..."
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Category Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      selectedCategory === cat
                        ? 'bg-amber-600 text-white'
                        : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Menu Grid */}
              {menuLoading ? (
                <div className="py-12 text-center text-xs text-zinc-500">Loading menu...</div>
              ) : filteredMenu.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">No items found.</div>
              ) : (
                <div
                  className={`grid gap-2 ${
                    viewportMode === 'WIDE' ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2'
                  }`}
                >
                  {filteredMenu.map((item) => {
                    const qty = cart[item.id]?.quantity || 0;
                    return (
                      <div
                        key={item.id}
                        className={`flex flex-col justify-between rounded-xl border p-2.5 transition ${
                          qty > 0
                            ? 'bg-amber-500/10 border-amber-500/50'
                            : 'bg-zinc-900 border-zinc-800'
                        }`}
                      >
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                            {item.category}
                          </p>
                          <p className="mt-0.5 text-xs font-semibold text-white line-clamp-2 leading-snug">
                            {item.name}
                          </p>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between">
                          <span className="text-xs font-bold text-amber-400">
                            {formatInr(item.price)}
                          </span>
                          {qty === 0 ? (
                            <button
                              type="button"
                              onClick={() => adjustCart(item, 1)}
                              aria-label={`Add ${item.name}`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-600 text-white hover:bg-amber-500 active:scale-95 transition"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => adjustCart(item, -1)}
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-800 text-white"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-4 text-center text-xs font-bold text-white">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustCart(item, 1)}
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-600 text-white"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* PRIMARY TAB: ORDERS */}
          {!secondaryScreen && activeTab === 'ORDERS' && (
            <div className="space-y-3 pb-4">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search #order or customer..."
                    className="w-full rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={loadOrders}
                  className="rounded-xl bg-zinc-900 border border-zinc-800 p-2 text-zinc-300 hover:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {(['UNCOMPLETED', 'ALL', 'PAID', 'UNPAID', 'COMPLETED'] as OrderFilter[]).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setOrderFilter(f)}
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                        orderFilter === f
                          ? 'bg-amber-600 text-white'
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                      }`}
                    >
                      {f}
                    </button>
                  )
                )}
              </div>

              {ordersLoading ? (
                <div className="py-12 text-center text-xs text-zinc-500">Loading orders...</div>
              ) : filteredOrders.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No orders in {orderFilter} filter.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredOrders.map(({ order, items }) => (
                    <div
                      key={order.order_id}
                      className="rounded-xl bg-zinc-900 border border-zinc-800 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white">
                              {formatShortOrderId(order.order_id)}
                            </span>
                            <span className="text-[11px] text-zinc-400">
                              {order.customer_name || 'Walk-in'}
                            </span>
                          </div>
                          <p className="text-[10px] text-zinc-500">
                            {formatIstTime(order.timestamp)} · {order.payment_mode}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-bold text-amber-400">
                            {formatInr(order.total_amount)}
                          </p>
                          <span
                            className={`inline-block rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                              order.is_paid
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            {order.is_paid ? 'PAID' : 'UNPAID'}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-zinc-300 space-y-0.5 border-t border-zinc-800/80 pt-1.5">
                        {items.map((it, idx) => (
                          <div key={it.id || idx} className="flex justify-between">
                            <span>
                              {it.quantity}× {it.item_name}
                            </span>
                            <span className="text-zinc-500">{formatInr(it.subtotal)}</span>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {!order.is_paid && (
                          <button
                            type="button"
                            disabled={updatingOrderId === order.order_id}
                            onClick={() =>
                              updateOrderFlag(
                                order.order_id,
                                { is_paid: true, payment_mode: 'UPI' },
                                `${formatShortOrderId(order.order_id)} marked Paid`
                              )
                            }
                            className="rounded-lg bg-emerald-600/20 border border-emerald-500/30 px-2 py-1 text-[10px] font-semibold text-emerald-300"
                          >
                            Mark Paid
                          </button>
                        )}
                        {!order.is_made && (
                          <button
                            type="button"
                            disabled={updatingOrderId === order.order_id}
                            onClick={() =>
                              updateOrderFlag(
                                order.order_id,
                                { is_made: true },
                                `${formatShortOrderId(order.order_id)} marked Made`
                              )
                            }
                            className="rounded-lg bg-amber-600/20 border border-amber-500/30 px-2 py-1 text-[10px] font-semibold text-amber-300"
                          >
                            Mark Made
                          </button>
                        )}
                        {!order.is_delivered && (
                          <button
                            type="button"
                            disabled={updatingOrderId === order.order_id}
                            onClick={() =>
                              updateOrderFlag(
                                order.order_id,
                                { is_delivered: true, is_made: true },
                                `${formatShortOrderId(order.order_id)} delivered`
                              )
                            }
                            className="rounded-lg bg-zinc-800 border border-zinc-700 px-2 py-1 text-[10px] font-semibold text-zinc-200"
                          >
                            Deliver
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PRIMARY TAB: KDS */}
          {!secondaryScreen && activeTab === 'KDS' && (
            <div className="space-y-3 pb-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-zinc-900 border border-zinc-800 px-2.5 py-1 text-[10px] font-semibold text-zinc-300">
                    Waiting: {kdsQueue.filter((q) => q.stage !== 'MAKING').length}
                  </span>
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[10px] font-semibold text-amber-300">
                    Making: {kdsQueue.filter((q) => q.stage === 'MAKING').length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setKdsPaidOnly((v) => !v)}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold border transition ${
                    kdsPaidOnly
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  {kdsPaidOnly ? 'Paid Only ✓' : 'All Orders'}
                </button>
              </div>

              {kdsRoster.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {kdsRoster.map((member) => (
                    <button
                      key={member.name}
                      type="button"
                      onClick={() => setSelectedBarista(member.name)}
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold border transition ${
                        selectedBarista === member.name
                          ? 'bg-amber-600 border-amber-500 text-white'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {member.name}
                    </button>
                  ))}
                </div>
              )}

              {kdsLoading ? (
                <div className="py-12 text-center text-xs text-zinc-500">Loading KDS queue...</div>
              ) : kdsQueue.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  All caught up! No pending drinks.
                </div>
              ) : (
                <div className="space-y-2">
                  {kdsQueue.map((unit) => (
                    <div
                      key={unit.claimKey}
                      className={`rounded-xl border p-3 space-y-2 ${
                        unit.stage === 'MAKING'
                          ? 'bg-amber-500/10 border-amber-500/40'
                          : 'bg-zinc-900 border-zinc-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-amber-400">
                              #{unit.shortOrderNumber}
                            </span>
                            <span className="text-xs font-semibold text-white">
                              {unit.itemName}
                            </span>
                          </div>
                          <p className="text-[10px] text-zinc-400">
                            Unit {unit.unitIndex}/{unit.totalUnits} · {unit.customerName || 'Walk-in'} ·{' '}
                            {unit.isPaid ? 'Paid' : 'Unpaid'}
                          </p>
                        </div>
                        {unit.stage === 'MAKING' && (
                          <span className="flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            <Flame className="h-3 w-3" />
                            {unit.claimedByStaff}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {unit.stage !== 'MAKING' ? (
                          <button
                            type="button"
                            onClick={() => sendKdsAction(unit, 'CLAIM')}
                            className="flex-1 rounded-lg bg-amber-600 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                          >
                            Claim ({selectedBarista})
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => sendKdsAction(unit, 'COMPLETE')}
                              className="flex-1 flex items-center justify-center gap-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Complete
                            </button>
                            <button
                              type="button"
                              onClick={() => sendKdsAction(unit, 'RELEASE')}
                              className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-300"
                            >
                              Release
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PRIMARY TAB: INVENTORY (41-SKU Cafe Inventory) */}
          {!secondaryScreen && activeTab === 'INVENTORY' && (
            <div className="space-y-3 pb-16">
              {/* Inventory Sub-Tabs */}
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-900 p-1 border border-zinc-800">
                {!isStaffMode && (
                  <button
                    type="button"
                    onClick={() => setInvSubTab('ADMIN_STOCK')}
                    className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                      invSubTab === 'ADMIN_STOCK'
                        ? 'bg-amber-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Stock & Reorder
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInvSubTab('STOCK_IN')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    invSubTab === 'STOCK_IN'
                      ? 'bg-emerald-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Staff Stock In
                </button>
                <button
                  type="button"
                  onClick={() => setInvSubTab('CLOSING')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    invSubTab === 'CLOSING'
                      ? 'bg-amber-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Closing Stock
                </button>
              </div>

              {/* Search + Storage Section Filter */}
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder={`Search ${kitchenRows.length || 41} cafe SKUs...`}
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setInvSection('ALL')}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                    invSection === 'ALL'
                      ? 'bg-amber-600 text-white'
                      : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                  }`}
                >
                  All ({kitchenRows.length})
                </button>
                {KITCHEN_SECTIONS.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setInvSection(sec.id)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      invSection === sec.id
                        ? 'bg-amber-600 text-white'
                        : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                    }`}
                  >
                    {sec.iconEmoji} {sec.shortTitle}
                  </button>
                ))}
              </div>

              {kitchenLoading ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  Loading 41-SKU inventory...
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredKitchenRows.map((row) => {
                    const rec = reorderMap.get(row.item.id);
                    const isPacket = row.trackingType === 'PACKET';
                    const draftIn = stockInDrafts[row.item.id] || {
                      sealed: 0,
                      weight: '',
                      inputUnit: row.item.unitLabel,
                    };
                    const draftClose = closingDrafts[row.item.id] || {
                      sealed: row.currentBalance.sealedQty,
                      hasUnsealed: row.currentBalance.unsealedQty === 1,
                      weight: String(row.currentBalance.weightQty || 0),
                      touched: false,
                    };

                    return (
                      <div
                        key={row.item.id}
                        className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {row.item.name}
                            </p>
                            <p className="text-[10px] text-zinc-400">
                              {row.display.availableLabel}
                            </p>
                          </div>
                          {rec && (rec.status === 'RED' || rec.status === 'ORANGE') && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                rec.status === 'RED'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {rec.status === 'RED' ? 'URGENT' : 'LOW'}
                            </span>
                          )}
                        </div>

                        {/* ADMIN STOCK & REORDER ACTIONS */}
                        {invSubTab === 'ADMIN_STOCK' && !isStaffMode && (
                          <div className="flex items-center justify-between pt-1 border-t border-zinc-800/70">
                            <span className="text-[10px] text-zinc-500">
                              {rec?.suggestedPurchaseQty
                                ? `Reorder: ${rec.suggestedPurchaseQty} ${row.item.unitLabel}`
                                : 'Stock healthy'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectionTarget(row);
                                setCorrSealed(String(row.currentBalance.sealedQty));
                                setCorrUnsealed(row.currentBalance.unsealedQty === 1);
                                setCorrWeight(String(row.currentBalance.weightQty));
                                setCorrReason('');
                              }}
                              className="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1 text-[10px] font-semibold text-zinc-200"
                            >
                              Adjust Stock
                            </button>
                          </div>
                        )}

                        {/* STAFF STOCK IN */}
                        {invSubTab === 'STOCK_IN' && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
                            <span className="text-[10px] text-zinc-400">
                              {isPacket ? 'Add Sealed Packs:' : 'Add Weight:'}
                            </span>
                            {isPacket ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStockInDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: {
                                        ...draftIn,
                                        sealed: Math.max(0, draftIn.sealed - 1),
                                      },
                                    }))
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-800 text-white"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-7 text-center text-xs font-bold text-emerald-400">
                                  +{draftIn.sealed}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStockInDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: {
                                        ...draftIn,
                                        sealed: draftIn.sealed + 1,
                                      },
                                    }))
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={draftIn.weight}
                                  onChange={(e) =>
                                    setStockInDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: {
                                        ...draftIn,
                                        weight: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder="0"
                                  className="w-16 rounded-lg bg-zinc-950 border border-zinc-700 px-2 py-1 text-xs text-white text-right"
                                />
                                <select
                                  value={draftIn.inputUnit}
                                  onChange={(e) =>
                                    setStockInDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: {
                                        ...draftIn,
                                        inputUnit: e.target.value,
                                      },
                                    }))
                                  }
                                  className="rounded-lg bg-zinc-800 border border-zinc-700 px-1.5 py-1 text-[11px] text-zinc-200"
                                >
                                  {getWeightUnitOptions(row.item.unitLabel).map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}

                        {/* STAFF CLOSING STOCK */}
                        {invSubTab === 'CLOSING' && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
                            {isPacket ? (
                              <>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] text-zinc-400">Sealed:</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setClosingDrafts((prev) => ({
                                        ...prev,
                                        [row.item.id]: {
                                          ...draftClose,
                                          sealed: Math.max(0, draftClose.sealed - 1),
                                          touched: true,
                                        },
                                      }))
                                    }
                                    className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-800 text-white"
                                  >
                                    <Minus className="h-3 w-3" />
                                  </button>
                                  <span className="w-6 text-center text-xs font-bold text-white">
                                    {draftClose.sealed}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setClosingDrafts((prev) => ({
                                        ...prev,
                                        [row.item.id]: {
                                          ...draftClose,
                                          sealed: draftClose.sealed + 1,
                                          touched: true,
                                        },
                                      }))
                                    }
                                    className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-600 text-white"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setClosingDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: {
                                        ...draftClose,
                                        hasUnsealed: !draftClose.hasUnsealed,
                                        touched: true,
                                      },
                                    }))
                                  }
                                  className={`rounded-lg px-2 py-1 text-[10px] font-semibold border ${
                                    draftClose.hasUnsealed
                                      ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                                      : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                                  }`}
                                >
                                  {draftClose.hasUnsealed ? '1 Open ✓' : '0 Open'}
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="text-[10px] text-zinc-400">
                                  Closing ({row.item.unitLabel}):
                                </span>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={draftClose.weight}
                                  onChange={(e) =>
                                    setClosingDrafts((prev) => ({
                                      ...prev,
                                      [row.item.id]: {
                                        ...draftClose,
                                        weight: e.target.value,
                                        touched: true,
                                      },
                                    }))
                                  }
                                  className="w-20 rounded-lg bg-zinc-950 border border-zinc-700 px-2 py-1 text-xs text-white text-right"
                                />
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Sticky Cart Bar on Billing Tab */}
        {!secondaryScreen && activeTab === 'BILLING' && cartCount > 0 && !cartOpen && (
          <div className="px-3 pb-2 bg-zinc-950 shrink-0">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full flex items-center justify-between rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-amber-500 active:scale-[0.99] transition"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" />
                {cartCount} {cartCount === 1 ? 'item' : 'items'}
              </span>
              <span>{formatInr(cartTotal)} · Checkout →</span>
            </button>
          </div>
        )}

        {/* Sticky Submit Bar on Inventory Stock In / Closing */}
        {!secondaryScreen && activeTab === 'INVENTORY' && invSubTab === 'STOCK_IN' && stockInPendingCount > 0 && (
          <div className="px-3 pb-2 bg-zinc-950 shrink-0">
            <button
              type="button"
              disabled={submittingInv}
              onClick={submitStockInBatch}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 disabled:opacity-60"
            >
              <PackagePlus className="h-4 w-4" />
              {submittingInv
                ? 'Saving...'
                : `Submit Stock In (${stockInPendingCount} SKUs)`}
            </button>
          </div>
        )}

        {!secondaryScreen && activeTab === 'INVENTORY' && invSubTab === 'CLOSING' && kitchenRows.length > 0 && (
          <div className="px-3 pb-2 bg-zinc-950 shrink-0">
            <button
              type="button"
              disabled={submittingInv}
              onClick={submitClosingBatch}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-600 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-amber-500 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submittingInv ? 'Submitting...' : `Submit Closing Stock (${kitchenRows.length} SKUs)`}
            </button>
          </div>
        )}

        {/* Android Material Bottom Navigation Bar */}
        <nav className="grid grid-cols-4 bg-zinc-900 border-t border-zinc-800 px-1 py-1.5 shrink-0">
          {(
            [
              { id: 'BILLING', label: 'Billing', icon: Coffee, badge: cartCount },
              {
                id: 'ORDERS',
                label: 'Orders',
                icon: Receipt,
                badge: uncompletedOrdersCount,
              },
              { id: 'KDS', label: 'KDS', icon: ChefHat, badge: kdsQueue.length },
              { id: 'INVENTORY', label: 'Inventory', icon: Package, badge: lowStockCount },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = !secondaryScreen && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectPrimaryTab(tab.id)}
                className="relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition"
              >
                <div
                  className={`flex items-center justify-center rounded-full px-3 py-0.5 transition ${
                    isActive ? 'bg-amber-500/20 text-amber-400' : 'text-zinc-400'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <span
                  className={`text-[10px] font-semibold ${
                    isActive ? 'text-amber-400' : 'text-zinc-500'
                  }`}
                >
                  {tab.label}
                </span>
                {tab.badge > 0 && (
                  <span className="absolute top-0.5 right-4 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[9px] font-bold text-white">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Cart & Checkout Bottom Sheet (inside phone) */}
        {cartOpen && (
          <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-[1px]">
            <div className="max-h-[85%] overflow-y-auto rounded-t-3xl bg-zinc-900 border-t border-zinc-700 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Current Order</h3>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="rounded-lg bg-zinc-800 p-1.5 text-zinc-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                {cartItems.map(({ item, quantity }) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="text-xs font-semibold text-white truncate">{item.name}</p>
                      <p className="text-[10px] text-zinc-400">
                        {formatInr(item.price)} × {quantity} = {formatInr(item.price * quantity)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => adjustCart(item, -1)}
                        className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-800 text-white"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-4 text-center text-xs font-bold">{quantity}</span>
                      <button
                        type="button"
                        onClick={() => adjustCart(item, 1)}
                        className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-600 text-white"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name"
                  className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                />
                <input
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  placeholder="Phone (optional)"
                  className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(['UPI', 'CASH', 'UNPAID'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`rounded-xl py-2 text-xs font-semibold border transition ${
                      paymentMode === mode
                        ? 'bg-amber-600 border-amber-500 text-white'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setCart({});
                    setCartOpen(false);
                  }}
                  className="flex items-center gap-1 rounded-xl bg-zinc-800 px-3 py-2.5 text-xs font-semibold text-zinc-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
                <button
                  type="button"
                  disabled={placingOrder}
                  onClick={placeOrder}
                  className="flex-1 ml-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {placingOrder ? 'Placing Order...' : `Place Order · ${formatInr(cartTotal)}`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Admin Stock Correction Modal (inside phone) */}
        {correctionTarget && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <form
              onSubmit={saveAdminCorrection}
              className="w-full rounded-2xl bg-zinc-900 border border-zinc-700 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-white truncate pr-2">
                  Adjust: {correctionTarget.item.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {correctionTarget.trackingType === 'PACKET' ? (
                <div className="space-y-2">
                  <label className="block text-[11px] text-zinc-400">
                    Sealed Packs
                    <input
                      type="number"
                      min="0"
                      value={corrSealed}
                      onChange={(e) => setCorrSealed(e.target.value)}
                      className="mt-1 w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={corrUnsealed}
                      onChange={(e) => setCorrUnsealed(e.target.checked)}
                    />
                    Has 1 unsealed/open pack
                  </label>
                </div>
              ) : (
                <label className="block text-[11px] text-zinc-400">
                  Weight ({correctionTarget.item.unitLabel})
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={corrWeight}
                    onChange={(e) => setCorrWeight(e.target.value)}
                    className="mt-1 w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white"
                  />
                </label>
              )}

              <label className="block text-[11px] text-zinc-400">
                Reason (required)
                <input
                  required
                  value={corrReason}
                  onChange={(e) => setCorrReason(e.target.value)}
                  placeholder="e.g. Physical recount"
                  className="mt-1 w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white"
                />
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className="rounded-xl bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingInv}
                  className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white"
                >
                  {submittingInv ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Slide-Over Android Navigation Drawer (inside phone) */}
        {drawerOpen && (
          <div className="absolute inset-0 z-50 flex bg-black/65">
            <div className="w-[260px] h-full bg-zinc-900 border-r border-zinc-800 p-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                  <div>
                    <p className="text-sm font-bold text-white">FILTR Coffee</p>
                    <p className="text-[11px] text-zinc-400">
                      {isStaffMode ? 'Staff Terminal' : 'Admin POS Terminal'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="rounded-lg bg-zinc-800 p-1 text-zinc-400"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  {[
                    { label: 'Billing POS', icon: Coffee, action: () => selectPrimaryTab('BILLING') },
                    { label: 'Orders', icon: Receipt, action: () => selectPrimaryTab('ORDERS') },
                    { label: 'KDS Queue', icon: ChefHat, action: () => selectPrimaryTab('KDS') },
                    { label: '41-SKU Inventory', icon: Package, action: () => selectPrimaryTab('INVENTORY') },
                    ...(!isStaffMode
                      ? [
                          {
                            label: 'Dashboard',
                            icon: LayoutDashboard,
                            action: () => {
                              setSecondaryScreen('DASHBOARD');
                              setDrawerOpen(false);
                            },
                          },
                          {
                            label: 'Item Master',
                            icon: BookOpen,
                            action: () => {
                              setSecondaryScreen('ITEM_MASTER');
                              setDrawerOpen(false);
                            },
                          },
                        ]
                      : []),
                    {
                      label: 'Settings',
                      icon: Settings,
                      action: () => {
                        setSecondaryScreen('SETTINGS');
                        setDrawerOpen(false);
                      },
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.action}
                        className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition"
                      >
                        <Icon className="h-4 w-4 text-amber-400" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsStaffMode((v) => !v);
                  setDrawerOpen(false);
                }}
                className="w-full rounded-xl bg-zinc-800 border border-zinc-700 py-2 text-xs font-semibold text-zinc-200"
              >
                Switch to {isStaffMode ? 'Admin Mode' : 'Staff Mode'}
              </button>
            </div>
            <div className="flex-1" onClick={() => setDrawerOpen(false)} />
          </div>
        )}
      </div>
    </div>
  );
}
