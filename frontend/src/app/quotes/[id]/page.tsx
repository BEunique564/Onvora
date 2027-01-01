"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bot,
  Check,
  Download,
  FileText,
  Handshake,
  History,
  MessageSquare,
  Pencil,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  AttachmentRow,
  Badge,
  Button,
  ConfirmDialog,
  DetailRow,
  ErrorState,
  Field,
  Input,
  LinkButton,
  LoadingBlock,
  Modal,
  SectionCard,
  Select,
  StatusBadge,
  Textarea,
  Timeline,
  VerifiedBadge,
} from "@/components/ui";
import { api, ApiError, downloadDocument, errorMessage } from "@/lib/api";
import { cn, formatDate, inr, num, timeAgo } from "@/lib/format";
import type {
  CounterOffer,
  NegotiationDraft,
  QuotationDetail,
  QuotationVersion,
} from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

const COMPLIANCE_TONE: Record<string, string> = {
  complies: "text-emerald-300",
  partial: "text-amber-300",
  does_not_comply: "text-rose-300",
  not_applicable: "text-mist-400",
};

const COMPLIANCE_LABEL: Record<string, string> = {
  complies: "Complies",
  partial: "Partially complies",
  does_not_comply: "Does not comply",
  not_applicable: "Not applicable",
};

const INTENTS: Array<{ value: string; label: string }> = [
  { value: "clarification", label: "Ask for clarification" },
  { value: "counter_offer", label: "Introduce a counter-offer" },
  { value: "response", label: "Respond to a question" },
  { value: "follow_up", label: "Polite follow-up" },
];

export default function QuoteDetailPage() {
  return (
    <RequireAuth roles={["buyer", "vendor"]}>
      <AppShell>
        <QuoteDetailView />
      </AppShell>
    </RequireAuth>
  );
}

