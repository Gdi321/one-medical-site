# Phase 2 release checklist

## Preview safety

The `release/one-medical-phase2-2026-12-04` preview is explicitly scoped to the separate test Supabase project. Do not change its branch-scoped environment variables to the production project.

## Required production configuration before merge

1. Add `OPENROUTER_API_KEY` to the Vercel Production environment for the original `one-medical-site` project. Do not copy a test key into Production without owner approval.
2. In production Supabase Auth, enable Google and Facebook providers using newly rotated provider secrets.
3. Add the production Supabase callback URL to both provider consoles:
   `https://obhglywmqvtzhhhsznmc.supabase.co/auth/v1/callback`
4. Ensure the production Supabase Auth Site URL / redirect allowlist includes:
   `https://one-medical-site.vercel.app/`
5. Confirm email signup/confirmation delivery is enabled and email delivery is configured.

## Database migration

Apply `supabase/migrations/20261204140000_customer_auth_onboarding.sql` to production only after the release configuration is ready. The migration adds customer profile completion and extends the existing auth-user trigger; it does not grant roles or approve accounts.

## Final release

- Require successful GitHub Site checks and Quality Gate.
- Merge the reviewed release branch to `main`.
- Verify the new Vercel Production deployment is READY.
- Smoke-test public catalog, existing phone/email login, new email confirmation, OAuth callback, admin permissions, and one confirmed action per admin domain.
- Keep the backup branch `backup/pre-publish-2026-12-04` for rollback reference.
