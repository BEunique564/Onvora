# ONVORA — Product & Engineering Requirements

**Document type:** Product Requirements Document (PRD) + Engineering Requirements  
**Version:** 1.0  
**Date:** 29 December 2026  
**Product:** ONVORA  
**Initial market:** India  
**Primary currency:** INR (₹)  
**Status:** Initial build specification

---

## 1. Product overview

ONVORA is an AI-powered B2B procurement marketplace connecting organisations that need products or services with manufacturers, suppliers, vendors, contractors and professional service providers.

It combines requirement discovery, vendor matching, requests for quotation (RFQs), requests for proposals (RFPs), competitive bidding, negotiation, procurement decisions and post-award workflow management.

ONVORA is **not** a generic chatbot or static vendor directory. Its core workflow is:

> Buyer posts a requirement → AI structures the requirement → eligible vendors discover or receive the opportunity → vendors submit quotations → buyer compares offers → parties negotiate → buyer awards the work → order and delivery are tracked.

The platform must support both product and service procurement, with an architecture that can expand beyond India.

### 1.1 Problem statement

Organisations currently spend time searching for suppliers, contacting vendors individually, explaining requirements repeatedly and collecting quotations across calls, email and WhatsApp. Vendors often depend on personal networks to discover legitimate business opportunities.

ONVORA should make procurement more discoverable, competitive, transparent and efficient while protecting confidential commercial information.

### 1.2 Product goals

1. Reduce the time and effort required to discover suitable vendors.
2. Convert unstructured buyer needs into clear, comparable procurement requests.
3. Help vendors discover relevant, actionable opportunities.
4. Make quotations and commercial terms easy to compare.
5. Support traceable, permission-controlled negotiation and award decisions.
6. Build trust through evidence-based verification and performance history.
7. Establish a reliable marketplace foundation that can scale by category, geography and transaction volume.

### 1.3 Non-goals for the initial MVP

- Acting as the legal guarantor of a transaction.
- Automatically executing binding contracts or payments without approval.
- Guaranteeing vendor quality, delivery or contract wins.
- Building a full ERP, accounting suite or logistics network.
- Exposing confidential vendor bids in open bidding.
- Using AI as an autonomous decision-maker for financial or contractual commitments.

---

## 2. Users, roles and permissions

The application must provide role-specific experiences and enforce permissions on the server, not only in the UI.

### 2.1 Organisation / buyer

Examples:
- Business owners and startups.
- SMEs and enterprises.
- Corporate procurement teams.
- Educational institutions.
- Construction and interior companies.

Core capabilities:
- Create and manage an organisation profile.
- Invite and manage organisation members.
- Create public, private and recurring procurement requests.
- Review matched vendors and quotations.
- Communicate with invited vendors.
- Negotiate and select a vendor.
- Track purchase orders, contracts and delivery milestones.
- Review vendors and raise disputes.

### 2.2 Vendor / seller

Examples:
- Manufacturers and wholesalers.
- Retail suppliers and dealers.
- Contractors and interior designers.
- IT hardware suppliers.
- Logistics and professional service providers.

Core capabilities:
- Create and manage a vendor profile.
- Define product/service categories and serviceable locations.
- Maintain catalogue, portfolio and capabilities.
- Discover opportunities and accept invitations.
- Submit, revise or withdraw quotations according to request rules.
- Respond to clarification and negotiation requests.
- Track awarded contracts and fulfilment milestones.

### 2.3 Platform administration

Admin sub-roles:
- Platform owner.
- Verification team.
- Support team.
- Dispute resolution team.
- Finance and operations team.

Admin capabilities must be permission-scoped. For example, verification staff may review verification documents but should not automatically receive access to unrelated private negotiations or payment information.

### 2.4 ONVORA AI services

AI services are system actors, not unrestricted users. Each agent must have narrowly scoped tools, explicit permissions, traceable actions and human approval gates.

---

## 3. Organisation onboarding

### 3.1 Functional requirements

