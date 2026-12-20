-- >>> BEGIN 001_schema.sql <<<
-- ============================================================================
-- ATASO BOOK INDUSTRIES - COMPLETE CHEQUE MANAGEMENT SYSTEM
-- Migration 001: Normalized PostgreSQL Schema
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ============================================================================
-- 1. COMPANY SETTINGS & SYSTEM CONFIGURATION
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.company_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_name TEXT NOT NULL DEFAULT 'ATASO BOOK INDUSTRIES',
    address TEXT NOT NULL DEFAULT 'No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.',
    telephones TEXT[] NOT NULL DEFAULT ARRAY['0777 860 495', '0777 278 126', '0773 666 939'],
    email TEXT NOT NULL DEFAULT 'atasobook@gmail.com',
    timezone TEXT NOT NULL DEFAULT 'Asia/Colombo',
    currency_code TEXT NOT NULL DEFAULT 'LKR',
    salesperson_1_label TEXT NOT NULL DEFAULT 'Salesperson 1',
    salesperson_2_label TEXT NOT NULL DEFAULT 'Salesperson 2',
    require_date_change_approval BOOLEAN NOT NULL DEFAULT FALSE,
    allow_partial_deposits BOOLEAN NOT NULL DEFAULT FALSE,
    default_reminder_time TIME NOT NULL DEFAULT '08:00:00',
    default_quiet_start TIME NOT NULL DEFAULT '21:00:00',
    default_quiet_end TIME NOT NULL DEFAULT '07:00:00',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id)
);

-- ============================================================================
-- 2. ROLES, PERMISSIONS & USER PROFILES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    is_owner BOOLEAN NOT NULL DEFAULT FALSE,
    is_salesperson_restricted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.permissions (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
    role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
    permission_key TEXT NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE IF NOT EXISTS public.user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    role_id UUID NOT NULL REFERENCES public.roles(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    salesperson_slot TEXT CHECK (salesperson_slot IN ('salesperson_1', 'salesperson_2')),
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES auth.users(id)
);

CREATE TABLE IF NOT EXISTS public.user_permission_overrides (
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    permission_key TEXT NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
    granted BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id),
    PRIMARY KEY (user_id, permission_key)
);

