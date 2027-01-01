export type AccountType = "buyer" | "vendor" | "admin";

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  account_type: AccountType;
  admin_scope: string | null;
  is_active: boolean;
  email_verified: boolean;
  phone_verified: boolean;
  last_login_at: string | null;
  created_at: string;
  permissions?: string[];
}

export interface SessionPayload {
  user: User;
  organisation: {
    id: string;
    name: string;
    city: string | null;
    state: string | null;
    role: string;
    onboarding_completed: boolean;
  } | null;
  vendor: {
    id: string;
    display_name: string;
    city: string | null;
    state: string | null;
    verification_status: string;
    role: string;
    onboarding_completed: boolean;
  } | null;
  onboarding: { required: boolean; path: string | null };
  accepted_member_id?: string;
}

export interface CategorySpecField {
  key: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
  importance: string;
  hint: string | null;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  default_unit: string | null;
  procurement_kind: "product" | "service";
  spec_template: CategorySpecField[];
}

export interface StateOption {
  name: string;
  code: string;
}

export interface StatesResponse {
  items: StateOption[];
  gst_state_codes: Record<string, string>;
}

export interface PublicConfig {
  max_upload_bytes: number;
  allowed_extensions: string[];
  content_types: Record<string, string[]>;
  file_url_ttl_seconds: number;
  frontend_url: string;
  demo_mode: boolean;
  google_enabled: boolean;
  google_client_id: string | null;
  otp_enabled: boolean;
  otp_demo_mode: boolean;
}

export interface OtpRequestResponse {
  sent: boolean;
  channel: "email";
  delivery: "email" | "demo" | "console";
  expires_in: number;
  resend_in: number;
  demo_code?: string;
}

export interface LandingStats {
  stats: {
    verified_vendors: number;
    total_vendors: number;
    open_requirements: number;
    awarded_requirements: number;
    categories: number;
    buyer_organisations: number;
    states_with_vendor_presence: number;
  };
  vendor_locations: Array<{ city?: string | null; state?: string | null; state_code?: string | null; vendors?: number }>;
  note: string;
}

export interface AIStatus {
  mode: "llm" | "rules";
  provider: string;
  model: string;
  llm_enabled: boolean;
  notice: string;
}

// ------------------------------------------------------------------ vendors
export interface VendorRating {
  average: number | null;
  count: number;
}

export interface VendorPublic {
  id: string;
  display_name: string;
  legal_name: string | null;
  business_type: string | null;
  description: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  years_experience: number | null;
  website: string | null;
  verification_status: string;
  verified: boolean;
  verification_expires_at: string | null;
  categories: Array<{ id: string; name: string; slug: string; is_primary: boolean }>;
  locations: Array<{ id: string; city: string | null; state: string | null; state_code: string | null; country: string }>;
  rating: VendorRating | null;
  completed_orders: number;
  delivery_capabilities: string | null;
  installation_capabilities: string | null;
  warranty_support: string | null;
  pricing_note: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  created_at: string;
  contact_visible?: boolean;
  is_saved?: boolean;
  saved_at?: string;
  catalogue?: CatalogueItem[];
}

