# Phase 3 — AI assistants, access boundaries, and responsive UI

## User-approved requirements (2026-12-04)

### 1. Separate assistant experiences

- The administration assistant is private to authorized administration accounts. It must never be rendered in the customer-facing site or exposed to customer sessions.
- The customer assistant is a separate public-facing experience for pharmacy/distributor customers. It may answer general questions and explain the public catalog, offers, ordering process, and available services.
- Customer-facing responses must never disclose another customer's data, private order/account information, credentials, API keys, session tokens, staff data, internal settings, or any information the caller is not authorized to access.
- Private order-status help is available only with a verified customer session. The server validates the caller JWT, requires a customer profile with business approval, filters every order by the authenticated customer ID, and relies on Supabase RLS. Only limited order status, date, total, delivery mode, and item summary are sent to the assistant; full internal IDs, phone numbers, addresses, payment data, and other customers' records are excluded. No browser-only authorization.

### 2. Natural-language administration assistant

- Understand ordinary Arabic/Egyptian Arabic requests. Do not ask the owner to provide technical values such as six-character HEX codes.
- For ambiguous changes (e.g. brand title color), ask one clear, plain-language question and/or show human-readable choices/swatches; translate the selected choice to the required technical value internally.
- Give concise, useful answers. Avoid long explanations unless requested.
- Help with general questions, planning, and external research when a suitable, configured source is available. Clearly state when a task requires an external integration or human action; never claim an external action was completed when it was not.
- Only perform supported site mutations through the existing permission checks and explicit proposal/confirmation flow. Keep owner-only team actions owner-only; never grant roles automatically; never delete data.

### 3. Helpful fallback behavior

- When a requested feature/service is unavailable or unclear, explain that plainly and suggest relevant, real alternatives already supported by One Medical.
- Do not invent services, catalog items, stock, prices, discounts, delivery promises, order states, or capabilities.
- Ask one targeted follow-up question when necessary rather than returning irrelevant options.

### 4. Responsive behavior

- Preserve the established One Medical visual identity and existing working flows.
- Make assistant surfaces usable on phones, tablets, laptops, and desktop screens, including narrow viewport widths and mobile keyboards.
- Prevent horizontal overflow, clipped messages, hidden controls, overlapping floating controls, and inaccessible send/confirm buttons.
- Keep message history scrollable and input controls usable at narrow widths.

### 5. Navigation

- Remove the administration-login item from the three-dot menu. Keep the separate administration entry points that already exist outside that menu.
- Do not expose the administration assistant or admin navigation to customers.

### 6. Verification and release gate

- Add automated tests for customer/admin mode separation, authorization, secret/PII protections, safe fallback responses, and assistant action confirmation.
- Run the full test suite and production build; inspect the resulting diff for unintended UI/data/auth changes.
- Verify the Vercel preview at phone/tablet/desktop viewport sizes before production merge/deployment.
- Do not change production data, schema, account roles, or secrets as part of this work unless separately reviewed and explicitly approved.
- Do not publish if tests, build, preview, or security checks fail.
