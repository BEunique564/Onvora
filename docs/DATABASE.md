# Database Design

ONVORA targets **PostgreSQL 16+** (developed and tested on PostgreSQL 18). The schema is managed by
Alembic and contains **45 application tables** plus Alembic's `alembic_version` table.

- Initial migration: `backend/migrations/versions/0001_initial_initial_schema.py` (`0001_initial`).
- Passwordless identity migration: `backend/migrations/versions/0002_passwordless_identity.py`
  (`0002_passwordless_identity`) adds `auth_otp_challenges` and `oauth_accounts`.
- ORM models: `backend/app/models/` (`core.py`, `vendor.py`, `request.py`, `quotation.py`, `award.py`,
  `files.py`, `comms.py`, `enums.py`).
- `alembic check` reports **no drift** between ORM metadata and migrations; the migration chain is fully
  reversible (`upgrade head` → `downgrade base` → `upgrade head`).

## Conventions

| Concern | Convention |
| --- | --- |
| Primary keys | `UUID` (`uuid4` generated in the application) |
| Timestamps | `TIMESTAMPTZ` (`created_at`, `updated_at` with `now()` server defaults) |
| Money | `NUMERIC(14, 2)`; quantities `NUMERIC(14, 3)`; currency `CHAR(3)` default `INR` |
| Enums | `VARCHAR(32)` + named `CHECK` constraint (SQLAlchemy `Enum(native_enum=False)`) |
| Flexible payloads | `JSONB` (specs, AI output, snapshots, weights, audit metadata) |
| Sensitive identifiers | PAN stored Fernet-encrypted (`pan_encrypted`); passwords Argon2id hashed |
| Public references | Human-readable prefixed codes (`RFQ-…`, `QUO-…`, `PO-…`, `CON-…`, `INV-…`, `DSP-…`) |
| Constraints | Named CHECK/FK/UNIQUE constraints follow `NAMING_CONVENTION` in `app/models/base.py` |
| Circular FKs | `procurement_requests.awarded_quotation_id` and `negotiation_messages.counter_offer_id` are declared `use_alter=True` in the ORM and added by `op.create_foreign_key` at the end of `upgrade()` |

## Entity map

```mermaid
erDiagram
    USERS ||--o{ ORGANISATION_MEMBERS : joins
    ORGANISATIONS ||--o{ ORGANISATION_MEMBERS : has
    USERS ||--o| ORGANISATIONS : "creates (created_by)"
    ORGANISATIONS ||--o{ PROCUREMENT_REQUESTS : publishes
    USERS ||--o{ PROCUREMENT_REQUESTS : creates
    CATEGORIES ||--o{ PROCUREMENT_REQUESTS : classifies
    PROCUREMENT_REQUESTS ||--o{ REQUEST_SPECIFICATIONS : details
    PROCUREMENT_REQUESTS ||--o{ REQUEST_INVITATIONS : invites
    PROCUREMENT_REQUESTS ||--o{ QUOTATIONS : receives
    VENDORS ||--o{ QUOTATIONS : submits
    QUOTATIONS ||--o{ QUOTATION_ITEMS : contains
    QUOTATIONS ||--o{ QUOTATION_VERSIONS : snapshots
    QUOTATIONS ||--o| NEGOTIATIONS : discusses
    NEGOTIATIONS ||--o{ NEGOTIATION_MESSAGES : messages
    NEGOTIATIONS ||--o{ COUNTER_OFFERS : proposals
    QUOTATIONS ||--o| PURCHASE_ORDERS : awarded_as
    PURCHASE_ORDERS ||--|| CONTRACTS : governs
    CONTRACTS ||--o{ CONTRACT_VERSIONS : snapshots
    PURCHASE_ORDERS ||--o{ DELIVERIES : milestones
    PURCHASE_ORDERS ||--o| INVOICES : billed_by
    INVOICES ||--o{ PAYMENTS : paid_by
    PURCHASE_ORDERS ||--o| REVIEWS : reviewed_by
    PURCHASE_ORDERS ||--o{ DISPUTES : disputed_by
    VENDORS ||--o{ CATALOGUE_ITEMS : lists
    VENDORS ||--o{ VENDOR_VERIFICATIONS : verifies
    VENDORS ||--o{ VENDOR_SERVICE_LOCATIONS : serves
    DOCUMENTS ||--|| DOCUMENT_BLOBS : stores
    DOCUMENTS ||--o{ REQUEST_ATTACHMENTS : attached
    DOCUMENTS ||--o{ QUOTATION_ATTACHMENTS : attached
```