The organisation onboarding flow shall:
- Ask questions progressively, based on the organisation type and use case.
- Collect organisation name, category, industry, registered address, contact person and business size.
- Collect GSTIN when applicable.
- Collect PAN or other relevant verification information only when required for a defined verification purpose.
- Capture procurement categories, preferences and expected procurement needs.
- Support document upload and structured extraction.
- Allow users to review and explicitly confirm extracted data before it is saved.
- Create an organisation profile and buyer dashboard after successful registration.

### 3.2 Document support

Initial accepted formats:
- PDF.
- JPG, JPEG and PNG.
- DOCX.
- XLSX.

Potential documents include business registration certificates, GST certificates and business-related PAN documents.

### 3.3 Privacy and validation

- Do not request sensitive information that is not necessary for the workflow.
- Encrypt sensitive fields at rest and in transit.
- Restrict document access by organisation and role.
- Store uploaded files in private object storage.
- Use short-lived, authorised download links.
- Validate file type, size and content; scan uploads for malware.
- AI-extracted sensitive data must not be persisted until the user confirms it.
- Clearly distinguish user-provided, AI-extracted and independently verified data.

---

## 4. Vendor onboarding and trust profile

### 4.1 Vendor registration

Collect:
- Legal/business display name.
- Business category and product/service categories.
- GSTIN, where applicable.
- Business address.
- Serviceable cities, states or regions.
- Years of experience.
- Product catalogue and/or service portfolio.
- Pricing structure, where the vendor chooses to disclose it.
- Delivery and installation capabilities.
- Certifications and supporting documents.

Bank details must not be collected during basic onboarding. Collect them only if an approved payment workflow genuinely requires them.

### 4.2 Verification

- Vendors may submit verification documents.
- Admins review and record verification outcomes.
- Verification status must use explicit states such as `not_submitted`, `pending`, `verified`, `rejected` and `expired`.
- The UI must never label a vendor verified unless the relevant verification process has succeeded.
- Record reviewer, timestamp, evidence reference, outcome and reason.
- Provide a resubmission process where appropriate.

### 4.3 Vendor profile

Display only authorised information, including:
- Business identity and categories.
- Serviceable locations.
- Capabilities and catalogue.
- Verification status.
- Experience and certifications.
- Reviews and transaction performance, once genuine data exists.

Do not display fake ratings, reviews, completed jobs or performance metrics.

---

## 5. Procurement request engine

### 5.1 Request types

Support:
1. Public requirements.
2. Private invitations to selected vendors.
3. Category-specific requests.
4. Urgent procurement requests.
5. Recurring procurement requests.
6. RFQs (Request for Quotation).
7. RFPs (Request for Proposal).

### 5.2 Request fields

A procurement request shall support:
- Title.
- Product/service category.
- Detailed description.
- Quantity and unit of measure.
- Technical specifications.
- Quality standards.
- Budget range and budget visibility setting.
- Delivery/service location.
- Required delivery or completion date.
- Warranty expectations.
- Reference files and images.
- Installation or implementation requirements.
- Preferred payment terms.
- Quotation deadline.
- Visibility and invitation settings.
- Request status and lifecycle timestamps.

### 5.3 Lifecycle

Suggested states:
`draft` → `published` → `open` → `under_review` → `awarded` / `cancelled` / `expired`.

State transitions must be validated by the backend. A request cannot be awarded unless the required approval and selection rules are satisfied.

---

## 6. AI requirement intelligence

Build a Requirement Intelligence service that converts natural-language descriptions into validated structured procurement data.

Example input:

> “I need 100 ergonomic office chairs in Lucknow, good quality, within 15 days.”

Expected extraction:
- Category: office furniture / ergonomic chairs.
- Quantity: 100.
- Location: Lucknow.
- Delivery target: within 15 days.
- Missing details: material, load rating, adjustability, colour, warranty and any other category-relevant specifications.

### Requirements

- Extract intent, category, quantity, location, deadline and constraints.
- Detect missing or ambiguous specifications.
- Ask focused clarifying questions.
- Produce structured output validated against a versioned schema.
- Suggest optional specifications with clear labels.
- Flag contradictory, impossible or potentially unrealistic requirements.
- Estimate budgets only when supported by current, attributable market evidence.
- State the source, date and assumptions behind any market estimate.
- Never invent supplier prices, availability or live market research.
- Preserve the original buyer text alongside the structured interpretation.
- Require buyer confirmation before publishing AI-generated or materially changed request details.

