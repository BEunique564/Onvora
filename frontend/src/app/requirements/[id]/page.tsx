"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  Lightbulb,
  MapPin,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  AttachmentRow,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DetailRow,
  EmptyState,
  ErrorState,
  Field,
  FileUpload,
  FilterPills,
  LinkButton,
  LoadingBlock,
  Modal,
  ProgressBar,
  SectionCard,
  StatusBadge,
  Tabs,
  Textarea,
  VerifiedBadge,
} from "@/components/ui";
import { api, ApiError, downloadDocument, errorMessage } from "@/lib/api";
import { cn, deadlineLabel, formatDate, inr, num, timeAgo } from "@/lib/format";
import type {
  BidInsightsResponse,
  ComparisonEntry,
  ComparisonResponse,
  Invitation,
  MatchResult,
  Quotation,
  RequestDetail,
} from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

type QuoteWithNegotiation = Quotation & { has_negotiation?: boolean };

interface QuotesResponse {
  items: QuoteWithNegotiation[];
  total: number;
  awarded_quotation_id: string | null;
  request_status: string;
  can_award: boolean;
}

export default function RequirementDetailPage() {
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <RequirementDetailView />
      </AppShell>
    </RequireAuth>
  );
}

function RequirementDetailView() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { can } = useAuth();

  const [tab, setTab] = useState("overview");
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishConfirmed, setPublishConfirmed] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [inviteTarget, setInviteTarget] = useState<{ id: string; name: string } | null>(null);
  const [inviteMessage, setInviteMessage] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [awardTarget, setAwardTarget] = useState<{ id: string; vendor: string; total: number; title: string } | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [matchFilter, setMatchFilter] = useState("all");
  const [refreshing, setRefreshing] = useState(false);

  const query = useQuery({
    queryKey: ["request", id],
    queryFn: () => api<RequestDetail>(`/requests/${id}`),
    enabled: Boolean(id),
  });
  const detail = query.data;

  const quotesQuery = useQuery({
    queryKey: ["request", id, "quotes"],
    queryFn: () => api<QuotesResponse>(`/requests/${id}/quotes`),
    enabled: Boolean(id) && tab === "quotes" && Boolean(detail),
  });
  const comparisonQuery = useQuery({
    queryKey: ["request", id, "comparison"],
    queryFn: () => api<ComparisonResponse>(`/requests/${id}/comparison`),
    enabled: Boolean(id) && tab === "quotes" && Boolean(detail) && (detail?.quotes.length ?? 0) > 0,
  });
  const insightsQuery = useQuery({
    queryKey: ["request", id, "bid-insights"],
    queryFn: () => api<BidInsightsResponse>(`/requests/${id}/bid-insights`),
    enabled: Boolean(id) && tab === "quotes" && Boolean(detail) && (detail?.quotes.length ?? 0) > 0,
  });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["request", id] });
    queryClient.invalidateQueries({ queryKey: ["request", id, "quotes"] });
    queryClient.invalidateQueries({ queryKey: ["request", id, "comparison"] });
    queryClient.invalidateQueries({ queryKey: ["request", id, "bid-insights"] });
    queryClient.invalidateQueries({ queryKey: ["requests"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard", "buyer"] });
  }

  const publish = useMutation({
    mutationFn: () => api<RequestDetail>(`/requests/${id}/publish`, { method: "POST", body: { confirmed: true } }),
    onSuccess: () => {
      setPublishOpen(false);
      setPublishConfirmed(false);
      toast.success("Requirement published", "Matched vendors can now discover it and submit quotations.");
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: (err) => toast.error("Could not publish", errorMessage(err)),
  });

  const close = useMutation({
    mutationFn: () => api<RequestDetail>(`/requests/${id}/close`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Requirement closed to new quotes", "Existing quotations are now under review.");
      invalidate();
    },
    onError: (err) => toast.error("Could not close requirement", errorMessage(err)),
  });

  const cancel = useMutation({
    mutationFn: (reason: string) => api<RequestDetail>(`/requests/${id}/cancel`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      setCancelOpen(false);
      setCancelReason("");
      setCancelError(null);
      toast.success("Requirement cancelled", "Invited and quoting vendors have been notified.");
      invalidate();
    },
    onError: (err) => setCancelError(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api(`/requests/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Draft deleted");
      queryClient.invalidateQueries({ queryKey: ["requests"] });
      router.push("/requirements");
    },
    onError: (err) => toast.error("Could not delete draft", errorMessage(err)),
  });

  const invite = useMutation({
    mutationFn: ({ vendorId, message }: { vendorId: string; message: string }) =>
      api<{ items: Invitation[]; created: number }>(`/requests/${id}/invitations`, {
        method: "POST",
        body: { vendor_ids: [vendorId], message: message || null },
      }),
    onSuccess: (res) => {
      setInviteTarget(null);
      setInviteMessage("");
      setInviteError(null);
      toast.success(
        res.created > 0 ? "Invitation sent" : "Already invited",
        res.created > 0 ? "The vendor has been notified and can now submit a quotation." : "This vendor already has an invitation for this requirement.",
      );
      invalidate();
    },
    onError: (err) => {
      if (err instanceof ApiError) setInviteError(err.message);
      else setInviteError(errorMessage(err));
    },
  });

  const award = useMutation({
    mutationFn: (quotationId: string) =>
      api<{ purchase_order: { id: string; po_number: string } }>(`/requests/${id}/award`, {
        method: "POST",
        body: { quotation_id: quotationId },
      }),
    onSuccess: (res) => {
      setAwardTarget(null);
      toast.success("Quotation awarded", `Purchase order ${res.purchase_order.po_number} created. Sign the contract to activate it.`);
      invalidate();
      router.push(`/orders/${res.purchase_order.id}`);
    },
    onError: (err) => toast.error("Could not award quotation", errorMessage(err)),
  });

  async function handleDownload(documentId: string) {
    setDownloading(documentId);
    try {
      await downloadDocument(documentId);
    } catch (err) {
      toast.error("Download failed", errorMessage(err));
    } finally {
      setDownloading(null);
    }
  }

  async function handleUpload(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      await api(`/requests/${id}/attachments`, { method: "POST", formData: fd });
      toast.success("Attachment uploaded");
      queryClient.invalidateQueries({ queryKey: ["request", id] });
    } catch (err) {
      toast.error("Upload failed", errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  const removeAttachment = useMutation({
    mutationFn: (documentId: string) => api(`/requests/${id}/attachments/${documentId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Attachment removed");
      queryClient.invalidateQueries({ queryKey: ["request", id] });
    },
    onError: (err) => toast.error("Could not remove attachment", errorMessage(err)),
  });

  async function refreshMatches() {
    setRefreshing(true);
    try {
      const res = await api<{ items: MatchResult[] }>(`/requests/${id}/matches`);
      queryClient.setQueryData<RequestDetail>(["request", id], (old) => (old ? { ...old, matches: res.items.slice(0, 8) } : old));
      toast.success("Matches refreshed", `${res.items.length} vendor${res.items.length === 1 ? "" : "s"} evaluated against this requirement.`);
    } catch (err) {
      toast.error("Could not refresh matches", errorMessage(err));
    } finally {
      setRefreshing(false);
    }
  }

  const comparisonByQuote = useMemo(() => {
    const map = new Map<string, ComparisonEntry>();
    for (const entry of comparisonQuery.data?.quotes ?? []) map.set(entry.quotation_id, entry);
    return map;
  }, [comparisonQuery.data]);

  if (query.isLoading) return <LoadingBlock label="Loading requirement…" />;
  if (query.isError || !detail) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Requirement not found."} onRetry={() => query.refetch()} />;
  }

  const isDraft = detail.status === "draft";
  const isOpen = detail.status === "open";
  const isAwarded = detail.status === "awarded";
  const isCancelled = detail.status === "cancelled";
  const canEdit = isDraft && can("request.edit");
  const canPublish = isDraft && can("request.publish");
  const canClose = isOpen && can("request.close");
  const canCancel = ["draft", "open", "under_review", "expired"].includes(detail.status) && can("request.cancel");
  const canInvite = !isAwarded && !isCancelled && can("request.invite");
  const canAward = can("request.award") && ["open", "under_review", "expired"].includes(detail.status);
  const canUpload = !isAwarded && !isCancelled && can("request.edit");

  const invitedByVendor = new Map(detail.invitations.map((inv) => [inv.vendor_id, inv]));
  const matches = detail.matches.filter((m) => {
    if (matchFilter === "high") return m.score >= 70;
    if (matchFilter === "verified") return Boolean(m.vendor?.verified);
    if (matchFilter === "invited") return Boolean(m.vendor && invitedByVendor.has(m.vendor.id));
    if (matchFilter === "unknown") return m.unknown_criteria.length > 0;
    return true;
  });

  return (
    <div>
      <Link href="/requirements" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-mist-400 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to requirements
      </Link>

      {/* Header */}
      <div className="mb-6 flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
              {detail.reference_code} · {detail.request_type.toUpperCase()} · {detail.procurement_kind} · {detail.category?.name ?? "Uncategorised"}
            </p>
            <StatusBadge status={detail.status} />
            {detail.urgency === "urgent" ? <Badge tone="rose">Urgent</Badge> : null}
            {detail.recurring ? <Badge tone="violet">Recurring</Badge> : null}
            {detail.ai_assisted ? (
              <Badge tone="aqua">
                <Sparkles className="h-3 w-3" /> AI-assisted brief
              </Badge>
            ) : null}
            {detail.visibility !== "public" ? <Badge tone="slate">{detail.visibility === "private" ? "Invite-only" : "Category only"}</Badge> : null}
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">{detail.title}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="h-3.5 w-3.5" />
              {isDraft
                ? `Draft — quote deadline ${formatDate(detail.quotation_deadline, true)}`
                : isOpen
                  ? `Quotes close ${deadlineLabel(detail.quotation_deadline)} (${formatDate(detail.quotation_deadline, true)})`
                  : detail.status === "under_review"
                    ? "Closed to new quotes — under review"
                    : isAwarded
                      ? `Awarded ${formatDate(detail.awarded_at)}`
                      : `Deadline ${formatDate(detail.quotation_deadline, true)}`}
            </span>
            {detail.delivery_location_city ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> {detail.delivery_location_city}
                {detail.delivery_location_state ? `, ${detail.delivery_location_state}` : ""}
              </span>
            ) : null}
            <span>Created {timeAgo(detail.created_at)}</span>
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canEdit ? (
            <LinkButton href={`/requirements/${detail.id}/edit`} variant="secondary">
              <Pencil className="h-4 w-4" /> Edit draft
            </LinkButton>
          ) : null}
          {canPublish ? (
            <Button
              onClick={() => {
                setPublishConfirmed(false);
                setPublishOpen(true);
              }}
            >
              <Send className="h-4 w-4" /> Publish requirement
            </Button>
          ) : null}
          {canClose ? (
            <Button variant="secondary" loading={close.isPending} onClick={() => close.mutate()}>
              <CheckCircle2 className="h-4 w-4" /> Close to new quotes
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              variant="ghost"
              className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
              onClick={() => {
                setCancelReason("");
                setCancelError(null);
                setCancelOpen(true);
              }}
            >
              <XCircle className="h-4 w-4" /> Cancel
            </Button>
          ) : null}
          {isDraft && can("request.edit") ? (
            <Button variant="ghost" className="px-2.5 text-rose-300 hover:bg-rose-500/10" onClick={() => setDeleteOpen(true)} aria-label="Delete draft">
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>

      {/* Status banners */}
      {isDraft ? (
        <Alert tone="info" className="mb-5" title="This requirement is a draft">
          Drafts are only visible to your organisation. Publish it to let matched vendors discover it and receive quotations. You can still edit every detail before publishing.
        </Alert>
      ) : null}
      {isCancelled ? (
        <Alert tone="warning" className="mb-5" title="This requirement was cancelled">
          {detail.cancelled_reason ? `Reason: ${detail.cancelled_reason}` : "No reason was recorded."}
          {detail.cancelled_at ? ` (${formatDate(detail.cancelled_at, true)})` : ""}
        </Alert>
      ) : null}
      {isAwarded && detail.purchase_order ? (
        <Alert
          tone="success"
          className="mb-5"
          title={`Awarded — purchase order ${detail.purchase_order.po_number}`}
          action={
            <LinkButton href={`/orders/${detail.purchase_order.id}`} variant="secondary" size="sm">
              Open order <Award className="h-3.5 w-3.5" />
            </LinkButton>
          }
        >
          Order status: <span className="font-semibold text-white">{detail.purchase_order.status.replace(/_/g, " ")}</span> ·{" "}
          {inr(detail.purchase_order.total_amount)}
          {detail.purchase_order.contract_status ? ` · Contract ${detail.purchase_order.contract_status.replace(/_/g, " ")}` : ""}
        </Alert>
      ) : null}

      {/* Tabs */}
      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "matches", label: "Recommended vendors", count: isDraft ? undefined : detail.matches.length },
          { key: "quotes", label: "Quotes & comparison", count: detail.quotes.length },
          { key: "invitations", label: "Invitations", count: detail.invitations.length },
        ]}
      />

      {/* ------------------------------------------------------------- Overview */}
      {tab === "overview" ? (
        <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
          <div className="space-y-6">
            <SectionCard title="Requirement brief">
              <p className="whitespace-pre-line text-sm leading-relaxed text-mist-200">{detail.description || "No description provided."}</p>
              {detail.original_brief && detail.original_brief.trim() !== (detail.description ?? "").trim() ? (
                <details className="mt-4 rounded-xl border border-line bg-night-900/40 px-4 py-3">
                  <summary className="cursor-pointer text-xs font-semibold text-mist-300">Original brief</summary>
                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-mist-400">{detail.original_brief}</p>
                </details>
              ) : null}
              <div className="mt-5 grid gap-x-8 border-t border-line pt-3 sm:grid-cols-2">
                <div className="divide-y divide-line/60">
                  <DetailRow label="Quantity">
                    {detail.quantity !== null && detail.quantity !== undefined ? `${num(detail.quantity, 3)} ${detail.unit ?? ""}` : "—"}
                  </DetailRow>
                  <DetailRow label="Procurement type">{detail.procurement_kind === "service" ? "Service" : "Product"}</DetailRow>
                  <DetailRow label="Bidding mode">{detail.bidding_mode === "sealed" ? "Sealed bids" : "Open bidding"}</DetailRow>
                  <DetailRow label="Visibility">
                    {detail.visibility === "public" ? "Public" : detail.visibility === "category" ? "Category vendors" : "Invited vendors only"}
                  </DetailRow>
                  <DetailRow label="Budget">
                    {detail.budget && detail.budget.visibility !== "hidden" && (detail.budget.min !== null || detail.budget.max !== null) ? (
                      detail.budget.min !== null && detail.budget.max !== null && detail.budget.min !== detail.budget.max ? (
                        `${inr(detail.budget.min)} – ${inr(detail.budget.max)}`
                      ) : (
                        inr(detail.budget.max ?? detail.budget.min)
                      )
                    ) : detail.budget?.visibility === "hidden" ? (
                      "Hidden from vendors"
                    ) : (
                      "Not specified"
                    )}
                  </DetailRow>
                </div>
                <div className="divide-y divide-line/60">
                  <DetailRow label="Delivery location">
                    {[detail.delivery_location_city, detail.delivery_location_state, detail.delivery_location_pincode].filter(Boolean).join(", ") || "—"}
                  </DetailRow>
                  <DetailRow label="Required by">{detail.required_by_date ? formatDate(detail.required_by_date) : "Not specified"}</DetailRow>
                  <DetailRow label="Delivery window">{detail.delivery_days ? `${detail.delivery_days} days` : "Not specified"}</DetailRow>
                  <DetailRow label="Quotation deadline">{formatDate(detail.quotation_deadline, true)}</DetailRow>
                  <DetailRow label="Currency">{detail.currency}</DetailRow>
                </div>
              </div>
            </SectionCard>

            {detail.specs.length > 0 ? (
              <SectionCard title="Specifications" description={`${detail.specs.length} specification${detail.specs.length === 1 ? "" : "s"} vendors must respond to.`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-[11px] uppercase tracking-wider text-mist-500">
                        <th className="py-2 pr-3 font-semibold">Specification</th>
                        <th className="py-2 pr-3 font-semibold">Requested value</th>
                        <th className="py-2 font-semibold">Importance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/70">
                      {detail.specs.map((spec, i) => (
                        <tr key={spec.id ?? i}>
                          <td className="py-2.5 pr-3 align-top font-medium text-mist-100">{spec.name}</td>
                          <td className="py-2.5 pr-3 align-top text-mist-300">
                            {spec.value || "—"}
                            {spec.unit ? ` ${spec.unit}` : ""}
                          </td>
                          <td className="py-2.5 align-top">
                            {spec.is_required ? <Badge tone="rose">Mandatory</Badge> : <span className="text-xs text-mist-400">Preferred</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            ) : null}

            <SectionCard title="Commercial terms & quality">
              <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Quality standards</p>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-200">
                    {detail.quality_standards || <span className="italic text-mist-500">Not specified</span>}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Warranty required</p>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-200">
                    {detail.warranty_required || <span className="italic text-mist-500">Not specified</span>}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Payment terms</p>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-200">
                    {detail.payment_terms || <span className="italic text-mist-500">Not specified</span>}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Installation</p>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-200">
                    {detail.installation_required ? detail.installation_notes || "Required — details not specified" : "Not required"}
                  </p>
                </div>
                {detail.recurring ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Recurrence</p>
                    <p className="mt-1 text-sm text-mist-200">{detail.recurrence_rule || "Recurring requirement"}</p>
                  </div>
                ) : null}
              </div>
            </SectionCard>
          </div>

          {/* Right column */}
          <div className="space-y-6">
            <SectionCard title="Attachments" description="Documents shared with vendors as part of the brief.">
              {detail.attachments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-mist-500">No attachments on this requirement.</p>
              ) : (
                <div className="space-y-2">
                  {detail.attachments.map((att) => (
                    <AttachmentRow
                      key={att.id}
                      filename={att.filename}
                      size={att.size_bytes}
                      downloading={downloading === att.id}
                      onDownload={() => handleDownload(att.id)}
                      onDelete={isDraft && can("request.edit") ? () => removeAttachment.mutate(att.id) : undefined}
                      right={isDraft ? undefined : <Download className="h-3.5 w-3.5 text-mist-500" />}
                    />
                  ))}
                </div>
              )}
              {canUpload ? (
                <div className="mt-4">
                  <FileUpload
                    onFile={handleUpload}
                    loading={uploading}
                    label={detail.attachments.length === 0 ? "Upload a document" : "Add another document"}
                    hint="PDF, JPEG, PNG, DOCX, XLSX or ZIP · up to 10 MB. Files are stored privately and shared through short-lived signed links."
                    accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx,.zip"
                  />
                  {!isDraft ? <p className="mt-2 text-[11px] text-mist-500">Attachments on a published requirement are locked.</p> : null}
                </div>
              ) : null}
            </SectionCard>

            {isDraft && detail.ai_interpretation ? (
              <SectionCard title="AI interpretation">
                <p className="text-xs leading-relaxed text-mist-400">
                  This draft was created with AI assistance. The interpretation below was used to pre-fill the brief and is shown for your reference only — nothing is published without your confirmation.
                </p>
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-aqua-300">View AI interpretation</summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-line bg-black/30 p-3 text-[11px] leading-relaxed text-mist-300">
                    {JSON.stringify(detail.ai_interpretation, null, 2)}
                  </pre>
                </details>
              </SectionCard>
            ) : null}

            <SectionCard title="Next steps">
              <ol className="space-y-3 text-sm">
                <li className="flex gap-3">
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", !isDraft ? "bg-emerald-500/20 text-emerald-300" : "bg-white/[0.06] text-mist-400")}>1</span>
                  <span className="text-mist-300">Publish the requirement so vendors can see it.</span>
                </li>
                <li className="flex gap-3">
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", detail.invitations.length > 0 || detail.quotes.length > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-white/[0.06] text-mist-400")}>2</span>
                  <span className="text-mist-300">Invite recommended vendors directly if you want targeted quotes.</span>
                </li>
                <li className="flex gap-3">
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", detail.quotes.length > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-white/[0.06] text-mist-400")}>3</span>
                  <span className="text-mist-300">Compare quotations, clarify or negotiate, then award.</span>
                </li>
                <li className="flex gap-3">
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", isAwarded ? "bg-emerald-500/20 text-emerald-300" : "bg-white/[0.06] text-mist-400")}>4</span>
                  <span className="text-mist-300">Sign the contract, track milestones, invoices and payments in Orders.</span>
                </li>
              </ol>
              {isOpen ? (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                  <Button variant="secondary" size="sm" onClick={() => setTab("matches")}>
                    <Users className="h-3.5 w-3.5" /> View recommended vendors
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setTab("quotes")}>
                    <BarChart3 className="h-3.5 w-3.5" /> Compare quotes
                  </Button>
                </div>
              ) : null}
            </SectionCard>
          </div>
        </div>
      ) : null}

      {/* ------------------------------------------------------------- Matches */}
      {tab === "matches" ? (
        <div className="space-y-5">
          {isDraft ? (
            <EmptyState
              icon={<Sparkles className="h-5 w-5" />}
              title="Publish to see recommended vendors"
              description="Matching runs when a requirement is published. It scores vendors on category fit, specifications, location, indicative price evidence, delivery capability and reliability."
              action={
                canPublish ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setPublishConfirmed(false);
                      setPublishOpen(true);
                    }}
                  >
                    Publish requirement
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <FilterPills
                  value={matchFilter}
                  onChange={setMatchFilter}
                  options={[
                    { value: "all", label: "All matches", count: detail.matches.length },
                    { value: "high", label: "Strong (70+)", count: detail.matches.filter((m) => m.score >= 70).length },
                    { value: "verified", label: "Verified", count: detail.matches.filter((m) => m.vendor?.verified).length },
                    { value: "invited", label: "Invited", count: detail.matches.filter((m) => m.vendor && invitedByVendor.has(m.vendor.id)).length },
                    { value: "unknown", label: "Incomplete data", count: detail.matches.filter((m) => m.unknown_criteria.length > 0).length },
                  ]}
                />
                <Button variant="secondary" size="sm" loading={refreshing} onClick={refreshMatches}>
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh matches
                </Button>
              </div>

              <p className="flex items-start gap-2 rounded-xl border border-line bg-night-900/40 px-4 py-3 text-[11px] leading-relaxed text-mist-400">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                Recommended matches are transparent decision support, not a ranking of quality or a guarantee of suitability. Scores reflect only the profile data and requirement details available at scoring time. You make the final decision.
              </p>

              {matches.length === 0 ? (
                <EmptyState
                  icon={<Sparkles className="h-5 w-5" />}
                  title={detail.matches.length === 0 ? "No matching vendors found yet" : "No matches with this filter"}
                  description={
                    detail.matches.length === 0
                      ? "No active vendors match this category, location or visibility. You can still search the full directory and invite vendors directly."
                      : "Try another filter to see the remaining recommended vendors."
                  }
                  action={
                    detail.matches.length === 0 ? (
                      <LinkButton href="/find-vendors" variant="secondary" size="sm">
                        Browse vendor directory
                      </LinkButton>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-4">
                  {matches.map((match, index) => {
                    const vendor = match.vendor;
                    if (!vendor) return null;
                    const invitation = invitedByVendor.get(vendor.id);
                    const pending = invitation && ["invited", "viewed"].includes(invitation.status);
                    return (
                      <article key={vendor.id} className="card overflow-hidden">
                        <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start lg:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-xs font-bold text-mist-300">#{index + 1}</span>
                              <Link href={`/vendors/${vendor.id}`} className="font-display text-base font-semibold text-white transition hover:text-aqua-200">
                                {vendor.display_name}
                              </Link>
                              <VerifiedBadge verified={vendor.verified} status={vendor.verification_status} />
                              {vendor.business_type ? <Badge tone="slate">{vendor.business_type.replace(/_/g, " ")}</Badge> : null}
                              {invitation ? (
                                <Badge tone={pending ? "amber" : invitation.status === "accepted" ? "green" : "slate"}>
                                  {pending ? "Invited" : `Invitation: ${invitation.status}`}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
                              <span>{[vendor.city, vendor.state].filter(Boolean).join(", ") || "Location not stated"}</span>
                              {vendor.years_experience !== null && vendor.years_experience !== undefined ? <span>{vendor.years_experience} years experience</span> : null}
                              {vendor.rating ? <span>{vendor.rating.average?.toFixed(1)} ★ ({vendor.rating.count} reviews)</span> : <span>No reviews yet</span>}
                              {vendor.completed_orders > 0 ? <span>{vendor.completed_orders} completed orders</span> : null}
                            </p>
                            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-mist-300">{vendor.description || "No description provided."}</p>
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {vendor.categories.map((c) => (
                                <span key={c.id} className="chip bg-white/[0.05] text-mist-300 ring-1 ring-inset ring-white/10">
                                  {c.name}
                                  {c.is_primary ? " · Primary" : ""}
                                </span>
                              ))}
                            </div>
                            {match.completeness_note ? (
                              <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-100">
                                {match.completeness_note}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex w-full shrink-0 flex-col gap-3 sm:w-64">
                            <div className="rounded-2xl border border-line bg-night-900/60 p-4">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Match score</span>
                                <span className={cn("font-display text-xl font-bold", match.score >= 70 ? "text-emerald-300" : match.score >= 45 ? "text-brand-200" : "text-mist-300")}>
                                  {Math.round(match.score)}%
                                </span>
                              </div>
                              <ProgressBar value={match.score} tone={match.score >= 70 ? "green" : match.score >= 45 ? "brand" : "amber"} className="mt-2" />
                              <p className="mt-2 text-[11px] text-mist-500">{Math.round(match.data_completeness)}% of scoring weight had evidence</p>
                            </div>
                            {canInvite ? (
                              pending ? (
                                <Button variant="secondary" size="sm" disabled>
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Invitation pending
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setInviteError(null);
                                    setInviteMessage("");
                                    setInviteTarget({ id: vendor.id, name: vendor.display_name });
                                  }}
                                >
                                  <Send className="h-3.5 w-3.5" /> {invitation ? "Invite again" : "Invite to quote"}
                                </Button>
                              )
                            ) : null}
                            <LinkButton href={`/vendors/${vendor.id}`} variant="ghost" size="sm">
                              View vendor profile
                            </LinkButton>
                          </div>
                        </div>

                        <details className="group border-t border-line bg-night-900/30">
                          <summary className="flex cursor-pointer items-center justify-between gap-2 px-5 py-3 text-xs font-semibold text-mist-300 transition hover:text-white">
                            <span>Why this score? ({match.matched_criteria.length} matched · {match.partial_criteria?.length ?? 0} partial · {match.unsatisfied_criteria.length} not met · {match.unknown_criteria.length} unknown)</span>
                            <span className="text-[11px] font-normal text-mist-500 group-open:hidden">Show breakdown</span>
                            <span className="hidden text-[11px] font-normal text-mist-500 group-open:inline">Hide breakdown</span>
                          </summary>
                          <div className="grid gap-4 border-t border-line px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
                            {match.breakdown.map((criterion) => (
                              <div key={criterion.key} className="rounded-xl border border-line bg-night-900/50 p-3">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-mist-100">{criterion.label}</span>
                                  <span className="text-mist-400">
                                    {criterion.score === null || criterion.score === undefined ? "Unknown" : `${Math.round(criterion.score)}/100`}
                                  </span>
                                </div>
                                <ProgressBar
                                  value={criterion.score ?? 0}
                                  tone={criterion.score === null || criterion.score === undefined ? "amber" : criterion.score >= 70 ? "green" : criterion.score >= 40 ? "brand" : "rose"}
                                  className="mt-2"
                                />
                                <p className="mt-1.5 text-[11px] text-mist-500">Weight {criterion.weight}</p>
                                <p className="mt-1 text-[11px] leading-relaxed text-mist-400">{criterion.reason}</p>
                              </div>
                            ))}
                          </div>
                          <p className="border-t border-line px-5 py-2.5 text-[11px] text-mist-500">
                            {match.disclaimer}
                            {match.computed_at ? ` Scored ${formatDate(match.computed_at, true)}.` : ""}
                          </p>
                        </details>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {/* ------------------------------------------------------------- Quotes */}
      {tab === "quotes" ? (
        <div className="space-y-6">
          {quotesQuery.isLoading ? (
            <LoadingBlock label="Loading quotations…" />
          ) : quotesQuery.isError ? (
            <ErrorState message={errorMessage(quotesQuery.error)} onRetry={() => quotesQuery.refetch()} />
          ) : (quotesQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No quotations yet"
              description={
                isDraft
                  ? "Publish the requirement first. Vendors will then be able to submit quotations."
                  : isOpen
                    ? "Vendors can submit quotations until the deadline. Invite recommended vendors to speed up responses."
                    : "No vendor submitted a quotation before the deadline."
              }
              action={
                isDraft && canPublish ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setPublishConfirmed(false);
                      setPublishOpen(true);
                    }}
                  >
                    Publish requirement
                  </Button>
                ) : isOpen ? (
                  <Button variant="secondary" size="sm" onClick={() => setTab("matches")}>
                    View recommended vendors
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Comparison summary */}
              {comparisonQuery.isLoading ? (
                <div className="card p-5 text-xs text-mist-400">Loading comparison analysis…</div>
              ) : comparisonQuery.isError ? (
                <ErrorState message={errorMessage(comparisonQuery.error)} onRetry={() => comparisonQuery.refetch()} />
              ) : comparisonQuery.data ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="card p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Quotations</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-white">{comparisonQuery.data.summary.quotation_count}</p>
                      <p className="mt-0.5 text-[11px] text-mist-400">{comparisonQuery.data.summary.active_count} active</p>
                    </div>
                    <div className="card p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Lowest total</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-aqua-200">{inr(comparisonQuery.data.summary.lowest_total)}</p>
                      <p className="mt-0.5 text-[11px] text-mist-400">Highest {inr(comparisonQuery.data.summary.highest_total)}</p>
                    </div>
                    <div className="card p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Average total</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-white">{inr(comparisonQuery.data.summary.average_total)}</p>
                      <p className="mt-0.5 text-[11px] text-mist-400">Spread {inr(comparisonQuery.data.summary.spread_amount)}</p>
                    </div>
                    <div className="card p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Fastest delivery</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-white">
                        {comparisonQuery.data.summary.lowest_delivery_days !== null ? `${comparisonQuery.data.summary.lowest_delivery_days} days` : "—"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-mist-400">
                        {comparisonQuery.data.summary.within_budget_count !== null
                          ? `${comparisonQuery.data.summary.within_budget_count} within · ${comparisonQuery.data.summary.above_budget_count} above budget reference`
                          : "No budget reference set"}
                      </p>
                    </div>
                  </div>

                  <Alert tone="ai" title="AI comparison summary">
                    <p className="whitespace-pre-line">{comparisonQuery.data.narrative}</p>
                    <p className="mt-2 text-[11px] text-mist-500">
                      {comparisonQuery.data.disclaimer}
                      {comparisonQuery.data.ai ? ` · Analysis engine: ${comparisonQuery.data.ai.fallback ? "deterministic rules (AI fallback)" : `${comparisonQuery.data.ai.provider}/${comparisonQuery.data.ai.model}`}` : ""}
                    </p>
                  </Alert>
                </>
              ) : null}

              {/* Bid intelligence: deterministic, derived only from bids on this request */}
              {insightsQuery.data ? (
                <SectionCard
                  title="Bid & negotiation intelligence"
                  description="Recommendation-engine style guidance built only from bids received on this request — never a market estimate."
                  action={<Badge tone="aqua"><Lightbulb className="h-3 w-3" /> Data-backed</Badge>}
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-brand-400/30 bg-brand-500/[0.06] p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-600">Target reference</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-mist-50">
                        {insightsQuery.data.target_total !== null ? inr(insightsQuery.data.target_total) : "—"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-mist-400">Lowest active bid received</p>
                    </div>
                    <div className="rounded-xl border border-aqua-400/30 bg-aqua-400/[0.07] p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-aqua-300">Negotiation room</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-mist-50">
                        {insightsQuery.data.negotiation_room !== null ? inr(insightsQuery.data.negotiation_room) : "—"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-mist-400">Average bid minus lowest bid</p>
                    </div>
                    <div className="rounded-xl border border-line bg-night-800 p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Bidding activity</p>
                      <p className="mt-1.5 font-display text-2xl font-bold text-mist-50">
                        {insightsQuery.data.active_count} <span className="text-sm font-semibold text-mist-400">active bid{insightsQuery.data.active_count === 1 ? "" : "s"}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-mist-400">
                        {insightsQuery.data.messages_count} message{insightsQuery.data.messages_count === 1 ? "" : "s"} · {insightsQuery.data.open_counter_offers} open counter-offer{insightsQuery.data.open_counter_offers === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-col gap-3 rounded-xl border border-line bg-night-800 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/12 text-brand-600"><Sparkles className="h-4 w-4" /></span>
                      <div>
                        <p className="text-sm font-semibold text-mist-50">{insightsQuery.data.recommended_action.label}</p>
                        <p className="mt-1 text-xs leading-relaxed text-mist-400">{insightsQuery.data.recommended_action.description}</p>
                      </div>
                    </div>
                    {insightsQuery.data.active_count > 1 ? (
                      <Button variant="secondary" size="sm" className="shrink-0" onClick={() => setTab("matches")}>
                        <Users className="h-3.5 w-3.5" /> Invite more suppliers
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" className="shrink-0" onClick={() => setTab("matches")}>
                        <Users className="h-3.5 w-3.5" /> View matches
                      </Button>
                    )}
                  </div>

                  {insightsQuery.data.signals.length > 0 ? (
                    <ul className="mt-4 space-y-2">
                      {insightsQuery.data.signals.map((signal) => (
                        <li key={signal.code} className="flex items-start gap-2.5 rounded-xl border border-line bg-white px-3.5 py-2.5">
                          {signal.severity === "high" || signal.severity === "medium" ? (
                            <AlertTriangle className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", signal.severity === "high" ? "text-rose-300" : "text-amber-300")} />
                          ) : (
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-mist-50">{signal.title}</p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-mist-400">{signal.message}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="mt-3 text-[11px] leading-relaxed text-mist-500">{insightsQuery.data.disclaimer}</p>
                </SectionCard>
              ) : null}

              {/* Quote cards */}
              <div className="space-y-4">
                {(quotesQuery.data?.items ?? []).map((quote) => {
                  const entry = comparisonByQuote.get(quote.id);
                  const vendorName = quote.vendor?.display_name ?? "Vendor";
                  const active = ["submitted", "revised", "clarification_requested"].includes(quote.status);
                  const isWinner = detail.awarded_quotation_id === quote.id;
                  const canAwardThis = canAward && Boolean(quotesQuery.data?.can_award) && active && !detail.awarded_quotation_id;
                  return (
                    <article
                      key={quote.id}
                      className={cn(
                        "card overflow-hidden",
                        isWinner ? "border-emerald-400/40 ring-1 ring-emerald-400/20" : undefined,
                        quote.status === "withdrawn" ? "opacity-70" : undefined,
                      )}
                    >
                      <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={`/quotes/${quote.id}`} className="font-display text-base font-semibold text-white transition hover:text-aqua-200">
                              {vendorName}
                            </Link>
                            <VerifiedBadge verified={quote.vendor?.verification_status === "verified"} />
                            <StatusBadge status={quote.status} />
                            <Badge tone="slate">Version {quote.version_number}</Badge>
                            {isWinner ? (
                              <Badge tone="green">
                                <Award className="h-3 w-3" /> Awarded
                              </Badge>
                            ) : null}
                            {quote.has_negotiation ? <Badge tone="violet">Negotiation activity</Badge> : null}
                          </div>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
                            <span>{quote.delivery_days} days delivery</span>
                            {quote.validity_until ? <span>Valid until {formatDate(quote.validity_until)}</span> : null}
                            {quote.warranty_months !== null && quote.warranty_months !== undefined ? <span>{quote.warranty_months} months warranty</span> : null}
                            {quote.submitted_at ? <span>Submitted {formatDate(quote.submitted_at)}</span> : null}
                            {quote.revised_at ? <span>Revised {formatDate(quote.revised_at)}</span> : null}
                          </p>
                          {quote.technical_proposal ? <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-mist-300">{quote.technical_proposal}</p> : null}
                          {quote.status === "withdrawn" && quote.withdrawal_reason ? (
                            <p className="mt-2 text-xs text-amber-200">Withdrawn: {quote.withdrawal_reason}</p>
                          ) : null}

                          {entry ? (
                            <div className="mt-4 grid gap-3 sm:grid-cols-3">
                              <div className="rounded-xl border border-line bg-night-900/40 p-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Effective unit price</p>
                                <p className="mt-0.5 text-sm font-semibold text-white">{entry.effective_unit_price !== null ? inr(entry.effective_unit_price) : "—"}</p>
                                <p className="mt-0.5 text-[11px] text-mist-500">Total ÷ requested quantity, if quantity is set</p>
                              </div>
                              <div className="rounded-xl border border-line bg-night-900/40 p-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Spec compliance reported</p>
                                <p className="mt-0.5 text-sm font-semibold text-white">
                                  {entry.spec_compliance.coverage_percent !== null ? `${Math.round(entry.spec_compliance.coverage_percent)}% covered` : "No specs to report"}
                                </p>
                                <p className="mt-0.5 text-[11px] text-mist-500">
                                  {entry.spec_compliance.complies} complies · {entry.spec_compliance.partial} partial · {entry.spec_compliance.does_not_comply} does not comply
                                </p>
                              </div>
                              <div className="rounded-xl border border-line bg-night-900/40 p-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Quote completeness</p>
                                <p className="mt-0.5 text-sm font-semibold text-white">{Math.round(entry.completeness_percent)}%</p>
                                <p className="mt-0.5 text-[11px] text-mist-500">How many expected fields were provided</p>
                              </div>
                            </div>
                          ) : null}

                          {entry && (entry.flags.length > 0 || entry.tags.length > 0) ? (
                            <div className="mt-3 space-y-2">
                              {entry.tags.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {entry.tags.map((tag) => (
                                    <Badge key={tag} tone={tag === "lowest_price" ? "green" : tag === "fastest_delivery" ? "aqua" : "slate"}>
                                      {tag.replace(/_/g, " ")}
                                    </Badge>
                                  ))}
                                </div>
                              ) : null}
                              {entry.flags.map((flag, i) => (
                                <p key={i} className={cn("flex items-start gap-1.5 text-[11px] leading-relaxed", flag.severity === "high" ? "text-rose-200" : "text-amber-200")}>
                                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {flag.message}
                                </p>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <div className="flex w-full shrink-0 flex-col items-stretch gap-2 lg:w-56">
                          <div className="rounded-2xl border border-line bg-night-900/60 px-4 py-3 text-right">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Total incl. tax</p>
                            <p className="font-display text-xl font-bold text-aqua-200">{inr(quote.total_amount)}</p>
                            <p className="mt-0.5 text-[11px] text-mist-500">
                              Taxable {inr(quote.subtotal)} + tax {inr(quote.tax_amount)}
                            </p>
                          </div>
                          <LinkButton href={`/quotes/${quote.id}`} variant="secondary" size="sm">
                            <FileText className="h-3.5 w-3.5" /> View & negotiate
                          </LinkButton>
                          {canAwardThis ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                setAwardTarget({
                                  id: quote.id,
                                  vendor: vendorName,
                                  total: quote.total_amount,
                                  title: detail.title,
                                })
                              }
                            >
                              <Award className="h-3.5 w-3.5" /> Award this quote
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-mist-500">
                Totals are computed and verified on the server using exact decimal arithmetic. Flags and completeness indicators are decision-support hints — always read the full quotation before awarding.
              </p>
            </>
          )}
        </div>
      ) : null}

      {/* ------------------------------------------------------------- Invitations */}
      {tab === "invitations" ? (
        <div className="space-y-5">
          {detail.invitations.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No vendors invited yet"
              description="Direct invitations notify a vendor about this requirement and make it visible to them even when it is private or outside their usual categories."
              action={
                !isDraft ? (
                  <Button variant="secondary" size="sm" onClick={() => setTab("matches")}>
                    Browse recommended vendors
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {detail.invitations.map((inv) => (
                <div key={inv.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-sm font-semibold text-white">{inv.vendor_name ?? "Vendor"}</p>
                      {inv.vendor_verified ? <Badge tone="green">Verified</Badge> : null}
                      <StatusBadge status={inv.status} />
                    </div>
                    <p className="mt-1 text-[11px] text-mist-500">
                      Invited {formatDate(inv.created_at, true)}
                      {inv.responded_at ? ` · Responded ${formatDate(inv.responded_at, true)}` : ""}
                    </p>
                    {inv.message ? <p className="mt-2 rounded-lg border border-line bg-night-900/40 px-3 py-2 text-xs leading-relaxed text-mist-300">&ldquo;{inv.message}&rdquo;</p> : null}
                  </div>
                  {inv.vendor_id ? (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <LinkButton href={`/vendors/${inv.vendor_id}`} variant="secondary" size="sm">
                        Vendor profile
                      </LinkButton>
                      {canInvite && ["declined", "withdrawn"].includes(inv.status) ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setInviteError(null);
                            setInviteMessage("");
                            setInviteTarget({ id: inv.vendor_id!, name: inv.vendor_name ?? "Vendor" });
                          }}
                        >
                          Re-invite
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-mist-500">
            Invitations are recorded in the audit log and sent as in-app notifications. Invited vendors can accept or decline; either way they can quote while the requirement is open.
          </p>
        </div>
      ) : null}

      {/* ------------------------------------------------------------- Modals */}
      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="Publish requirement?"
        description="Once published, the brief is visible to vendors (according to its visibility setting) and quotations can be submitted until the deadline."
        size="md"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-night-900/50 p-4 text-sm">
            <p className="font-semibold text-white">{detail.title}</p>
            <p className="mt-1 text-xs text-mist-400">
              {detail.category?.name ?? "Uncategorised"} · {detail.quantity !== null && detail.quantity !== undefined ? `${num(detail.quantity, 3)} ${detail.unit ?? ""}` : "Quantity not set"} · quotes close {formatDate(detail.quotation_deadline, true)}
            </p>
          </div>
          <Checkbox
            label="I confirm the requirement details are accurate and ready to share with vendors"
            description="Published requirements are locked for editing. You can close them to new quotes or cancel them later."
            checked={publishConfirmed}
            onChange={(e) => setPublishConfirmed(e.target.checked)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPublishOpen(false)} disabled={publish.isPending}>
              Not yet
            </Button>
            <Button loading={publish.isPending} disabled={!publishConfirmed} onClick={() => publish.mutate()}>
              <Send className="h-4 w-4" /> Publish now
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => remove.mutate()}
        title="Delete this draft?"
        description="The draft and its attachments will be permanently removed. This cannot be undone."
        confirmLabel="Delete draft"
        loading={remove.isPending}
      />

      <Modal
        open={Boolean(inviteTarget)}
        onClose={() => setInviteTarget(null)}
        title="Invite vendor to quote"
        description={inviteTarget ? `Send ${inviteTarget.name} a direct invitation for “${detail.title}”.` : ""}
        size="md"
      >
        <div className="space-y-4">
          {inviteError ? <Alert tone="danger">{inviteError}</Alert> : null}
          <Field label="Message to the vendor" htmlFor="invite-message" hint="Optional. Explain why you think they are a good fit or highlight key requirements.">
            <Textarea id="invite-message" rows={4} value={inviteMessage} onChange={(e) => setInviteMessage(e.target.value)} placeholder="e.g. We're looking for 200 ergonomic chairs delivered to Pune within 6 weeks. Please quote if this fits your range." />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setInviteTarget(null)} disabled={invite.isPending}>
              Cancel
            </Button>
            <Button
              loading={invite.isPending}
              onClick={() => inviteTarget && invite.mutate({ vendorId: inviteTarget.id, message: inviteMessage.trim() })}
            >
              <Send className="h-4 w-4" /> Send invitation
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel requirement"
        description="Cancelling stops all quotation activity and notifies invited and quoting vendors. This cannot be undone."
        size="md"
      >
        <div className="space-y-4">
          {cancelError ? <Alert tone="danger">{cancelError}</Alert> : null}
          <Field label="Reason for cancellation" htmlFor="cancel-reason" required>
            <Textarea id="cancel-reason" rows={3} placeholder="e.g. Requirement no longer needed after budget review." value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCancelOpen(false)} disabled={cancel.isPending}>
              Keep requirement
            </Button>
            <Button variant="danger" loading={cancel.isPending} disabled={cancelReason.trim().length < 3} onClick={() => cancel.mutate(cancelReason.trim())}>
              Cancel requirement
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(awardTarget)}
        onClose={() => setAwardTarget(null)}
        onConfirm={() => awardTarget && award.mutate(awardTarget.id)}
        title="Award this quotation?"
        description={
          awardTarget ? (
            <>
              You are about to award <strong className="text-white">{awardTarget.title}</strong> to{" "}
              <strong className="text-white">{awardTarget.vendor}</strong> for <strong className="text-aqua-200">{inr(awardTarget.total)}</strong>. A
              purchase order and contract will be created and all other active quotations will be marked not selected. This cannot be undone from the platform.
            </>
          ) : null
        }
        confirmLabel="Award & create PO"
        tone="primary"
        loading={award.isPending}
      />
    </div>
  );
}
