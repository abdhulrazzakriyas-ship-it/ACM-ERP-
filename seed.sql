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
