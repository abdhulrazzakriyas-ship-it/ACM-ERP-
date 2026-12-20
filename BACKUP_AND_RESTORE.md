# Backup & Restore Procedure (Owner Only)

## 1. Automated Database & Document Backups
- **Supabase Daily Backups / Point-in-Time Recovery (PITR):** Enable automated backups in Supabase Dashboard → Database → Backups.
- **On-Demand JSON Export:** In the app, go to **Settings → Backup & Recovery** and click **Download Full Database Backup (JSON)**. This invokes the `backup-export` Edge Function (Owner-only) and logs the export in `backup_history`.
- **Storage Bucket (`cheque-documents`):** Periodically sync the private `cheque-documents` bucket using the Supabase CLI or S3-compatible sync to an encrypted offline drive.

## 2. Restore Testing Procedure
1. Create a temporary staging Supabase project (never test restore on production).
2. Run migrations `001` through `004`.
3. Import the backup JSON tables in dependency order (`roles`, `user_profiles`, `customers`, `orders`, `cheques`, `cheque_date_history`, `deposit_batches`, etc.).
4. Verify row counts match `record_counts` in the backup JSON and log a `restore_test` entry in `backup_history`.