function QuoteDetailView() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [messageBody, setMessageBody] = useState("");
  const [messageKind, setMessageKind] = useState<"message" | "clarification" | "response">("message");
  const [aiDrafted, setAiDrafted] = useState(false);
  const [aiIntent, setAiIntent] = useState("clarification");
  const [aiNotes, setAiNotes] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  const [counterOpen, setCounterOpen] = useState(false);
  const [counterForm, setCounterForm] = useState({
    proposed_subtotal: "",
    delivery_days: "",
    warranty_months: "",
    payment_terms: "",
    message: "",
  });
  const [counterError, setCounterError] = useState<string | null>(null);
  const [awardOpen, setAwardOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [respondingOffer, setRespondingOffer] = useState<CounterOffer | null>(null);
  const [responseMessage, setResponseMessage] = useState("");

  const query = useQuery({
    queryKey: ["quotation", id],
    queryFn: () => api<QuotationDetail>(`/quotations/${id}`),
    enabled: Boolean(id),
  });
  const versionsQuery = useQuery({
    queryKey: ["quotation", id, "versions"],
    queryFn: () => api<{ items: QuotationVersion[]; current_version?: number }>(`/quotations/${id}/versions`),
    enabled: Boolean(id),
  });

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["quotation", id] });
    queryClient.invalidateQueries({ queryKey: ["quotation", id, "versions"] });
    queryClient.invalidateQueries({ queryKey: ["quotations"] });
  }

  const sendMessage = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api(`/quotations/${id}/messages`, { method: "POST", body: payload }),
    onSuccess: () => {
      setMessageBody("");
      setAiDrafted(false);
      setAiNote(null);
      setMessageKind("message");
      toast.success("Message sent", "The other party has been notified.");
      refresh();
    },
    onError: (err) => toast.error("Message not sent", errorMessage(err)),
  });

  const counterMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api(`/quotations/${id}/counter-offers`, { method: "POST", body: payload }),
    onSuccess: () => {
      setCounterOpen(false);
      setCounterForm({ proposed_subtotal: "", delivery_days: "", warranty_months: "", payment_terms: "", message: "" });
      setCounterError(null);
      toast.success("Counter-offer sent", "The other party can accept, decline or respond with their own offer.");
      refresh();
    },
    onError: (err) => {
      if (err instanceof ApiError) setCounterError(err.message);
      else setCounterError(errorMessage(err));
    },
  });

  const respondMutation = useMutation({
    mutationFn: ({ offer, action, message }: { offer: CounterOffer; action: "accept" | "decline" | "withdraw"; message?: string }) =>
      api(`/quotations/counter-offers/${offer.id}/${action}`, { method: "POST", body: action === "withdraw" ? undefined : { message: message || null } }),
    onSuccess: (_, vars) => {
      setRespondingOffer(null);
      setResponseMessage("");
      const labels = { accept: "Counter-offer accepted — the quotation has been updated.", decline: "Counter-offer declined.", withdraw: "Counter-offer withdrawn." };
      toast.success(labels[vars.action]);
      refresh();
    },
    onError: (err) => toast.error("Could not update counter-offer", errorMessage(err)),
  });

  const awardMutation = useMutation({
    mutationFn: () => api<{ purchase_order: { id: string; po_number: string } }>(`/requests/${data?.request_id}/award`, { method: "POST", body: { quotation_id: id } }),
    onSuccess: (res) => {
      setAwardOpen(false);
      toast.success("Quotation awarded", `Purchase order ${res.purchase_order.po_number} created. Sign the contract to activate it.`);
      queryClient.invalidateQueries({ queryKey: ["quotation", id] });
      queryClient.invalidateQueries({ queryKey: ["request", data?.request_id] });
      router.push(`/orders/${res.purchase_order.id}`);
    },
    onError: (err) => toast.error("Could not award quotation", errorMessage(err)),
  });

  const withdrawMutation = useMutation({
    mutationFn: (reason: string) => api(`/quotations/${id}/withdraw`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      setWithdrawOpen(false);
      setWithdrawReason("");
      setWithdrawError(null);
      toast.success("Quotation withdrawn", "The buyer has been notified.");
      refresh();
    },
    onError: (err) => setWithdrawError(errorMessage(err)),
  });

  const data = query.data;

  async function draftWithAI() {
    if (!data) return;
    setAiLoading(true);
    setAiNote(null);
    try {
      const result = await api<NegotiationDraft>("/ai/negotiation/draft", {
        method: "POST",
        body: { quotation_id: id, party: data.my_party, intent: aiIntent, notes: aiNotes.trim() || undefined },
      });
      setMessageBody(result.draft);
      setAiDrafted(true);
      setAiNote(`${result.fallback ? "Deterministic template" : `Drafted by ${result.provider}/${result.model}`} · ${result.disclaimer}`);
      if (data.my_party === "buyer" && aiIntent === "clarification") setMessageKind("clarification");
      setAiOpen(false);
    } catch (err) {
      toast.error("AI draft unavailable", errorMessage(err));
    } finally {
      setAiLoading(false);
    }
  }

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

  function openCounterOffer(offer?: CounterOffer) {
    if (!data) return;
    setCounterError(null);
    if (offer) {
      setCounterForm({
        proposed_subtotal: String(offer.proposed_subtotal),
        delivery_days: String(offer.delivery_days),
        warranty_months: offer.warranty_months !== null && offer.warranty_months !== undefined ? String(offer.warranty_months) : "",
        payment_terms: offer.payment_terms ?? "",
        message: "",
      });
    } else {
      setCounterForm({
        proposed_subtotal: String(data.subtotal),
        delivery_days: String(data.delivery_days),
        warranty_months: data.warranty_months !== null && data.warranty_months !== undefined ? String(data.warranty_months) : "",
        payment_terms: data.payment_terms ?? "",
        message: "",
      });
    }
    setCounterOpen(true);
  }

  function submitCounter(e: React.FormEvent) {
    e.preventDefault();
    setCounterError(null);
    const subtotal = Number(counterForm.proposed_subtotal);
    const days = Number(counterForm.delivery_days);
    if (counterForm.proposed_subtotal === "" || !Number.isFinite(subtotal) || subtotal < 0) {
      setCounterError("Enter a proposed taxable value (0 or more).");
      return;
    }
    if (!counterForm.delivery_days || !Number.isInteger(days) || days < 1 || days > 3650) {
      setCounterError("Enter delivery days (1–3650).");
      return;
    }
    const payload: Record<string, unknown> = {
      proposed_subtotal: subtotal,
      delivery_days: days,
      warranty_months: counterForm.warranty_months === "" ? null : Number(counterForm.warranty_months),
      payment_terms: counterForm.payment_terms.trim() || null,
      message: counterForm.message.trim() || null,
    };
    counterMutation.mutate(payload);
  }

  if (query.isLoading) return <LoadingBlock label="Loading quotation…" />;
  if (query.isError || !data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Quotation not found."} onRetry={() => query.refetch()} />;
  }

  const myParty = data.my_party;
  const otherParty = myParty === "buyer" ? "Vendor" : "Buyer";
  const neg = data.negotiation;
  const activeQuote = ["submitted", "revised", "clarification_requested"].includes(data.status);
  const requestStatus = data.request?.status ?? "";
  const negotiable = activeQuote && !["awarded", "cancelled", "draft"].includes(requestStatus) && data.status !== "withdrawn";
  const buyerCanAward = myParty === "buyer" && activeQuote && ["open", "under_review", "expired"].includes(requestStatus);
  const vendorCanWithdraw = myParty === "vendor" && activeQuote;
  const pendingOffers = neg.counter_offers.filter((o) => o.status === "pending");
  const historyOffers = neg.counter_offers.filter((o) => o.status !== "pending");

  return (
    <div>
      <Link
        href={myParty === "buyer" ? `/requirements/${data.request_id}` : `/vendor/opportunities/${data.request_id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-mist-400 transition hover:text-white"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> {myParty === "buyer" ? "Back to requirement" : "Back to opportunity"}
      </Link>

      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
              Quotation · Version {data.version_number} · {data.request?.reference_code ?? ""}
            </p>
            <StatusBadge status={data.status} />
            {!activeQuote && data.status !== "withdrawn" ? <Badge tone="slate">Read-only</Badge> : null}
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">{data.request?.title ?? "Quotation"}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
            {myParty === "buyer" ? (
              <span className="inline-flex items-center gap-1.5">
                Vendor: <span className="font-semibold text-mist-100">{data.vendor?.display_name ?? "Vendor"}</span>
                {data.vendor ? <VerifiedBadge verified={data.vendor.verification_status === "verified"} /> : null}
              </span>
            ) : (
              <span>Buyer organisation: <span className="font-semibold text-mist-100">{data.request ? data.request.reference_code : ""}</span></span>
            )}
            {data.vendor?.city ? <span>{data.vendor.city}{data.vendor.state ? `, ${data.vendor.state}` : ""}</span> : null}
            <span>{data.delivery_days} days delivery</span>
            {data.validity_until ? <span>Valid until {formatDate(data.validity_until)}</span> : null}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:flex-row lg:flex-col lg:items-end">
          <div className="rounded-2xl border border-line bg-night-900/60 px-4 py-2.5 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Total quote value</p>
            <p className="font-display text-2xl font-bold text-aqua-200">{inr(data.total_amount)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {buyerCanAward && pendingOffers.length === 0 ? (
              <Button onClick={() => setAwardOpen(true)}>
                <Award className="h-4 w-4" /> Award this quotation
              </Button>
            ) : null}
            {myParty === "vendor" && data.can_revise ? (
              <LinkButton href={`/vendor/opportunities/${data.request_id}`} variant="secondary">
                <Pencil className="h-4 w-4" /> Revise quotation
              </LinkButton>
            ) : null}
            {vendorCanWithdraw ? (
              <Button variant="secondary" onClick={() => { setWithdrawOpen(true); setWithdrawReason(""); setWithdrawError(null); }}>
                <X className="h-4 w-4" /> Withdraw
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {data.status === "withdrawn" ? (
        <Alert tone="warning" className="mb-5" title="This quotation was withdrawn">
          {data.withdrawal_reason ? `Reason: ${data.withdrawal_reason}` : "The vendor withdrew this quotation."}
        </Alert>
      ) : null}
      {data.status === "accepted" && data.request ? (
        <Alert tone="success" className="mb-5" title="This quotation was awarded">
          The buyer accepted this offer. The purchase order and contract are managed in Orders.{" "}
          <Link href="/orders" className="font-semibold underline decoration-white/40 underline-offset-2">Go to orders</Link>
        </Alert>
      ) : null}
      {data.status === "not_selected" ? (
        <Alert tone="info" className="mb-5" title="Another quotation was selected">
          This quotation was not selected for award. You can still view its full history below.
        </Alert>
      ) : null}
      {data.status === "clarification_requested" && myParty === "vendor" ? (
        <Alert tone="warning" className="mb-5" title="The buyer requested clarification">
          Reply in the thread below or revise your quotation before the deadline.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        {/* Left column: quote contents */}
        <div className="space-y-6">
          <SectionCard
            title="Pricing breakdown"
            description="Amounts are computed and verified on the server. Every revision is preserved as an immutable version."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wider text-mist-500">
                    <th className="py-2 pr-3 font-semibold">Item</th>
                    <th className="py-2 pr-3 text-right font-semibold">Qty</th>
                    <th className="py-2 pr-3 text-right font-semibold">Unit price</th>
                    <th className="py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {data.items.map((item, idx) => (
                    <tr key={item.id ?? idx}>
                      <td className="py-2.5 pr-3 align-top">
                        <p className="font-medium text-mist-100">{item.description}</p>
                        <p className="text-[11px] text-mist-500">per {item.unit}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-right align-top text-mist-300">{num(item.quantity, 3)}</td>
                      <td className="py-2.5 pr-3 text-right align-top text-mist-300">{inr(item.unit_price)}</td>
                      <td className="py-2.5 text-right align-top font-semibold text-mist-100">
                        {item.amount !== undefined && item.amount !== null ? inr(item.amount) : inr(Math.round(Number(item.quantity) * Number(item.unit_price) * 100) / 100)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 ml-auto max-w-sm space-y-1.5 border-t border-line pt-4 text-sm">
              <div className="flex justify-between text-mist-300"><span>Items subtotal</span><span>{inr(data.items_subtotal)}</span></div>
              {data.negotiated_adjustment !== 0 ? (
                <div className="flex justify-between text-amber-200">
                  <span>Negotiated adjustment</span>
                  <span>{data.negotiated_adjustment > 0 ? "+" : ""}{inr(data.negotiated_adjustment)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-mist-300"><span>Taxable subtotal</span><span>{inr(data.subtotal)}</span></div>
              <div className="flex justify-between text-mist-300"><span>Tax ({data.tax_rate}%)</span><span>{inr(data.tax_amount)}</span></div>
              {data.transport_amount > 0 ? <div className="flex justify-between text-mist-300"><span>Transport</span><span>{inr(data.transport_amount)}</span></div> : null}
              {data.installation_amount > 0 ? <div className="flex justify-between text-mist-300"><span>Installation</span><span>{inr(data.installation_amount)}</span></div> : null}
              {data.other_charges_amount > 0 ? (
                <div className="flex justify-between text-mist-300">
                  <span>Other charges{data.other_charges_description ? ` (${data.other_charges_description})` : ""}</span>
                  <span>{inr(data.other_charges_amount)}</span>
                </div>
              ) : null}
              <div className="mt-2 flex justify-between border-t border-line pt-2.5 font-display text-base font-bold text-white">
                <span>Total</span>
                <span className="text-aqua-200">{inr(data.total_amount)}</span>
              </div>
            </div>
          </SectionCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Commercial terms">
              <div className="space-y-3.5">
                <DetailRow label="Delivery">{data.delivery_days} days from order acknowledgement</DetailRow>
                <DetailRow label="Warranty">
                  {data.warranty_months !== null && data.warranty_months !== undefined ? `${data.warranty_months} months` : "Not stated"}
                  {data.warranty_terms ? <span className="mt-1 block text-xs text-mist-400">{data.warranty_terms}</span> : null}
                </DetailRow>
                <DetailRow label="Payment terms">{data.payment_terms || "Not stated"}</DetailRow>
                <DetailRow label="Validity">{formatDate(data.validity_until)}</DetailRow>
                <DetailRow label="Submitted">{formatDate(data.submitted_at, true)}</DetailRow>
                {data.revised_at ? <DetailRow label="Last revised">{formatDate(data.revised_at, true)}</DetailRow> : null}
              </div>
            </SectionCard>

            <SectionCard title="Proposal & conditions">
              <div className="space-y-4 text-sm">
                {[
                  { label: "Technical proposal", value: data.technical_proposal },
                  { label: "Exclusions", value: data.exclusions },
                  { label: "Assumptions", value: data.assumptions },
                  { label: "Additional conditions", value: data.additional_conditions },
                ].map((block) => (
                  <div key={block.label}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">{block.label}</p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-mist-200">{block.value || <span className="italic text-mist-500">Not provided</span>}</p>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          {data.spec_compliance.length > 0 ? (
            <SectionCard title="Specification compliance" description="As reported by the vendor. Buyers should verify mandatory items before awarding.">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] uppercase tracking-wider text-mist-500">
                      <th className="py-2 pr-3 font-semibold">Specification</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 font-semibold">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {data.spec_compliance.map((entry, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pr-3 align-top font-medium text-mist-100">{entry.specification}</td>
                        <td className={cn("py-2.5 pr-3 align-top text-xs font-semibold", COMPLIANCE_TONE[entry.status] ?? "text-mist-300")}>
                          {COMPLIANCE_LABEL[entry.status] ?? entry.status}
                        </td>
                        <td className="py-2.5 align-top text-xs text-mist-400">{entry.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          ) : null}

          {data.attachments.length > 0 ? (
            <SectionCard title="Supporting documents">
              <div className="space-y-2">
                {data.attachments.map((att) => (
                  <AttachmentRow
                    key={att.id}
                    filename={att.filename}
                    size={att.size_bytes}
                    downloading={downloading === att.id}
                    onDownload={() => handleDownload(att.id)}
                    right={<Download className="h-3.5 w-3.5 text-mist-500" />}
                  />
                ))}
              </div>
            </SectionCard>
          ) : null}

          <SectionCard
            title="Version history"
            description="Immutable snapshots created each time the vendor submits a revision or accepts a negotiated adjustment."
            action={<Badge tone="slate"><History className="h-3 w-3" /> Current v{data.version_number}</Badge>}
          >
            {versionsQuery.isLoading ? (
              <p className="text-xs text-mist-500">Loading versions…</p>
            ) : (versionsQuery.data?.items ?? []).length === 0 ? (
              <p className="text-xs text-mist-500">No version history available.</p>
            ) : (
              <Timeline>
                {(versionsQuery.data?.items ?? []).map((version) => (
                  <div key={version.version_number}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">
                        Version {version.version_number}
                        {version.version_number === data.version_number ? <Badge tone="green" className="ml-2">Current</Badge> : null}
                      </p>
                      <span className="text-sm font-semibold text-aqua-200">{inr(version.total_amount)}</span>
                    </div>
                    {version.change_summary ? <p className="mt-1 text-xs text-mist-300">{version.change_summary}</p> : null}
                    <p className="mt-0.5 text-[11px] text-mist-500">{formatDate(version.created_at, true)}</p>
                  </div>
                ))}
              </Timeline>
            )}
          </SectionCard>
        </div>

        {/* Right column: negotiation */}
        <div className="space-y-6">
          <SectionCard
            title="Negotiation & messages"
            description={`Conversation between you and the ${otherParty.toLowerCase()}. Be clear and professional — every message is recorded.`}
            action={<Badge tone={neg.status === "open" ? "green" : "slate"}>{neg.status === "open" ? "Open" : neg.status === "agreed" ? "Agreed" : neg.status}</Badge>}
          >
            {/* Pending counter-offers */}
            {pendingOffers.length > 0 ? (
              <div className="mb-5 space-y-3">
                {pendingOffers.map((offer) => {
                  const mine = offer.proposed_by_party === myParty;
                  return (
                    <div key={offer.id} className="rounded-2xl border border-amber-400/30 bg-amber-400/[0.06] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-100">
                          <Handshake className="h-3.5 w-3.5" /> Counter-offer · {mine ? "Sent by you" : `From ${otherParty.toLowerCase()}`}
                        </p>
                        <span className="text-[11px] text-mist-500">{timeAgo(offer.created_at)}</span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-black/20 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider text-mist-500">Proposed taxable value</p>
                          <p className="mt-0.5 font-semibold text-white">{inr(offer.proposed_subtotal)}</p>
                        </div>
                        <div className="rounded-lg bg-black/20 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider text-mist-500">Resulting total</p>
                          <p className="mt-0.5 font-semibold text-aqua-200">{inr(offer.proposed_total_amount)}</p>
                        </div>
                        <div className="rounded-lg bg-black/20 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider text-mist-500">Delivery</p>
                          <p className="mt-0.5 font-semibold text-mist-100">{offer.delivery_days} days</p>
                        </div>
                        <div className="rounded-lg bg-black/20 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider text-mist-500">Warranty</p>
                          <p className="mt-0.5 font-semibold text-mist-100">{offer.warranty_months !== null && offer.warranty_months !== undefined ? `${offer.warranty_months} months` : "Unchanged"}</p>
                        </div>
                      </div>
                      {offer.payment_terms ? <p className="mt-2 text-xs text-mist-300"><span className="text-mist-500">Payment terms:</span> {offer.payment_terms}</p> : null}
                      {offer.message ? <p className="mt-2 rounded-lg bg-black/20 px-3 py-2 text-xs leading-relaxed text-mist-200">{offer.message}</p> : null}
                      <p className="mt-2 text-[11px] text-mist-500">Total assumes the current tax rate, transport, installation and other charges on this quotation.</p>
                      {mine ? (
                        <div className="mt-3">
                          <Button variant="secondary" size="sm" loading={respondMutation.isPending && respondMutation.variables?.offer.id === offer.id} onClick={() => respondMutation.mutate({ offer, action: "withdraw" })}>
                            Withdraw offer
                          </Button>
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => { setRespondingOffer(offer); setResponseMessage(""); }} loading={respondMutation.isPending}>
                            <Check className="h-3.5 w-3.5" /> Accept
                          </Button>
                          {!mine && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => respondMutation.mutate({ offer, action: "decline", message: "" })}
                              loading={respondMutation.isPending && respondMutation.variables?.action === "decline"}
                            >
                              <X className="h-3.5 w-3.5" /> Decline
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Messages */}
            <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
              {neg.messages.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
                  <MessageSquare className="mx-auto h-5 w-5 text-mist-500" />
                  <p className="mt-2 text-sm font-medium text-mist-200">No messages yet</p>
                  <p className="mt-1 text-xs text-mist-500">Ask a question, request clarification or discuss terms before awarding.</p>
                </div>
              ) : (
                neg.messages.map((msg) => {
                  const mine = msg.sender_party === myParty;
                  return (
                    <div key={msg.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                      <div className={cn("max-w-[88%] rounded-2xl border px-4 py-2.5", mine ? "border-brand-400/30 bg-brand-500/[0.12]" : "border-line bg-night-900/70")}>
                        <div className="mb-1 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-wider text-mist-500">
                          <span className="font-semibold text-mist-300">{mine ? "You" : msg.sender_name || otherParty}</span>
                          {msg.kind === "clarification" ? <Badge tone="amber">Clarification</Badge> : null}
                          {msg.kind === "response" ? <Badge tone="aqua">Response</Badge> : null}
                          {msg.is_ai_drafted ? <Badge tone="violet"><Bot className="h-2.5 w-2.5" /> AI-drafted</Badge> : null}
                          <span>{timeAgo(msg.created_at)}</span>
                        </div>
                        <p className="whitespace-pre-line text-sm leading-relaxed text-mist-100">{msg.body}</p>
                        {msg.attachment ? (
                          <button
                            type="button"
                            onClick={() => handleDownload(msg.attachment!.id)}
                            disabled={downloading === msg.attachment.id}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-line bg-black/20 px-2.5 py-1 text-[11px] font-medium text-aqua-200 transition hover:border-brand-400/50"
                          >
                            <FileText className="h-3 w-3" /> {msg.attachment.filename}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* History of closed counter-offers */}
            {historyOffers.length > 0 ? (
              <details className="mt-4 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                <summary className="cursor-pointer text-xs font-semibold text-mist-300">
                  Counter-offer history ({historyOffers.length})
                </summary>
                <div className="mt-3 space-y-2.5">
                  {historyOffers.map((offer) => (
                    <div key={offer.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-mist-400">
                      <span>
                        {offer.proposed_by_party === "buyer" ? "Buyer" : "Vendor"} proposed {inr(offer.proposed_subtotal)} taxable ({inr(offer.proposed_total_amount)} total), {offer.delivery_days} days
                      </span>
                      <Badge tone={offer.status === "accepted" ? "green" : offer.status === "declined" ? "rose" : "slate"}>{offer.status}</Badge>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}

            {/* Composer */}
            {negotiable ? (
              <div className="mt-5 border-t border-line pt-4">
                {aiNote ? <p className="mb-2 text-[11px] leading-relaxed text-aqua-200/90">{aiNote}</p> : null}
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={messageKind}
                      onChange={(e) => setMessageKind(e.target.value as typeof messageKind)}
                      className="h-9 w-auto py-1.5 text-xs"
                      aria-label="Message type"
                    >
                      <option value="message">Message</option>
                      {myParty === "buyer" ? <option value="clarification">Clarification request</option> : null}
                      <option value="response">Response</option>
                    </Select>
                    {aiDrafted ? <Badge tone="violet"><Bot className="h-3 w-3" /> AI-drafted — review before sending</Badge> : null}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setAiOpen((v) => !v)}>
                    <Sparkles className="h-3.5 w-3.5 text-aqua-300" /> {aiOpen ? "Close assistant" : "Draft with AI"}
                  </Button>
                </div>

                {aiOpen ? (
                  <div className="mb-3 space-y-3 rounded-xl border border-aqua-400/25 bg-aqua-400/[0.05] p-3.5">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="What do you want to say?" htmlFor="ai-intent">
                        <Select id="ai-intent" value={aiIntent} onChange={(e) => setAiIntent(e.target.value)}>
                          {INTENTS.filter((i) => myParty === "buyer" || i.value !== "clarification").map((i) => (
                            <option key={i.value} value={i.value}>{i.label}</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Key points to include" htmlFor="ai-notes" hint="Optional — facts you want mentioned">
                        <Input id="ai-notes" placeholder="e.g. delivery to two Mumbai sites, 21 days" value={aiNotes} onChange={(e) => setAiNotes(e.target.value)} />
                      </Field>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-mist-500">AI only drafts text from this quotation&apos;s facts. You review and edit it before anything is sent.</p>
                      <Button size="sm" loading={aiLoading} onClick={draftWithAI}>
                        <Bot className="h-3.5 w-3.5" /> Generate draft
                      </Button>
                    </div>
                  </div>
                ) : null}

                <Textarea
                  rows={3}
                  placeholder={`Write a message to the ${otherParty.toLowerCase()}…`}
                  value={messageBody}
                  onChange={(e) => { setMessageBody(e.target.value); if (aiDrafted) setAiDrafted(false); }}
                  aria-label="Message"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pendingOffers.length > 0}
                    onClick={() => openCounterOffer()}
                    title={pendingOffers.length > 0 ? "Resolve the pending counter-offer first" : undefined}
                  >
                    <Handshake className="h-3.5 w-3.5" /> Propose counter-offer
                  </Button>
                  <Button
                    size="sm"
                    loading={sendMessage.isPending}
                    disabled={!messageBody.trim()}
                    onClick={() => sendMessage.mutate({ body: messageBody.trim(), kind: messageKind, attachment_ids: [], ai_drafted: aiDrafted })}
                  >
                    <Send className="h-3.5 w-3.5" /> Send message
                  </Button>
                </div>
                {pendingOffers.length > 0 ? (
                  <p className="mt-2 text-[11px] text-amber-200/80">A counter-offer is pending. Accept, decline or withdraw it before sending a new one.</p>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5 text-xs text-mist-500">
                Negotiation is closed for this quotation. You can still read the history.
              </p>
            )}
          </SectionCard>

          {myParty === "buyer" && !activeQuote && data.status !== "withdrawn" && data.status !== "accepted" ? (
            <Alert tone="info" title="Decision recorded">
              This quotation is {data.status.replace(/_/g, " ")}. The audit trail is preserved for both parties.
            </Alert>
          ) : null}
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-mist-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ONVORA is a procurement platform, not a party to your contract. Verify specifications and terms before awarding. Legal review of the generated contract is recommended.
          </p>
        </div>
      </div>

      {/* Counter-offer modal */}
      <Modal
        open={counterOpen}
        onClose={() => setCounterOpen(false)}
        title="Propose a counter-offer"
        description="Enter the new taxable value (sum of line items before tax). The resulting totals are computed by the server using this quotation's existing tax rate and charges."
        size="lg"
      >
        <form onSubmit={submitCounter} className="space-y-4" noValidate>
          {counterError ? <Alert tone="danger">{counterError}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Proposed taxable value (₹)" htmlFor="co-subtotal" required hint={`Current taxable value: ${inr(data.subtotal)}`}>
              <Input id="co-subtotal" inputMode="decimal" value={counterForm.proposed_subtotal} onChange={(e) => setCounterForm((p) => ({ ...p, proposed_subtotal: e.target.value }))} />
            </Field>
            <Field label="Delivery days" htmlFor="co-days" required hint={`Current: ${data.delivery_days} days`}>
              <Input id="co-days" inputMode="numeric" value={counterForm.delivery_days} onChange={(e) => setCounterForm((p) => ({ ...p, delivery_days: e.target.value.replace(/\D/g, "").slice(0, 4) }))} />
            </Field>
            <Field label="Warranty months" htmlFor="co-warranty" hint="Leave blank to keep current warranty">
              <Input id="co-warranty" inputMode="numeric" value={counterForm.warranty_months} onChange={(e) => setCounterForm((p) => ({ ...p, warranty_months: e.target.value.replace(/\D/g, "").slice(0, 3) }))} />
            </Field>
            <Field label="Payment terms" htmlFor="co-payment">
              <Input id="co-payment" value={counterForm.payment_terms} onChange={(e) => setCounterForm((p) => ({ ...p, payment_terms: e.target.value }))} />
            </Field>
          </div>
          <Field label="Message to the other party" htmlFor="co-message">
            <Textarea id="co-message" rows={2} placeholder="Explain the rationale for your offer." value={counterForm.message} onChange={(e) => setCounterForm((p) => ({ ...p, message: e.target.value }))} />
          </Field>
          <p className="text-[11px] leading-relaxed text-mist-500">
            If accepted by the other party, the quotation is revised to this value with a negotiated adjustment and a new immutable version. Accepting a counter-offer requires the request to still be open for negotiation.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCounterOpen(false)} disabled={counterMutation.isPending}>Cancel</Button>
            <Button type="submit" loading={counterMutation.isPending}><Handshake className="h-4 w-4" /> Send counter-offer</Button>
          </div>
        </form>
      </Modal>

      {/* Accept counter-offer dialog */}
      <Modal
        open={Boolean(respondingOffer)}
        onClose={() => setRespondingOffer(null)}
        title="Accept counter-offer?"
        description="Accepting revises the quotation to the proposed value. This creates a new immutable version and updates delivery/terms where provided."
        size="md"
      >
        {respondingOffer ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-mist-500">New taxable value</p>
                <p className="mt-0.5 font-semibold text-white">{inr(respondingOffer.proposed_subtotal)}</p>
              </div>
              <div className="rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-mist-500">New total</p>
                <p className="mt-0.5 font-semibold text-aqua-200">{inr(respondingOffer.proposed_total_amount)}</p>
              </div>
              <div className="rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-mist-500">Delivery</p>
                <p className="mt-0.5 font-semibold text-white">{respondingOffer.delivery_days} days</p>
              </div>
              <div className="rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-mist-500">Warranty</p>
                <p className="mt-0.5 font-semibold text-white">{respondingOffer.warranty_months !== null && respondingOffer.warranty_months !== undefined ? `${respondingOffer.warranty_months} months` : "Unchanged"}</p>
              </div>
            </div>
            <Field label="Optional message" htmlFor="accept-msg">
              <Textarea id="accept-msg" rows={2} placeholder="e.g. Agreed — please proceed at this price." value={responseMessage} onChange={(e) => setResponseMessage(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRespondingOffer(null)} disabled={respondMutation.isPending}>Cancel</Button>
              <Button
                loading={respondMutation.isPending}
                onClick={() => respondMutation.mutate({ offer: respondingOffer, action: "accept", message: responseMessage })}
              >
                <Check className="h-4 w-4" /> Accept counter-offer
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Award confirm */}
      <ConfirmDialog
        open={awardOpen}
        onClose={() => setAwardOpen(false)}
        onConfirm={() => awardMutation.mutate()}
        title="Award this quotation?"
        description={
          <>
            You are about to award <strong className="text-white">{data.request?.title}</strong> to{" "}
            <strong className="text-white">{data.vendor?.display_name}</strong> for{" "}
            <strong className="text-aqua-200">{inr(data.total_amount)}</strong>. This creates a purchase order and a
            contract for e-signature, and marks other quotations as not selected. This action cannot be undone from the
            platform.
          </>
        }
        confirmLabel="Award & create PO"
        tone="primary"
        loading={awardMutation.isPending}
      />

      {/* Withdraw modal */}
      <Modal
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title="Withdraw quotation"
        description="Withdrawing notifies the buyer and removes your offer from consideration. It cannot be undone; you can only submit a fresh quotation if the requirement is still open."
        size="md"
      >
        <div className="space-y-4">
          {withdrawError ? <Alert tone="danger">{withdrawError}</Alert> : null}
          <Field label="Reason for withdrawal" htmlFor="withdraw-reason" required>
            <Textarea id="withdraw-reason" rows={3} placeholder="e.g. Stock unavailable at the quoted price." value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setWithdrawOpen(false)} disabled={withdrawMutation.isPending}>Cancel</Button>
            <Button variant="danger" loading={withdrawMutation.isPending} disabled={withdrawReason.trim().length < 3} onClick={() => withdrawMutation.mutate(withdrawReason.trim())}>
              Withdraw quotation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
