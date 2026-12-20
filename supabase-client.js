// ATASO BOOK INDUSTRIES - Supabase Client, Session & Permission State

const cfg = window.ATASO_CONFIG || {};

export const isConfigured =
  Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) &&
  !cfg.SUPABASE_URL.includes('YOUR-NEW-PROJECT-REF');

export const supabase =
  isConfigured && window.supabase
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true },
      })
    : null;

export const appState = {
  user: null,
  profile: null,
  role: null,
  permissions: new Set(),
  isOwner: false,
  isSalespersonRestricted: true,
  salespersonId: null,
  companySettings: {
    company_name: 'ATASO BOOK INDUSTRIES',
    address: 'No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.',
    telephones: ['0777 860 495', '0777 278 126', '0773 666 939'],
    email: 'atasobook@gmail.com',
    salesperson_1_label: 'Salesperson 1',
    salesperson_2_label: 'Salesperson 2',
  },
};

export function hasPerm(key) {
  if (appState.isOwner) return true;
  return appState.permissions.has(key);
}

export async function loadSessionContext() {
  if (!supabase) return false;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    appState.user = null;
    appState.profile = null;
    return false;
  }

  appState.user = session.user;

  const { data: profile, error } = await supabase
    .from('user_profiles')
    .select('*, roles(*)')
    .eq('id', session.user.id)
    .single();

  if (error || !profile || !profile.is_active) {
    await supabase.auth.signOut();
    return false;
  }

  appState.profile = profile;
  appState.role = profile.roles;
  appState.isOwner = Boolean(profile.roles?.is_owner);
  appState.isSalespersonRestricted = Boolean(profile.roles?.is_salesperson_restricted);

  // Load effective permissions (role + overrides)
  const { data: rolePerms } = await supabase
    .from('role_permissions')
    .select('permission_key')
    .eq('role_id', profile.role_id);

  const perms = new Set((rolePerms || []).map((r) => r.permission_key));

  const { data: overrides } = await supabase
    .from('user_permission_overrides')
    .select('permission_key, granted')
    .eq('user_id', profile.id);

  for (const ov of overrides || []) {
    if (ov.granted) perms.add(ov.permission_key);
    else perms.delete(ov.permission_key);
  }
  appState.permissions = perms;

  // Linked salesperson if any
  const { data: sp } = await supabase
    .from('salespeople')
    .select('id')
    .eq('user_id', profile.id)
    .maybeSingle();
  appState.salespersonId = sp?.id || null;

  // Company settings
  const { data: cs } = await supabase.from('company_settings').select('*').limit(1).maybeSingle();
  if (cs) appState.companySettings = cs;

  return true;
}

export async function uploadPrivateDocument({ file, chequeId = null, depositBatchId = null, returnedChequeId = null, documentType, notes = '' }) {
  if (!file) return null;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const folder = chequeId || depositBatchId || 'general';
  const storagePath = `${folder}/${Date.now()}-${safeName}`;

  const { error: upErr } = await supabase.storage
    .from('cheque-documents')
    .upload(storagePath, file, { upsert: false });
  if (upErr) throw upErr;

  const { data: docRow, error: metaErr } = await supabase
    .from('documents')
    .insert({
      cheque_id: chequeId,
      deposit_batch_id: depositBatchId,
      returned_cheque_id: returnedChequeId,
      document_type: documentType,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      file_size_bytes: file.size,
      storage_bucket: 'cheque-documents',
      storage_path: storagePath,
      uploaded_by: appState.user.id,
      notes,
    })
    .select()
    .single();
  if (metaErr) throw metaErr;
  return docRow;
}

export async function getSignedDocumentUrl(storagePath, expiresSec = 120) {
  const { data, error } = await supabase.storage
    .from('cheque-documents')
    .createSignedUrl(storagePath, expiresSec);
  if (error) throw error;
  return data.signedUrl;
}

export async function invokeEdgeFunction(name, body) {
  const { data: { session } } = await supabase.auth.getSession();
  const headers = session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
  const { data, error } = await supabase.functions.invoke(name, { body, headers });
  if (error) {
    let msg = error.message || 'Edge Function error';
    try {
      if (error.context && typeof error.context.json === 'function') {
        const errJson = await error.context.json();
        if (errJson?.error) msg = errJson.error;
      }
    } catch { /* ignore parse errors */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