## Tables by domain

### Identity and access (`models/core.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `users` | Accounts for buyers, vendors, admins | `email` unique (lowercased), `password_hash` (Argon2), `account_type`, `admin_scope`, `token_version`, `is_active`, lockout counters |
| `refresh_tokens` | Opaque rotating refresh tokens | `token_hash` unique, `family_id`, `expires_at`, `revoked_at`, `replaced_by_hash`; reuse of a rotated token revokes the family |
| `auth_otp_challenges` | Single-use email OTP login/sign-up codes | `email`, `purpose` (`login` / `signup`, CHECK), SHA-256 `code_hash` (never plaintext), `expires_at`, `attempts` / `max_attempts`, `consumed_at`, optional sign-up payload (`account_type`, `full_name`, `phone`); composite index `(email, created_at)` |
| `oauth_accounts` | External identity links (Google) | unique `(provider, provider_account_id)`, `user_id` FK cascade, `email`; one Google subject per ONVORA user |
| `organisations` | Buyer organisations | `gstin`, encrypted PAN, address + `state_code`, onboarding flag, `created_by` |
| `organisation_members` | Buyer users ↔ organisations | unique `(organisation_id, user_id)`, role `org_admin` / `org_member`, status |
| `organisation_invitations` | Email invitations to join | unique pending invite per org/email, hashed token, role, expiry, status |
| `organisation_categories` | Categories a buyer sources | composite PK `(organisation_id, category_id)` |
| `categories` | 16 procurement categories | `slug` unique, `spec_template` JSONB, `default_unit`, `icon`, `sort_order` |
| `matching_weight_configs` | Matching weights default + category overrides | unique `scope_key` (`default` or `category:<uuid>`), `weights` JSONB (six factors summing to 100), `version` |
| `vendor_matches` | Stored match scores per request/vendor | unique `(request_id, vendor_id)`, `score`, `score_version`, `breakdown`, criteria JSONB |

### Vendors (`models/vendor.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `vendors` | Vendor businesses | `legal_name`, `gstin`, encrypted PAN, capabilities, verification cache (`verification_status`, `verified_at`, `expires_at`), onboarding flag |
| `vendor_members` | Users belonging to a vendor | unique `(vendor_id, user_id)`, role `vendor_admin` in MVP |
| `vendor_categories` | Categories a vendor serves | composite PK `(vendor_id, category_id)`, `is_primary` |
| `vendor_service_locations` | Serviceable regions | country/state/state_code/city |
| `catalogue_items` | Products/services offered (`kind` = product/service) | `unit`, `indicative_price`, `specifications` JSONB, `is_active` |
| `vendor_verifications` | GST/PAN/Udyam/etc. submissions | status `pending` / `verified` / `rejected` / `expired`, document link, reviewer, outcome |
| `saved_vendors` | Buyer shortlist | unique `(organisation_id, vendor_id)` |

### Procurement requests (`models/request.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `procurement_requests` | RFQs/RFPs | `reference_code` unique, status (`draft`→`open`→`under_review`/`awarded`/`cancelled`/`expired`), visibility (`public`/`invited_only`), bidding mode, budget range + visibility, delivery fields, `quotation_deadline`, `awarded_quotation_id` (circular FK added post-create) |
| `request_specifications` | Structured spec lines | `name`, `value`, `unit`, `is_required`, `source` (`buyer`/`ai_confirmed`/`template`), ordering |
| `request_attachments` | Attached documents | unique `(request_id, document_id)` |
| `request_invitations` | Direct invites to vendors | unique `(request_id, vendor_id)`, status `invited` / `accepted` / `declined` |

