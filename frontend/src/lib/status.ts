export type Tone = "brand" | "aqua" | "green" | "amber" | "rose" | "slate" | "violet";

export const TONE_CLASSES: Record<Tone, string> = {
  brand: "bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25",
  aqua: "bg-aqua-400/12 text-aqua-300 ring-1 ring-inset ring-aqua-400/25",
  green: "bg-emerald-400/12 text-emerald-300 ring-1 ring-inset ring-emerald-400/25",
  amber: "bg-amber-400/12 text-amber-300 ring-1 ring-inset ring-amber-400/25",
  rose: "bg-rose-400/12 text-rose-300 ring-1 ring-inset ring-rose-400/25",
  slate: "bg-white/[0.07] text-mist-300 ring-1 ring-inset ring-white/10",
  violet: "bg-violet-400/12 text-violet-300 ring-1 ring-inset ring-violet-400/25",
};

const STATUS_META: Record<string, { label: string; tone: Tone }> = {
  // Generic
  open: { label: "Open", tone: "aqua" },
  draft: { label: "Draft", tone: "slate" },
  published: { label: "Published", tone: "brand" },
  under_review: { label: "Under Review", tone: "amber" },
  awarded: { label: "Awarded", tone: "green" },
  cancelled: { label: "Cancelled", tone: "rose" },
  expired: { label: "Expired", tone: "slate" },
  // Quotations
  submitted: { label: "Submitted", tone: "brand" },
  clarification_requested: { label: "Clarification Requested", tone: "amber" },
  revised: { label: "Revised", tone: "aqua" },
  withdrawn: { label: "Withdrawn", tone: "slate" },
  accepted: { label: "Accepted", tone: "green" },
  not_selected: { label: "Not Selected", tone: "rose" },
  // Orders / contracts
  issued: { label: "Issued", tone: "brand" },
  acknowledged: { label: "Acknowledged", tone: "aqua" },
  completed: { label: "Completed", tone: "green" },
  pending_signature: { label: "Pending Signature", tone: "amber" },
  signed_buyer: { label: "Signed by Buyer", tone: "aqua" },
  active: { label: "Active", tone: "green" },
  terminated: { label: "Terminated", tone: "rose" },
  // Milestones
  pending: { label: "Pending", tone: "amber" },
  in_progress: { label: "In Progress", tone: "brand" },
  // Invoices & payments
  partially_paid: { label: "Partially Paid", tone: "amber" },
  paid: { label: "Paid", tone: "green" },
  recorded: { label: "Recorded", tone: "amber" },
  confirmed: { label: "Confirmed", tone: "green" },
  failed: { label: "Failed", tone: "rose" },
  refunded: { label: "Refunded", tone: "slate" },
  // Disputes
  resolved: { label: "Resolved", tone: "green" },
  rejected: { label: "Rejected", tone: "rose" },
  // Verification
  verified: { label: "Verified", tone: "green" },
  not_submitted: { label: "Not Submitted", tone: "slate" },
  // Invitations / counter-offers
  invited: { label: "Invited", tone: "brand" },
  viewed: { label: "Viewed", tone: "aqua" },
  declined: { label: "Declined", tone: "rose" },
  // User / membership
  org_admin: { label: "Org Admin", tone: "brand" },
  org_member: { label: "Member", tone: "slate" },
  buyer: { label: "Buyer", tone: "aqua" },
  vendor: { label: "Vendor", tone: "brand" },
  admin: { label: "Admin", tone: "violet" },
};

export function statusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return STATUS_META[status]?.label ?? status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function statusTone(status: string | null | undefined): Tone {
  if (!status) return "slate";
  return STATUS_META[status]?.tone ?? "slate";
}

export const REQUEST_STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "open", label: "Open" },
  { value: "under_review", label: "Under Review" },
  { value: "awarded", label: "Awarded" },
  { value: "expired", label: "Expired" },
  { value: "cancelled", label: "Cancelled" },
];

export const ORDER_STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "issued", label: "Issued" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export const DISPUTE_CATEGORIES = [
  { value: "delivery_delay", label: "Delivery delay" },
  { value: "quality", label: "Quality issue" },
  { value: "payment", label: "Payment issue" },
  { value: "scope", label: "Scope disagreement" },
  { value: "other", label: "Other" },
];

export const BUSINESS_TYPES = [
  { value: "manufacturer", label: "Manufacturer" },
  { value: "wholesaler", label: "Wholesaler" },
  { value: "distributor", label: "Distributor" },
  { value: "dealer", label: "Dealer" },
  { value: "contractor", label: "Contractor" },
  { value: "service_provider", label: "Service Provider" },
  { value: "consultant", label: "Consultant" },
  { value: "other", label: "Other" },
];

export const ORG_TYPES = [
  { value: "private_limited", label: "Private Limited" },
  { value: "llp", label: "LLP" },
  { value: "partnership", label: "Partnership" },
  { value: "proprietorship", label: "Proprietorship" },
  { value: "institution", label: "Institution" },
  { value: "government", label: "Government" },
  { value: "other", label: "Other" },
];

export const BUSINESS_SIZES = [
  { value: "micro", label: "Micro (1–10)" },
  { value: "small", label: "Small (11–50)" },
  { value: "medium", label: "Medium (51–200)" },
  { value: "large", label: "Large (201–1000)" },
  { value: "enterprise", label: "Enterprise (1000+)" },
];

export const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Bank Transfer (NEFT/RTGS)" },
  { value: "upi", label: "UPI" },
  { value: "cheque", label: "Cheque" },
  { value: "cash", label: "Cash" },
  { value: "other", label: "Other" },
];
