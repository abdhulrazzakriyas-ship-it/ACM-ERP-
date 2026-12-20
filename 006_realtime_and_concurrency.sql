-- ============================================================================
-- ATASO BOOK INDUSTRIES - COMPLETE CHEQUE MANAGEMENT SYSTEM
-- Migration 006: Idempotency (client_tx_id), Optimistic Concurrency (row_version),
-- and Supabase Realtime Publication Setup (Repeatable & Non-Destructive)
-- ============================================================================

-- 1. Add client_tx_id for duplicate-free offline/retry submissions
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS client_tx_id TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS client_tx_id TEXT;
ALTER TABLE public.cheques ADD COLUMN IF NOT EXISTS client_tx_id TEXT;
ALTER TABLE public.handover_records ADD COLUMN IF NOT EXISTS client_tx_id TEXT;
ALTER TABLE public.deposit_batches ADD COLUMN IF NOT EXISTS client_tx_id TEXT;
ALTER TABLE public.returned_cheques ADD COLUMN IF NOT EXISTS client_tx_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_client_tx_id ON public.customers(client_tx_id) WHERE client_tx_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_client_tx_id ON public.orders(client_tx_id) WHERE client_tx_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cheques_client_tx_id ON public.cheques(client_tx_id) WHERE client_tx_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_handovers_client_tx_id ON public.handover_records(client_tx_id) WHERE client_tx_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_deposits_client_tx_id ON public.deposit_batches(client_tx_id) WHERE client_tx_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_returns_client_tx_id ON public.returned_cheques(client_tx_id) WHERE client_tx_id IS NOT NULL;

-- 2. Add row_version for optimistic concurrency control (conflict detection)
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS row_version INT NOT NULL DEFAULT 1;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS row_version INT NOT NULL DEFAULT 1;
ALTER TABLE public.cheques ADD COLUMN IF NOT EXISTS row_version INT NOT NULL DEFAULT 1;
ALTER TABLE public.company_settings ADD COLUMN IF NOT EXISTS row_version INT NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.bump_row_version()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.row_version := COALESCE(OLD.row_version, 1) + 1;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_version ON public.customers;
CREATE TRIGGER trg_customers_version BEFORE UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.bump_row_version();

DROP TRIGGER IF EXISTS trg_orders_version ON public.orders;
CREATE TRIGGER trg_orders_version BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.bump_row_version();

DROP TRIGGER IF EXISTS trg_cheques_version ON public.cheques;
CREATE TRIGGER trg_cheques_version BEFORE UPDATE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.bump_row_version();

DROP TRIGGER IF EXISTS trg_company_settings_version ON public.company_settings;
CREATE TRIGGER trg_company_settings_version BEFORE UPDATE ON public.company_settings FOR EACH ROW EXECUTE FUNCTION public.bump_row_version();

-- 3. Enable Supabase Realtime publication safely for required tables
DO $$
DECLARE
    tbl TEXT;
    tables TEXT[] := ARRAY[
        'customers', 'orders', 'cheques', 'cheque_date_history',
        'collection_records', 'handover_records', 'deposit_batches',
        'deposit_transactions', 'bank_reconciliations', 'returned_cheques',
        'replacement_cheques', 'areas', 'routes', 'user_profiles',
        'user_permission_overrides', 'notifications', 'company_settings'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        END IF;
    END LOOP;
END;
$$;
