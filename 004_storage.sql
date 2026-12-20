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
CREATE POLICY cheque_docs_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'cheque-documents'
        AND public.has_permission('document_upload')
    );

-- Download/View policy: requires document_download permission and cheque access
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
