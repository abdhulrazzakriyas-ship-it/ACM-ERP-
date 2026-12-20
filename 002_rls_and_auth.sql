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
CREATE POLICY company_settings_select ON public.company_settings
    FOR SELECT USING (public.is_active_user());
CREATE POLICY company_settings_update ON public.company_settings
    FOR UPDATE USING (public.has_permission('system_settings'))
    WITH CHECK (public.has_permission('system_settings'));

-- roles, permissions, role_permissions: active users can read; only owner/user_management can modify
CREATE POLICY roles_select ON public.roles FOR SELECT USING (public.is_active_user());
CREATE POLICY roles_write ON public.roles FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY permissions_select ON public.permissions FOR SELECT USING (public.is_active_user());

CREATE POLICY role_permissions_select ON public.role_permissions FOR SELECT USING (public.is_active_user());
CREATE POLICY role_permissions_write ON public.role_permissions FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- user_profiles: user can view self; user_management/owner can view all; only owner/user_management can write
CREATE POLICY user_profiles_select ON public.user_profiles
    FOR SELECT USING (id = auth.uid() OR public.has_permission('user_management'));
CREATE POLICY user_profiles_insert ON public.user_profiles
    FOR INSERT WITH CHECK (public.is_owner() OR public.has_permission('user_management'));
CREATE POLICY user_profiles_update ON public.user_profiles
    FOR UPDATE USING (public.is_owner() OR public.has_permission('user_management'))
    WITH CHECK (public.is_owner() OR public.has_permission('user_management'));

-- user_permission_overrides: user can read own; only owner can write
CREATE POLICY upo_select ON public.user_permission_overrides
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));
CREATE POLICY upo_write ON public.user_permission_overrides
    FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- salespeople: active users can read; owner/system_settings can write
CREATE POLICY salespeople_select ON public.salespeople FOR SELECT USING (public.is_active_user());
CREATE POLICY salespeople_write ON public.salespeople
    FOR ALL USING (public.has_permission('system_settings') OR public.is_owner())
    WITH CHECK (public.has_permission('system_settings') OR public.is_owner());

-- areas & routes
CREATE POLICY areas_select ON public.areas FOR SELECT USING (public.is_active_user());
CREATE POLICY areas_write ON public.areas
    FOR ALL USING (public.has_permission('area_management'))
    WITH CHECK (public.has_permission('area_management'));

CREATE POLICY routes_select ON public.routes FOR SELECT USING (public.is_active_user());
CREATE POLICY routes_write ON public.routes
    FOR ALL USING (public.has_permission('route_management'))
    WITH CHECK (public.has_permission('route_management'));

CREATE POLICY route_areas_select ON public.route_areas FOR SELECT USING (public.is_active_user());
CREATE POLICY route_areas_write ON public.route_areas
    FOR ALL USING (public.has_permission('route_management'))
    WITH CHECK (public.has_permission('route_management'));

CREATE POLICY route_history_select ON public.route_assignment_history FOR SELECT USING (public.is_active_user());
CREATE POLICY route_history_insert ON public.route_assignment_history
    FOR INSERT WITH CHECK (public.has_permission('route_management'));

-- customers
CREATE POLICY customers_select ON public.customers
    FOR SELECT USING (public.has_permission('customers') OR public.has_permission('cheque_view'));
CREATE POLICY customers_insert ON public.customers
    FOR INSERT WITH CHECK (public.has_permission('customers'));
CREATE POLICY customers_update ON public.customers
    FOR UPDATE USING (public.has_permission('customers'))
    WITH CHECK (public.has_permission('customers'));

-- orders
CREATE POLICY orders_select ON public.orders
    FOR SELECT USING (
        public.has_permission('orders')
        AND (
            NOT public.is_salesperson_restricted()
            OR assigned_salesperson_id = public.current_salesperson_id()
            OR created_by = auth.uid()
        )
    );
CREATE POLICY orders_insert ON public.orders
    FOR INSERT WITH CHECK (public.has_permission('orders'));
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
CREATE POLICY banks_select ON public.banks FOR SELECT USING (public.is_active_user());
CREATE POLICY banks_write ON public.banks
    FOR ALL USING (public.has_permission('system_settings') OR public.has_permission('bank_deposits'))
    WITH CHECK (public.has_permission('system_settings') OR public.has_permission('bank_deposits'));

CREATE POLICY company_bank_accounts_select ON public.company_bank_accounts FOR SELECT USING (public.is_active_user());
CREATE POLICY company_bank_accounts_write ON public.company_bank_accounts
    FOR ALL USING (public.has_permission('system_settings') OR public.has_permission('bank_deposits'))
    WITH CHECK (public.has_permission('system_settings') OR public.has_permission('bank_deposits'));

-- cheques (NO DELETE policy: financial records are never permanently deleted)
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
CREATE POLICY cheques_insert ON public.cheques
    FOR INSERT WITH CHECK (public.has_permission('cheque_register'));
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
CREATE POLICY date_history_select ON public.cheque_date_history
    FOR SELECT USING (public.can_access_cheque(cheque_id));
CREATE POLICY date_history_insert ON public.cheque_date_history
    FOR INSERT WITH CHECK (public.has_permission('cheque_date_change') AND public.can_access_cheque(cheque_id));
CREATE POLICY date_history_update ON public.cheque_date_history
    FOR UPDATE USING (public.is_owner() OR public.has_permission('cheque_date_change'));

