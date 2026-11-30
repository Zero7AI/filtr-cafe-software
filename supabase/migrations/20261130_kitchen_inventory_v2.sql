-- FILTR COFFEE Kitchen Inventory System Upgrade (v2)
-- Relational schema for authoritative kitchen balances, stock-in receipts,
-- daily closings, and immutable audit history.

CREATE TABLE IF NOT EXISTS public.kitchen_inventory_balances (
    sku_id TEXT PRIMARY KEY,
    tracking_type TEXT NOT NULL CHECK (tracking_type IN ('PACKET', 'WEIGHT')),
    sealed_qty INTEGER NOT NULL DEFAULT 0 CHECK (sealed_qty >= 0),
    unsealed_qty INTEGER NOT NULL DEFAULT 0 CHECK (unsealed_qty IN (0, 1)),
    weight_qty NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (weight_qty >= 0),
    unit_label TEXT NOT NULL DEFAULT 'g',
    last_updated_at BIGINT NOT NULL DEFAULT 0,
    last_updated_by TEXT NOT NULL DEFAULT 'System',
    version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.kitchen_stock_in_transactions (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE NOT NULL,
    sku_id TEXT NOT NULL REFERENCES public.kitchen_inventory_balances(sku_id) ON DELETE CASCADE,
    business_date TEXT NOT NULL,
    tracking_type TEXT NOT NULL CHECK (tracking_type IN ('PACKET', 'WEIGHT')),
    sealed_received INTEGER NOT NULL DEFAULT 0 CHECK (sealed_received >= 0),
    unsealed_received INTEGER NOT NULL DEFAULT 0 CHECK (unsealed_received IN (0, 1)),
    weight_received NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (weight_received >= 0),
    unit_label TEXT NOT NULL DEFAULT 'g',
    supplier_name TEXT NOT NULL DEFAULT '',
    staff_user TEXT NOT NULL DEFAULT 'Staff',
    created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kitchen_stock_in_date_sku
    ON public.kitchen_stock_in_transactions (business_date, sku_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.kitchen_daily_closings (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE NOT NULL,
    sku_id TEXT NOT NULL REFERENCES public.kitchen_inventory_balances(sku_id) ON DELETE CASCADE,
    business_date TEXT NOT NULL,
    tracking_type TEXT NOT NULL CHECK (tracking_type IN ('PACKET', 'WEIGHT')),
    opening_sealed INTEGER NOT NULL DEFAULT 0 CHECK (opening_sealed >= 0),
    opening_unsealed INTEGER NOT NULL DEFAULT 0 CHECK (opening_unsealed IN (0, 1)),
    opening_weight NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (opening_weight >= 0),
    received_sealed INTEGER NOT NULL DEFAULT 0 CHECK (received_sealed >= 0),
    received_unsealed INTEGER NOT NULL DEFAULT 0 CHECK (received_unsealed IN (0, 1)),
    received_weight NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (received_weight >= 0),
    closing_sealed INTEGER NOT NULL DEFAULT 0 CHECK (closing_sealed >= 0),
    closing_unsealed INTEGER NOT NULL DEFAULT 0 CHECK (closing_unsealed IN (0, 1)),
    closing_weight NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (closing_weight >= 0),
    consumption_qty NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (consumption_qty >= 0),
    status TEXT NOT NULL DEFAULT 'FINAL' CHECK (status IN ('DRAFT', 'FINAL')),
    staff_user TEXT NOT NULL DEFAULT 'Staff',
    created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_kitchen_daily_closing_final
    ON public.kitchen_daily_closings (sku_id, business_date)
    WHERE status = 'FINAL';

CREATE INDEX IF NOT EXISTS idx_kitchen_daily_closings_date
    ON public.kitchen_daily_closings (business_date, sku_id);

CREATE TABLE IF NOT EXISTS public.kitchen_inventory_audit_log (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE,
    sku_id TEXT NOT NULL,
    business_date TEXT NOT NULL,
    action_type TEXT NOT NULL CHECK (action_type IN ('STOCK_IN', 'DAILY_CLOSING', 'ADMIN_CORRECTION')),
    previous_balance JSONB NOT NULL,
    new_balance JSONB NOT NULL,
    delta_summary TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    actor_name TEXT NOT NULL DEFAULT 'System',
    actor_role TEXT NOT NULL DEFAULT 'STAFF' CHECK (actor_role IN ('STAFF', 'ADMIN')),
    created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kitchen_audit_date_sku
    ON public.kitchen_inventory_audit_log (business_date, sku_id, created_at DESC);
