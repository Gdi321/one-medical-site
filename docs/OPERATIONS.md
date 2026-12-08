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

## Customer AI protection (Phase 1)

The customer AI endpoint uses Upstash Redis REST for shared, atomic request limits. Configure these encrypted Vercel environment variables before enabling the updated endpoint:

- `UPSTASH_REDIS_REST_URL`: HTTPS REST endpoint from the Upstash database.
- `UPSTASH_REDIS_REST_TOKEN`: Standard REST token (server-side only; never expose it with a `VITE_` prefix).
- `AI_CUSTOMER_MODEL` (optional): fixed OpenRouter model ID for customer chat; default is `google/gemma-4-26b-a4b-it:free` (zero model-token price on OpenRouter; free-tier capacity and availability are not guaranteed).
- `OPENROUTER_MODEL` (optional): admin assistant model; default remains `openrouter/free` so Phase 1 does not silently change admin AI behavior.
- `PUBLIC_APP_URL` (optional): production site URL used as the OpenRouter HTTP-Referer; default is `https://one-medical-site.vercel.app`.

The limiter allows 20 requests per 10 minutes per IP and per identity, plus 100 requests/day per IP and 60/day per authenticated user (guest identities are tied to the hashed IP). IP addresses are hashed before being stored in Redis. If Redis is unavailable or unconfigured, customer AI fails closed with HTTP 503 rather than bypassing protection. A request is limited before catalog lookup and model invocation.

Customer AI responses stream as server-sent events. Admin AI retains its existing JSON response and authorization flow. The selected OpenRouter free model has provider-side free-tier request limits (currently 20 requests/minute and 50 requests/day for `:free` variants); these are separate from the application's Redis limits and may cause HTTP 429 responses. Customer model output is capped at 900 generated tokens per request. Combined with the daily request caps, this sets a strict maximum of 54,000 generated tokens per authenticated user per UTC day and 90,000 per IP per UTC day; actual usage is normally lower. This is a request-derived upper bound, not a billing-meter reconciliation.

After setting the variables, redeploy the preview/production target and verify a successful customer chat, a 429 response after the limit, and a 503 response when Redis is unavailable. Do not deploy to production until the preview and security tests pass.
