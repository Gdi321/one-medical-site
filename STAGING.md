# One Medical staging environment

This branch is the isolated staging lane for validation before production changes.

- Branch: `staging`
- Vercel target: Preview deployment (not Production)
- Supabase: non-production project only (`uhankuwbbfgvmloqtamf.supabase.co`)
- Production Supabase credentials are not assigned to this branch.
- Do not use real customer data or production accounts for staging tests.
- Run functional and load tests here only after the Preview deployment is READY.
- Keep all UI and application behavior changes out of this setup commit.

The staging branch is based on the current production commit and contains this documentation file only.