CREATE POLICY status_history_select ON public.cheque_status_history
    FOR SELECT USING (public.can_access_cheque(cheque_id));
CREATE POLICY status_history_insert ON public.cheque_status_history
    FOR INSERT WITH CHECK (public.is_active_user());

-- collections & handovers
CREATE POLICY collections_select ON public.collection_records
    FOR SELECT USING (public.can_access_cheque(cheque_id) AND (public.has_permission('collection_management') OR public.has_permission('cheque_view')));
CREATE POLICY collections_insert ON public.collection_records
    FOR INSERT WITH CHECK (public.has_permission('cheque_register') OR public.has_permission('collection_management'));

CREATE POLICY handovers_select ON public.handover_records
    FOR SELECT USING (public.can_access_cheque(cheque_id) AND (public.has_permission('handover_management') OR public.has_permission('collection_management') OR public.has_permission('cheque_view')));
CREATE POLICY handovers_insert ON public.handover_records
    FOR INSERT WITH CHECK (public.has_permission('handover_management'));
CREATE POLICY handovers_update ON public.handover_records
    FOR UPDATE USING (public.has_permission('handover_management'));

-- deposit_batches & deposit_transactions
CREATE POLICY deposit_batches_select ON public.deposit_batches
    FOR SELECT USING (public.has_permission('bank_deposits') OR public.has_permission('bank_reconciliation') OR public.has_permission('deposit_schedule') OR public.has_permission('reports'));
CREATE POLICY deposit_batches_insert ON public.deposit_batches
    FOR INSERT WITH CHECK (public.has_permission('bank_deposits'));
CREATE POLICY deposit_batches_update ON public.deposit_batches
    FOR UPDATE USING (public.has_permission('bank_deposits'));

CREATE POLICY deposit_tx_select ON public.deposit_transactions
    FOR SELECT USING (public.has_permission('bank_deposits') OR public.has_permission('bank_reconciliation') OR public.can_access_cheque(cheque_id));
CREATE POLICY deposit_tx_insert ON public.deposit_transactions
    FOR INSERT WITH CHECK (public.has_permission('bank_deposits'));

-- bank_reconciliations
CREATE POLICY recon_select ON public.bank_reconciliations
    FOR SELECT USING (public.has_permission('bank_reconciliation') OR public.has_permission('cheque_clearance') OR public.has_permission('reports'));
CREATE POLICY recon_write ON public.bank_reconciliations
    FOR ALL USING (public.has_permission('bank_reconciliation') OR public.has_permission('cheque_clearance'))
    WITH CHECK (public.has_permission('bank_reconciliation') OR public.has_permission('cheque_clearance'));

-- returned_cheques & replacement_cheques
CREATE POLICY returned_select ON public.returned_cheques
    FOR SELECT USING (public.has_permission('returned_cheques') OR public.can_access_cheque(cheque_id));
CREATE POLICY returned_write ON public.returned_cheques
    FOR ALL USING (public.has_permission('returned_cheques'))
    WITH CHECK (public.has_permission('returned_cheques'));

CREATE POLICY replacement_select ON public.replacement_cheques
    FOR SELECT USING (public.has_permission('replacement_cheques') OR public.has_permission('returned_cheques') OR public.can_access_cheque(original_cheque_id));
CREATE POLICY replacement_insert ON public.replacement_cheques
    FOR INSERT WITH CHECK (public.has_permission('replacement_cheques'));

-- documents (append-only; no delete)
CREATE POLICY documents_select ON public.documents
    FOR SELECT USING (
        public.has_permission('document_download')
        AND (cheque_id IS NULL OR public.can_access_cheque(cheque_id))
    );
CREATE POLICY documents_insert ON public.documents
    FOR INSERT WITH CHECK (public.has_permission('document_upload'));

-- devices, push_subscriptions, notification preferences, notifications
CREATE POLICY devices_select ON public.device_registrations
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));
CREATE POLICY devices_write ON public.device_registrations
    FOR ALL USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'))
    WITH CHECK (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));

CREATE POLICY push_sub_select ON public.push_subscriptions
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));
CREATE POLICY push_sub_write ON public.push_subscriptions
    FOR ALL USING (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'))
    WITH CHECK (user_id = auth.uid() OR public.is_owner() OR public.has_permission('user_management'));

CREATE POLICY notif_pref_select ON public.user_notification_preferences
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner());
CREATE POLICY notif_pref_write ON public.user_notification_preferences
    FOR ALL USING (user_id = auth.uid() OR public.is_owner())
    WITH CHECK (user_id = auth.uid() OR public.is_owner());

CREATE POLICY notifications_select ON public.notifications
    FOR SELECT USING (user_id = auth.uid() OR public.is_owner());
CREATE POLICY notifications_update ON public.notifications
    FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- audit_logs: append-only, read by owner/reports/user_management, never updated or deleted
CREATE POLICY audit_logs_select ON public.audit_logs
    FOR SELECT USING (public.is_owner() OR public.has_permission('user_management') OR public.has_permission('reports'));
CREATE POLICY audit_logs_insert ON public.audit_logs
    FOR INSERT WITH CHECK (public.is_active_user());

-- backup_history: owner only
CREATE POLICY backup_history_all ON public.backup_history
    FOR ALL USING (public.has_permission('backup_restore') OR public.is_owner())
    WITH CHECK (public.has_permission('backup_restore') OR public.is_owner());
