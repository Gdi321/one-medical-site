# One Medical AI — Live Data Contract

> The live Supabase project is the source of truth for volatile business facts. This document defines what the assistants may retrieve and the boundaries around each data domain.

## 1. Production source inspected

- Supabase project: `one-medical-site` (production project ref is kept in deployment configuration, not duplicated here).
- Database status at inspection: active/healthy.
- All inspected public business tables had Row Level Security enabled.
- No schema, data, stock, account, or permission writes were performed during this inspection.

## 2. Data domains and permitted use

| Domain               | Source                                        | Customer assistant                                                                                                 | Admin assistant                              |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Products             | `products` + `categories` / `search_products` | Active public products only; name, category, manufacturer, code, price, public stock/availability, active discount | According to products permission             |
| Categories           | `categories`                                  | Active categories only                                                                                             | Full category management if permitted        |
| Offers               | Product discount fields and date window       | Only active, currently valid offers                                                                                | Admin view if products permission            |
| Orders               | `orders`, `order_items`                       | Only authenticated customer's own limited order summary                                                            | According to orders permission               |
| Order events         | `order_events`                                | Do not expose internal event details                                                                               | Authorized admin workflow only               |
| Internal order notes | `order_staff_notes`                           | Never expose                                                                                                       | Authorized admin workflow only               |
| Profiles             | `profiles`                                    | Only the signed-in user's own approval/account state where supported                                               | Limited, permission-checked admin operations |
| Staff requests       | `staff_access_requests`                       | Never expose                                                                                                       | Owner-only team review                       |
| Inventory movements  | `inventory_movements`                         | Never expose                                                                                                       | Authorized admin inventory view              |
| Company settings     | `site_public_settings` for public data        | Public fields only                                                                                                 | Full settings only with `settings.manage`    |

## 3. Product retrieval rules

- Broad availability questions must not be sent as exact product-name search strings.
- Search by product name/code/manufacturer/category only when the user actually identifies one.
- “Available” means the product is active and its live stock is greater than zero, according to the catalog RPC's availability semantics.
- “All products” must be distinguished from active, visible, and in-stock products.
- The AI must not treat hidden products as public catalog items.
- Prices and discounts are live values. A discount is active only when its price is valid and the current time is inside its configured start/end window.
- When the lookup fails, return an availability error; never claim that the catalog is empty.

## 4. Order retrieval rules

- A customer order lookup requires a valid authenticated session.
- The server validates the caller and filters records by the authenticated customer ID.
- Customer answers should contain only limited status/date/total/delivery mode/item summary fields.
- Do not send full IDs, phone numbers, addresses, payment data, internal notes, staff names, or other customers' data to the customer model.
- Guest submissions are not equivalent to authenticated order tracking. A successful request submission is not a confirmation of fulfillment.

## 5. Admin authorization and mutations

- Verify the Supabase user token server-side.
- Read role and permissions from the trusted profile record, not browser-provided claims or user-editable metadata.
- Owner role is distinct from staff role.
- Staff actions must pass the exact domain permission check.
- The model may prepare a structured proposal, but only the existing validated action handler may execute supported actions.
- Bulk stock changes require an explicit confirmation step after the assistant states exact scope, count, and quantity delta.
- Never use a service-role key in the browser or bypass RLS for convenience.
- Never allow self-granted owner/staff permissions.

## 6. Production snapshot (diagnostic only; not a customer cache)

Read-only aggregate inspection on 2026-12-05 found:

- 652 total product rows.
- 603 active products and 49 hidden products.
- 3 active products with stock greater than zero; 600 active products had zero stock.
- Active categories:
  - التجميل والعطور: 407 total / 376 active / 1 in stock.
  - العناية: 185 total / 169 active / 2 in stock.
  - المستلزمات الطبية: 60 total / 58 active / 0 in stock.
- 1 currently valid discount was observed during the inspection.
- 4 orders existed in aggregate: 1 new, 1 reviewing, 1 completed, 1 cancelled.
- 7 profiles existed in aggregate. These account counts are admin-only and must never be disclosed by the customer assistant.

These values will become stale. They are included to document the baseline and expose a business issue: the active catalog is large, but only three active products had stock at the time of inspection. Always re-query before answering current availability, stock, price, offer, or order questions.

## 7. No conversation archive confirmed

The current public database schema inspected contains no dedicated customer-chat transcript table. The frontend maintains assistant message arrays in application memory, but this is not a durable archive. The current examples are therefore not verified real customer transcripts. Before collecting real conversations, define notice/consent, retention, redaction, access controls, and a privacy-safe storage process. Never store passwords, tokens, full payment data, or unnecessary personal data for model improvement.

## 8. Additional source material reviewed

The project Library contains:

- `CL-036_One_Medical_Updated.docx` and its PDF version.
- `One_Medical_Professional_Presentation.pptx` and PDF.
- `One_Medical_CodeLaunch_Brochure_Filled.docx` and PDF.
- Earlier project presentation variants.

These sources support the documented feature list and customer journey. They are project/academic materials, not a source for current prices, stock, official contact details, or detailed delivery/returns/payment policies.

## 9. Customer conversation collection status

No real customer-support transcript, chat export, or FAQ log was found in the searched Library materials. User-provided example questions are treated as synthetic training/evaluation prompts, not real customer conversations. Real questions should be added only after an approved collection process with clear notice, personal-data redaction, limited access, and a retention policy.
