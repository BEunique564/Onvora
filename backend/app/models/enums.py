"""Enumerations for domain state. Stored as VARCHAR with CHECK constraints so
adding a value is a normal migration rather than an ``ALTER TYPE``."""

from __future__ import annotations

from enum import StrEnum


class AccountType(StrEnum):
    BUYER = "buyer"
    VENDOR = "vendor"
    ADMIN = "admin"


class AdminScope(StrEnum):
    OWNER = "owner"
    VERIFICATION = "verification"
    SUPPORT = "support"
    DISPUTES = "disputes"
    FINANCE = "finance"


class OrgMemberRole(StrEnum):
    ORG_ADMIN = "org_admin"
    ORG_MEMBER = "org_member"


class MemberStatus(StrEnum):
    ACTIVE = "active"
    REMOVED = "removed"


class InvitationStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REVOKED = "revoked"
    EXPIRED = "expired"


class OrgType(StrEnum):
    PRIVATE_LIMITED = "private_limited"
    LLP = "llp"
    PARTNERSHIP = "partnership"
    PROPRIETORSHIP = "proprietorship"
    INSTITUTION = "institution"
    GOVERNMENT = "government"
    OTHER = "other"


class BusinessSize(StrEnum):
    MICRO = "micro"
    SMALL = "small"
    MEDIUM = "medium"
    LARGE = "large"
    ENTERPRISE = "enterprise"


class VendorBusinessType(StrEnum):
    MANUFACTURER = "manufacturer"
    WHOLESALER = "wholesaler"
    DISTRIBUTOR = "distributor"
    DEALER = "dealer"
    CONTRACTOR = "contractor"
    SERVICE_PROVIDER = "service_provider"
    CONSULTANT = "consultant"
    OTHER = "other"


class VerificationStatus(StrEnum):
    NOT_SUBMITTED = "not_submitted"
    PENDING = "pending"
    VERIFIED = "verified"
    REJECTED = "rejected"
    EXPIRED = "expired"


class VerificationDocType(StrEnum):
    GST_CERTIFICATE = "gst_certificate"
    PAN_CARD = "pan_card"
    INCORPORATION_CERTIFICATE = "incorporation_certificate"
    UDYAM_REGISTRATION = "udyam_registration"
    TRADE_LICENSE = "trade_license"
    OTHER = "other"


class CatalogueKind(StrEnum):
    PRODUCT = "product"
    SERVICE = "service"


class RequestType(StrEnum):
    RFQ = "rfq"
    RFP = "rfp"


class ProcurementKind(StrEnum):
    PRODUCT = "product"
    SERVICE = "service"


class BudgetVisibility(StrEnum):
    HIDDEN = "hidden"
    RANGE = "range"
    EXACT = "exact"


class RequestVisibility(StrEnum):
    PUBLIC = "public"
    PRIVATE = "private"
    CATEGORY = "category"


class BiddingMode(StrEnum):
    OPEN = "open"
    SEALED = "sealed"


class Urgency(StrEnum):
    STANDARD = "standard"
    URGENT = "urgent"


class RequestStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"
    OPEN = "open"
    UNDER_REVIEW = "under_review"
    AWARDED = "awarded"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class InvitationStatusForVendor(StrEnum):
    INVITED = "invited"
    VIEWED = "viewed"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    WITHDRAWN = "withdrawn"


class QuotationStatus(StrEnum):
    SUBMITTED = "submitted"
    CLARIFICATION_REQUESTED = "clarification_requested"
    REVISED = "revised"
    WITHDRAWN = "withdrawn"
    ACCEPTED = "accepted"
    NOT_SELECTED = "not_selected"


class ComplianceLevel(StrEnum):
    COMPLIES = "complies"
    PARTIAL = "partial"
    DOES_NOT_COMPLY = "does_not_comply"
    NOT_APPLICABLE = "not_applicable"


class NegotiationMessageKind(StrEnum):
    MESSAGE = "message"
    CLARIFICATION = "clarification"
    RESPONSE = "response"
    COUNTER_OFFER = "counter_offer"
    COUNTER_OFFER_RESPONSE = "counter_offer_response"
    SYSTEM = "system"


class CounterOfferStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    WITHDRAWN = "withdrawn"
    SUPERSEDED = "superseded"


class PurchaseOrderStatus(StrEnum):
    ISSUED = "issued"
    ACKNOWLEDGED = "acknowledged"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class ContractStatus(StrEnum):
    PENDING_SIGNATURE = "pending_signature"
    SIGNED_BUYER = "signed_buyer"
    ACTIVE = "active"
    COMPLETED = "completed"
    TERMINATED = "terminated"


class MilestoneStatus(StrEnum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class InvoiceStatus(StrEnum):
    ISSUED = "issued"
    PARTIALLY_PAID = "partially_paid"
    PAID = "paid"
    CANCELLED = "cancelled"


class PaymentStatus(StrEnum):
    RECORDED = "recorded"
    CONFIRMED = "confirmed"
    FAILED = "failed"
    REFUNDED = "refunded"


class DisputeStatus(StrEnum):
    OPEN = "open"
    UNDER_REVIEW = "under_review"
    RESOLVED = "resolved"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"


class NotificationType(StrEnum):
    INVITATION = "invitation"
    QUOTATION = "quotation"
    QUOTATION_REVISED = "quotation_revised"
    CLARIFICATION = "clarification"
    COUNTER_OFFER = "counter_offer"
    AWARD = "award"
    ORDER = "order"
    VERIFICATION = "verification"
    DISPUTE = "dispute"
    INVOICE = "invoice"
    PAYMENT = "payment"
    MESSAGE = "message"
    SYSTEM = "system"


class DocumentKind(StrEnum):
    VERIFICATION_DOCUMENT = "verification_document"
    REQUEST_ATTACHMENT = "request_attachment"
    QUOTATION_ATTACHMENT = "quotation_attachment"
    MESSAGE_ATTACHMENT = "message_attachment"
    CONTRACT_DOCUMENT = "contract_document"
    INVOICE_DOCUMENT = "invoice_document"


class MalwareScanStatus(StrEnum):
    CLEAN = "clean"
    INFECTED = "infected"


class AIAgent(StrEnum):
    REQUIREMENT_INTELLIGENCE = "requirement_intelligence"
    QUOTATION_ANALYSIS = "quotation_analysis"
    NEGOTIATION_ASSISTANT = "negotiation_assistant"


class AIStatus(StrEnum):
    SUCCESS = "success"
    FALLBACK = "fallback"
    ERROR = "error"
    REJECTED = "rejected"


class ExtractionMethod(StrEnum):
    RULES = "rules"
    LLM = "llm"


class SpecSource(StrEnum):
    BUYER = "buyer"
    AI_EXTRACTED = "ai_extracted"
    AI_SUGGESTED = "ai_suggested"
    TEMPLATE = "template"


class SpecComplianceStatus(StrEnum):
    COMPLIES = "complies"
    PARTIAL = "partial"
    DOES_NOT_COMPLY = "does_not_comply"
    NOT_APPLICABLE = "not_applicable"
