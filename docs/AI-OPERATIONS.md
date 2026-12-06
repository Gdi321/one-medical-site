# One Medical — Customer AI operations

- Product results return up to six structured cards. **أضف للطلب** reuses the existing cart handler; it does not submit an order.
- API failures offer WhatsApp handoff through the configured company number, or the existing contact section if no number is configured.
- Chat history is stored only in the current tab's `sessionStorage`, not Supabase or `localStorage`; it is cleared on sign-out and when starting a new conversation. Sensitive-looking user messages are excluded from session persistence.
- The app does not intentionally log raw prompts/completions. OpenRouter and the selected provider still process request content; provider policies differ.
- Optional request controls: `AI_DENY_DATA_COLLECTION=true` and `AI_REQUIRE_ZDR=true`. ZDR can be requested on every plan; data-policy-based routing is not included on Free. Strict routing may block a free model if no eligible provider exists; verify availability before enabling.
- Never send passwords, payment data, national IDs, or patient/medical records to the assistant.

## Arabic model comparison (free only)
Run locally (PowerShell): `$env:OPENROUTER_API_KEY="your-key"` then `node scripts/compare-arabic-models.mjs`; remove it afterward with `Remove-Item Env:OPENROUTER_API_KEY`. Never paste the key into chat or commit it. It sends four synthetic Arabic prompts to each of three free models sequentially (12 requests total), reporting latency, token/cost data when returned, and heuristic pass/fail checks. This is screening, not medical validation or a statistically significant ranking. Review outputs manually and never use real customer data.

OpenRouter currently documents free-variant limits of 20 requests/minute and 50 requests/day; these can change. Free plan does not include budgets/spend controls; Standard and higher plans do.

## Future paid-model spend cap
No paid model is enabled. OpenRouter currently lists budget controls for Standard, Business, and Enterprise, not Free. If paid use is approved later, open **Settings → Privacy → Guardrails** and create a budget policy (daily, weekly, or monthly) assigned to the production API key; also set a workspace budget under that workspace's **Settings → Budgets**. Use a smaller per-key limit than the workspace limit, restrict allowed models to the approved list, and verify both caps before enabling any paid model. These dashboard actions were not changed by this code update.