---

## 7. Vendor discovery and matching

### 7.1 Matching inputs

Match vendors using:
- Category compatibility.
- Product or service specification fit.
- Geographic serviceability.
- Vendor capacity.
- Price competitiveness, where reliable price data exists.
- Delivery capability and timeline.
- Verification status.
- Historical performance.
- Authentic reviews.
- Warranty and after-sales capability.
- Relevant previous contracts.

Do not use discriminatory or irrelevant personal attributes.

### 7.2 Initial configurable score

Default illustrative weights:

| Factor | Weight |
|---|---:|
| Category match | 25% |
| Specification match | 20% |
| Location/serviceability | 15% |
| Price competitiveness | 15% |
| Delivery fit | 10% |
| Vendor reliability | 15% |
| **Total** | **100%** |

Weights must be configurable by category and marketplace policy. Missing data must not silently be treated as a perfect score. The UI should indicate when a score is based on incomplete information.

### 7.3 Explainability

For every recommended vendor, show:
- Why the vendor matched.
- Which criteria were satisfied.
- Which criteria are unknown or not satisfied.
- Relevant verification and performance evidence.
- The matching score and its version.

Matching is a recommendation, not a guarantee of suitability.

---

## 8. Quotation and bidding engine

### 8.1 Vendor quotation fields

A quotation shall support:
- Unit price.
- Quantity.
- Subtotal.
- Taxes and tax rate.
- Transportation.
- Installation or service charges.
- Other itemised charges.
- Total price.
- Delivery/completion timeline.
- Warranty.
- Payment terms.
- Quote validity.
- Technical proposal and attachments.
- Exclusions, assumptions and additional conditions.

All monetary calculations must use decimal-safe database types and server-side calculation. The backend must validate totals and tax calculations.

### 8.2 Bidding modes

**Open competitive quotation**
- Vendors may see only the competition information explicitly permitted by the request policy.
- The platform must not reveal confidential vendor documents or protected commercial details.

**Private / sealed quotation**
- Vendors cannot see competitors’ bids or confidential pricing.
- Buyer access is restricted to authorised buyer members and permitted admins.

### 8.3 Quotation lifecycle

Support:
- Initial quotation.
- Buyer clarification request.
- Vendor response.
- Revised quotation.
- Counter-offer.
- Withdrawal before the applicable deadline and only where policy permits.
- Final quotation.
- Acceptance or rejection.

Each version must be immutable once submitted. Revisions create new versions and retain history.

---

## 9. AI negotiation assistant

The AI Negotiation Assistant may help buyers and vendors understand and prepare negotiations.

### Buyer assistance
- Compare competing offers.
- Identify price and specification differences.
- Highlight missing information and hidden or additional charges.
- Summarise commercial terms.
- Suggest evidence-based counter-offers.
- Identify delivery, warranty and payment risks.

### Vendor assistance
- Draft professional quotations and responses.
- Explain buyer requirements.
- Suggest pricing approaches based only on vendor-authorised information and available evidence.
- Identify relevant opportunities and potential margin considerations when the vendor supplies cost information.

### Mandatory controls

- AI may draft and recommend but cannot secretly change a quotation.
- AI cannot send a binding offer, accept a contract, award work or commit funds without explicit authorised user approval.
- Record the user-approved action, actor, timestamp and relevant version.
- Maintain a complete negotiation audit trail.
- Clearly label AI-generated suggestions.

---

## 10. Quotation comparison

Provide a unified comparison view for all eligible quotations.

Display:
- Vendor identity and verification state.
- Unit price and total landed cost.
- Taxes and itemised charges.
- Delivery/completion time.
- Warranty.
- Specification compliance.
- Ratings and reviews, only where genuine.
- Historical performance, only where supported by completed platform records.
- Payment terms.
- Exclusions and assumptions.

Allow sorting by:
- Lowest price.
- Best overall value.
- Fastest delivery.
- Highest reliability.

The platform must not automatically treat the cheapest quotation as the best quotation. Explain the trade-offs and allow the buyer to make the final decision.

---

## 11. Award, purchase order and contract management

