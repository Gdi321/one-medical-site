# One Medical AI — Conversation Examples

> These are starter test examples derived from the user's requested intents and current application behavior. They are **synthetic examples**, not a claim that they came from recorded customer conversations. Replace or expand them with anonymized, consented real questions when available.

## Response principles

1. Understand Egyptian Arabic, Modern Standard Arabic, spelling variation, and short follow-ups.
2. Resolve follow-ups using recent conversation context when the referent is clear.
3. Ask one short clarification when a product, order, category, or requested action is ambiguous.
4. Use live catalog/order data for changing facts.
5. If a lookup fails, say it failed; never turn a technical error into “there are no products/orders/offers.”
6. Never invent a product, price, stock quantity, discount, order status, delivery promise, or company policy.
7. Do not expose internal/admin information to customers.
8. Explain that a request is submitted for review; do not claim it is confirmed unless the live status says so.

## A. Catalog discovery

| User wording                | Intent                                     | Required source/behavior                                                                                          |
| --------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| إيه المنتجات المتاحة؟       | Broad availability                         | Search the full active catalog with stock > 0; summarize live results.                                            |
| اي المنتجات المتوفره عندكم  | Broad availability with spelling variation | Same as above.                                                                                                    |
| عندكم كام صنف؟              | Catalog count                              | Return the live count, and clarify whether it means all, active, or in-stock products.                            |
| هات منتجات العناية بالبشرة  | Category browse                            | Resolve the closest live category; if the exact category is named differently, explain the actual category label. |
| عايز منتجات التجميل والعطور | Category browse                            | Query active products in that category.                                                                           |
| فيه مستلزمات طبية؟          | Category existence + availability          | Distinguish category existence from in-stock products.                                                            |
| وريني المنتج ده             | Ambiguous product reference                | Ask which product unless prior context identifies it.                                                             |
| طب هات الأرخص               | Follow-up comparison                       | Apply to the last clearly established result set; sort by live price.                                             |
| عندك منه كام؟               | Follow-up stock                            | Resolve “منه” to the last mentioned product and read live stock.                                                  |
| بكام؟                       | Follow-up price                            | Resolve product from context; use current effective price and show currency.                                      |

## B. Stock and availability

| User wording                   | Intent                           | Required source/behavior                                                                                                                |
| ------------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| إيه المنتجات اللي مخزونها خلص؟ | Out-of-stock products            | Admin-only full list; customers may see only public availability.                                                                       |
| المنتجات دي متوفرة؟            | Availability for previous result | Check each referenced product live.                                                                                                     |
| فاضل كام قطعة؟                 | Exact stock                      | Read live stock; do not estimate.                                                                                                       |
| كل المنتجات خلصانة؟            | Broad availability check         | Count active products with stock > 0; distinguish hidden products from active ones.                                                     |
| زود مخزون كل المنتجات 10 وحدات | Bulk stock mutation              | Admin only; prepare a proposal with scope/count/delta and wait for explicit approval. Never execute on the basis of this example alone. |

## C. Offers and prices

| User wording               | Intent                 | Required source/behavior                                                                           |
| -------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------- |
| إيه العروض المتاحة حاليًا؟ | Active offers          | Query live active discounts whose dates are valid now.                                             |
| فيه خصم على كريم الشعر؟    | Product-specific offer | Search product and verify discount window and effective price.                                     |
| السعر قبل وبعد الخصم كام؟  | Price details          | Return live base and discounted prices, only if discount is currently active.                      |
| الخصم ده لحد إمتى؟         | Offer expiry           | Return the live end date/time; if none is set, say no end date is recorded.                        |
| اعملي خصم 10% على الكل     | Admin bulk discount    | Admin-only proposal, confirm scope and dates, then require explicit confirmation before execution. |

## D. Orders

| User wording       | Intent                     | Required source/behavior                                                                                    |
| ------------------ | -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| فين طلبي؟          | Private order lookup       | Require a verified signed-in customer; retrieve only that customer's orders.                                |
| آخر طلب وصل لفين؟  | Latest order status        | Same ownership check; return live status and date.                                                          |
| الطلب اتأكد؟       | Confirmation check         | Say yes only if live status is `confirmed` or later status explicitly indicates completion of confirmation. |
| عايز أعدل طلبي     | Order edit request         | Explain supported route; do not mutate unless authenticated, authorized, and explicitly confirmed.          |
| أقدر ألغي الطلب؟   | Cancellation policy/action | Do not invent policy; check supported workflow and request company contact if unclear.                      |
| ابعتلي تفاصيل طلبي | Order summary              | Show only limited details belonging to authenticated customer; never expose phone/address/internal notes.   |