-- ============================================================================
-- 3. SALESPEOPLE, AREAS & ROUTES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.salespeople (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_key TEXT UNIQUE CHECK (slot_key IN ('salesperson_1', 'salesperson_2')),
    name TEXT NOT NULL,
    phone TEXT,
    user_id UUID UNIQUE REFERENCES public.user_profiles(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.areas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    town TEXT,
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.routes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    assigned_salesperson_id UUID REFERENCES public.salespeople(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.route_areas (
    route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
    area_id UUID NOT NULL REFERENCES public.areas(id) ON DELETE CASCADE,
    PRIMARY KEY (route_id, area_id)
);

CREATE TABLE IF NOT EXISTS public.route_assignment_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
    previous_salesperson_id UUID REFERENCES public.salespeople(id),
    new_salesperson_id UUID REFERENCES public.salespeople(id),
    changed_by UUID REFERENCES public.user_profiles(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT
);

-- ============================================================================
-- 4. CUSTOMERS & ORDERS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_code TEXT NOT NULL UNIQUE,
    shop_name TEXT NOT NULL,
    contact_person TEXT,
    telephone TEXT NOT NULL,
    registered_address TEXT,
    collection_area_id UUID REFERENCES public.areas(id),
    collection_area_name TEXT,
    town TEXT,
    default_route_id UUID REFERENCES public.routes(id),
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_reference TEXT NOT NULL UNIQUE,
    order_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE,
    customer_id UUID NOT NULL REFERENCES public.customers(id),
    customer_contact TEXT,
    description TEXT,
    order_amount NUMERIC(15, 2) NOT NULL CHECK (order_amount >= 0),
    collection_source TEXT NOT NULL CHECK (collection_source IN ('salesperson_1', 'salesperson_2', 'direct_company')),
    assigned_salesperson_id UUID REFERENCES public.salespeople(id),
    order_status TEXT NOT NULL DEFAULT 'open' CHECK (order_status IN ('open', 'partial_paid', 'completed', 'cancelled')),
    notes TEXT,
    created_by UUID REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. BANKS & COMPANY BANK ACCOUNTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.banks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    short_code TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.company_bank_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_id UUID NOT NULL REFERENCES public.banks(id),
    bank_name TEXT NOT NULL,
    branch_name TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (bank_name, account_number)
);

-- ============================================================================
-- 6. CHEQUES & HISTORICAL TRACKING
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.cheques (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    internal_ref TEXT NOT NULL UNIQUE,
    customer_id UUID REFERENCES public.customers(id),
    issuer_name TEXT NOT NULL,
    contact_number TEXT,
    order_id UUID REFERENCES public.orders(id),
    bank_id UUID REFERENCES public.banks(id),
    bank_name TEXT NOT NULL,
    bank_branch TEXT,
    cheque_number TEXT NOT NULL,
    amount NUMERIC(15, 2) NOT NULL CHECK (amount > 0),
    deposited_amount NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (deposited_amount >= 0),
    original_cheque_date DATE NOT NULL,
    current_cheque_date DATE NOT NULL,
    date_received DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE,
    collection_source TEXT NOT NULL CHECK (collection_source IN ('salesperson_1', 'salesperson_2', 'direct_company')),
    salesperson_id UUID REFERENCES public.salespeople(id),
    received_by_name TEXT NOT NULL,
    received_by_user_id UUID REFERENCES public.user_profiles(id),
    -- Historical snapshot of area, town, shop, route at time of cheque registration
    collection_area_id UUID REFERENCES public.areas(id),
    collection_area_name TEXT,
    town TEXT,
    customer_shop TEXT,
    route_id UUID REFERENCES public.routes(id),
    route_name TEXT,
    planned_deposit_date DATE,
    actual_deposit_date DATE,
    cleared_date DATE,
    status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN (
        'registered',
        'with_salesperson',
        'received_by_company',
        'scheduled_deposit',
        'deposited',
        'pending_clearance',
        'cleared',
        'returned',
        'replaced',
        'cancelled'
    )),
    physical_holder_type TEXT NOT NULL DEFAULT 'salesperson' CHECK (physical_holder_type IN ('salesperson', 'company_office', 'bank', 'returned_to_customer', 'archived')),
    physical_holder_name TEXT,
    physical_holder_user_id UUID REFERENCES public.user_profiles(id),
    is_replacement BOOLEAN NOT NULL DEFAULT FALSE,
    replaces_cheque_id UUID REFERENCES public.cheques(id),
    replaced_by_cheque_id UUID REFERENCES public.cheques(id),
    duplicate_override BOOLEAN NOT NULL DEFAULT FALSE,
    duplicate_override_reason TEXT,
    notes TEXT,
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES public.user_profiles(id),
    cancellation_reason TEXT,
    created_by UUID REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cheque_date_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID NOT NULL REFERENCES public.cheques(id) ON DELETE CASCADE,
    change_type TEXT NOT NULL DEFAULT 'cheque_date' CHECK (change_type IN ('cheque_date', 'planned_deposit_date')),
    previous_date DATE NOT NULL,
    new_date DATE NOT NULL,
    reason TEXT NOT NULL,
    approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
    approved_by UUID REFERENCES public.user_profiles(id),
    approved_at TIMESTAMPTZ,
    supporting_doc_id UUID,
    changed_by UUID NOT NULL REFERENCES public.user_profiles(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cheque_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID NOT NULL REFERENCES public.cheques(id) ON DELETE CASCADE,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    reason TEXT,
    changed_by UUID REFERENCES public.user_profiles(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. COLLECTIONS & HANDOVERS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.collection_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID NOT NULL REFERENCES public.cheques(id) ON DELETE CASCADE,
    collection_source TEXT NOT NULL CHECK (collection_source IN ('salesperson_1', 'salesperson_2', 'direct_company')),
    salesperson_id UUID REFERENCES public.salespeople(id),
    collected_by_name TEXT NOT NULL,
    collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    area_name TEXT,
    town TEXT,
    route_name TEXT,
    location_notes TEXT,
    receipt_number TEXT,
    created_by UUID REFERENCES public.user_profiles(id)
);

CREATE TABLE IF NOT EXISTS public.handover_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID NOT NULL REFERENCES public.cheques(id) ON DELETE CASCADE,
    from_holder_type TEXT NOT NULL CHECK (from_holder_type IN ('customer', 'salesperson', 'company_office', 'bank')),
    from_holder_name TEXT NOT NULL,
    to_holder_type TEXT NOT NULL CHECK (to_holder_type IN ('salesperson', 'company_office', 'bank', 'customer')),
    to_holder_name TEXT NOT NULL,
    handover_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE,
    handover_time TIME NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::TIME,
    location TEXT,
    responsible_user_id UUID REFERENCES public.user_profiles(id),
    handover_status TEXT NOT NULL DEFAULT 'completed' CHECK (handover_status IN ('pending', 'completed')),
    notes TEXT,
    supporting_doc_id UUID,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 8. DEPOSIT BATCHES, TRANSACTIONS & BANK RECONCILIATION
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.deposit_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_reference TEXT NOT NULL UNIQUE,
    company_bank_account_id UUID NOT NULL REFERENCES public.company_bank_accounts(id),
    bank_name TEXT NOT NULL,
    actual_deposit_date DATE NOT NULL,
    total_amount NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    deposit_reference TEXT,
    receipt_number TEXT,
    deposited_by_name TEXT NOT NULL,
    deposited_by_user_id UUID REFERENCES public.user_profiles(id),
    notes TEXT,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.deposit_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id UUID NOT NULL REFERENCES public.deposit_batches(id) ON DELETE CASCADE,
    cheque_id UUID NOT NULL REFERENCES public.cheques(id),
    deposit_amount NUMERIC(15, 2) NOT NULL CHECK (deposit_amount > 0),
    is_partial BOOLEAN NOT NULL DEFAULT FALSE,
    remaining_balance NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (remaining_balance >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (batch_id, cheque_id)
);

CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID NOT NULL REFERENCES public.cheques(id),
    deposit_transaction_id UUID REFERENCES public.deposit_transactions(id),
    deposit_reference TEXT,
    bank_name TEXT NOT NULL,
    deposit_date DATE,
    recorded_amount NUMERIC(15, 2) NOT NULL,
    bank_statement_amount NUMERIC(15, 2),
    difference_amount NUMERIC(15, 2) GENERATED ALWAYS AS (COALESCE(bank_statement_amount, 0) - recorded_amount) STORED,
    reconciliation_status TEXT NOT NULL DEFAULT 'pending_clearance' CHECK (
        reconciliation_status IN ('matched', 'unmatched', 'amount_mismatch', 'pending_clearance', 'returned')
    ),
    clearance_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    clearance_date DATE,
    statement_reference TEXT,
    notes TEXT,
    reconciled_by UUID REFERENCES public.user_profiles(id),
    reconciled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 9. RETURNED CHEQUES & REPLACEMENT RELATIONSHIPS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.returned_cheques (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID NOT NULL REFERENCES public.cheques(id),
    return_date DATE NOT NULL,
    return_reason TEXT NOT NULL,
    followup_status TEXT NOT NULL DEFAULT 'returned' CHECK (
        followup_status IN ('returned', 'customer_notified', 'awaiting_replacement', 'replacement_received', 'resolved', 'unresolved')
    ),
    recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.replacement_cheques (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_cheque_id UUID NOT NULL REFERENCES public.cheques(id),
    replacement_cheque_id UUID NOT NULL UNIQUE REFERENCES public.cheques(id),
    returned_cheque_record_id UUID REFERENCES public.returned_cheques(id),
    linked_by UUID NOT NULL REFERENCES public.user_profiles(id),
    linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT,
    CHECK (original_cheque_id <> replacement_cheque_id)
);

-- ============================================================================
-- 10. DOCUMENT ARCHIVE METADATA
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id UUID REFERENCES public.cheques(id) ON DELETE CASCADE,
    deposit_batch_id UUID REFERENCES public.deposit_batches(id) ON DELETE CASCADE,
    returned_cheque_id UUID REFERENCES public.returned_cheques(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL CHECK (document_type IN (
        'cheque_front',
        'cheque_back',
        'deposit_slip',
        'return_advice',
        'date_change_doc',
        'replacement_cheque_doc',
        'handover_doc',
        'cancellation_doc',
        'supporting_doc'
    )),
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes BIGINT,
    storage_bucket TEXT NOT NULL DEFAULT 'cheque-documents',
    storage_path TEXT NOT NULL UNIQUE,
    is_original BOOLEAN NOT NULL DEFAULT TRUE,
    uploaded_by UUID NOT NULL REFERENCES public.user_profiles(id),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT
);

-- ============================================================================
-- 11. NOTIFICATIONS, PUSH SUBSCRIPTIONS & DEVICES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.device_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    device_name TEXT NOT NULL,
    platform TEXT,
    user_agent TEXT,
    is_standalone_pwa BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    device_id UUID REFERENCES public.device_registrations(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failure_count INT NOT NULL DEFAULT 0,
    last_success_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    enabled_categories TEXT[] NOT NULL DEFAULT ARRAY[
        'deposit_tomorrow', 'deposit_today', 'deposit_overdue', 'upcoming_cheque_date',
        'date_changed', 'new_cheque', 'handover_completed', 'pending_handover',
        'cheque_deposited', 'clearance_confirmed', 'cheque_returned', 'replacement_received',
        'deposit_batch_created', 'cheque_cancelled', 'owner_alert'
    ],
    preferred_time TIME NOT NULL DEFAULT '08:00:00',
    quiet_hours_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    quiet_start TIME NOT NULL DEFAULT '21:00:00',
    quiet_end TIME NOT NULL DEFAULT '07:00:00',
    reminder_days_before INT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    notification_type TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    cheque_id UUID REFERENCES public.cheques(id) ON DELETE SET NULL,
    cheque_internal_ref TEXT,
    is_important BOOLEAN NOT NULL DEFAULT FALSE,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    dedup_key TEXT,
    push_status TEXT NOT NULL DEFAULT 'pending' CHECK (push_status IN ('pending', 'sent', 'failed', 'skipped', 'in_app_only')),
    sent_at TIMESTAMPTZ,
    delivery_response TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, dedup_key)
);

-- ============================================================================
-- 12. AUDIT LOGS & BACKUP HISTORY
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.user_profiles(id),
    username TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID,
    record_reference TEXT,
    previous_value JSONB,
    new_value JSONB,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.backup_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    backup_type TEXT NOT NULL CHECK (backup_type IN ('database_export', 'storage_manifest', 'full_backup', 'restore_test')),
    status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed')),
    file_name TEXT,
    record_counts JSONB,
    notes TEXT,
    initiated_by UUID REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- ============================================================================
-- 13. INDEXES FOR PERFORMANCE
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_cheques_internal_ref ON public.cheques(internal_ref);
CREATE INDEX IF NOT EXISTS idx_cheques_cheque_number ON public.cheques(cheque_number);
CREATE INDEX IF NOT EXISTS idx_cheques_bank_cheque ON public.cheques(LOWER(bank_name), cheque_number);
CREATE INDEX IF NOT EXISTS idx_cheques_customer_id ON public.cheques(customer_id);
CREATE INDEX IF NOT EXISTS idx_cheques_order_id ON public.cheques(order_id);
CREATE INDEX IF NOT EXISTS idx_cheques_salesperson_id ON public.cheques(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_cheques_status ON public.cheques(status);
CREATE INDEX IF NOT EXISTS idx_cheques_planned_deposit ON public.cheques(planned_deposit_date);
CREATE INDEX IF NOT EXISTS idx_cheques_current_date ON public.cheques(current_cheque_date);
CREATE INDEX IF NOT EXISTS idx_cheques_date_received ON public.cheques(date_received);
CREATE INDEX IF NOT EXISTS idx_cheques_collection_source ON public.cheques(collection_source);
CREATE INDEX IF NOT EXISTS idx_customers_shop_trgm ON public.customers USING gin(shop_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_record_ref ON public.audit_logs(record_reference);
CREATE INDEX IF NOT EXISTS idx_handovers_cheque_id ON public.handover_records(cheque_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_date_history_cheque_id ON public.cheque_date_history(cheque_id, changed_at DESC);

-- >>> END 001_schema.sql <<<

-- >>> BEGIN 002_rls_and_auth.sql <<<
-- ============================================================================
-- ATASO BOOK INDUSTRIES - COMPLETE CHEQUE MANAGEMENT SYSTEM
-- Migration 002: Security Helper Functions & Row Level Security (RLS)
-- ============================================================================

-- Helper: Check if current authenticated user is active
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.user_profiles
        WHERE id = auth.uid() AND is_active = TRUE
    );
$$;

-- Helper: Check if current user is Owner / Super Admin
CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_profiles up
        JOIN public.roles r ON r.id = up.role_id
        WHERE up.id = auth.uid()
          AND up.is_active = TRUE
          AND r.is_owner = TRUE
    );
$$;

-- Helper: Check if current user has a specific permission (respecting overrides)
CREATE OR REPLACE FUNCTION public.has_permission(p_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_owner BOOLEAN;
    v_override BOOLEAN;
    v_role_has BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN FALSE;
    END IF;

    IF NOT public.is_active_user() THEN
        RETURN FALSE;
    END IF;

    IF public.is_owner() THEN
        RETURN TRUE;
    END IF;

    -- Check user-level override first
    SELECT upo.granted INTO v_override
    FROM public.user_permission_overrides upo
    WHERE upo.user_id = auth.uid() AND upo.permission_key = p_key;

    IF v_override IS NOT NULL THEN
        RETURN v_override;
    END IF;

    -- Fall back to role permission
    SELECT EXISTS (
        SELECT 1
        FROM public.user_profiles up
        JOIN public.role_permissions rp ON rp.role_id = up.role_id
        WHERE up.id = auth.uid()
          AND rp.permission_key = p_key
    ) INTO v_role_has;

    RETURN COALESCE(v_role_has, FALSE);
END;
$$;

-- Helper: Check if user is restricted to their own salesperson records
CREATE OR REPLACE FUNCTION public.is_salesperson_restricted()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE((
        SELECT r.is_salesperson_restricted
        FROM public.user_profiles up
        JOIN public.roles r ON r.id = up.role_id
        WHERE up.id = auth.uid() AND up.is_active = TRUE
    ), TRUE);
$$;

-- Helper: Get salesperson.id linked to current user (if any)
CREATE OR REPLACE FUNCTION public.current_salesperson_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT s.id
    FROM public.salespeople s
    WHERE s.user_id = auth.uid()
    LIMIT 1;
$$;

-- Helper: Can current user access a specific cheque row?
CREATE OR REPLACE FUNCTION public.can_access_cheque(p_cheque_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.cheques c
        WHERE c.id = p_cheque_id
          AND public.has_permission('cheque_view')
          AND (
              NOT public.is_salesperson_restricted()
              OR c.salesperson_id = public.current_salesperson_id()
              OR c.received_by_user_id = auth.uid()
              OR c.created_by = auth.uid()
          )
    );
$$;

-- ============================================================================
-- ENABLE RLS ON ALL TABLES
-- ============================================================================
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salespeople ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_assignment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheque_date_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheque_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deposit_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deposit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.returned_cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.replacement_cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_history ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- POLICIES
-- ============================================================================

-- company_settings: active users can read; only system_settings permission/owner can update
DROP POLICY IF EXISTS company_settings_select ON public.company_settings;
CREATE POLICY company_settings_select ON public.company_settings
    FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS company_settings_update ON public.company_settings;
CREATE POLICY company_settings_update ON public.company_settings
    FOR UPDATE USING (public.has_permission('system_settings'))
    WITH CHECK (public.has_permission('system_settings'));

-- roles, permissions, role_permissions: active users can read; only owner/user_management can modify
DROP POLICY IF EXISTS roles_select ON public.roles;
CREATE POLICY roles_select ON public.roles FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS roles_write ON public.roles;
CREATE POLICY roles_write ON public.roles FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

DROP POLICY IF EXISTS permissions_select ON public.permissions;
CREATE POLICY permissions_select ON public.permissions FOR SELECT USING (public.is_active_user());

DROP POLICY IF EXISTS role_permissions_select ON public.role_permissions;
CREATE POLICY role_permissions_select ON public.role_permissions FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS role_permissions_write ON public.role_permissions;
CREATE POLICY role_permissions_write ON public.role_permissions FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- user_profiles: user can view self; user_management/owner can view all; only owner/user_management can write
DROP POLICY IF EXISTS user_profiles_select ON public.user_profiles;
CREATE POLICY user_profiles_select ON public.user_profiles
    FOR SELECT USING (id = auth.uid() OR public.has_permission('user_management'));
DROP POLICY IF EXISTS user_profiles_insert ON public.user_profiles;
CREATE POLICY user_profiles_insert ON public.user_profiles
    FOR INSERT WITH CHECK (public.is_owner() OR public.has_permission('user_management'));
DROP POLICY IF EXISTS user_profiles_update ON public.user_profiles;
CREATE POLICY user_profiles_update ON public.user_profiles
    FOR UPDATE USING (public.is_owner() OR public.has_permission('user_management'))
    WITH CHECK (public.is_owner() OR public.has_permission('user_management'));

-- user_permission_overrides: user can read own; only owner can write
DROP POLICY IF EXISTS upo_select ON public.user_permission_overrides;
CREATE POLICY upo_select ON public.user_permission_overrides
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));
DROP POLICY IF EXISTS upo_write ON public.user_permission_overrides;
CREATE POLICY upo_write ON public.user_permission_overrides
    FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- salespeople: active users can read; owner/system_settings can write
DROP POLICY IF EXISTS salespeople_select ON public.salespeople;
CREATE POLICY salespeople_select ON public.salespeople FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS salespeople_write ON public.salespeople;
CREATE POLICY salespeople_write ON public.salespeople
    FOR ALL USING (public.has_permission('system_settings') OR public.is_owner())
    WITH CHECK (public.has_permission('system_settings') OR public.is_owner());

-- areas & routes
DROP POLICY IF EXISTS areas_select ON public.areas;
CREATE POLICY areas_select ON public.areas FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS areas_write ON public.areas;
CREATE POLICY areas_write ON public.areas
    FOR ALL USING (public.has_permission('area_management'))
    WITH CHECK (public.has_permission('area_management'));

DROP POLICY IF EXISTS routes_select ON public.routes;
CREATE POLICY routes_select ON public.routes FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS routes_write ON public.routes;
CREATE POLICY routes_write ON public.routes
    FOR ALL USING (public.has_permission('route_management'))
    WITH CHECK (public.has_permission('route_management'));

DROP POLICY IF EXISTS route_areas_select ON public.route_areas;
CREATE POLICY route_areas_select ON public.route_areas FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS route_areas_write ON public.route_areas;
CREATE POLICY route_areas_write ON public.route_areas
    FOR ALL USING (public.has_permission('route_management'))
    WITH CHECK (public.has_permission('route_management'));

DROP POLICY IF EXISTS route_history_select ON public.route_assignment_history;
CREATE POLICY route_history_select ON public.route_assignment_history FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS route_history_insert ON public.route_assignment_history;
CREATE POLICY route_history_insert ON public.route_assignment_history
    FOR INSERT WITH CHECK (public.has_permission('route_management'));

-- customers
DROP POLICY IF EXISTS customers_select ON public.customers;
CREATE POLICY customers_select ON public.customers
    FOR SELECT USING (public.has_permission('customers') OR public.has_permission('cheque_view'));
DROP POLICY IF EXISTS customers_insert ON public.customers;
CREATE POLICY customers_insert ON public.customers
    FOR INSERT WITH CHECK (public.has_permission('customers'));
DROP POLICY IF EXISTS customers_update ON public.customers;
CREATE POLICY customers_update ON public.customers
    FOR UPDATE USING (public.has_permission('customers'))
    WITH CHECK (public.has_permission('customers'));

-- orders
DROP POLICY IF EXISTS orders_select ON public.orders;
CREATE POLICY orders_select ON public.orders
    FOR SELECT USING (
        public.has_permission('orders')
        AND (
            NOT public.is_salesperson_restricted()
            OR assigned_salesperson_id = public.current_salesperson_id()
            OR created_by = auth.uid()
        )
    );
DROP POLICY IF EXISTS orders_insert ON public.orders;
CREATE POLICY orders_insert ON public.orders
    FOR INSERT WITH CHECK (public.has_permission('orders'));
DROP POLICY IF EXISTS orders_update ON public.orders;
CREATE POLICY orders_update ON public.orders
    FOR UPDATE USING (
        public.has_permission('orders')
        AND (
            NOT public.is_salesperson_restricted()
            OR assigned_salesperson_id = public.current_salesperson_id()
            OR created_by = auth.uid()
        )
    )
    WITH CHECK (public.has_permission('orders'));

-- banks & company_bank_accounts
DROP POLICY IF EXISTS banks_select ON public.banks;
CREATE POLICY banks_select ON public.banks FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS banks_write ON public.banks;
CREATE POLICY banks_write ON public.banks
    FOR ALL USING (public.has_permission('system_settings') OR public.has_permission('bank_deposits'))
    WITH CHECK (public.has_permission('system_settings') OR public.has_permission('bank_deposits'));

DROP POLICY IF EXISTS company_bank_accounts_select ON public.company_bank_accounts;
CREATE POLICY company_bank_accounts_select ON public.company_bank_accounts FOR SELECT USING (public.is_active_user());
DROP POLICY IF EXISTS company_bank_accounts_write ON public.company_bank_accounts;
CREATE POLICY company_bank_accounts_write ON public.company_bank_accounts
    FOR ALL USING (public.has_permission('system_settings') OR public.has_permission('bank_deposits'))
    WITH CHECK (public.has_permission('system_settings') OR public.has_permission('bank_deposits'));

-- cheques (NO DELETE policy: financial records are never permanently deleted)
DROP POLICY IF EXISTS cheques_select ON public.cheques;
CREATE POLICY cheques_select ON public.cheques
    FOR SELECT USING (
        public.has_permission('cheque_view')
        AND (
            NOT public.is_salesperson_restricted()
            OR salesperson_id = public.current_salesperson_id()
            OR received_by_user_id = auth.uid()
            OR created_by = auth.uid()
        )
    );
DROP POLICY IF EXISTS cheques_insert ON public.cheques;
CREATE POLICY cheques_insert ON public.cheques
    FOR INSERT WITH CHECK (public.has_permission('cheque_register'));
DROP POLICY IF EXISTS cheques_update ON public.cheques;
CREATE POLICY cheques_update ON public.cheques
    FOR UPDATE USING (
        (public.has_permission('cheque_edit') OR public.has_permission('cheque_date_change')
         OR public.has_permission('cheque_cancel') OR public.has_permission('handover_management')
         OR public.has_permission('bank_deposits') OR public.has_permission('cheque_clearance')
         OR public.has_permission('returned_cheques'))
        AND (
            NOT public.is_salesperson_restricted()
            OR salesperson_id = public.current_salesperson_id()
            OR received_by_user_id = auth.uid()
            OR created_by = auth.uid()
        )
    );

-- cheque_date_history & cheque_status_history (append-only)
DROP POLICY IF EXISTS date_history_select ON public.cheque_date_history;
CREATE POLICY date_history_select ON public.cheque_date_history
    FOR SELECT USING (public.can_access_cheque(cheque_id));
DROP POLICY IF EXISTS date_history_insert ON public.cheque_date_history;
CREATE POLICY date_history_insert ON public.cheque_date_history
    FOR INSERT WITH CHECK (public.has_permission('cheque_date_change') AND public.can_access_cheque(cheque_id));
DROP POLICY IF EXISTS date_history_update ON public.cheque_date_history;
CREATE POLICY date_history_update ON public.cheque_date_history
    FOR UPDATE USING (public.is_owner() OR public.has_permission('cheque_date_change'));

DROP POLICY IF EXISTS status_history_select ON public.cheque_status_history;
CREATE POLICY status_history_select ON public.cheque_status_history
    FOR SELECT USING (public.can_access_cheque(cheque_id));
DROP POLICY IF EXISTS status_history_insert ON public.cheque_status_history;
CREATE POLICY status_history_insert ON public.cheque_status_history
    FOR INSERT WITH CHECK (public.is_active_user());

-- collections & handovers
DROP POLICY IF EXISTS collections_select ON public.collection_records;
CREATE POLICY collections_select ON public.collection_records
    FOR SELECT USING (public.can_access_cheque(cheque_id) AND (public.has_permission('collection_management') OR public.has_permission('cheque_view')));
DROP POLICY IF EXISTS collections_insert ON public.collection_records;
CREATE POLICY collections_insert ON public.collection_records
    FOR INSERT WITH CHECK (public.has_permission('cheque_register') OR public.has_permission('collection_management'));

DROP POLICY IF EXISTS handovers_select ON public.handover_records;
CREATE POLICY handovers_select ON public.handover_records
    FOR SELECT USING (public.can_access_cheque(cheque_id) AND (public.has_permission('handover_management') OR public.has_permission('collection_management') OR public.has_permission('cheque_view')));
DROP POLICY IF EXISTS handovers_insert ON public.handover_records;
CREATE POLICY handovers_insert ON public.handover_records
    FOR INSERT WITH CHECK (public.has_permission('handover_management'));
DROP POLICY IF EXISTS handovers_update ON public.handover_records;
CREATE POLICY handovers_update ON public.handover_records
    FOR UPDATE USING (public.has_permission('handover_management'));

-- deposit_batches & deposit_transactions
DROP POLICY IF EXISTS deposit_batches_select ON public.deposit_batches;
CREATE POLICY deposit_batches_select ON public.deposit_batches
    FOR SELECT USING (public.has_permission('bank_deposits') OR public.has_permission('bank_reconciliation') OR public.has_permission('deposit_schedule') OR public.has_permission('reports'));
DROP POLICY IF EXISTS deposit_batches_insert ON public.deposit_batches;
CREATE POLICY deposit_batches_insert ON public.deposit_batches
    FOR INSERT WITH CHECK (public.has_permission('bank_deposits'));
DROP POLICY IF EXISTS deposit_batches_update ON public.deposit_batches;
CREATE POLICY deposit_batches_update ON public.deposit_batches
    FOR UPDATE USING (public.has_permission('bank_deposits'));

DROP POLICY IF EXISTS deposit_tx_select ON public.deposit_transactions;
CREATE POLICY deposit_tx_select ON public.deposit_transactions
    FOR SELECT USING (public.has_permission('bank_deposits') OR public.has_permission('bank_reconciliation') OR public.can_access_cheque(cheque_id));
DROP POLICY IF EXISTS deposit_tx_insert ON public.deposit_transactions;
CREATE POLICY deposit_tx_insert ON public.deposit_transactions
    FOR INSERT WITH CHECK (public.has_permission('bank_deposits'));

-- bank_reconciliations
DROP POLICY IF EXISTS recon_select ON public.bank_reconciliations;
CREATE POLICY recon_select ON public.bank_reconciliations
    FOR SELECT USING (public.has_permission('bank_reconciliation') OR public.has_permission('cheque_clearance') OR public.has_permission('reports'));
DROP POLICY IF EXISTS recon_write ON public.bank_reconciliations;
CREATE POLICY recon_write ON public.bank_reconciliations
    FOR ALL USING (public.has_permission('bank_reconciliation') OR public.has_permission('cheque_clearance'))
    WITH CHECK (public.has_permission('bank_reconciliation') OR public.has_permission('cheque_clearance'));

-- returned_cheques & replacement_cheques
DROP POLICY IF EXISTS returned_select ON public.returned_cheques;
CREATE POLICY returned_select ON public.returned_cheques
    FOR SELECT USING (public.has_permission('returned_cheques') OR public.can_access_cheque(cheque_id));
DROP POLICY IF EXISTS returned_write ON public.returned_cheques;
CREATE POLICY returned_write ON public.returned_cheques
    FOR ALL USING (public.has_permission('returned_cheques'))
    WITH CHECK (public.has_permission('returned_cheques'));

DROP POLICY IF EXISTS replacement_select ON public.replacement_cheques;
CREATE POLICY replacement_select ON public.replacement_cheques
    FOR SELECT USING (public.has_permission('replacement_cheques') OR public.has_permission('returned_cheques') OR public.can_access_cheque(original_cheque_id));
DROP POLICY IF EXISTS replacement_insert ON public.replacement_cheques;
CREATE POLICY replacement_insert ON public.replacement_cheques
    FOR INSERT WITH CHECK (public.has_permission('replacement_cheques'));

-- documents (append-only; no delete)
DROP POLICY IF EXISTS documents_select ON public.documents;
CREATE POLICY documents_select ON public.documents
    FOR SELECT USING (
        public.has_permission('document_download')
        AND (cheque_id IS NULL OR public.can_access_cheque(cheque_id))
    );
DROP POLICY IF EXISTS documents_insert ON public.documents;
CREATE POLICY documents_insert ON public.documents
    FOR INSERT WITH CHECK (public.has_permission('document_upload'));

-- devices, push_subscriptions, notification preferences, notifications
DROP POLICY IF EXISTS devices_select ON public.device_registrations;
CREATE POLICY devices_select ON public.device_registrations
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));
DROP POLICY IF EXISTS devices_write ON public.device_registrations;
CREATE POLICY devices_write ON public.device_registrations
    FOR ALL USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'))
    WITH CHECK (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));

