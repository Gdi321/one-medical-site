# One Medical — Free Supabase Backup and Restore Runbook

This runbook is for the current Supabase Free project. It is designed to keep credentials and backup files on the owner's computer; never paste a database password, personal access token, or service-role key into chat or commit them to GitHub.

Project ref: `obhglywmqvtzhhhsznmc`

## What is included in a complete backup

1. Database schema (public application schema and supported objects).
2. Database records (including orders, order items, profiles, products, categories, settings, and audit tables).
3. Custom database roles, where applicable.
4. Storage object bytes from both buckets.
5. A separate note of bucket configuration, because Storage bucket configuration and object bytes are not fully represented by the database dump.

Supabase Free does not include automatic daily database backups. A manual logical export is required. Database dumps exclude Supabase-managed `auth`, `storage`, and extension schemas; Storage objects must be copied separately.

## Before running

- Use a Windows PowerShell terminal on the owner's computer.
- Install Docker Desktop and the Supabase CLI.
- Ensure the repo is checked out locally.
- Create a backup folder outside the repository, for example `D:\\OneMedicalBackups\\2026-12-06`.
- Sign in to the Supabase CLI. The CLI may ask for the database password during linking; enter it only in the local terminal.

```powershell
npx supabase login
npx supabase link --project-ref obhglywmqvtzhhhsznmc
```

## Database export

Set a backup folder outside the repository, then create schema, data, and custom-role exports.

```powershell
$Backup = "D:\\OneMedicalBackups\\2026-12-06"
New-Item -ItemType Directory -Force -Path $Backup | Out-Null

npx supabase db dump --remote=obhglywmqvtzhhhsznmc --file "$Backup\\schema.sql"
npx supabase db dump --remote=obhglywmqvtzhhhsznmc --role-only --file "$Backup\\roles.sql"
npx supabase db dump --remote=obhglywmqvtzhhhsznmc --data-only --use-copy --file "$Backup\\data.sql"
if ($LASTEXITCODE -ne 0) { throw "Database export failed. Do not proceed with a migration." }
```

Keep the three SQL files private. They may contain customer and business information.

## Storage export

The current read-only inventory showed:

- `company-assets`: public bucket, 2 objects, 56,924 bytes.
- `product-assets`: public bucket, no objects in the metadata count at audit time.
- Both buckets allow JPEG, PNG, and WebP up to 4 MiB.

Export the object bytes separately:

```powershell
New-Item -ItemType Directory -Force -Path "$Backup\\storage" | Out-Null
npx supabase storage ls ss:///company-assets --recursive --remote=obhglywmqvtzhhhsznmc --experimental
npx supabase storage cp ss:///company-assets "$Backup\\storage\\company-assets" --recursive --remote=obhglywmqvtzhhhsznmc --experimental
npx supabase storage ls ss:///product-assets --recursive --remote=obhglywmqvtzhhhsznmc --experimental
npx supabase storage cp ss:///product-assets "$Backup\\storage\\product-assets" --recursive --remote=obhglywmqvtzhhhsznmc --experimental
if ($LASTEXITCODE -ne 0) { throw "Storage export failed. Do not proceed with a migration." }
```

Save the bucket settings above in a text file alongside the export. The Storage CLI copy is experimental in the current CLI reference; check its output and compare exported object counts and sizes with the source before relying on it.

## Integrity check

Create SHA-256 hashes for all exported files:

```powershell
Get-ChildItem $Backup -Recurse -File | Get-FileHash -Algorithm SHA256 |
  Export-Csv "$Backup\\SHA256SUMS.csv" -NoTypeInformation -Encoding UTF8
```

Do not mark the backup complete until:

- all three SQL files exist and are non-empty;
- Storage copy completes for both buckets;
- the object count and total size match the source inventory;
- hashes are generated;
- the restore test below succeeds.

## Restore rehearsal — never restore over production

Use a separate local Supabase stack or a disposable development project. Never run restore commands against the production project.

1. Start a clean local Supabase stack with Docker.
2. Restore schema, then roles as appropriate, then data using the documented Supabase restore procedure.
3. Recreate the two Storage buckets with their recorded public/private and MIME/size settings.
4. Copy the exported object files into the corresponding local buckets.
5. Verify table counts, foreign keys, RLS state, views, functions, and that sample product/company images load.
6. Run the project test suite against the restored environment.
7. Record the date, restore target, command output, and any warnings.

The backup is not considered restore-tested until all checks above pass.

## Safety

- Do not run `supabase db push --remote` as part of backup creation.
- Do not run `supabase db reset --remote` against production.
- Do not store the database password, Supabase access token, or service-role key in GitHub, project files, or chat.
- Keep at least one encrypted copy outside the development PC if possible.
- Re-run the backup before any production migration or schema change.

## Official references

- Database backups and Free plan guidance: https://supabase.com/docs/guides/platform/backups
- CLI database dump: https://supabase.com/docs/reference/cli/supabase-db-dump
- Storage download and copy: https://supabase.com/docs/guides/storage/management/download-objects
- Storage CLI: https://supabase.com/docs/reference/cli/supabase-storage-cp
