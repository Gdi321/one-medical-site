# Release, Rollback, and Operations Runbook

This runbook applies to the One Medical Vite + Supabase application deployed on Vercel.

## Safety boundaries

- Do not run production database migrations as part of an application rollback.
- A Vercel rollback changes the production deployment, not Supabase data or schema.
- Never test order submission, stock deduction, customer approval, or inventory mutation against production.
- Do not expose Supabase service-role keys, Vercel tokens, or customer data in CI logs.
- Preserve the existing UI and business behavior unless a separately reviewed change explicitly requires otherwise.

## Before merging a change

1. Open a pull request targeting `main`; do not push feature work directly to production.
2. Review the complete diff and confirm unrelated product, offer, order, stock, authentication, and permission behavior is untouched.
3. Wait for the **Tests and production build** and **Production dependency security audit** checks.
4. Verify the Vercel Preview deployment and run the agreed smoke checks.
5. Obtain an independent human review where available. The author should not approve their own change.
6. Merge only after all required checks and review requirements are satisfied.

## Production smoke checks

After a release, verify:
- The canonical production URL loads over HTTPS.
- Public product catalog and categories load.
- Customer and admin login entry points render.
- No unexpected browser-console or Vercel runtime errors appear.
- Existing offers, product availability, and order history remain intact.

Use a dedicated staging Supabase project for authenticated, order, Realtime, and load tests. Do not use production customer accounts or mutate live inventory in test runs.

## Manual Vercel rollback

1. Open the One Medical project in Vercel and select **Deployments**.
2. Identify the last known-good **Production** deployment from before the incident. Confirm its commit and deployment timestamp.
3. Inspect its deployment status and confirm it is the correct project and production target.
4. Use Vercel's **Promote to Production** / rollback action for that known-good deployment.
5. Confirm the canonical production domain is serving the restored deployment.
6. Repeat the production smoke checks above and inspect runtime logs for new errors.
7. Record the incident, deployment IDs, reason, and follow-up actions in GitHub Issues.

Important: application rollback does not reverse database migrations or data writes. If a release included a schema migration, use a separately reviewed, backward-compatible database recovery plan. Never blindly reverse production data changes.

## Observability checklist

- Check Vercel runtime/build logs during every release and incident.
- Review Supabase Database, Auth, and Realtime logs when backend symptoms are present.
- Track HTTP 5xx rate, client-side exceptions, API latency, database errors, Realtime disconnects, and failed order attempts.
- Configure alert delivery to an owned team channel/email and verify alerts with a harmless test event.
- Keep secrets and personal/customer information out of log payloads.

Vercel logs are a diagnostic source; their availability alone does not mean alerting, error tracking, or end-to-end observability is configured.

## Load testing

The previous 1,000-client check covered static HTML/JavaScript/CSS requests only. It did not validate authenticated browser sessions, Supabase reads/writes, Realtime fan-out, or order/database contention. Run those scenarios only against staging with synthetic users and isolated test data. Report concurrency, duration, request mix, p50/p95/p99 latency, error rate, and database resource usage.