DROP POLICY IF EXISTS push_sub_select ON public.push_subscriptions;
CREATE POLICY push_sub_select ON public.push_subscriptions
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));
DROP POLICY IF EXISTS push_sub_write ON public.push_subscriptions;
CREATE POLICY push_sub_write ON public.push_subscriptions
    FOR ALL USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'))
    WITH CHECK (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));

DROP POLICY IF EXISTS notif_pref_select ON public.user_notification_preferences;
CREATE POLICY notif_pref_select ON public.user_notification_preferences
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner());
DROP POLICY IF EXISTS notif_pref_write ON public.user_notification_preferences;
CREATE POLICY notif_pref_write ON public.user_notification_preferences
    FOR ALL USING (user_id = auth.uid() OR public.is_owner())
    WITH CHECK (user_id = auth.uid() OR public.is_owner());

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner());
DROP POLICY IF EXISTS notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications
    FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- audit_logs: append-only, read by owner/reports/user_management, never updated or deleted
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs
    FOR SELECT USING (public.is_owner() OR public.has_permission('user_management') OR public.has_permission('reports'));
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs
    FOR INSERT WITH CHECK (public.is_active_user());

-- backup_history: owner only
DROP POLICY IF EXISTS backup_history_all ON public.backup_history;
CREATE POLICY backup_history_all ON public.backup_history
    FOR ALL USING (public.has_permission('backup_restore') OR public.is_owner())
    WITH CHECK (public.has_permission('backup_restore') OR public.is_owner());

