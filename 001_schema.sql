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