### Quotations and negotiation (`models/quotation.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `quotations` | Current quotation projection | **unique `(request_id, vendor_id)`**, `status`, `version_number`, money columns (`items_subtotal`, `negotiated_adjustment`, `subtotal`, `tax_rate`, `tax_amount`, `transport_amount`, `installation_amount`, `other_charges_amount`, `total_amount`), delivery/warranty/payment terms, validity, spec compliance JSONB |
| `quotation_items` | Line items | `quantity NUMERIC(14,3)`, `unit_price NUMERIC(14,2)`, computed `amount` stored server-side |
| `quotation_versions` | Immutable snapshots | unique `(quotation_id, version_number)`, full `snapshot` JSONB, `change_summary` (`initial`, `revision`, `negotiated_adjustment`, …) |
| `quotation_attachments` | Supporting documents | unique `(quotation_id, document_id)` |
| `negotiations` | One thread per quotation | unique `quotation_id`, status |
| `negotiation_messages` | Append-only messages | `kind` (`message`, `clarification`, `response`, `counter_offer`, `counter_offer_response`, `system`), sender party, optional AI flag, optional attachment, optional circular FK `counter_offer_id` |
| `counter_offers` | Formal price/terms proposals | `proposed_subtotal`, `proposed_total_amount`, `delivery_days`, `warranty_months`, `payment_terms`, status (`proposed`, `accepted`, `declined`, `withdrawn`, `superseded`) |

### Award and fulfilment (`models/award.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `purchase_orders` | Awarded order | `po_number` unique, unique `request_id`/`quotation_id`, pricing breakdown, status `issued` → `acknowledged` → `completed` (or `cancelled`), timestamps |
| `contracts` | Contract for a PO | `contract_number` unique, unique `purchase_order_id`, status `pending_signature` → `signed_buyer` → `active` → `completed`/`terminated`, signature timestamps, `legal_disclaimer` |
| `contract_versions` | Contract snapshots | unique `(contract_id, version)`, body, author |
| `deliveries` | Delivery milestones (one default on award) | `sequence`, `due_date`, status `pending` → `in_progress` → `completed`, completion and buyer confirmation fields |
| `invoices` | Vendor invoice per PO (MVP: one) | `invoice_number` unique, unique `purchase_order_id`, money breakdown, status `issued` / `partially_paid` / `paid` / `cancelled`, due date |
| `payments` | Payments recorded by buyer, confirmed by vendor | `amount > 0`, status `recorded` / `confirmed` / `failed` / `refunded`, method, reference; invoice balance = total − recorded − confirmed (capped) |
| `payment_provider_events` | Webhook/idempotency ledger for payment gateway events | unique `(provider, event_id)`; reserved for future PSP integration (manual recording today) |
| `reviews` | Buyer review of completed PO | unique `purchase_order_id`, rating 1–5, title/comment |
| `disputes` | Order disputes | `reference` unique, unique active dispute per PO enforced in service, category, status `open` / `under_review` / `resolved` / `rejected` / `withdrawn`, resolution |

### Files (`models/files.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `documents` | Uploaded document metadata | `kind` (`request_attachment`, `quotation_attachment`, `verification_document`, `contract_document`, `invoice_document`, …), uploader/org/vendor scope, filename, content type, extension, size, SHA-256, scan status, `link_nonce` |
| `document_blobs` | Private binary payloads | 1:1 with `documents` (`document_id` PK/FK cascade), `data BYTEA` |

### Platform (`models/comms.py`)

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `notifications` | In-app notifications | user id, optional org/vendor scope, type, title/body, deep link, read timestamp |
| `audit_logs` | Tamper-evident audit trail | `seq` unique, actor (user/role), org/vendor scope, action, entity type/id, metadata JSONB, `prev_hash`, `event_hash` |
| `audit_chain_state` | Single-row chain head | `id = 1`, `last_seq`, `last_hash`; locked `FOR UPDATE` during appends |
| `ai_agent_sessions` | AI invocation log | agent (`requirement_extraction`, `quotation_analysis`, `negotiation_draft`), provider/model, prompt version, input hash, validated `output` JSONB, `schema_valid`, latency, status (`success`/`fallback`/`error`), `error_code` |

## Enumerated values (`app/models/enums.py`)

