# Security Review — One Medical

Last reviewed: 3 December 2026

This is a scoped security review, not a penetration-test certificate. It records the checks actually completed and the items that remain unverified. Do not treat this document as proof that the repository is ready for public visibility.

## Executive status

**Repository visibility: keep Private until the remaining public-release checks are complete.**

- The production Supabase project is active and connected.
- All 11 tables in the production `public` schema currently have Row Level Security (RLS) enabled.
- Live RLS policies restrict customer records to their owner and staff access to the matching permission checks. Public product/category reads are limited to active records. Orders and order items have no direct client write policies.
- Supabase Security Advisor reports warnings that still need an owner decision: anonymous execution of the guest-order RPC, authenticated execution of several `SECURITY DEFINER` functions, and disabled leaked-password protection.
- The GitHub repository is private. Required branch protection/rulesets for `main` are not enabled on the current private-repository plan.
- The complete Git history and all workflow logs/artifact contents have **not** been exhaustively scanned. A third-party review has not yet been completed.

## 1. Repository files and secrets

Checked current `main` files include:

- `.env.example`: contains placeholders, not actual credentials.
- `src/lib/supabase.js`: browser client reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; it explicitly says never to put `service_role` in browser code.
- `.gitignore`: excludes `.env`, `.env.*` (except `.env.example`), build output, and local tooling folders.
- `src/lib/posthog.js`: uses the PostHog project token from a Vite environment variable. A browser analytics project token is client-visible by design; it must not be confused with a private server credential.

Gitleaks v8.30.1 was run in GitHub Actions with a full-history checkout (`fetch-depth: 0`). The scan completed successfully across 187 commits in the fetched repository refs and reported **no leaks found**. This is strong evidence for the reachable Git history and refs included in that checkout, but it does not cover deleted/unreachable Git objects or secrets stored outside Git (for example, Vercel/Supabase environment variables). If a credential is ever found in any other source, revoke/rotate it; deleting a current file alone does not remove it from Git history.

## 2. GitHub Actions, logs, and artifacts

Reviewed workflow definitions:

- `.github/workflows/quality.yml`: read-only repository permission; pinned checkout/setup-node actions; tests/build and production dependency audit.
- `.github/workflows/site-checks.yml`: read-only repository permission; tests, audit, build, and a 14-day build artifact.
- `.github/workflows/posthog-sdk-verification.yml`: the version on `main` previously requested `contents: write` and pushed dependency changes to an old feature branch. A proposed replacement removes write permission, removes the push-back step, pins actions, disables persisted checkout credentials, and runs verification only. It is prepared on a review branch and is not yet merged into `main`.
- `.github/workflows/staging-load-test.yml`: staging-only read-only homepage test; repository permission is read-only; Vercel bypass secret is passed as an environment variable and is not intentionally printed.

As of 3 December 2026, 21:32 UTC, the audit workflow listed 334 completed workflow runs and successfully downloaded all 334 logs. It listed 198 runs with non-expired artifacts; 197 artifact runs downloaded successfully and one could not be downloaded. The workflow stopped before its Gitleaks scan, so this attempt provides **no complete secret-scan result** for the Actions logs/artifacts. The workflow has since been updated to record unavailable artifact run IDs, scan the downloadable subset, and still fail the audit when any artifact is unavailable; a fresh Staging run is required to validate that change. Earlier manual inspection remains limited to one recent staging load-test log, six runs of the old PostHog workflow, and two representative build artifacts; no obvious secret/token/JWT pattern or environment dump was found in those inspected samples. The old workflow logs show the push-back step, but GitHub masked token values. Public visibility would expose Actions history/logs/artifacts, so this remains a release blocker until the full audit completes or inaccessible artifacts are investigated and explicitly accounted for.

## 3. Production Supabase and RLS

Read-only inspection of the live production database confirmed:

