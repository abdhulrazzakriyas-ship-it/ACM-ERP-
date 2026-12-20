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