After buyer selection:
- Create a purchase order draft.
- Create a contract draft where applicable.
- Record buyer approval and vendor acceptance.
- Track delivery or service milestones.
- Track installation and completion.
- Manage invoices.
- Track payment status if payment integration is enabled.
- Record completion confirmation.
- Support disputes and refund workflows where applicable.

### Controls

- No binding contract is created without required approvals and signatures.
- Store document versions and a tamper-evident event history.
- Make the legal status of drafts and accepted documents clear.
- Do not claim that an electronic document is legally sufficient without the required legal and compliance review.
- Payment status must reflect verified payment-provider or authorised finance records, not an AI inference.

---

## 12. Communication and notifications

Provide:
- Requirement-specific buyer/vendor conversations.
- File attachments.
- AI-assisted message drafting.
- In-app notifications.
- Email integration.
- WhatsApp integration only through authorised, compliant providers and user consent.
- Negotiation history linked to the relevant request and quotation.

Access to conversations and attachments must follow organisation membership, vendor participation and request-level permissions.

---

## 13. AI architecture

### 13.1 Specialised capabilities

Potential agent/service responsibilities:
1. Onboarding Agent.
2. Requirement Intelligence Agent.
3. Vendor Discovery Agent.
4. Matching Agent.
5. Quotation Analysis Agent.
6. Negotiation Assistant Agent.
7. Document Intelligence Agent.
8. Contract Assistant Agent.
9. Procurement Monitoring Agent.
10. Customer Support Agent.

Use separate agents only when they provide measurable value. Prefer deterministic services for calculations, permissions, state transitions and other tasks that do not require an LLM.

### 13.2 Orchestration and model access

Preferred options:
- LangGraph for stateful, multi-step workflows where useful.
- OpenAI, Anthropic, Google or other model APIs selected based on evaluated cost, quality, latency, availability and data handling.
- MCP for controlled tool connectivity where it adds value.
- Structured outputs with schema validation.
- PostgreSQL and pgvector for transactional data and semantic retrieval.
- Redis for caching, rate coordination and suitable background coordination.
- Background workers for long-running document and workflow jobs.

### 13.3 AI safety and reliability

- Treat uploaded documents, vendor descriptions and messages as untrusted input.
- Defend against prompt injection and indirect tool instructions.
- Keep system instructions separate from retrieved content.
- Apply least-privilege tool access.
- Validate all model output before use.
- Never let model output directly bypass backend authorisation or business rules.
- Redact unnecessary personal and sensitive information before model calls.
- Record model/provider, prompt or workflow version, tool calls and outcome where appropriate.
- Provide fallback and retry handling for provider outages and rate limits.
- Make model-dependent features degrade gracefully.

---

## 14. Technology architecture

### 14.1 Preferred stack

**Frontend**
- Next.js.
- TypeScript.
- Tailwind CSS.
- Accessible, reusable component system.

**Backend**
- Python.
- FastAPI.
- REST APIs.
- WebSocket or managed realtime service for messaging where justified.

**Data**
- PostgreSQL.
- pgvector where semantic retrieval is needed.
- Redis where caching or coordination is justified.
- Private object storage for documents.

**AI**
- Model-provider abstraction.
- LangGraph for suitable stateful workflows.
- MCP for controlled integrations.
- Document parsing and extraction pipeline.

**Infrastructure**
- Docker.
- Cloud deployment.
- CI/CD.
- Centralised logs, metrics and traces.
- Secrets management.
- Automated backups and recovery testing.

### 14.2 Architecture principles

- Start with a modular monolith unless measured scale or team boundaries justify service separation.
- Keep domain logic independent of the UI and model provider.
- Use asynchronous jobs for long-running tasks.
- Make APIs versioned and documented.
- Use idempotency keys for retryable actions that create business records.
- Keep transactional state in PostgreSQL.
- Do not use Redis as the source of truth for procurement records.
- Select infrastructure providers after comparing cost, region, security and operational requirements.

---

## 15. Data model requirements

Design a normalised relational schema with appropriate foreign keys, constraints and indexes.