- 11 ordinary tables in schema `public`; 0 of the 11 were missing RLS.
- Current RLS policies were read from `pg_policies`.
- `profiles` reads are limited to the signed-in user's own profile or an authorized owner/manager.
- `orders`, `order_items`, and `order_events` reads are limited to the owning customer or staff with the order-management permission.
- Direct client insert/update/delete policies for orders and their child records are denied; controlled database functions are used for supported workflows.
- Public catalog policies expose active products/categories. Company settings have a restricted public-facing settings view and manager-only update policy.
- `order_submission_limits` has RLS enabled and no client policies, so direct API access is denied. Supabase reports this as an informational linter finding, not a public data exposure.

Supabase Security Advisor currently reports:

1. `submit_customer_order(jsonb)` is a `SECURITY DEFINER` function executable by `anon`. The function is intentionally used for guest quote/order requests and contains input validation and phone-based throttling. This is an exposed public RPC and should remain only if guest ordering is a deliberate product requirement; it needs abuse monitoring and an owner-approved decision.
2. Twelve `SECURITY DEFINER` functions are executable by `authenticated`. Their current definitions were inspected: administrative operations check owner/permission helpers; staff approval and customer verification are owner-only; trigger functions are not directly executable by `anon` or `authenticated`. The linter warning alone does not prove these functions are exploitable, but these privileged functions require ongoing review.
3. Leaked-password protection is disabled in Supabase Auth. Enable it in the Supabase Auth password/security settings before public launch, then test sign-in/password-change behavior.

The production database was inspected read-only. No SQL, RLS policy, Auth setting, user, or data was changed during this review. The Preview Supabase project's live settings were not verified because the connected integration did not grant access to that project.

## 4. Independent review

No independent third-party review is recorded for the latest security changes. A second developer/maintainer must review the proposed security PR and the database authorization model. An automated test or this assistant's review is not a substitute for an independent human review.

## 5. Protecting `main`

The current private repository plan rejected the rulesets endpoint with a message requiring GitHub Pro or a public repository; branch-protection read access was also unavailable to the connected integration. No effective required-review/required-check rule has been confirmed.

Preferred approach: keep this repository private and upgrade to a plan that supports required branch rules. If the project must remain on GitHub Free and public visibility is a university requirement, first complete the public-release checks, then configure a ruleset for `main` immediately after changing visibility and verify that the ruleset is active. GitHub warns that existing push rulesets are disabled during the visibility change; do not assume they survive it.

Until enforcement is available, use pull requests, successful CI checks, and manual review as process controls only. These are not equivalent to an enforced branch protection rule.

## 6. Proposed CI hardening

A proposed change is prepared on branch `security/public-readiness-2026-12-03`:

- Replace the old PostHog verification workflow's `contents: write` with `contents: read`.
- Remove the automatic commit/push step and rely on the committed lockfile.
- Pin third-party Actions to reviewed commit SHAs.
- Set `persist-credentials: false`.
- Run verification on Staging pushes and pull requests targeting `main`.
- Add a Gitleaks workflow with a full-history checkout and redacted output. It passed on the PR branch and Staging; the PR scan checked 187 commits and reported no leaks.

These changes are prepared in PR #25 and on Staging for validation. They have not changed `main` or Production.

## 7. Public-release checklist

Do not change repository visibility until all are complete:

1. Gitleaks full-history scan passed for 187 commits across fetched refs. Re-run after any history rewrite or newly discovered ref; rotate any credential found outside the scanned refs.
2. Complete the Actions history audit: the latest attempt downloaded 334/334 completed workflow logs and 197/198 non-expired artifact runs; identify and account for the one unavailable artifact run, then confirm Gitleaks scans the complete downloadable set.
3. Merge the CI hardening proposal only after review and passing checks.
4. Enable Supabase leaked-password protection and verify it.
5. Decide whether anonymous guest-order RPC is required; retain it only with explicit abuse controls and monitoring.
6. Verify Preview Supabase RLS/Auth settings separately.
7. Obtain an independent human security review.
8. Choose and verify enforced `main` protection after selecting a GitHub plan/visibility path.

## Scope limitations

This review did not run a penetration test, inspect every historical Git object, inspect every Actions log/artifact, or test every customer/admin workflow against both Supabase environments. No system can be guaranteed "unhackable"; public release should follow the checklist above and a documented risk acceptance by the project owner.
