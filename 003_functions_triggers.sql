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