Initial entities:
- `users`
- `organisations`
- `organisation_members`
- `vendors`
- `vendor_verifications`
- `vendor_categories`
- `products`
- `services`
- `procurement_requests`
- `request_specifications`
- `request_attachments`
- `vendor_matches`
- `quotations`
- `quotation_items`
- `counter_offers`
- `negotiations`
- `purchase_orders`
- `contracts`
- `deliveries`
- `invoices`
- `payments`
- `reviews`
- `disputes`
- `notifications`
- `audit_logs`
- `ai_agent_sessions`

### Data requirements

- Use UUID primary keys unless a documented reason requires otherwise.
- Define foreign keys and deletion behaviour explicitly.
- Add indexes for common lookup, filtering, sorting and join paths.
- Add unique constraints for business identifiers where applicable.
- Store monetary amounts as fixed-precision decimal values with currency codes.
- Store timestamps in UTC and render them in the user's local timezone.
- Use explicit status enums or constrained values with documented transitions.
- Add `created_at` and `updated_at` where appropriate.
- Preserve immutable history for quotation versions, approvals and audit events.
- Define tenant ownership on every tenant-scoped record.
- Prevent cross-organisation and cross-vendor data leakage.
- Apply PostgreSQL row-level security where appropriate, in addition to backend authorisation.
- Never rely on client-supplied organisation IDs as proof of access.

### Important modelling note

The entity list is a starting point, not a final schema. The implementation design must also evaluate tables for memberships, invitations, request visibility, quotation versions, approvals, message threads, message attachments, category taxonomies, service locations, payment-provider events and idempotency records.

---

## 16. India-first requirements and international readiness

Initial market requirements:
- INR support.
- Indian phone number validation.
- Indian address structure, including state, district/city, PIN code and country.
- GSTIN collection and validation appropriate to the selected verification method.
- GST-aware quotation and invoice fields.
- PAN-related business verification only where required.
- Indian business verification workflows.
- Configurable regional date, number and currency formatting.

International readiness:
- Currency code on all monetary records.
- Country-aware address and tax models.
- Configurable tax rules rather than hard-coded GST logic.
- Localised phone, date and number handling.
- Region-aware document and compliance workflows.
- Data residency configuration where required.

---

## 17. UI/UX requirements

### 17.1 Brand direction

Brand: **ONVORA**

Visual direction:
- Deep navy or near-black foundation.
- Premium white typography.
- Electric blue and restrained cyan accents.
- Clean cards and clear information hierarchy.
- Subtle gradients only where useful.
- Restrained, purposeful motion.
- Responsive layouts.

Avoid:
- Generic chatbot-first layouts.
- Excessive glassmorphism.
- Decorative animation that slows workflows.
- Cluttered navigation.
- Fake metrics, testimonials or verification claims.

### 17.2 Buyer dashboard

Include:
- Procurement overview.
- Active requirements.
- Received quotations.
- Saved vendors.
- Negotiations.
- Orders and contracts.
- Spend analytics when sufficient real data exists.

### 17.3 Vendor dashboard

Include:
- Opportunity marketplace.
- Incoming invitations.
- Submitted quotations.
- Active negotiations.
- Won contracts.
- Fulfilment status.
- Business analytics when sufficient real data exists.

### 17.4 Admin dashboard

Include:
- User and organisation management.
- Vendor verification queue.
- Marketplace monitoring.
- Disputes.
- Finance and operations views with role restrictions.
- Audit logs.

### 17.5 UX quality requirements

Every primary workflow must include:
- Loading state.
- Empty state.
- Validation feedback.
- Error and retry state.
- Success confirmation.
- Keyboard accessibility.
- Responsive mobile layout.
- Clear labels for AI-generated content and unverified information.

---

## 18. Security, privacy and trust

Implement:
- Secure authentication and session management.
- Role-based access control.
- Tenant isolation.
- Encryption in transit and at rest.
- Secure private document storage.
- Rate limiting and abuse protection.
- Server-side input validation.
- Audit logging for sensitive actions.
- Prompt-injection and unsafe-tool-call protections.
- Explicit approval for financial and contractual actions.
- Fraud and anomaly signals.
- Secure secrets management.
- Backup, recovery and incident response procedures.

