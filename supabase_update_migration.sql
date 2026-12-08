-- SUPABASE UPDATE & MIGRATION SCRIPT
-- Run this in your Supabase SQL Editor to bring your database fully up to date for Roznamcha, Daily Closings, Void/Reversals, and Supplier Targets.

-- 1. Create Roznamcha (Cash Book) Entries table if missing
CREATE TABLE IF NOT EXISTS cash_book_entries (
    id TEXT PRIMARY KEY,
    entry_number INTEGER NOT NULL,
    date TIMESTAMPTZ NOT NULL,
    entry_type TEXT NOT NULL,
    classification TEXT NOT NULL,
    affects_profit BOOLEAN DEFAULT false,
    direction TEXT NOT NULL, -- 'in' or 'out'
    amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
    channel TEXT NOT NULL, -- 'cash_drawer' or 'bank'
    from_channel TEXT,
    to_channel TEXT,
    payment_method TEXT,
    category TEXT,
    party_name TEXT,
    party_phone TEXT,
    linked_loan_id TEXT,
    title TEXT NOT NULL,
    notes TEXT,
    reference_number TEXT,
    source_entity_type TEXT,
    source_entity_id TEXT,
    is_voided BOOLEAN DEFAULT false,
    voided_at TIMESTAMPTZ,
    voided_by TEXT,
    void_reason TEXT,
    is_reversal BOOLEAN DEFAULT false,
    reverses_id TEXT,
    reversed_by_id TEXT,
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Create Daily Closings table if missing
CREATE TABLE IF NOT EXISTS daily_closings (
    id TEXT PRIMARY KEY,
    closing_number TEXT NOT NULL,
    date TEXT NOT NULL,
    opening_drawer_balance NUMERIC(15, 2) NOT NULL DEFAULT 0,
    drawer_inflows NUMERIC(15, 2) NOT NULL DEFAULT 0,
    drawer_outflows NUMERIC(15, 2) NOT NULL DEFAULT 0,
    expected_drawer_closing NUMERIC(15, 2) NOT NULL DEFAULT 0,
    physical_drawer_count NUMERIC(15, 2) NOT NULL DEFAULT 0,
    variance NUMERIC(15, 2) NOT NULL DEFAULT 0,
    denominations JSONB,
    expected_bank_closing NUMERIC(15, 2) NOT NULL DEFAULT 0,
    actual_bank_balance NUMERIC(15, 2),
    variance_posted BOOLEAN DEFAULT false,
    variance_cash_book_entry_id TEXT,
    closed_by TEXT,
    notes TEXT,
    is_voided BOOLEAN DEFAULT false,
    voided_at TIMESTAMPTZ,
    voided_by TEXT,
    void_reason TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Create System Audit Logs table if missing
CREATE TABLE IF NOT EXISTS system_audit_logs (
    id TEXT PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    reference_number TEXT,
    party_name TEXT,
    amount NUMERIC(15, 2),
    cash_impact NUMERIC(15, 2),
    drawer_impact NUMERIC(15, 2),
    bank_impact NUMERIC(15, 2),
    reason TEXT,
    reversal_id TEXT,
    performed_by TEXT,
    summary TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Add Payback targets, purchase budget caps & void/reversal columns to vendors table
ALTER TABLE IF EXISTS vendors 
    ADD COLUMN IF NOT EXISTS yearly_payback_target NUMERIC(15, 2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS monthly_purchase_cap NUMERIC(15, 2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS is_voided BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by TEXT,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS reverses_id TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by_id TEXT;

-- 5. Add void and reversal columns to purchases, expenses, and returns
ALTER TABLE IF EXISTS purchases 
    ADD COLUMN IF NOT EXISTS is_voided BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by TEXT,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS reverses_id TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by_id TEXT;

ALTER TABLE IF EXISTS expenses 
    ADD COLUMN IF NOT EXISTS is_voided BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by TEXT,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS reverses_id TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by_id TEXT;

ALTER TABLE IF EXISTS vendor_returns 
    ADD COLUMN IF NOT EXISTS is_voided BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by TEXT,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS reverses_id TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by_id TEXT;

ALTER TABLE IF EXISTS customer_returns 
    ADD COLUMN IF NOT EXISTS is_voided BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by TEXT,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS reverses_id TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by_id TEXT;

ALTER TABLE IF EXISTS sales 
    ADD COLUMN IF NOT EXISTS is_voided BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS voided_by TEXT,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS reverses_id TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by_id TEXT;

NOTIFY pgrst, 'reload schema';