Stored as strings with CHECK constraints. Key sets:

- `AccountType`: `buyer`, `vendor`, `admin`
- `AdminScope`: `owner`, `verification`, `support`, `disputes`, `finance`
- `OrgMemberRole`: `org_admin`, `org_member`; `MemberStatus`: `active`, `invited`, `suspended`, `removed`
- `RequestStatus`: `draft`, `open`, `under_review`, `awarded`, `cancelled`, `expired`
- `RequestVisibility`: `public`, `invited_only`; `BiddingMode`: `standard`, `sealed` (display semantics; all bids are confidential from peers)
- `ProcurementKind`: `product`, `service`; `RequestType`: `rfq`, `rfp`
- `BudgetVisibility`: `private`, `range`, `indicative`
- `QuotationStatus`: `submitted`, `clarification_requested`, `revised`, `withdrawn`, `awarded`, `not_awarded`
- `CounterOfferStatus`: `proposed`, `accepted`, `declined`, `withdrawn`, `superseded`
- `PurchaseOrderStatus`: `issued`, `acknowledged`, `completed`, `cancelled`
- `ContractStatus`: `pending_signature`, `signed_buyer`, `active`, `completed`, `terminated`
- `MilestoneStatus`: `pending`, `in_progress`, `completed`
- `InvoiceStatus`: `issued`, `partially_paid`, `paid`, `cancelled`
- `PaymentStatus`: `recorded`, `confirmed`, `failed`, `refunded`
- `DisputeStatus`: `open`, `under_review`, `resolved`, `rejected`, `withdrawn`; `DisputeParty`: `buyer`, `vendor`; `DisputeCategory`
- `VerificationStatus`: `not_submitted`, `pending`, `verified`, `rejected`, `expired`
- `AIStatus`: `success`, `fallback`, `error`; `AIAgent`: `requirement_extraction`, `quotation_analysis`, `negotiation_draft`

## Key relationships and rules

- **Unique quotation per request and vendor** prevents duplicate bids from one vendor.
- **Quotation versions** are append-only snapshots: totals and terms in the snapshot never change.
- **One purchase order per awarded request/quotation**, one contract per PO, one invoice per PO,
  one review per completed PO.
- **Cascade behaviour**: child line items/attachments/snapshots cascade with their parent; actor
  references (`created_by`, `recorded_by`, `reviewer_id`, …) are `SET NULL` or `RESTRICT` to preserve
  financial history. Category references use `RESTRICT`.
- **Audit chain**: `audit_chain_state` row is created on first append. `GET /admin/audit/integrity`
  recomputes `sha256(prev_hash + "|" + canonical_json)` for the entire chain and identifies the first
  invalid sequence number.

## Common queries and indexes

- Unique indexes back lookups by `email`, `reference_code`, `po_number`, `contract_number`,
  `invoice_number`, `dispute.reference`, `(request_id, vendor_id)` on quotations, `(request_id, vendor_id)`
  on matches and invitations.
- Composite indexes cover common list filters, e.g. `requests (organisation_id, status)`,
  `quotations (request_id, vendor_id)`, `payments (invoice_id, status)`, `notifications (user_id, read_at)`,
  `audit_logs (occurred_at)` and entity lookups.
- Foreign key columns are indexed where list endpoints filter by them.

## Migrations workflow

```bash
cd backend
alembic upgrade head           # apply migrations
alembic current                # show current revision
alembic check                  # assert ORM metadata matches migrations
alembic downgrade -1           # rollback one revision (0002 → 0001 → base is supported)
alembic revision --autogenerate -m "describe change"
```

Backend tests build the schema with `Base.metadata.create_all` for speed, while CI additionally runs
the Alembic chain (`upgrade → check → downgrade base → upgrade`) against an empty database to prove the
migration stays correct.

## Seeded reference data

`python -m app.seed`:

1. Inserts 16 categories with specification templates and the default matching weight config.
2. Creates clearly labelled demo buyers, vendors, admin, requests, quotations, orders, an invoice, a
   review and verification submissions. All free-text records are prefixed `[DEMO DATA]`.
3. Is idempotent: re-running without `--reset-demo` is a no-op when the demo admin exists.