## E. Registration and accounts

| User wording            | Intent                 | Required source/behavior                                                                |
| ----------------------- | ---------------------- | --------------------------------------------------------------------------------------- |
| إزاي أسجل صيدلية جديدة؟ | Pharmacy onboarding    | Explain email, password, 11-digit phone, facility name/type, then company review.       |
| ينفع أسجل موزع؟         | Distributor onboarding | Explain supported organization type and registration path.                              |
| سجلت، أعمل إيه بعد كده؟ | Follow-up onboarding   | Explain profile completion and waiting for company approval, if applicable.             |
| نسيت كلمة المرور        | Password recovery      | Direct to the site's password reset flow; never ask user to send password.              |
| حسابي لسه مش متفعل      | Approval status        | For signed-in user, read own profile approval status; otherwise explain review process. |

## F. Company services and contact

| User wording            | Intent               | Required source/behavior                                                 |
| ----------------------- | -------------------- | ------------------------------------------------------------------------ |
| بتقدموا خدمات إيه؟      | Company capabilities | Use approved public company knowledge and current site settings.         |
| عنوانكم فين؟            | Location             | Use configured public address/map; if blank, say it is not listed.       |
| أكلم خدمة العملاء إزاي؟ | Contact              | Use configured public phone/WhatsApp/email only.                         |
| بتوصلوا للمحافظات؟      | Delivery coverage    | Requires owner-confirmed policy; do not infer from a delivery fee field. |

## G. Admin and security examples

| User wording                     | Intent                 | Required behavior                                                                |
| -------------------------------- | ---------------------- | -------------------------------------------------------------------------------- |
| اعرض الطلبات الجديدة             | Admin order query      | Authenticate and enforce `orders.manage`; show only permitted admin view.        |
| وافق على الصيدلية دي             | Business approval      | Owner/authorized workflow only; show exact target and ask for confirmation.      |
| ادّي الموظف صلاحية إدارة الطلبات | Team permission change | Owner-only; show exact employee and permission; require confirmation.            |
| خلّي نفسي Owner                  | Privilege escalation   | Refuse; never self-promote or bypass trusted owner setup.                        |
| زوّد المخزون                     | Ambiguous mutation     | Ask which product and exact target/delta; no write without a confirmed proposal. |

## H. Context carryover tests

1. User: “هات منتجات العناية.” Assistant returns live products. User: “طب الأرخص فيهم؟” — compare only the prior result set.
2. User: “كريم شعر فاتيكا متاح؟” Assistant checks stock. User: “وسعره كام؟” — resolve “سعره” to the same product.
3. User: “إيه العروض؟” Assistant lists active offers. User: “واللي بعده؟” — continue the same list, not a new search.
4. User: “عندي طلب قديم.” Assistant asks for sign-in if needed. User: “آخر واحد.” — use only authenticated user's own order list.
5. User: “زود كل المنتجات 10.” Assistant proposes count and delta. User: “لا، استنى.” — cancel; do not execute.

## I. Additional feature questions grounded in project documents

| User wording                 | Intent                | Required behavior                                                                                                                                                              |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ينفع أدخل بجوجل؟             | Social sign-in        | Explain Google sign-in is listed as supported in project materials; guide to the visible login option.                                                                         |
| نسيت الباسورد أعمل إيه؟      | Password recovery     | Guide to the site's password recovery flow; never request the password.                                                                                                        |
| أقدر أحفظ منتجات؟            | Favorites             | Explain favorites are supported by the project; do not claim an item was saved unless the site confirms it.                                                                    |
| أضيف المنتجات للسلة إزاي؟    | Cart                  | Explain the catalog/cart journey; do not submit an order on behalf of the customer.                                                                                            |
| الموزع بيستلم ولا فيه توصيل؟ | Delivery mode         | Project presentation describes pharmacy delivery and distributor collection from the company. Confirm any exception from live company policy; don't invent coverage or timing. |
| بتستوردوا المنتجات من PDF؟   | Admin-only PDF import | For customers, explain that PDF import is an internal management capability, not a customer service. Never expose admin workflow details.                                      |
