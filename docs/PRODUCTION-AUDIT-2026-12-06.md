# One Medical — Production Audit (2026-12-06)

## Scope and safety

This is a read-only production audit. No production database rows, schema, Auth settings, roles, permissions, Storage objects, orders, inventory, or products were changed.

Production baseline checked:

- GitHub main commit: `638e339e3c2ddc8ab0c400a2ff7d09b08b418a78`
- Vercel production deployment: `dpl_GTmu1U3PA6h64ET5ARod2SBNNxFN`
- Deployment state: `READY`, aliases include `one-medical-site.vercel.app`
- GitHub checks for the commit: Quality Gate, Site checks, Sync main into test branch, Browser E2E — all completed successfully.

## Confirmed findings

### Product reviews

- `public.product_reviews` does not exist in production.
- The migration `20261206000200_product_reviews.sql` is present in GitHub main but is not in the applied Supabase migration list.
- The frontend currently queries `product_review_summary` and `product_reviews`; it catches errors and displays an unavailable message while the table/view are absent.
- The original migration default was corrected on the audit branch to `is_published DEFAULT false`; customer reviews remain hidden until approved.
- An Arabic moderation panel was added on the audit branch for accounts with `products.manage`, using the existing RLS policy to publish/hide reviews. It is not in production yet.
- The current summary view uses `security_invoker = true`; table RLS and the verified-customer insert condition are present in the migration.
- Production schema read-only checks confirmed referenced profile/product columns and the required permission helper and UUID extension exist.

### Security and RLS first pass

- Supabase Security Advisor reports one anon-callable SECURITY DEFINER function: `submit_customer_order(jsonb)`.
- This appears intentionally public for guest checkout. Its body validates JSON structure, line count, duplicate product IDs, quantities, product availability, server-side prices, guest honeypot, and guest order rate limits. Do not revoke anon execution without first replacing guest checkout.
- Advisor reports 14 authenticated-callable SECURITY DEFINER functions. Sampled high-impact functions enforce scoped permissions or owner-only checks; this is not yet a full line-by-line audit of every function.
- `order_submission_limits` has RLS enabled and zero policies. It is accessed by the SECURITY DEFINER order-submission function; direct client access is denied. Do not add a permissive policy.
- Advisor reports multiple permissive-policy performance warnings on event/history tables. Current patterns include a false write-denial policy plus a scoped SELECT policy; no policy changes made.
- Leaked-password protection is disabled. Needs a compatibility review and Auth settings access before enabling.
- Advisor also reports two missing FK indexes on `assistant_knowledge` and unused-index warnings. No index changes made.

### Facebook OAuth

- Frontend Facebook OAuth action exists and redirects to the current origin.
- No Facebook-related Auth log entries were returned in the last 24 hours. This does not prove the cause; the request may fail before reaching Supabase Auth or the provider may be disabled/misconfigured.
- Provider credentials/settings and Meta app configuration have not been inspected or changed.

### Backups and Storage

- Supabase organization plan is Free. Supabase's current documentation states Free projects do not receive automatic daily database backups; manual CLI exports are required.
- Storage bucket inventory: `company-assets` is public with 2 objects (56,924 bytes); `product-assets` is public and currently has no objects in the metadata query.
- Database dumps do not include Storage object bytes. A separate object export and restore test are required.
- No database or Storage backup was created during this audit because the available connected actions do not expose a safe export/download workflow and database credentials are not available in the connector context.

### Tests and production behavior

- GitHub CI for the production commit reports success for Quality Gate, Site checks, and Browser E2E.
- Vercel production build completed and deployment is READY.
- A direct live-browser/manual checkout test was not available in this audit session. CI success is not a substitute for testing with real customer/owner accounts.

## Next actions

1. Complete the remaining SECURITY DEFINER function-by-function review and add authorization regression tests.
2. Prepare a manual database dump + Storage object backup/restore runbook for the Free plan.
3. Correct product review publication default and build moderation UI before applying the migration.
4. Inspect Facebook provider and Meta callback settings without exposing secrets.
5. Design notifications around actual One Medical events; do not add a decorative browser permission switch. Browser push requires a real subscription and server-side sender; in-app notifications can be implemented using Supabase Realtime and a scoped notifications table.
6. Perform authenticated browser tests for signup/login, customer orders, stock reservation, owner/staff boundaries, and mobile layouts before any further production release.

## Sources

- Supabase database backups: https://supabase.com/docs/guides/platform/backups
- Supabase Free plan backup FAQ: https://supabase.com/kb/faqs/platform/free-plan-backups