Additional requirements:
- Apply least privilege to users, admins, services and AI tools.
- Avoid logging passwords, tokens, full identity documents or unnecessary sensitive data.
- Define retention and deletion policies.
- Provide consent and notice for third-party integrations.
- Conduct security review and penetration testing before production launch.
- Review applicable Indian privacy, technology, tax and electronic-signature obligations with qualified professionals before enabling regulated workflows.

---

## 19. Business model requirements

Potential revenue streams:
- Vendor subscriptions.
- Premium organisation subscriptions.
- Clearly labelled featured vendor placements.
- Qualified lead fees.
- Transaction commissions.
- Enterprise procurement plans.
- Premium AI procurement assistance.

Rules:
- Explain fees before a user commits.
- Label paid placement clearly.
- Do not promise guaranteed contract wins.
- Do not allow monetisation to silently distort matching scores.
- Disclose any sponsored ranking or recommendation.
- Keep pricing, refunds and dispute policies transparent.

---

## 20. MVP scope and delivery phases

### Phase 1 — Marketplace foundation

Must deliver:
- Authentication.
- Buyer onboarding.
- Vendor onboarding.
- Organisation and vendor profiles.
- Requirement creation and publication.
- Vendor opportunity discovery and invitations.
- Quotation submission.
- Quotation comparison.
- Buyer vendor selection.
- Basic notifications.
- Core authorisation and audit events.

### Phase 2 — AI-assisted procurement

Deliver:
- AI requirement understanding.
- AI-assisted specification clarification.
- AI vendor matching and explanations.
- AI quotation comparison.
- Counter-offers and negotiation assistance.
- Document intelligence.
- Improved notifications.

### Phase 3 — Post-award workflows

Deliver:
- Purchase orders.
- Contract drafts and approvals.
- Delivery and installation tracking.
- Invoice management.
- Payment integration, if approved and supported.
- Reviews.
- Dispute management.

### Phase 4 — Scale and enterprise

Deliver:
- Advanced procurement analytics.
- Enterprise integrations.
- Advanced AI workflows.
- Predictive procurement insights.
- Multi-region marketplace support.

### MVP boundary

The first production MVP should prioritise the complete buyer-to-vendor quotation and award workflow. Payment processing, complex contract automation, advanced multi-agent orchestration and predictive analytics should not delay validation of the core marketplace.

---

## 21. API and workflow requirements

Before implementation, define versioned API contracts for:
- Authentication and sessions.
- Organisation creation and membership.
- Vendor registration and profile management.
- Verification submission and review.
- Procurement request CRUD and publication.
- Vendor opportunity discovery and invitation.
- Matching results.
- Quotation creation, revision and withdrawal.
- Clarifications and counter-offers.
- Negotiation messages.
- Award and purchase order creation.
- Notifications.
- Attachments and secure downloads.
- Admin operations and audit history.

For each endpoint specify:
- HTTP method and path.
- Authentication requirement.
- Permission requirement.
- Request and response schema.
- Validation rules.
- Error codes.
- Idempotency behaviour.
- Audit requirements.

### Critical workflow: buyer to award

1. Buyer creates an organisation account.
2. Buyer completes the required organisation profile.
3. Buyer creates and publishes a procurement request.
4. Eligible vendors discover the request or receive invitations.
5. Vendor opens the request and submits a quotation.
6. Buyer reviews actual quotations.
7. Buyer requests clarification or negotiates.
8. Vendor submits a final quotation.
9. Authorised buyer selects a vendor.
10. Platform records the award and updates both dashboards.
11. A purchase order or contract draft is created where enabled.

Every transition must be persisted and permission-checked by the backend.

---

## 22. Testing and quality assurance

### Required test layers

- Unit tests for domain logic and calculations.
- API integration tests.
- Database constraint and tenant-isolation tests.
- Role and permission tests.
- File upload and access-control tests.
- AI schema-validation and adversarial-input tests.
- End-to-end buyer and vendor workflow tests.
- Regression tests for existing repository functionality.
- Performance tests for critical marketplace queries.

### High-priority security tests

- Buyer A cannot access Buyer B's private requests, documents or conversations.
- Vendor A cannot access Vendor B's confidential quotations.
- A vendor cannot submit or revise a quotation after applicable deadlines unless policy explicitly allows it.
- Unauthorised users cannot award a request.
- Admin permissions are limited to the admin's assigned scope.
- AI tool calls cannot bypass user permissions.
- Expired or revoked file links cannot access private documents.