-- >>> END 002_rls_and_auth.sql <<<

-- >>> BEGIN 003_functions_triggers.sql <<<
-- ============================================================================
-- ATASO BOOK INDUSTRIES - COMPLETE CHEQUE MANAGEMENT SYSTEM
-- Migration 003: Business Rules, Reference Generators, Audit Triggers & RPCs
-- ============================================================================

-- Sequences for human-readable unique references
CREATE SEQUENCE IF NOT EXISTS public.seq_customer_code START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_order_ref START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_cheque_ref START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_deposit_batch_ref START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_receipt_num START 1;

CREATE OR REPLACE FUNCTION public.colombo_today()
RETURNS DATE
LANGUAGE sql
STABLE
AS $$
    SELECT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE;
$$;

-- Generate unique customer code
CREATE OR REPLACE FUNCTION public.gen_customer_code()
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT 'ATASO-CUST-' || LPAD(nextval('public.seq_customer_code')::TEXT, 4, '0');
$$;

-- Generate unique order reference
CREATE OR REPLACE FUNCTION public.gen_order_reference()
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT 'ATASO-ORD-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD') || '-' || LPAD(nextval('public.seq_order_ref')::TEXT, 4, '0');
$$;

-- Generate unique internal cheque reference
CREATE OR REPLACE FUNCTION public.gen_cheque_internal_ref()
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT 'ATASO-CHQ-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD') || '-' || LPAD(nextval('public.seq_cheque_ref')::TEXT, 4, '0');
$$;