export interface CatalogueItem {
  id: string;
  kind: "product" | "service";
  category_id: string;
  category_name?: string | null;
  name: string;
  description: string | null;
  unit: string | null;
  indicative_price: number | null;
  currency: string;
  specifications: Record<string, string>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VerificationRecord {
  id: string;
  vendor_id: string;
  document_type: string;
  document_number_masked: string | null;
  notes: string | null;
  document_id: string;
  status: string;
  reviewer_id: string | null;
  reviewed_at: string | null;
  outcome_reason: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface VendorMe extends VendorPublic {
  catalogue: CatalogueItem[];
  verifications: VerificationRecord[];
  onboarding_completed: boolean;
  owner_user_id: string;
  my_role?: string;
}

export interface VendorListResponse {
  items: VendorPublic[];
  total: number;
  page: number;
  page_size: number;
}

export interface VendorReview {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  reviewer_organisation: string | null;
  order_reference: string | null;
  verified_purchase: boolean;
  created_at: string;
}

export interface VendorReviewsResponse {
  average: number | null;
  count: number;
  items: VendorReview[];
  total: number;
  page: number;
  page_size: number;
  note: string;
}

// ------------------------------------------------------------------ requests
export interface RequestSpec {
  id?: string;
  name: string;
  value: string | null;
  unit?: string | null;
  is_required?: boolean;
  source?: string;
  display_order?: number;
}

export interface RequestSummary {
  id: string;
  reference_code: string;
  title: string;
  request_type: "rfq" | "rfp";
  procurement_kind: "product" | "service";
  category: { id: string; name: string; slug: string } | null;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  status: string;
  visibility: string;
  bidding_mode: string;
  urgency: string;
  recurring: boolean;
  delivery_location_city: string | null;
  delivery_location_state: string | null;
  delivery_location_state_code: string | null;
  required_by_date: string | null;
  delivery_days: number | null;
  quotation_deadline: string | null;
  published_at: string | null;
  closed_at: string | null;
  awarded_at: string | null;
  created_at: string;
  updated_at: string;
  quote_count?: number | null;
  organisation?: { id: string; name: string; city?: string | null; state?: string | null } | null;
  budget?: { visibility: string; min: number | null; max: number | null; currency?: string };
  link?: string;
}

export interface Attachment {
  id: string;
  filename: string;
  content_type: string;
  extension: string;
  size_bytes: number;
  kind: string;
  created_at: string;
  download_url: string;
}

export interface MatchCriterion {
  key: string;
  label: string;
  score: number | null;
  weight: number;
  weighted_points?: number;
  status?: string;
  reason: string;
}

export interface MatchResult {
  vendor?: VendorPublic;
  score: number;
  score_version: string;
  data_completeness: number;
  breakdown: MatchCriterion[];
  matched_criteria: MatchCriterion[];
  partial_criteria?: MatchCriterion[];
  unknown_criteria: MatchCriterion[];
  unsatisfied_criteria: MatchCriterion[];
  completeness_note: string | null;
  computed_at?: string;
  disclaimer: string;
}

export interface Invitation {
  id: string;
  request_id?: string;
  vendor_id?: string;
  vendor_name?: string | null;
  vendor_verified?: boolean;
  status: string;
  message: string | null;
  created_at: string;
  responded_at?: string | null;
}

export interface QuoteBrief {
  id: string;
  vendor_id: string;
  vendor_name: string | null;
  status: string;
  version_number: number;
  currency: string;
  total_amount: number;
  delivery_days: number;
  submitted_at: string | null;
  revised_at: string | null;
}

export interface RequestDetail extends RequestSummary {
  specs: RequestSpec[];
  quality_standards: string | null;
  currency: string;
  budget_visibility: string;
  delivery_location_pincode: string | null;
  installation_required: boolean;
  installation_notes: string | null;
  warranty_required: string | null;
  payment_terms: string | null;
  recurrence_rule: string | null;
  original_brief: string | null;
  ai_assisted: boolean;
  ai_interpretation: Record<string, unknown> | null;
  ai_session_id: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  awarded_quotation_id: string | null;
  attachments: Attachment[];
  invitations: Invitation[];
  matches: MatchResult[];
  quotes: QuoteBrief[];
  purchase_order: { id: string; po_number: string; status: string; total_amount: number; contract_id: string | null; contract_status: string | null } | null;
}

export interface RequestListResponse {
  items: RequestSummary[];
  total: number;
  page: number;
  page_size: number;
  counts: Record<string, number>;
}

export interface ExtractionResult {
  session_id: string;
  schema_version: string;
  extraction_method: string;
  model: string;
  ai_provider: string;
  ai_model: string;
  ai_status: string;
  fallback: boolean;
  fallback_notice?: string;
  original_text: string;
  title: string;
  request_type: "rfq" | "rfp";
  procurement_kind: "product" | "service";
  category_id: string | null;
  category_slug: string | null;
  category_name: string | null;
  category_alternatives: Array<{ slug: string; name: string; confidence?: number }>;
  quantity: number | null;
  unit: string | null;
  delivery_location: { city: string | null; state: string | null; state_code: string | null };
  delivery_days: number | null;
  required_by_date: string | null;
  budget_min: number | null;
  budget_max: number | null;
  budget_currency: string;
  budget_visibility: string;
  specifications: Array<{ key?: string | null; name: string; value: string; source?: string; suggested?: boolean }>;
  suggested_specifications: Array<{
    key: string;
    name: string;
    type: string;
    options: string[];
    importance: string;
    required: boolean;
    hint: string | null;
    suggested: boolean;
  }>;
  missing_details: Array<{ field: string; label: string; question: string; importance: string }>;
  clarifying_questions: string[];
  flags: Array<{ type: string; severity?: string; message: string }>;
  assumptions: string[];
  urgency: string;
  recurring: boolean;
  confidence: number;
  confidence_label: string;
  budget_estimate: null;
  budget_estimate_note: string;
  disclaimer: string;
}

export interface NegotiationDraft {
  draft: string;
  disclaimer: string;
  provider: string;
  model: string;
  status: string;
  fallback?: boolean;
  fallback_reason?: string;
  session_id: string;
  quotation_id: string;
}

// ------------------------------------------------------------------ quotations
export interface QuotationItem {
  id?: string;
  description: string;
  unit: string;
  quantity: number;
  unit_price: number;
  amount?: number;
  display_order?: number;
}

export interface ComplianceEntry {
  specification: string;
  status: "complies" | "partial" | "does_not_comply" | "not_applicable";
  note?: string | null;
}

export interface Quotation {
  id: string;
  request_id: string;
  vendor_id: string;
  status: string;
  version_number: number;
  currency: string;
  items_subtotal: number;
  negotiated_adjustment: number;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  transport_amount: number;
  installation_amount: number;
  other_charges_amount: number;
  other_charges_description: string | null;
  total_amount: number;
  delivery_days: number;
  warranty_months: number | null;
  warranty_terms: string | null;
  payment_terms: string | null;
  validity_until: string | null;
  technical_proposal: string | null;
  exclusions: string | null;
  assumptions: string | null;
  additional_conditions: string | null;
  spec_compliance: ComplianceEntry[];
  submitted_at: string | null;
  revised_at: string | null;
  withdrawal_reason: string | null;
  created_at: string;
  updated_at: string;
  items: QuotationItem[];
  vendor?: { id: string; display_name: string; city: string | null; state: string | null; verification_status: string; years_experience: number | null };
  has_negotiation?: boolean;
}

export interface QuotationDetail extends Quotation {
  attachments: Attachment[];
  my_party: "buyer" | "vendor";
  request: { id: string; reference_code: string; title: string; status: string; quotation_deadline: string | null; bidding_mode: string } | null;
  negotiation: NegotiationThread;
  can_revise: boolean;
}

export interface QuotationListItem {
  id: string;
  request_id: string;
  request_title: string | null;
  request_reference: string | null;
  request_deadline?: string | null;
  request_status?: string;
  buyer_organisation?: string | null;
  vendor_id?: string;
  vendor_name?: string;
  vendor_verified?: boolean;
  status: string;
  version_number: number;
  currency: string;
  total_amount: number;
  delivery_days: number;
  validity_until?: string | null;
  submitted_at: string | null;
  revised_at: string | null;
}

export interface QuotationVersion {
  version_number: number;
  total_amount: number;
  change_summary: string | null;
  snapshot: Record<string, unknown>;
  created_at: string;
}

export interface NegotiationMessage {
  id: string;
  sender_party: string;
  sender_name: string | null;
  kind: string;
  body: string;
  counter_offer_id: string | null;
  is_ai_drafted: boolean;
  attachment: { id: string; filename: string; content_type: string; size_bytes: number } | null;
  created_at: string;
}

export interface CounterOffer {
  id: string;
  quotation_id: string;
  proposed_by_party: string;
  proposed_subtotal: number;
  proposed_total_amount: number;
  delivery_days: number;
  warranty_months: number | null;
  payment_terms: string | null;
  message: string | null;
  status: string;
  created_at: string;
  responded_at?: string | null;
}

export interface NegotiationThread {
  quotation_id: string;
  negotiation_id: string | null;
  status: string;
  messages: NegotiationMessage[];
  counter_offers: CounterOffer[];
  pending_counter_offer: CounterOffer | null;
  latest_offer_id?: string | null;
}

export interface ComparisonEntry {
  quotation_id: string;
  quotation_version: number;
  status: string;
  items: Array<{ description: string; unit: string; quantity: number; unit_price: number; amount: number }>;
  items_subtotal: number;
  negotiated_adjustment: number;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  transport_amount: number;
  installation_amount: number;
  other_charges_amount: number;
  total_amount: number;
  effective_unit_price: number | null;
  delivery_days: number;
  warranty_months: number | null;
  validity_until: string | null;
  spec_compliance: {
    reported: number;
    complies: number;
    partial: number;
    does_not_comply: number;
    not_applicable: number;
    coverage_percent: number | null;
    missing_specs: string[];
  };
  completeness_percent: number;
  completeness_fields: Record<string, boolean>;
  flags: Array<{ type: string; severity: string; message: string }>;
  tags: string[];
}

export interface ComparisonResponse {
  request_id: string;
  summary: {
    quotation_count: number;
    active_count: number;
    lowest_total: number | null;
    highest_total: number | null;
    average_total: number | null;
    spread_amount: number | null;
    lowest_delivery_days: number | null;
    buyer_budget_reference: number | null;
    within_budget_count: number | null;
    above_budget_count: number | null;
  };
  narrative: string;
  quotes: ComparisonEntry[];
  disclaimer: string;
  ai?: { provider: string; model: string; status: string; fallback: boolean };
  session_id?: string;
}

export interface BidInsightSignal {
  code: string;
  severity: "low" | "info" | "medium" | "high" | string;
  title: string;
  message: string;
}

export interface BidInsightsResponse {
  request_id: string;
  currency: string;
  quotation_count: number;
  active_count: number;
  withdrawn_count: number;
  lowest_total: number | null;
  highest_total: number | null;
  average_total: number | null;
  spread_amount: number | null;
  negotiation_room: number | null;
  target_total: number | null;
  target_basis: string | null;
  budget_reference: number | null;
  lowest_within_budget: boolean | null;
  messages_count: number;
  open_counter_offers: number;
  signals: BidInsightSignal[];
  recommended_action: { code: string; label: string; description: string };
  generated_at: string;
  disclaimer: string;
}

// ------------------------------------------------------------------ opportunities
export interface Opportunity extends RequestSummary {
  match: MatchResult | null;
  invitation: { id: string; status: string; message: string | null; created_at: string } | null;
  my_quote: QuoteBrief | null;
  deadline_passed: boolean;
  can_quote: boolean;
}

export interface OpportunityListResponse {
  items: Opportunity[];
  total: number;
  page: number;
  page_size: number;
  counts: { open_total: number; invited_pending: number; high_match: number; quoted: number };
}

export interface OpportunityDetail {
  request: RequestSummary;
  specs: RequestSpec[];
  attachments: Attachment[];
  invitation: { id: string; status: string; message: string | null; created_at: string } | null;
  my_quote: Quotation | null;
  match: MatchResult | null;
  deadline_passed: boolean;
  can_quote: boolean;
  can_revise: boolean;
}

// ------------------------------------------------------------------ orders & fulfilment
export interface PurchaseOrder {
  id: string;
  po_number: string;
  request_id: string;
  quotation_id: string;
  quotation_version: number;
  organisation: { id: string; name: string } | null;
  vendor: { id: string; display_name: string } | null;
  request_title: string | null;
  request_reference: string | null;
  currency: string;
  items_subtotal: number;
  negotiated_adjustment: number;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  transport_amount: number;
  installation_amount: number;
  other_charges_amount: number;
  total_amount: number;
  delivery_days: number;
  warranty_months: number | null;
  warranty_terms: string | null;
  payment_terms: string | null;
  exclusions: string | null;
  assumptions: string | null;
  terms: string | null;
  status: string;
  approved_at: string | null;
  issued_at: string | null;
  acknowledged_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface OrderListItem extends PurchaseOrder {
  milestones_total: number;
  milestones_confirmed: number;
  next_due_date: string | null;
  invoice_count: number;
}

export interface OrderListResponse {
  items: OrderListItem[];
  total: number;
  page: number;
  page_size: number;
  counts: Record<string, number>;
  my_party: "buyer" | "vendor";
}

export interface Contract {
  id: string;
  contract_number: string;
  purchase_order_id: string;
  po_number: string | null;
  request_id: string;
  title: string;
  version: number;
  status: string;
  buyer_signed_at: string | null;
  vendor_signed_at: string | null;
  legal_disclaimer: string;
  created_at: string;
  updated_at: string;
  fully_signed: boolean;
  body?: string;
  purchase_order_status?: string;
}

export interface Milestone {
  id: string;
  purchase_order_id: string;
  title: string;
  description: string | null;
  sequence: number;
  due_date: string | null;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  notes: string | null;
  confirmed_by_buyer_at: string | null;
}

export interface Payment {
  id: string;
  invoice_id: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  reference: string;
  notes: string | null;
  recorded_by: string | null;
  recorded_at: string | null;
  confirmed_at: string | null;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  purchase_order_id: string;
  organisation_id?: string;
  vendor_id?: string;
  currency: string;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  status: string;
  issued_at: string | null;
  due_date: string | null;
  notes: string | null;
  amount_paid: number;
  balance_due: number;
  payments: Payment[];
  po_number?: string | null;
  po_id?: string | null;
  vendor_name?: string | null;
  organisation_name?: string | null;
}

export interface Review {
  id: string;
  purchase_order_id: string;
  request_id: string;
  vendor_id: string;
  rating: number;
  title: string;
  comment: string;
  created_at: string;
}

export interface Dispute {
  id: string;
  reference: string;
  request_id: string;
  purchase_order_id: string | null;
  po_number: string | null;
  organisation_id: string;
  organisation_name: string | null;
  vendor_id: string;
  vendor_name: string | null;
  raised_by_party: string;
  category: string;
  title: string;
  description: string;
  status: string;
  resolution: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  raised_by?: { id: string; full_name: string; email: string } | null;
}

export interface OrderDetail {
  purchase_order: PurchaseOrder;
  items: QuotationItem[];
  contract: Contract | null;
  milestones: Milestone[];
  invoices: Invoice[];
  review: Review | null;
  dispute: Dispute | null;
  my_party: "buyer" | "vendor";
  my_role: string;
  capabilities: {
    can_acknowledge: boolean;
    can_sign_contract: boolean;
    can_add_milestone: boolean;
    can_update_milestone: boolean;
    can_confirm_milestone: boolean;
    can_create_invoice: boolean;
    can_record_payment: boolean;
    can_confirm_payment: boolean;
    can_review: boolean;
    can_dispute: boolean;
    can_withdraw_dispute: boolean;
  };
}

export interface InvoiceListResponse {
  items: Invoice[];
  total: number;
  page: number;
  page_size: number;
  my_party: "buyer" | "vendor";
}

export interface DisputeListResponse {
  items: Dispute[];
  total: number;
  page: number;
  page_size: number;
}

// ------------------------------------------------------------------ notifications & dashboard
export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  total: number;
  unread_count: number;
  page: number;
  page_size: number;
}

export interface OrderCard {
  id: string;
  po_number: string;
  request_id: string;
  request_title: string | null;
  organisation_name: string | null;
  vendor_name: string | null;
  total_amount: number;
  currency: string;
  status: string;
  next_due_date: string | null;
  created_at: string;
  link: string;
}

export interface BuyerDashboard {
  organisation: { id: string; name: string; role: string; onboarding_completed: boolean };
  generated_at: string;
  counts: {
    requests: Record<string, number>;
    requests_total: number;
    active_quotes: number;
    orders: Record<string, number>;
    orders_total: number;
    unread_notifications: number;
  };
  totals: { awarded_value: number; invoiced_value: number; paid_value: number; currency: string };
  action_items: { contracts_to_sign: number; milestones_to_confirm: number; invoices_to_pay: number; open_disputes: number };
  active_requests: Array<RequestSummary & { link: string }>;
  recent_quotes: Array<{
    id: string;
    request_id: string;
    request_title: string;
    request_reference: string;
    vendor_id: string;
    vendor_name: string;
    vendor_verified: boolean;
    status: string;
    version_number: number;
    currency: string;
    total_amount: number;
    delivery_days: number;
    submitted_at: string | null;
    revised_at: string | null;
    link: string;
  }>;
  orders_in_flight: OrderCard[];
}

export interface VendorDashboard {
  vendor: { id: string; display_name: string; city: string | null; state: string | null; verification_status: string; onboarding_completed: boolean; role: string };
  generated_at: string;
  profile_strength: {
    percent: number;
    completed: number;
    total: number;
    items: Array<{ label: string; completed: boolean; link: string }>;
  };
  counts: {
    open_opportunities: number;
    invited_pending: number;
    quotes: Record<string, number>;
    quotes_total: number;
    orders: Record<string, number>;
    orders_total: number;
    unread_notifications: number;
  };
  totals: { awarded_value: number; confirmed_payments: number; pending_payments: number; currency: string };
  action_items: {
    pending_invitations: number;
    orders_to_acknowledge: number;
    contracts_to_sign: number;
    milestones_in_progress: number;
    payments_to_confirm: number;
  };
  invitations: Array<RequestSummary & { match_score: number | null; invitation_status: string | null; link: string }>;
  opportunities: Array<
    RequestSummary & {
      match_score: number | null;
      match_completeness: number | null;
      invited: boolean;
      invitation_status: string | null;
      my_quote: { id: string; status: string; total_amount: number; version_number: number } | null;
      deadline_passed: boolean;
      can_quote: boolean;
      link: string;
    }
  >;
  orders_in_flight: OrderCard[];
}

export interface BuyerAnalytics {
  generated_at: string;
  requests: {
    by_status: Record<string, number>;
    total: number;
    published: number;
    awarded: number;
    award_rate_percent: number | null;
    average_days_to_award: number | null;
  };
  quotations: { total_active: number; requests_with_quotes: number; average_per_quoted_request: number | null; response_rate_percent: number | null };
  spend: {
    awarded_total: number;
    invoiced_total: number;
    paid_total: number;
    currency: string;
    by_category: Array<{ category_id: string; category: string; orders: number; value: number }>;
    by_vendor: Array<{ vendor_id: string; vendor_name: string; orders: number; value: number }>;
    monthly: Array<{ month: string; value: number; count: number }>;
  };
  delivery: { confirmed_milestones: number; on_time_milestones: number; on_time_rate_percent: number | null };
  reviews: { count: number; average_rating: number | null };
  zero_state_note: string;
}

export interface VendorAnalytics {
  generated_at: string;
  vendor: { id: string; display_name: string; verification_status: string };
  quotations: { by_status: Record<string, number>; total: number; awarded: number; not_selected: number; win_rate_percent: number | null; win_rate_note: string };
  orders: { by_status: Record<string, number>; total: number; awarded_value: number; monthly_awarded: Array<{ month: string; value: number; count: number }> };
  revenue: { awarded_value: number; invoiced_value: number; confirmed_payments: number; pending_payment_confirmation: number; currency: string };
  category_performance: Array<{ category_id: string; category: string; quotes_submitted: number; orders_awarded: number; awarded_value: number }>;
  top_buyers: Array<{ organisation_id: string; organisation_name: string; orders: number; value: number }>;
  delivery: { confirmed_milestones: number; on_time_milestones: number; on_time_rate_percent: number | null };
  reviews: { count: number; average_rating: number | null; recent: Array<{ id: string; rating: number; title: string; comment: string; created_at: string }> };
  zero_state_note: string;
}

// ------------------------------------------------------------------ organisation & team
export interface Organisation {
  id: string;
  name: string;
  legal_name: string | null;
  org_type: string;
  industry: string;
  business_size: string;
  gstin: string | null;
  description: string | null;
  address_line1: string;
  address_line2: string | null;
  city: string;
  district: string | null;
  state: string;
  state_code: string | null;
  pincode: string;
  country: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  website: string | null;
  onboarding_completed: boolean;
  category_ids: string[];
  created_at: string;
  my_role?: string;
  my_permissions?: string[];
}

export interface OrgMember {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: string;
  status: string;
  joined_at: string;
  last_login_at: string | null;
  is_self?: boolean;
}

export interface OrgInvitation {
  id: string;
  email: string;
  role: string;
  status: string;
  invited_by_name: string | null;
  expires_at: string | null;
  accepted_at: string | null;
  created_at: string;
}

export interface MembersResponse {
  items: OrgMember[];
  invitations: OrgInvitation[];
  my_role: string;
}

// ------------------------------------------------------------------ admin
export interface AdminOverview {
  generated_at: string;
  users: { total: number; buyers: number; vendors: number; admins: number; active: number; new_last_7_days: number };
  organisations: { total: number };
  vendors: { total: number; verified: number; pending_verification: number };
  requests: { total: number; draft: number; open: number; under_review: number; awarded: number; cancelled: number; expired: number };
  quotations: { total: number; active: number; accepted: number };
  orders: { total: number; issued: number; acknowledged: number; completed: number; gross_value_awarded: number };
  invoices: { total: number; invoiced_value: number; payments_confirmed: number; payments_recorded_pending: number };
  disputes: { open: number; under_review: number; resolved: number; rejected: number };
  requests_by_day: Array<{ date: string; requests: number }>;
  recent_audit: Array<{ seq: number; action: string; entity_type: string; entity_id: string | null; actor_role: string | null; occurred_at: string }>;
  recent_disputes: Array<{ id: string; reference: string; title: string; status: string; category: string; created_at: string }>;
  zero_state_note: string;
}

export interface AdminVerification extends VerificationRecord {
  vendor: { id: string; display_name: string; legal_name: string | null; verification_status: string; gstin: string | null };
}

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  account_type: string;
  admin_scope: string | null;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  organisation: { id: string; name: string } | null;
  vendor: { id: string; display_name: string } | null;
}

export interface AuditEvent {
  id: number;
  seq: number;
  occurred_at: string;
  actor_user_id: string | null;
  actor: { email: string; full_name: string } | null;
  actor_role: string | null;
  organisation_id: string | null;
  vendor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  ip_address: string | null;
  metadata: Record<string, unknown>;
  prev_hash: string | null;
  event_hash: string | null;
}

export interface AuditIntegrity {
  valid: boolean;
  checked: number;
  first_invalid_seq: number | null;
  head_hash?: string | null;
  message?: string;
}

export interface FinanceOverview {
  totals: {
    invoiced_value: number;
    confirmed_payments: number;
    pending_payments: number;
    invoices_total: number;
    invoices_paid: number;
    invoices_partially_paid: number;
    invoices_issued: number;
  };
  invoices: Invoice[];
  total: number;
  page: number;
  page_size: number;
  note: string;
}

export interface MatchingWeightsResponse {
  default: { weights: Record<string, number>; version: number; updated_at: string | null; updated_by: string | null };
  category_overrides: Array<{
    category_id: string | null;
    category_name: string | null;
    weights: Record<string, number>;
    version: number;
    updated_at: string | null;
    updated_by: string | null;
  }>;
  factors: Array<{ key: string; label: string; description: string }>;
  score_version: string;
}

// ------------------------------------------------------------------ generic pagination
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