---

## 23. Acceptance criteria

The MVP is not complete until all of the following are demonstrated in a deployed or production-like environment:

1. An organisation can register and sign in.
2. A vendor can register and sign in.
3. An organisation can create and publish a real procurement request.
4. Relevant vendors can discover or receive the request.
5. Vendors can submit real persisted quotations.
6. The organisation can compare actual quotations.
7. Both parties can communicate and negotiate.
8. An authorised buyer can select a vendor.
9. The selection is recorded securely with an audit event.
10. Buyer and vendor dashboards reflect the correct transaction state.
11. Access controls prevent unauthorised cross-tenant data access.
12. The complete buyer-to-vendor workflow passes automated end-to-end tests.

No acceptance criterion may be satisfied with fabricated production data, simulated successful transactions or unearned verification labels.

---

## 24. Repository-first engineering execution

Before coding:

1. Inspect the existing repository and its current branch/state.
2. Identify the existing frontend, backend, database and deployment stack.
3. Read project instructions and environment configuration without exposing secrets.
4. Identify existing working functionality and preserve it.
5. Document architecture and major trade-offs.
6. Design the database schema and migration strategy.
7. Define API contracts and permission rules.
8. Create a prioritised implementation plan with dependencies.
9. Identify risks, unknowns and decisions requiring founder approval.

During development:

- Build production-quality, typed and maintainable code.
- Use reusable components and clear domain boundaries.
- Implement real authentication and database persistence.
- Validate all APIs server-side.
- Handle loading, empty, error and success states.
- Write automated tests as features are built.
- Test complete buyer and vendor workflows.
- Implement and test tenant isolation.
- Avoid mock functionality in production paths.
- Clearly label demo data and development-only integrations.
- Never fabricate successful transactions, reviews or vendor verification.
- Document setup, migrations, environment variables and deployment.
- Do not overwrite or remove existing functionality without understanding its purpose.

### Required initial engineering deliverables

Before substantial implementation:
- `requirements.md` — this document.
- `ARCHITECTURE.md` — system context, components, trust boundaries and deployment.
- `DATABASE.md` or migration files — schema and data ownership.
- `API.md` or OpenAPI specification — endpoint contracts.
- `SECURITY.md` — threat model and access-control design.
- `IMPLEMENTATION_PLAN.md` — milestones, dependencies and test strategy.

---

## 25. Product success metrics

Do not pre-populate dashboards with invented metrics. Instrument events and report only measured values.

Suggested metrics:
- Time from requirement publication to first qualified quotation.
- Percentage of requests receiving at least one quotation.
- Number of qualified quotations per request.
- Buyer-to-award conversion rate.
- Vendor opportunity-to-quotation conversion rate.
- Time from publication to award.
- Buyer and vendor repeat usage.
- Dispute rate and resolution time.
- Vendor response time.
- Successful fulfilment rate, once completion data is reliable.

Define metric formulas and eligible populations before reporting them.

---

## 26. Open decisions before production

The following require explicit product, legal or operational decisions:
- Initial launch categories and geographic coverage.
- Minimum vendor eligibility rules.
- Whether public requests expose budget ranges.
- Open bidding visibility rules.
- Quotation withdrawal and deadline policy.
- Verification providers and exact verification claims.
- Platform fee model and refund policy.
- Whether payments are held, facilitated or merely tracked.
- Contract templates, signature provider and legal review.
- Data retention and deletion periods.
- Dispute process and service-level targets.
- WhatsApp/email providers and consent requirements.
- AI provider selection and sensitive-data processing policy.

Until decided, implement safe defaults and avoid implying unsupported capabilities.

---

## 27. Final product principle

Build ONVORA as a trustworthy procurement marketplace, not as a collection of AI demos.

- Think like a systems engineer.
- Build like a principal architect.
- Validate like a security engineer.
- Execute like a founder.

The platform succeeds when organisations can source and compare suitable vendors with less friction, and vendors can discover genuine opportunities without relying entirely on personal networks.

**Correctness, trust, security and completed workflows take priority over feature count and visual polish.**