-- Generate unique deposit batch reference
CREATE OR REPLACE FUNCTION public.gen_deposit_batch_ref()
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT 'ATASO-DEP-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD') || '-' || LPAD(nextval('public.seq_deposit_batch_ref')::TEXT, 4, '0');
$$;

-- Generate unique receipt number
CREATE OR REPLACE FUNCTION public.gen_receipt_number()
RETURNS TEXT
LANGUAGE sql
AS $$
    SELECT 'ATASO-RCPT-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD') || '-' || LPAD(nextval('public.seq_receipt_num')::TEXT, 4, '0');
$$;

-- ============================================================================
-- DUPLICATE CHEQUE DETECTION RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_duplicate_cheque(
    p_bank_name TEXT,
    p_cheque_number TEXT,
    p_exclude_cheque_id UUID DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    internal_ref TEXT,
    bank_name TEXT,
    cheque_number TEXT,
    amount NUMERIC,
    issuer_name TEXT,
    current_cheque_date DATE,
    status TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.has_permission('cheque_register') AND NOT public.has_permission('cheque_view') THEN
        RAISE EXCEPTION 'Permission denied';
    END IF;

    RETURN QUERY
    SELECT c.id, c.internal_ref, c.bank_name, c.cheque_number, c.amount,
           c.issuer_name, c.current_cheque_date, c.status, c.created_at
    FROM public.cheques c
    WHERE LOWER(TRIM(c.bank_name)) = LOWER(TRIM(p_bank_name))
      AND TRIM(c.cheque_number) = TRIM(p_cheque_number)
      AND (p_exclude_cheque_id IS NULL OR c.id <> p_exclude_cheque_id)
    ORDER BY c.created_at DESC;
END;
$$;

-- ============================================================================
-- AUDIT LOGGING HELPER
-- ============================================================================
CREATE OR REPLACE FUNCTION public.write_audit_log(
    p_action TEXT,
    p_entity_type TEXT,
    p_entity_id UUID,
    p_record_reference TEXT,
    p_previous_value JSONB DEFAULT NULL,
    p_new_value JSONB DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_username TEXT;
BEGIN
    SELECT username INTO v_username FROM public.user_profiles WHERE id = auth.uid();
    INSERT INTO public.audit_logs (
        user_id, username, action, entity_type, entity_id,
        record_reference, previous_value, new_value, notes
    ) VALUES (
        auth.uid(), COALESCE(v_username, 'system'), p_action, p_entity_type,
        p_entity_id, p_record_reference, p_previous_value, p_new_value, p_notes
    );
END;
$$;

-- ============================================================================
-- CHEQUE IMMUTABILITY & AUDIT TRIGGERS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.trg_cheques_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.internal_ref IS NULL OR TRIM(NEW.internal_ref) = '' THEN
        NEW.internal_ref := public.gen_cheque_internal_ref();
    END IF;
    IF NEW.current_cheque_date IS NULL THEN
        NEW.current_cheque_date := NEW.original_cheque_date;
    END IF;
    IF NEW.collection_source = 'direct_company' THEN
        NEW.physical_holder_type := COALESCE(NULLIF(NEW.physical_holder_type, 'salesperson'), 'company_office');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cheques_before_insert ON public.cheques;
CREATE TRIGGER cheques_before_insert
    BEFORE INSERT ON public.cheques
    FOR EACH ROW EXECUTE FUNCTION public.trg_cheques_before_insert();

CREATE OR REPLACE FUNCTION public.trg_cheques_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Business Rule 2: Original cheque date & internal_ref must never be overwritten
    IF NEW.original_cheque_date IS DISTINCT FROM OLD.original_cheque_date THEN
        RAISE EXCEPTION 'Original cheque date is immutable and cannot be modified.';
    END IF;
    IF NEW.internal_ref IS DISTINCT FROM OLD.internal_ref THEN
        RAISE EXCEPTION 'Internal cheque reference is immutable.';
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cheques_before_update ON public.cheques;
CREATE TRIGGER cheques_before_update
    BEFORE UPDATE ON public.cheques
    FOR EACH ROW EXECUTE FUNCTION public.trg_cheques_before_update();

CREATE OR REPLACE FUNCTION public.trg_cheques_after_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.cheque_status_history (cheque_id, previous_status, new_status, reason, changed_by)
        VALUES (NEW.id, NULL, NEW.status, 'Cheque registered', NEW.created_by);

        PERFORM public.write_audit_log(
            'cheque_created', 'cheques', NEW.id, NEW.internal_ref,
            NULL, to_jsonb(NEW),
            CASE WHEN NEW.duplicate_override THEN 'Duplicate override: ' || COALESCE(NEW.duplicate_override_reason, '') ELSE NULL END
        );
    ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            INSERT INTO public.cheque_status_history (cheque_id, previous_status, new_status, reason, changed_by)
            VALUES (NEW.id, OLD.status, NEW.status, COALESCE(NEW.cancellation_reason, 'Status updated'), auth.uid());
        END IF;

        PERFORM public.write_audit_log(
            CASE
                WHEN NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN 'cheque_cancelled'
                WHEN NEW.current_cheque_date IS DISTINCT FROM OLD.current_cheque_date THEN 'cheque_date_changed'
                ELSE 'cheque_edited'
            END,
            'cheques', NEW.id, NEW.internal_ref,
            to_jsonb(OLD), to_jsonb(NEW), NULL
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cheques_after_change ON public.cheques;
CREATE TRIGGER cheques_after_change
    AFTER INSERT OR UPDATE ON public.cheques
    FOR EACH ROW EXECUTE FUNCTION public.trg_cheques_after_change();

-- Audit trigger for handovers
CREATE OR REPLACE FUNCTION public.trg_handovers_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ref TEXT;
BEGIN
    SELECT internal_ref INTO v_ref FROM public.cheques WHERE id = NEW.cheque_id;
    PERFORM public.write_audit_log(
        'cheque_handed_over', 'handover_records', NEW.id, v_ref,
        NULL, to_jsonb(NEW), NEW.notes
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS handovers_after_insert ON public.handover_records;
CREATE TRIGGER handovers_after_insert
    AFTER INSERT ON public.handover_records
    FOR EACH ROW EXECUTE FUNCTION public.trg_handovers_after_insert();

-- Audit trigger for deposit batches
CREATE OR REPLACE FUNCTION public.trg_deposit_batches_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.write_audit_log(
        'deposit_batch_created', 'deposit_batches', NEW.id, NEW.batch_reference,
        NULL, to_jsonb(NEW), NEW.notes
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS deposit_batches_after_insert ON public.deposit_batches;
CREATE TRIGGER deposit_batches_after_insert
    AFTER INSERT ON public.deposit_batches
    FOR EACH ROW EXECUTE FUNCTION public.trg_deposit_batches_after_insert();

-- ============================================================================
-- DASHBOARD SUMMARY RPC (Respects RLS & avoids double-counting replacements)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_today DATE := public.colombo_today();
    v_tomorrow DATE := v_today + 1;
    v_result JSONB;
BEGIN
    SELECT jsonb_build_object(
        'today', v_today,
        'total_registered_cheques', COUNT(*) FILTER (WHERE status <> 'cancelled'),
        'total_cheque_value', COALESCE(SUM(amount) FILTER (WHERE status NOT IN ('cancelled', 'replaced')), 0),
        'salesperson_1_count', COUNT(*) FILTER (WHERE collection_source = 'salesperson_1' AND status <> 'cancelled'),
        'salesperson_1_value', COALESCE(SUM(amount) FILTER (WHERE collection_source = 'salesperson_1' AND status NOT IN ('cancelled', 'replaced')), 0),
        'salesperson_2_count', COUNT(*) FILTER (WHERE collection_source = 'salesperson_2' AND status <> 'cancelled'),
        'salesperson_2_value', COALESCE(SUM(amount) FILTER (WHERE collection_source = 'salesperson_2' AND status NOT IN ('cancelled', 'replaced')), 0),
        'direct_company_count', COUNT(*) FILTER (WHERE collection_source = 'direct_company' AND status <> 'cancelled'),
        'direct_company_value', COALESCE(SUM(amount) FILTER (WHERE collection_source = 'direct_company' AND status NOT IN ('cancelled', 'replaced')), 0),
        'with_salespeople_count', COUNT(*) FILTER (WHERE physical_holder_type = 'salesperson' AND status NOT IN ('cancelled', 'cleared', 'deposited', 'pending_clearance')),
        'with_salespeople_value', COALESCE(SUM(amount) FILTER (WHERE physical_holder_type = 'salesperson' AND status NOT IN ('cancelled', 'cleared', 'deposited', 'pending_clearance', 'replaced')), 0),
        'received_by_company_count', COUNT(*) FILTER (WHERE physical_holder_type = 'company_office' AND status NOT IN ('cancelled', 'cleared', 'deposited', 'pending_clearance')),
        'received_by_company_value', COALESCE(SUM(amount) FILTER (WHERE physical_holder_type = 'company_office' AND status NOT IN ('cancelled', 'cleared', 'deposited', 'pending_clearance', 'replaced')), 0),
        'pending_handovers_count', (SELECT COUNT(*) FROM public.handover_records WHERE handover_status = 'pending'),
        'upcoming_deposits_count', COUNT(*) FILTER (WHERE planned_deposit_date > v_today AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')),
        'upcoming_deposits_value', COALESCE(SUM(amount) FILTER (WHERE planned_deposit_date > v_today AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')), 0),
        'due_today_count', COUNT(*) FILTER (WHERE planned_deposit_date = v_today AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')),
        'due_today_value', COALESCE(SUM(amount) FILTER (WHERE planned_deposit_date = v_today AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')), 0),
        'due_tomorrow_count', COUNT(*) FILTER (WHERE planned_deposit_date = v_tomorrow AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')),
        'due_tomorrow_value', COALESCE(SUM(amount) FILTER (WHERE planned_deposit_date = v_tomorrow AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')), 0),
        'overdue_deposits_count', COUNT(*) FILTER (WHERE planned_deposit_date < v_today AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')),
        'overdue_deposits_value', COALESCE(SUM(amount) FILTER (WHERE planned_deposit_date < v_today AND status NOT IN ('deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled')), 0),
        'deposited_count', COUNT(*) FILTER (WHERE status IN ('deposited', 'pending_clearance', 'cleared')),
        'deposited_value', COALESCE(SUM(amount) FILTER (WHERE status IN ('deposited', 'pending_clearance', 'cleared')), 0),
        'pending_clearance_count', COUNT(*) FILTER (WHERE status IN ('deposited', 'pending_clearance')),
        'pending_clearance_value', COALESCE(SUM(amount) FILTER (WHERE status IN ('deposited', 'pending_clearance')), 0),
        'cleared_count', COUNT(*) FILTER (WHERE status = 'cleared'),
        'cleared_value', COALESCE(SUM(amount) FILTER (WHERE status = 'cleared'), 0),
        'returned_count', COUNT(*) FILTER (WHERE status IN ('returned', 'replaced')),
        'returned_value', COALESCE(SUM(amount) FILTER (WHERE status IN ('returned', 'replaced')), 0),
        'replacement_count', COUNT(*) FILTER (WHERE is_replacement = TRUE AND status <> 'cancelled'),
        'replacement_value', COALESCE(SUM(amount) FILTER (WHERE is_replacement = TRUE AND status <> 'cancelled'), 0),
        'date_changed_count', (SELECT COUNT(DISTINCT cheque_id) FROM public.cheque_date_history WHERE change_type = 'cheque_date' AND approval_status = 'approved'),
        'cancelled_count', COUNT(*) FILTER (WHERE status = 'cancelled'),
        'cancelled_value', COALESCE(SUM(amount) FILTER (WHERE status = 'cancelled'), 0)
    ) INTO v_result
    FROM public.cheques;

    RETURN v_result;
END;
$$;

-- >>> END 003_functions_triggers.sql <<<

-- >>> BEGIN 004_storage.sql <<<
-- ============================================================================
-- ATASO BOOK INDUSTRIES - COMPLETE CHEQUE MANAGEMENT SYSTEM
-- Migration 004: Private Storage Bucket & RLS Policies
-- ============================================================================

-- Create private bucket for cheque images, deposit slips, return advice, etc.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'cheque-documents',
    'cheque-documents',
    FALSE,
    10485760, -- 10 MB max per file
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Upload policy: requires document_upload permission
DROP POLICY IF EXISTS cheque_docs_insert ON storage.objects;
CREATE POLICY cheque_docs_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'cheque-documents'
        AND public.has_permission('document_upload')
    );

-- Download/View policy: requires document_download permission and cheque access
DROP POLICY IF EXISTS cheque_docs_select ON storage.objects;
CREATE POLICY cheque_docs_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'cheque-documents'
        AND public.has_permission('document_download')
        AND (
            NOT public.is_salesperson_restricted()
            OR EXISTS (
                SELECT 1 FROM public.documents d
                WHERE d.storage_path = name
                  AND (d.cheque_id IS NULL OR public.can_access_cheque(d.cheque_id))
            )
        )
    );

-- Note: No UPDATE or DELETE policies on storage.objects so original documents
-- can never be silently overwritten or deleted by ordinary users.

-- >>> END 004_storage.sql <<<

-- >>> BEGIN 006_realtime_and_concurrency.sql <<<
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

-- >>> END 006_realtime_and_concurrency.sql <<<

-- >>> BEGIN seed.sql <<<
-- ============================================================================
-- ATASO BOOK INDUSTRIES - COMPLETE CHEQUE MANAGEMENT SYSTEM
-- Seed Data: Company Info, Permissions, Roles, Initial Sri Lankan Banks
-- (No fake business transactions or demo cheques)
-- ============================================================================

-- 1. Company Settings
INSERT INTO public.company_settings (
    company_name, address, telephones, email, timezone, currency_code,
    salesperson_1_label, salesperson_2_label
) VALUES (
    'ATASO BOOK INDUSTRIES',
    'No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.',
    ARRAY['0777 860 495', '0777 278 126', '0773 666 939'],
    'atasobook@gmail.com',
    'Asia/Colombo',
    'LKR',
    'Salesperson 1',
    'Salesperson 2'
) ON CONFLICT DO NOTHING;

-- 2. All 27 Granular Permissions
INSERT INTO public.permissions (key, label, category) VALUES
    ('dashboard', 'Dashboard', 'Core'),
    ('orders', 'Orders', 'Core'),
    ('customers', 'Customers', 'Core'),
    ('cheque_register', 'Cheque Registration', 'Cheques'),
    ('cheque_view', 'Cheque Viewing', 'Cheques'),
    ('cheque_edit', 'Cheque Editing', 'Cheques'),
    ('cheque_date_change', 'Cheque Date Changes', 'Cheques'),
    ('cheque_cancel', 'Cheque Cancellation', 'Cheques'),
    ('collection_management', 'Collection Management', 'Operations'),
    ('handover_management', 'Handover Management', 'Operations'),
    ('area_management', 'Area Management', 'Operations'),
    ('route_management', 'Route Management', 'Operations'),
    ('deposit_schedule', 'Deposit Schedule', 'Banking'),
    ('bank_deposits', 'Bank Deposit Management', 'Banking'),
    ('bank_reconciliation', 'Bank Reconciliation', 'Banking'),
    ('cheque_clearance', 'Cheque Clearance', 'Banking'),
    ('returned_cheques', 'Returned Cheques', 'Banking'),
    ('replacement_cheques', 'Replacement Cheques', 'Banking'),
    ('document_upload', 'Document Upload', 'Documents'),
    ('document_download', 'Document Download', 'Documents'),
    ('reports', 'Reports', 'Reporting'),
    ('excel_export', 'Excel Export', 'Reporting'),
    ('pdf_export', 'PDF Export', 'Reporting'),
    ('notification_settings', 'Notification Settings', 'System'),
    ('user_management', 'User Management', 'System'),
    ('system_settings', 'System Settings', 'System'),
    ('backup_restore', 'Backup and Restore', 'System')
ON CONFLICT (key) DO NOTHING;

-- 3. Default Roles
INSERT INTO public.roles (name, description, is_system, is_owner, is_salesperson_restricted) VALUES
    ('Owner / Super Admin', 'Full unrestricted control over the entire system', TRUE, TRUE, FALSE),
    ('Manager', 'Operational oversight across all cheques, deposits, and reports', TRUE, FALSE, FALSE),
    ('Accounts Staff', 'Handles deposits, bank reconciliation, clearance, returns, and reports', TRUE, FALSE, FALSE),
    ('Salesperson 1', 'Field salesperson 1 - restricted to own collected records by default', TRUE, FALSE, TRUE),
    ('Salesperson 2', 'Field salesperson 2 - restricted to own collected records by default', TRUE, FALSE, TRUE),
    ('View-only User', 'Read-only access to dashboard, cheques, and reports', TRUE, FALSE, FALSE)
ON CONFLICT (name) DO NOTHING;

-- 4. Role Permissions Mapping
-- Owner gets all via is_owner() as well as explicit rows
INSERT INTO public.role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name = 'Owner / Super Admin'
ON CONFLICT DO NOTHING;

-- Manager
INSERT INTO public.role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM public.roles r, public.permissions p
WHERE r.name = 'Manager'
  AND p.key NOT IN ('user_management', 'system_settings', 'backup_restore')
ON CONFLICT DO NOTHING;

-- Accounts Staff
INSERT INTO public.role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM public.roles r, public.permissions p
WHERE r.name = 'Accounts Staff'
  AND p.key IN (
      'dashboard', 'customers', 'orders', 'cheque_view', 'cheque_register', 'cheque_edit',
      'cheque_date_change', 'collection_management', 'handover_management', 'deposit_schedule',
      'bank_deposits', 'bank_reconciliation', 'cheque_clearance', 'returned_cheques',
      'replacement_cheques', 'document_upload', 'document_download', 'reports',
      'excel_export', 'pdf_export', 'notification_settings'
  )
ON CONFLICT DO NOTHING;

-- Salesperson 1 & Salesperson 2
INSERT INTO public.role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM public.roles r, public.permissions p
WHERE r.name IN ('Salesperson 1', 'Salesperson 2')
  AND p.key IN (
      'dashboard', 'customers', 'orders', 'cheque_register', 'cheque_view',
      'collection_management', 'handover_management', 'document_upload',
      'document_download', 'notification_settings'
  )
ON CONFLICT DO NOTHING;

-- View-only User
INSERT INTO public.role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM public.roles r, public.permissions p
WHERE r.name = 'View-only User'
  AND p.key IN ('dashboard', 'customers', 'orders', 'cheque_view', 'deposit_schedule', 'reports')
ON CONFLICT DO NOTHING;

-- 5. Default Salesperson Slots
INSERT INTO public.salespeople (slot_key, name, is_active) VALUES
    ('salesperson_1', 'Salesperson 1', TRUE),
    ('salesperson_2', 'Salesperson 2', TRUE)
ON CONFLICT (slot_key) DO NOTHING;

-- 6. Common Sri Lankan Commercial Banks
INSERT INTO public.banks (name, short_code) VALUES
    ('Bank of Ceylon', 'BOC'),
    ('People''s Bank', 'PB'),
    ('Commercial Bank of Ceylon', 'COMB'),
    ('Hatton National Bank', 'HNB'),
    ('Sampath Bank', 'SAMP'),
    ('Seylan Bank', 'SEYB'),
    ('Nations Trust Bank', 'NTB'),
    ('National Development Bank', 'NDB'),
    ('DFCC Bank', 'DFCC'),
    ('Pan Asia Bank', 'PABC'),
    ('Union Bank', 'UBC'),
    ('Amana Bank', 'ABL'),
    ('Cargills Bank', 'CBL'),
    ('HSBC Sri Lanka', 'HSBC'),
    ('Standard Chartered Bank', 'SCB')
ON CONFLICT (name) DO NOTHING;

-- >>> END seed.sql <<<



-- >>> BEGIN 007_cheque_delete_policy.sql <<<
-- ============================================================================
-- ATASO BOOK INDUSTRIES - Migration 007: Authorized Cheque Delete Policy (Owner Only)
-- Allows Owner / Super Admin to delete mistakenly entered cheques that have
-- not been deposited or cleared yet.
-- ============================================================================

DROP POLICY IF EXISTS cheques_delete_owner ON public.cheques;
CREATE POLICY cheques_delete_owner ON public.cheques
    FOR DELETE USING (
        public.is_owner()
        AND status NOT IN ('deposited', 'pending_clearance', 'cleared')
    );

-- >>> END 007_cheque_delete_policy.sql <<<

