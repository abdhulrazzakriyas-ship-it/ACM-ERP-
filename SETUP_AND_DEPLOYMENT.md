# ATASO BOOK INDUSTRIES — Cheque Management System
## Setup & Deployment Guide (Completely Separate from ATASO ERP)

### 1. Create a Brand-New Supabase Project
1. Sign in to [Supabase](https://supabase.com/dashboard) and click **New Project**.
2. Name it `ataso-cheque-management` (do **NOT** reuse your existing ATASO ERP project).
3. In **SQL Editor**, run the migration files in exact order:
   - `001_schema.sql`
   - `002_rls_and_auth.sql`
   - `003_functions_triggers.sql`
   - `004_storage.sql`
   - `006_realtime_and_concurrency.sql`
   - `seed.sql`
4. In **Database → Extensions**, enable `pg_cron` and `pg_net`, then configure `supabase/migrations/005_cron_jobs.sql` with your new project URL and service role key in Supabase Vault.

### 2. Generate VAPID Keys & Deploy Edge Functions
1. Generate a VAPID keypair (using `npx web-push generate-vapid-keys`).
2. Set Edge Function secrets in Supabase CLI or Dashboard (**Edge Functions → Secrets**):
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT=mailto:atasobook@gmail.com`
3. Deploy all 4 Edge Functions:
   - `supabase functions deploy send-push`
   - `supabase functions deploy scheduled-reminders`
   - `supabase functions deploy admin-users`
   - `supabase functions deploy backup-export`

### 3. Create the First Owner / Super Admin Account
1. In Supabase **Authentication → Users**, create your Owner user (email + password).
2. Copy the User UUID and run in SQL Editor:
   ```sql
   INSERT INTO public.user_profiles (id, username, full_name, email, role_id, is_active)
   SELECT '<USER_UUID>', 'owner', 'ATASO Owner', 'atasobook@gmail.com', id, TRUE
   FROM public.roles WHERE is_owner = TRUE LIMIT 1;
   ```

### 4. Configure Frontend & Deploy to HTTPS
1. Update `config.js` with your new project's `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `VAPID_PUBLIC_KEY`.
   - **Never** put `SUPABASE_SERVICE_ROLE_KEY` or `VAPID_PRIVATE_KEY` in `config.js` or GitHub.
2. Push this folder to a **new GitHub repository** (separate from your ERP repo).
3. Deploy over HTTPS using **GitHub Pages**, **Cloudflare Pages**, or **Vercel**.
