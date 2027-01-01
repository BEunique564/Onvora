"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Download,
  MapPin,
  MessageSquare,
  Pencil,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { QuoteForm } from "@/components/quote-form";
import {
  Alert,
  AttachmentRow,
  Badge,
  Button,
  DetailRow,
  ErrorState,
  LinkButton,
  LoadingBlock,
  ProgressBar,
  SectionCard,
  StatusBadge,
} from "@/components/ui";
import { api, downloadDocument, errorMessage } from "@/lib/api";
import { deadlineLabel, formatDate, inr, num } from "@/lib/format";
import type { OpportunityDetail, Quotation } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

export default function VendorOpportunityDetailPage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <OpportunityDetailView />
      </AppShell>
    </RequireAuth>
  );
}

function OpportunityDetailView() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [showQuoteForm, setShowQuoteForm] = useState(false);
  const [revising, setRevising] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["opportunity", id],
    queryFn: () => api<OpportunityDetail>(`/opportunities/${id}`),
    enabled: Boolean(id),
  });

  const inviteMutation = useMutation({
    mutationFn: (accept: boolean) =>
      api(`/opportunities/${id}/invitation/${accept ? "accept" : "decline"}`, { method: "POST" }),
    onSuccess: (_, accept) => {
      toast.success(accept ? "Invitation accepted" : "Invitation declined", accept ? "You can submit your quotation below." : "The buyer has been notified.");
      queryClient.invalidateQueries({ queryKey: ["opportunity", id] });
      queryClient.invalidateQueries({ queryKey: ["opportunities"] });
    },
    onError: (err) => toast.error("Could not respond to invitation", errorMessage(err)),
  });

  if (query.isLoading) return <LoadingBlock label="Loading opportunity…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Opportunity not found."} onRetry={() => query.refetch()} />;
  }

  const data = query.data;
  const req = data.request;
  const quote: Quotation | null = data.my_quote;
  const invStatus = data.invitation?.status;
  const pendingInvitation = invStatus === "invited" || invStatus === "viewed";
  const open = req.status === "open" && !data.deadline_passed;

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

  function onQuoteSaved(saved: Quotation) {
    setShowQuoteForm(false);
    setRevising(false);
    if (saved.id) {
      queryClient.invalidateQueries({ queryKey: ["opportunity", id] });
      queryClient.invalidateQueries({ queryKey: ["opportunities"] });
      queryClient.invalidateQueries({ queryKey: ["quotations"] });
      router.push(`/quotes/${saved.id}`);
    }
  }

  return (
    <div>
      <Link href="/vendor/opportunities" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-mist-400 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to opportunities
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
              {req.reference_code} · {req.category?.name ?? "Uncategorised"} · {req.request_type.toUpperCase()} · {req.procurement_kind}
            </p>
            <StatusBadge status={req.status} />
            {pendingInvitation ? <Badge tone="amber">Direct invitation</Badge> : null}
            {req.urgency === "urgent" ? <Badge tone="rose">Urgent</Badge> : null}
            {req.recurring ? <Badge tone="violet">Recurring</Badge> : null}
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">{req.title}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="h-3.5 w-3.5" />
              {open ? `Quotes close ${deadlineLabel(req.quotation_deadline)} (${formatDate(req.quotation_deadline, true)})` : data.deadline_passed ? "Quotation deadline passed" : `Status: ${req.status}`}
            </span>
            {req.delivery_location_city ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> {req.delivery_location_city}{req.delivery_location_state ? `, ${req.delivery_location_state}` : ""}
              </span>
            ) : null}
            {req.organisation ? <span>Buyer: {req.organisation.name}</span> : null}
          </p>
        </div>
        {data.match ? (
          <div className="w-full max-w-xs shrink-0 rounded-2xl border border-line bg-night-900/60 p-4">
            <div className="flex items-center justify-between">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-400">
                <Sparkles className="h-3.5 w-3.5 text-aqua-300" /> Your match
              </p>
              <span className={`font-display text-xl font-bold ${data.match.score >= 70 ? "text-emerald-300" : data.match.score >= 45 ? "text-brand-200" : "text-mist-300"}`}>
                {Math.round(data.match.score)}%
              </span>
            </div>
            <ProgressBar value={data.match.score} tone={data.match.score >= 70 ? "green" : "brand"} className="mt-2" />
            <p className="mt-2 text-[11px] text-mist-500">
              {Math.round(data.match.data_completeness)}% of scoring weight had evidence in your profile.
            </p>
            {data.match.completeness_note ? <p className="mt-1.5 text-[11px] leading-relaxed text-amber-200/90">{data.match.completeness_note}</p> : null}
            <p className="mt-2 text-[10px] leading-relaxed text-mist-500">{data.match.disclaimer}</p>
          </div>
        ) : null}
      </div>

      {/* Invitation banner */}
      {data.invitation ? (
        <Alert
          tone={invStatus === "declined" ? "warning" : invStatus === "accepted" ? "success" : "info"}
          className="mb-5"
          title={
            invStatus === "accepted"
              ? "You accepted this invitation"
              : invStatus === "declined"
                ? "You declined this invitation"
                : invStatus === "withdrawn"
                  ? "Invitation withdrawn"
                  : "You have been invited to quote"
          }
          action={
            pendingInvitation ? (
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button size="sm" loading={inviteMutation.isPending && inviteMutation.variables === true} onClick={() => inviteMutation.mutate(true)}>
                  <Check className="h-3.5 w-3.5" /> Accept
                </Button>
                <Button size="sm" variant="secondary" loading={inviteMutation.isPending && inviteMutation.variables === false} onClick={() => inviteMutation.mutate(false)}>
                  <X className="h-3.5 w-3.5" /> Decline
                </Button>
              </div>
            ) : undefined
          }
        >
          {data.invitation.message ? <span className="block">&ldquo;{data.invitation.message}&rdquo;</span> : null}
          <span className="block text-xs opacity-80">Invited {formatDate(data.invitation.created_at, true)}. Accepting lets the buyer know you intend to quote; it does not commit you to submit an offer.</span>
        </Alert>
      ) : null}

      {!open ? (
        <Alert tone={req.status === "awarded" ? "info" : "warning"} className="mb-5" title={req.status === "awarded" ? "This requirement has been awarded" : "Quoting is closed for this requirement"}>
          {req.status === "awarded"
            ? "The buyer has awarded this requirement. Only the awarded vendor can proceed to the purchase order."
            : "The quotation deadline has passed or the buyer has stopped accepting quotes. Your existing quote, if any, is still available below."}
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <div className="space-y-6">
          {/* Requirement overview */}
          <SectionCard title="Requirement overview">
            <p className="whitespace-pre-line text-sm leading-relaxed text-mist-200">{req.description}</p>
            <div className="mt-5 grid gap-x-6 gap-y-4 border-t border-line pt-5 sm:grid-cols-2">
              <DetailRow label="Quantity">{num(req.quantity)} {req.unit}</DetailRow>
              <DetailRow label="Procurement type">{req.procurement_kind === "service" ? "Service" : "Product"}</DetailRow>
              <DetailRow label="Delivery location">
                {req.delivery_location_city || "—"}{req.delivery_location_state ? `, ${req.delivery_location_state}` : ""}
              </DetailRow>
              <DetailRow label="Required by">{req.required_by_date ? formatDate(req.required_by_date) : "Not specified"}</DetailRow>
              <DetailRow label="Expected delivery window">{req.delivery_days ? `${req.delivery_days} days` : "Not specified"}</DetailRow>
              <DetailRow label="Budget">
                {req.budget && req.budget.visibility !== "hidden" && (req.budget.min !== null || req.budget.max !== null)
                  ? req.budget.min !== null && req.budget.max !== null && req.budget.min !== req.budget.max
                    ? `${inr(req.budget.min)} – ${inr(req.budget.max)}`
                    : inr(req.budget.max ?? req.budget.min)
                  : req.budget?.visibility === "hidden"
                    ? "Hidden by buyer"
                    : "Not disclosed"}
              </DetailRow>
              <DetailRow label="Quotation deadline">{formatDate(req.quotation_deadline, true)}</DetailRow>
              <DetailRow label="Bidding mode">{req.bidding_mode === "sealed" ? "Sealed bids" : "Open bidding"}</DetailRow>
            </div>
          </SectionCard>

          {data.specs.length > 0 ? (
            <SectionCard title="Technical specifications" description="Report compliance against each of these in your quotation.">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] uppercase tracking-wider text-mist-500">
                      <th className="py-2 pr-3 font-semibold">Specification</th>
                      <th className="py-2 pr-3 font-semibold">Requested value</th>
                      <th className="py-2 font-semibold">Requirement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {data.specs.map((spec, i) => (
                      <tr key={spec.id ?? i}>
                        <td className="py-2.5 pr-3 align-top font-medium text-mist-100">{spec.name}</td>
                        <td className="py-2.5 pr-3 align-top text-mist-300">{spec.value || "—"}{spec.unit ? ` ${spec.unit}` : ""}</td>
                        <td className="py-2.5 align-top text-xs text-mist-400">{spec.is_required ? <Badge tone="rose">Mandatory</Badge> : "Preferred"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          ) : null}

          {data.attachments.length === 0 ? (
            <Alert tone="info" title="Need more detail?">
              If anything in this requirement is unclear, accept the invitation (if invited) and use the quotation thread to ask the buyer a clarification question.
            </Alert>
          ) : null}
        </div>

        {/* Right column: quote action */}
        <div className="space-y-6">
          {quote ? (
            <SectionCard
              title="Your quotation"
              action={<StatusBadge status={quote.status} />}
              description={`Version ${quote.version_number} · ${quote.currency}`}
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between rounded-xl border border-line bg-night-900/50 px-4 py-3">
                  <span className="text-xs text-mist-400">Total quote value</span>
                  <span className="font-display text-xl font-bold text-aqua-200">{inr(quote.total_amount)}</span>
                </div>
                <DetailRow label="Items subtotal">{inr(quote.items_subtotal)}</DetailRow>
                {quote.negotiated_adjustment !== 0 ? <DetailRow label="Negotiated adjustment">{inr(quote.negotiated_adjustment)}</DetailRow> : null}
                <DetailRow label="Tax ({quote.tax_rate}%)">{inr(quote.tax_amount)}</DetailRow>
                <DetailRow label="Delivery">{quote.delivery_days} days</DetailRow>
                <DetailRow label="Valid until">{formatDate(quote.validity_until)}</DetailRow>
                {quote.warranty_months !== null && quote.warranty_months !== undefined ? <DetailRow label="Warranty">{quote.warranty_months} months</DetailRow> : null}
                {quote.submitted_at ? <DetailRow label="Submitted">{formatDate(quote.submitted_at, true)}</DetailRow> : null}
                {quote.revised_at ? <DetailRow label="Last revised">{formatDate(quote.revised_at, true)}</DetailRow> : null}
              </div>
              {quote.status === "withdrawn" && quote.withdrawal_reason ? (
                <Alert tone="warning" className="mt-4" title="Withdrawn">{quote.withdrawal_reason}</Alert>
              ) : null}
              {quote.status === "clarification_requested" ? (
                <Alert tone="info" className="mt-4" title="Buyer requested clarification">Open the quotation thread to respond or revise your offer.</Alert>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <LinkButton href={`/quotes/${quote.id}`} size="sm">
                  <MessageSquare className="h-3.5 w-3.5" /> Open quote & messages
                </LinkButton>
                {data.can_revise && !revising ? (
                  <Button variant="secondary" size="sm" onClick={() => setRevising(true)}>
                    <Pencil className="h-3.5 w-3.5" /> Revise quotation
                  </Button>
                ) : null}
              </div>
            </SectionCard>
          ) : null}

          {!quote || quote.status === "withdrawn" ? (
            open ? (
              <SectionCard
                title={showQuoteForm ? "Submit your quotation" : "Ready to quote?"}
                description={showQuoteForm ? "Price every line honestly and state your delivery, validity and terms." : "Prepare a clear, itemised offer. You can revise it any time before the deadline."}
              >
                {!showQuoteForm ? (
                  <>
                    {data.can_quote ? (
                      <div className="space-y-4">
                        <ul className="space-y-2 text-xs leading-relaxed text-mist-300">
                          <li className="flex gap-2"><ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-aqua-300" /> Itemise your price — goods, tax, freight and installation separately.</li>
                          <li className="flex gap-2"><ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-aqua-300" /> Report compliance against each buyer specification.</li>
                          <li className="flex gap-2"><ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-aqua-300" /> Keep your validity date realistic — quotes are binding offers while valid.</li>
                        </ul>
                        <Button size="lg" className="w-full" onClick={() => setShowQuoteForm(true)}>
                          <Send className="h-4 w-4" /> Prepare quotation
                        </Button>
                      </div>
                    ) : (
                      <p className="text-sm text-mist-400">You cannot quote on this requirement at the moment.</p>
                    )}
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-mist-500">Fill in the form below to submit your offer.</p>
                    <Button variant="ghost" size="sm" onClick={() => setShowQuoteForm(false)}>
                      <ArrowLeft className="h-3.5 w-3.5" /> Hide form
                    </Button>
                  </div>
                )}
              </SectionCard>
            ) : null
          ) : null}

          {/* Match breakdown */}
          {data.match ? (
            <SectionCard title="How your match was scored" description={`Score version ${data.match.score_version} · ${Math.round(data.match.data_completeness)}% data completeness`}>
              <div className="space-y-3">
                {data.match.breakdown.map((criterion) => (
                  <div key={criterion.key}>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-mist-100">{criterion.label}</span>
                      <span className="text-mist-400">
                        {criterion.score === null || criterion.score === undefined ? "Unknown" : `${Math.round(criterion.score)} / 100`} · weight {criterion.weight}
                      </span>
                    </div>
                    <ProgressBar
                      value={criterion.score ?? 0}
                      tone={criterion.score === null || criterion.score === undefined ? "amber" : criterion.score >= 70 ? "green" : criterion.score >= 40 ? "brand" : "rose"}
                      className="mt-1.5"
                    />
                    <p className="mt-1 text-[11px] leading-relaxed text-mist-500">{criterion.reason}</p>
                  </div>
                ))}
              </div>
            </SectionCard>
          ) : null}

          {data.attachments.length > 0 ? (
            <SectionCard title="Buyer attachments">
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
        </div>
      </div>

      {/* Quote form below the fold for comfortable editing */}
      {open && (showQuoteForm || revising) && (data.can_quote || data.can_revise) ? (
        <div id="quote-form" className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="eyebrow">{revising ? "Revise quotation" : "New quotation"}</p>
              <h2 className="mt-1 font-display text-xl font-bold text-white">{revising ? `Version ${(quote?.version_number ?? 1) + 1} of your offer` : "Your itemised offer"}</h2>
              <p className="mt-1 text-xs text-mist-400">
                {revising ? "Earlier versions stay in the buyer's version history. Your change summary explains what moved." : "Nothing is shared with the buyer until you submit."}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => { setShowQuoteForm(false); setRevising(false); }}>
              <X className="h-3.5 w-3.5" /> Close
            </Button>
          </div>
          <QuoteForm
            requestId={id}
            quotationId={revising && quote ? quote.id : undefined}
            currency={req.budget?.currency || "INR"}
            specs={data.specs}
            requestQuantity={req.quantity}
            requestUnit={req.unit}
            initial={revising ? quote ?? undefined : undefined}
            onSaved={onQuoteSaved}
            onCancel={() => { setShowQuoteForm(false); setRevising(false); }}
            submitLabel={revising ? "Submit revision" : "Submit quotation"}
          />
        </div>
      ) : null}
    </div>
  );
}
