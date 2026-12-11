# One Medical — Company Knowledge

> Status: initial verified draft, assembled 2026-12-05 from the repository README, application code, Supabase schema, and read-only production data inspection.
> Audience: internal AI grounding. Customer-facing answers must expose only public information.

## 1. Identity and purpose

- Public brand: **One Medical** (وان ميديكال).
- The repository describes the project as a platform for displaying and distributing pharmacy, personal-care, cosmetics, and medical-supply products to pharmacies and distributors.
- The platform supports product discovery, offers, account registration, order submission, and order follow-up.
- The repository README identifies the business with **دكتور هشام الشطوري**. However, the live `company_settings.doctor_name` value observed on 2026-12-05 is **د هشام سلامه**. This is an unresolved source conflict. Do not present a doctor's name as authoritative until the company owner confirms which value is correct.
- The live tagline is **كل احتياجات صيدليتك**.

## 2. Additional verified facts from project materials

The user's Library contains the official project form **CL-036_One_Medical_Updated.docx/.pdf**, plus the **One Medical Professional Presentation** and project brochure. These materials consistently describe the following project capabilities:

- Google and Facebook sign-in, password recovery, favorites, and shopping cart.
- Order placement and tracking.
- PDF product-list import and review.
- Staff permissions, customer account approval, customizable website settings, and direct contact via phone/WhatsApp.
- Pharmacy delivery and distributor collection from the company are described in the presentation/brochure as the intended customer journey.

These are project-document statements. They do not establish current service coverage, delivery times, contact numbers, payment rules, or commercial policies.

## 3. Verified platform capabilities

### Public/customer capabilities

- Browse active catalog products and active categories.
- Search by product name, category, manufacturer, or product code.
- View product details and available offers/discounts.
- Create an account using email and password with an Egyptian 11-digit phone number and an organization type of pharmacy or distributor.
- Google and Facebook sign-in are supported in the application.
- Complete customer/business profile details.
- Add products to favorites and a cart.
- Submit an order/request and review previous orders when signed in.
- Contact the company through the configured public contact channels when those values are present.

### Administration capabilities

- Review product and order information.
- Create, edit, hide, and manage products and categories.
- Import products from PDF and review extracted data before adding it.
- Manage inventory and inventory movement reasons.
- Manage discounts and offers.
- Review pharmacy/business approvals and staff access requests.
- Manage employee permissions.
- Edit site settings and public content.
- Review order events and activity.

These are application capabilities, not promises that every feature is currently enabled or populated with data.

## 4. Customer onboarding and orders

- Customer account registration validates an email, an 11-digit phone number, and organization type `pharmacy` or `distributor`.
- The profile includes organization name/type, phone, and a `business_verified` approval flag.
- The README says pharmacy/distributor accounts wait for company approval before full ordering access. Keep this rule unless the owner confirms a policy change.
- The application also supports guest order requests. The order API requires a valid phone number; guest requests are treated as pickup/quote requests by the database trigger. Do not tell a guest that an order is confirmed merely because the request was submitted.
- For authenticated business orders, the database derives delivery mode and fee from the verified profile type and current company setting. The current pharmacy delivery fee observed in production was 0 EGP; this value is volatile and must be read live.
- The current order status values are: `new`, `reviewing`, `waiting_contact`, `confirmed`, `preparing`, `completed`, and `cancelled`. Use the live order record for status. Do not invent a human interpretation beyond the status label shown by the site.

## 5. Access and permissions

- Profile roles are `owner`, `staff`, and `customer`.
- Staff permissions are limited to `products.manage`, `orders.manage`, `settings.manage`, and `users.manage`.
- The owner controls staff approvals and team permissions.
- Never allow a customer or staff member to grant themselves owner/staff access.
- Never expose private admin data, staff data, customer records, internal notes, secrets, tokens, or another customer's order details to a public user.
- Customer order lookup must use the verified signed-in user and server-side ownership checks.

## 6. Public support boundaries

The assistant may explain the catalog, registration flow, order submission, general order statuses, offers, and public services. If a public setting is blank or a policy is undocumented, say that the information is not currently available and direct the customer to the official company contact channel when configured. Do not invent phone numbers, addresses, delivery promises, return policies, payment methods, warranties, or product claims.

## 7. Unresolved facts requiring owner confirmation

1. Confirm the correct public doctor/manager name. The README, live setting, and project presentation use different names/roles; presentation names such as Dr. Nagwa Al Mubarak and Eng. Nadia Ahmed appear in project-supervision/prepared-for contexts and must not be treated as company owners.
2. Confirm official contact details, address, business hours, and support response times. Several public settings were blank at inspection.
3. Confirm delivery coverage, delivery time estimates, minimum order value, and payment methods.
4. Confirm cancellation, returns, replacement, damaged-goods, and refund policies.
5. Confirm whether guest requests are accepted for all visitors or only as a quote/collection request.
6. Confirm the exact customer-facing Arabic labels and meanings for each order status.
7. Confirm the official policy for account approval and the expected approval timeframe.

## 8. Source-of-truth rules

- Product names, codes, prices, categories, stock, and active discounts: live Supabase catalog only.
- Order status and order contents: authenticated customer's own live order data only.
- Account approval: live verified profile data only.
- Public contact details and site text: public settings view only.
- Company policies: owner-approved documents only.
- This document is a stable description of product behavior, not a cache of current inventory or prices.
