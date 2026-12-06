# Project Architecture Rules

- Outlet access waits for server identity; cached flags never grant bypass.

- Unsubmitted POS orders are persisted as browser drafts scoped to cashier and outlet, then converted to normal orders only at checkout; this keeps suggested payment amounts and unfinished carts out of financial reports.

- Sidebar colors alias the shared surface and text tokens; mobile navigation uses an opaque sheet and touch-sized controls independently of desktop collapse state, preventing background content from obscuring labels.

- POS checkout confirms an outlet staff member before switching the catalog to payment; attribution uses the existing attendant_name field without changing creator identity. QRIS DOKU selection immediately saves an unpaid order and embeds the hosted doku-checkout page in the payment panel; retries reuse the persisted order and the cart is locked while paying to prevent duplicate invoices or changed totals. The panel hides DOKU's hosted branding zone (countdown bar, language picker, outlet logo and name) by cropping a per-width offset measured from that page and shows ANKA's own QR countdown instead, because DOKU offers no white-label checkout and the raw QR payload needs separate SNAP credentials. Settlement occurs only through the signed idempotent doku-webhook notification or authenticated server-side Check Status reconciliation that verifies the exact invoice and amount before using the same atomic settlement; the browser never marks an order paid directly.

- DOKU credentials are entered directly in outlet settings, encrypted server-side in a service-only table, and never returned to the browser; configuration writes require outlet-admin authorization, while signed idempotent notifications and outlet-authorized, amount-verified status reconciliation settle gateway orders through the same atomic functions.
- Booking DOKU uses outlet-keyed channels and unpaid room snapshots; signed webhook or amount-verified status reconciliation credits shared billing without POS revenue. Renewals use the current payment draft (or saved balance), never the old QR amount; stale requests cannot overwrite another booking's QR. Manual proof rules remain unchanged.

- Expense report system receipts reuse the authenticated transaction receipt page rather than storing generated copies, so receipt data and outlet print settings stay consistent.

- Report column filters commit draft selections and sorting only on confirmation; a shared pure filtering pipeline feeds totals, pagination, and exports to keep every output aligned.
- Purchase and sales tables reuse the report column-filter hook with display-aligned value accessors and outlet/view-scoped state, so filter controls stay consistent without changing stored financial data.

- User-visible account errors must pass through the shared safe-message mapper, including parsed non-success function response bodies; raw service messages remain diagnostic-only so users receive actionable Indonesian explanations.
- Password forms do not impose character-combination rules beyond the hosted policy; leaked-password protection stays enabled so flexibility does not weaken compromised-password checks.

- Active navigation is styled through shared semantic navigation tokens and state selectors; custom period buttons expose data-navigation and aria-pressed so selections stay consistent without recoloring form inputs.

- Sales report costs and discounts use room price snapshots plus line-item subtotals; received payments stay separate and are never discounted again, including exports.
- POS and booking product lines snapshot `unit_cost` at insertion and preserve it through ordinary edits; reports, exports, and accounting read that snapshot rather than current product/variant HPP, so catalog cost changes cannot rewrite historical profit.

- Booking WhatsApp links use a shared status-aware formatter and outlet-keyed message settings query; links open prefilled chats without sending messages or using connector credentials.

- Calendar payment captions share a display-only formatter for received payment methods, so both calendar types stay consistent without altering financial status.

- Report panels mount on first selection and retain their loaded state until the outlet changes; this removes repeat tab-loading delays without fetching every report at startup.
- Independent report queries run in parallel, and report caches are keyed by outlet, date range, and status; this reduces network waterfalls without mixing financial scopes.

- BID transaction cancellation entry points use the shared reason-required cancellation dialog before writing cancelled status, preserving the reason in the existing notes or description field to keep confirmation and audit context consistent.

- Sidebar tooltips render through a body portal above overlay layers; sidebar and main content use separate ordered stacking contexts so dashboard content cannot obscure navigation labels without changing menu layout or scroll behavior.

- Multi-room bookings remain separate `bookings` rows linked by `booking_group_id`; the group owns the shared BID so room calendars and per-room pricing stay independent.
- Walk-in multi-room payment amounts and evidence live only on the primary row; new OTA multi-room totals are split exactly across room rows while evidence remains on the primary row.
- Every room booking snapshots its selected variant's unit price and billing duration terms; financial displays prefer those snapshots over current variant data so later rate or billing-period changes cannot alter historical totals.
- Booking payment inputs share a caret-preserving, formatted editing draft and commit billing calculations on blur; fixed-height booking dialogs and stable billing rows prevent content updates from moving the form.
- Grouped booking billing uses a shared outlet-scoped aggregator and an RLS-respecting atomic billing RPC; payments/products remain on one owner while operational status and times update only the selected room, preventing duplicate revenue.
- Booking receipts use the detail booking's shared billing aggregator for single and multi-room totals; stay duration and checkout follow calendar mode and saved stay duration, never the variant's billing period, preventing monthly rates from becoming months of stay.
- Booking payment dialogs add to received payments without rewriting room rates or operational statuses; settlement feedback follows a successful persisted billing read, preventing false paid animations and duplicate room revenue.
- Booking QRIS completion verifies the persisted attempt and billing owner's outlet, booking ID, invoice reference and amount before feedback; confirmed receipts remove the QR panel while retaining the reference and amount, and full settlement plays the shared cash-drawer sound once and closes the booking view without resubmitting or duplicating the saved BID.
- Sequential DOKU booking payments credit the first empty payment slot, then add to the QRIS second slot atomically; each slot keeps its verified invoice reference and editing never credits an unconfirmed QR amount, preventing lost first payments or duplicate settlement.
- POS service charge, PPN and order totals come from one shared pure calculator used by the cashier, order detail and receipts; percentage service charge is based on the discounted subtotal before PPN, and receipts total stored order charges so printed totals match saved payments.

- Dashboard editors such as the product editor render inline in the main content beside the sidebar; remaining full-screen overlays mount through the shared body portal because the sidebar stacking context would otherwise cover and clip them.

- DOKU payment time limits are stored per enabled channel in outlet settings; each invoice snapshots the shortest limit of its offered channels on the attempt so countdowns and renewals stay correct after settings change.
- DOKU transaction headers reuse the shared confirmed column-filter control and pure filtering pipeline, so table rows, summary amounts, and CSV exports follow the same selections without changing payment data.
<!-- LOVABLE:BEGIN -->
- Profile deletion reuses the authenticated manage-users action with server-derived roles and complete outlet scope; hard Auth deletion and profile readback are required before success, while outlet financial records remain intact.
<!-- LOVABLE:END -->
