# One Medical Infrastructure, Security, and UI Upgrade

Baseline: `main` commit `0eaaf28b320495c3b3b41335a9265162e79cd08b` (2026-12-06).
Working branch: `feat/infrastructure-ui-facebook-review-2026-12-06`.
Backup branch: `backup/pre-infra-ui-facebook-2026-12-06`.

## Non-negotiable safety rules

- Preserve current UI, routes, Arabic RTL behavior, and existing customer/admin workflows.
- Never change production customer, order, stock, product, role, or permission data as part of this work.
- Never bypass Supabase RLS or weaken authorization checks.
- No paid services, paid plans, or paid AI models.
- No production merge or deployment without explicit owner approval.
- Batch all changes and run the full test suite before proposing a single release.

## Phase 0 — Baseline and backups

- [x] Record current main SHA.
- [x] Create a GitHub backup branch before work.
- [x] Create an isolated implementation branch.
- [ ] Export and verify a restorable database backup.
- [ ] Back up Storage objects and verify a sample restore.

## Phase 1 — Security review (highest priority)

- [ ] Review all exposed SECURITY DEFINER RPCs and their internal role/ownership checks.
- [ ] Specifically audit `submit_customer_order(jsonb)`; it is callable by anon and may be intentionally required for guest checkout.
- [ ] Audit authenticated-callable admin RPCs; do not revoke grants until each caller and authorization path is confirmed.
- [ ] Review RLS policies, including `order_submission_limits` with RLS enabled and no policies.
- [ ] Review Supabase Auth password and OAuth settings; enable breached-password protection only after checking compatibility.
- [ ] Add regression tests for authorization boundaries.

## Phase 2 — Infrastructure and performance

- [ ] Reuse Vercel CDN and platform routing; do not add duplicate paid infrastructure.
- [ ] Audit cache headers for immutable assets and product images.
- [ ] Review Upstash Redis configuration and existing rate-limit coverage.
- [ ] Consider a short-lived cache only for public catalog/settings data, with explicit invalidation on admin updates.
- [ ] Review query plans and add only evidence-based indexes.
- [ ] Defer read replicas unless load evidence and a free supported option exist.
- [ ] Evaluate a free queue/worker pattern for non-critical notifications only; do not delay order confirmation.
- [ ] Complete privacy-safe monitoring and alerting.

## Phase 3 — Facebook OAuth diagnosis

- [x] Confirm frontend exposes Facebook sign-in and calls Supabase `signInWithOAuth({ provider: 'facebook' })`.
- [x] Confirm redirect target is the current origin root.
- [ ] Check Supabase Facebook provider enabled state and configured client ID/secret without exposing secrets.
- [ ] Verify Facebook Login Valid OAuth Redirect URI exactly matches Supabase callback URL.
- [ ] Verify `public_profile` and `email` permissions and app mode/live status.
- [ ] Inspect recent Auth logs for provider-specific errors.
- [ ] Test production and approved preview redirects without changing existing password/Google login.
- Note: source code already includes the Facebook OAuth button and provider call. A provider configuration/credential/redirect/permission issue is a leading possibility; root cause is not yet proven.

## Phase 4 — UI Moments

- [x] Received five UI Moments source pages: Forms, Core, Gestures, Actions, Actions.
- [x] Confirmed the examples declare MIT licensing; bundled font declares SIL OFL 1.1.
- [ ] Confirm which product-confirmation interaction to use: Hold to Confirm or Swipe to Confirm (separate from the general micro-interactions below).
- [x] Add restrained motion feedback for existing toasts, loading/error states, product/review cards, rating selection, buttons, cart badge, dialogs, and PDF import progress.
- [x] Respect `prefers-reduced-motion`; retain keyboard focus visibility and existing RTL layout.
- [x] Add explicit browser-notification opt-in for customer order status changes, new orders, and staff access requests while the site is open; no background push is claimed. Browser permission is requested only after a click.
- [x] Prepared Arabic product ratings/comments UI and an RLS migration on the feature branch only.
- [ ] Apply the migration only after a verified backup; verify Data API access for the new table/view.
- [x] Changed new review submissions to unpublished by default and added a product-manager moderation panel on the audit branch (guarded by existing products.manage access).

## Phase 5 — Verification and release

- [ ] Run unit tests, build, browser E2E, security checks, and performance smoke tests. UI motion test added to `npm test`.
- [x] Read-only schema verification confirmed the review migration's referenced `profiles`/`products` columns, customer role, UUID function, and permission function exist. Migration remains unapplied to production.
- [ ] Verify cart, order submission, guest flow, sign-up, password login, Google, Facebook, and admin permissions.
- [ ] Create final backups and document restore steps.
- [ ] Request explicit approval before merge and production deployment.
