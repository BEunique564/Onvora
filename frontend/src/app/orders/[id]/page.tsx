"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  FileSignature,
  FileText,
  Plus,
  Receipt,
  Scale,
  Star,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DetailRow,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  SectionCard,
  Select,
  StatusBadge,
  Textarea,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { cn, formatDate, futureDateInput, inr, timeAgo } from "@/lib/format";
import { DISPUTE_CATEGORIES, PAYMENT_METHODS } from "@/lib/status";
import type { Invoice, Milestone, OrderDetail, Payment } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

export default function OrderDetailPage() {
  return (
    <RequireAuth roles={["buyer", "vendor"]}>
      <AppShell>
        <OrderDetailView />
      </AppShell>
    </RequireAuth>
  );
}

function OrderDetailView() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const toast = useToast();
  const queryClient = useQueryClient();

  // Modal state ------------------------------------------------------------
  const [ackOpen, setAckOpen] = useState(false);

  const [signOpen, setSignOpen] = useState(false);
  const [signAgreed, setSignAgreed] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  const [addMsOpen, setAddMsOpen] = useState(false);
  const [msTitle, setMsTitle] = useState("");
  const [msDescription, setMsDescription] = useState("");
  const [msDue, setMsDue] = useState("");
  const [msError, setMsError] = useState<string | null>(null);

  const [msAction, setMsAction] = useState<{ milestone: Milestone; status: "in_progress" | "completed" } | null>(null);
  const [msNotes, setMsNotes] = useState("");
  const [msActionError, setMsActionError] = useState<string | null>(null);
  const [confirmMs, setConfirmMs] = useState<Milestone | null>(null);

  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invDue, setInvDue] = useState("");
  const [invNotes, setInvNotes] = useState("");
  const [invError, setInvError] = useState<string | null>(null);

  const [payTarget, setPayTarget] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("bank_transfer");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payError, setPayError] = useState<string | null>(null);

  const [confirmPay, setConfirmPay] = useState<{ payment: Payment; invoiceNumber: string } | null>(null);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeCategory, setDisputeCategory] = useState("delivery_delay");
  const [disputeTitle, setDisputeTitle] = useState("");
  const [disputeDescription, setDisputeDescription] = useState("");
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const [withdrawOpen, setWithdrawOpen] = useState(false);

  // Query ------------------------------------------------------------------
  const query = useQuery({
    queryKey: ["order", id],
    queryFn: () => api<OrderDetail>(`/orders/${id}`),
    enabled: Boolean(id),
  });
  const order = query.data;

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["order", id] });
    queryClient.invalidateQueries({ queryKey: ["orders"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard", "buyer"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard", "vendor"] });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  }

  // Mutations --------------------------------------------------------------
  const acknowledge = useMutation({
    mutationFn: () => api<OrderDetail>(`/orders/${id}/acknowledge`, { method: "POST" }),
    onSuccess: () => {
      setAckOpen(false);
      toast.success("Order acknowledged", "The buyer has been notified that you accepted this purchase order.");
      invalidate();
    },
    onError: (err) => toast.error("Could not acknowledge order", errorMessage(err)),
  });

  const sign = useMutation({
    mutationFn: (contractId: string) => api(`/contracts/${contractId}/sign`, { method: "POST" }),
    onSuccess: () => {
      setSignOpen(false);
      setSignAgreed(false);
      setSignError(null);
      toast.success("Contract signed", "Your signature has been recorded. The contract becomes active once both parties sign.");
      invalidate();
    },
    onError: (err) => {
      const message = errorMessage(err);
      setSignError(message);
      toast.error("Could not sign contract", message);
    },
  });

  const addMilestone = useMutation({
    mutationFn: (payload: { title: string; description: string | null; due_date: string | null }) =>
      api(`/orders/${id}/milestones`, { method: "POST", body: payload }),
    onSuccess: () => {
      setAddMsOpen(false);
      setMsTitle("");
      setMsDescription("");
      setMsDue("");
      setMsError(null);
      toast.success("Milestone added", "The new delivery milestone is now part of this order.");
      invalidate();
    },
    onError: (err) => setMsError(errorMessage(err)),
  });

  const updateMilestone = useMutation({
    mutationFn: ({ milestoneId, status, notes }: { milestoneId: string; status: "in_progress" | "completed"; notes: string | null }) =>
      api<Milestone>(`/milestones/${milestoneId}/update`, { method: "POST", body: { status, notes } }),
    onSuccess: (_, vars) => {
      setMsAction(null);
      setMsNotes("");
      setMsActionError(null);
      toast.success(vars.status === "completed" ? "Milestone marked complete" : "Milestone started", vars.status === "completed" ? "The buyer has been asked to review and confirm receipt." : "Progress has been recorded on this milestone.");
      invalidate();
    },
    onError: (err) => setMsActionError(errorMessage(err)),
  });

  const confirmMilestone = useMutation({
    mutationFn: (milestoneId: string) => api<{ milestone: Milestone; order_completed: boolean }>(`/milestones/${milestoneId}/confirm`, { method: "POST" }),
    onSuccess: (res) => {
      setConfirmMs(null);
      toast.success(
        res.order_completed ? "Order completed" : "Milestone confirmed",
        res.order_completed ? "All delivery milestones are confirmed. The purchase order is now complete — you can leave a review." : "The vendor has been notified that this milestone was accepted.",
      );
      invalidate();
    },
    onError: (err) => toast.error("Could not confirm milestone", errorMessage(err)),
  });

  const createInvoice = useMutation({
    mutationFn: (payload: { due_date: string | null; notes: string | null }) =>
      api<Invoice>(`/orders/${id}/invoices`, { method: "POST", body: payload }),
    onSuccess: () => {
      setInvoiceOpen(false);
      setInvDue("");
      setInvNotes("");
      setInvError(null);
      toast.success("Invoice raised", "The buyer has been notified and can now record a payment.");
      invalidate();
    },
    onError: (err) => setInvError(errorMessage(err)),
  });

  const recordPayment = useMutation({
    mutationFn: ({ invoiceId, amount, method, reference, notes }: { invoiceId: string; amount: string; method: string; reference: string; notes: string | null }) =>
      api(`/invoices/${invoiceId}/payments`, { method: "POST", body: { amount, method, reference, notes } }),
    onSuccess: () => {
      setPayTarget(null);
      toast.success("Payment recorded", "The vendor has been asked to confirm receipt. The payment counts toward the invoice balance.");
      invalidate();
    },
    onError: (err) => setPayError(errorMessage(err)),
  });

  const confirmPayment = useMutation({
    mutationFn: (paymentId: string) => api(`/payments/${paymentId}/confirm`, { method: "POST" }),
    onSuccess: () => {
      setConfirmPay(null);
      toast.success("Payment confirmed", "The buyer has been notified. The invoice status has been updated.");
      invalidate();
    },
    onError: (err) => toast.error("Could not confirm payment", errorMessage(err)),
  });

  const createReview = useMutation({
    mutationFn: (payload: { rating: number; title: string; comment: string }) =>
      api(`/orders/${id}/review`, { method: "POST", body: payload }),
    onSuccess: () => {
      setReviewOpen(false);
      setReviewRating(0);
      setReviewTitle("");
      setReviewComment("");
      setReviewError(null);
      toast.success("Review published", "Your review now appears on the vendor's public profile.");
      invalidate();
    },
    onError: (err) => setReviewError(errorMessage(err)),
  });

  const createDispute = useMutation({
    mutationFn: (payload: { purchase_order_id: string; category: string; title: string; description: string }) =>
      api(`/disputes`, { method: "POST", body: payload }),
    onSuccess: () => {
      setDisputeOpen(false);
      setDisputeCategory("delivery_delay");
      setDisputeTitle("");
      setDisputeDescription("");
      setDisputeError(null);
      toast.success("Dispute raised", "The other party and ONVORA support have been notified. You can track it under Disputes.");
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["disputes"] });
    },
    onError: (err) => setDisputeError(errorMessage(err)),
  });

  const withdrawDispute = useMutation({
    mutationFn: (disputeId: string) => api(`/disputes/${disputeId}/withdraw`, { method: "POST" }),
    onSuccess: () => {
      setWithdrawOpen(false);
      toast.success("Dispute withdrawn", "The dispute has been closed as withdrawn.");
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["disputes"] });
    },
    onError: (err) => toast.error("Could not withdraw dispute", errorMessage(err)),
  });

  // Render -----------------------------------------------------------------
  if (query.isLoading) return <LoadingBlock label="Loading order…" />;
  if (query.isError || !order) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Order not found."} onRetry={() => query.refetch()} />;
  }

  const po = order.purchase_order;
  const contract = order.contract;
  const cap = order.capabilities;
  const isBuyer = order.my_party === "buyer";
  const counterparty = isBuyer ? po.vendor?.display_name : po.organisation?.name;
  const closed = po.status === "completed" || po.status === "cancelled";
  const hasUnconfirmedComplete = order.milestones.some((m) => m.status === "completed" && !m.confirmed_by_buyer_at);
  const requestHref = isBuyer ? `/requirements/${po.request_id}` : `/vendor/opportunities/${po.request_id}`;
  const pendingVendorPayments = order.invoices.reduce(
    (count, inv) => count + inv.payments.filter((p) => p.status === "recorded").length,
    0,
  );

  function openPayModal(invoice: Invoice) {
    setPayTarget(invoice);
    setPayAmount(invoice.balance_due > 0 ? String(invoice.balance_due) : "");
    setPayMethod("bank_transfer");
    setPayRef("");
    setPayNotes("");
    setPayError(null);
  }

  function openUpdateMilestone(milestone: Milestone, status: "in_progress" | "completed") {
    setMsAction({ milestone, status });
    setMsNotes(milestone.notes ?? "");
    setMsActionError(null);
  }

  return (
    <div>
      <Link href="/orders" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-mist-400 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to orders
      </Link>

      {/* Header */}
      <div className="mb-6 flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
            {po.po_number} · Purchase order · {isBuyer ? "Buyer view" : "Vendor view"}
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {po.request_title || "Untitled requirement"}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={po.status} />
            {contract ? (
              <Badge tone={contract.status === "active" || contract.status === "completed" ? "green" : "amber"}>
                Contract: {contract.status.replace(/_/g, " ")}
              </Badge>
            ) : null}
            <span className="text-xs text-mist-400">
              {isBuyer ? "Vendor" : "Buyer"}: <span className="font-semibold text-mist-100">{counterparty || "—"}</span>
            </span>
            {po.request_reference ? (
              <Link href={requestHref} className="link text-xs">
                Requirement {po.request_reference}
              </Link>
            ) : null}
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
            <span>Issued {formatDate(po.issued_at || po.created_at, true)}</span>
            {po.acknowledged_at ? <span>Acknowledged {formatDate(po.acknowledged_at, true)}</span> : null}
            {po.completed_at ? <span className="text-emerald-200">Completed {formatDate(po.completed_at, true)}</span> : null}
            <span>Quotation version {po.quotation_version}</span>
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {cap.can_acknowledge ? (
            <Button onClick={() => setAckOpen(true)}>
              <CheckCircle2 className="h-4 w-4" /> Acknowledge order
            </Button>
          ) : null}
          {cap.can_sign_contract && contract ? (
            <Button
              onClick={() => {
                setSignAgreed(false);
                setSignError(null);
                setSignOpen(true);
              }}
            >
              <FileSignature className="h-4 w-4" /> Sign contract
            </Button>
          ) : null}
          {cap.can_create_invoice ? (
            <Button
              variant={cap.can_sign_contract ? "secondary" : "primary"}
              onClick={() => {
                setInvDue(futureDateInput(15));
                setInvNotes("");
                setInvError(null);
                setInvoiceOpen(true);
              }}
            >
              <Receipt className="h-4 w-4" /> Raise invoice
            </Button>
          ) : null}
          {cap.can_review ? (
            <Button
              variant="secondary"
              onClick={() => {
                setReviewRating(0);
                setReviewTitle("");
                setReviewComment("");
                setReviewError(null);
                setReviewOpen(true);
              }}
            >
              <Star className="h-4 w-4" /> Leave a review
            </Button>
          ) : null}
        </div>
      </div>

      {/* Status banners */}
      {cap.can_acknowledge ? (
        <Alert tone="info" className="mb-5" title="Action needed: acknowledge this purchase order">
          Confirming the order tells the buyer you accept the scope, pricing and delivery terms. You can then sign the contract, update delivery
          milestones and raise an invoice.
        </Alert>
      ) : null}
      {po.status === "issued" && isBuyer ? (
        <Alert tone="info" className="mb-5" title="Waiting for the vendor to acknowledge">
          {counterparty || "The vendor"} has been notified of {po.po_number}. Once they acknowledge it, you can sign the contract and they can begin
          delivery updates.
        </Alert>
      ) : null}
      {!closed && po.status !== "issued" && contract && !contract.fully_signed ? (
        <Alert tone="warning" className="mb-5" title="Contract awaiting signatures">
          {contract.buyer_signed_at && !contract.vendor_signed_at
            ? "You have signed. The contract becomes active once the vendor signs."
            : !contract.buyer_signed_at && contract.vendor_signed_at
              ? "The vendor has signed. Please review and sign the contract to activate the order."
              : "Neither party has signed the contract yet. Review the contract terms and add your signature."}
        </Alert>
      ) : null}
      {cap.can_confirm_milestone && hasUnconfirmedComplete ? (
        <Alert tone="warning" className="mb-5" title="Milestones awaiting your confirmation">
          The vendor has marked one or more milestones complete. Review the work and confirm receipt below. The order completes when every milestone
          is confirmed.
        </Alert>
      ) : null}
      {cap.can_confirm_payment && pendingVendorPayments > 0 ? (
        <Alert tone="warning" className="mb-5" title="Payments awaiting your confirmation">
          The buyer has recorded {pendingVendorPayments} payment{pendingVendorPayments === 1 ? "" : "s"}. Check your bank account and confirm receipt in
          the invoices section.
        </Alert>
      ) : null}
      {po.status === "completed" ? (
        <Alert
          tone="success"
          className="mb-5"
          title="Order completed"
          action={
            cap.can_review ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setReviewRating(0);
                  setReviewTitle("");
                  setReviewComment("");
                  setReviewError(null);
                  setReviewOpen(true);
                }}
              >
                Leave a review
              </Button>
            ) : undefined
          }
        >
          Every delivery milestone has been confirmed and the purchase order is closed. {isBuyer ? "You can now review the vendor." : "The buyer can now leave a review."}
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        {/* ------------------------------------------------------- left column */}
        <div className="space-y-6">
          {/* Contract */}
          <SectionCard
            title="Contract"
            description="The contract captures the awarded quotation terms. It becomes active once both parties sign."
            action={
              contract ? (
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={contract.status} />
                  {cap.can_sign_contract ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setSignAgreed(false);
                        setSignError(null);
                        setSignOpen(true);
                      }}
                    >
                      <FileSignature className="h-3.5 w-3.5" /> Sign
                    </Button>
                  ) : null}
                </div>
              ) : undefined
            }
          >
            {!contract ? (
              <p className="text-sm text-mist-400">No contract has been generated for this order yet.</p>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-line bg-night-900/40 p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Contract number</p>
                    <p className="mt-0.5 font-display text-sm font-semibold text-white">{contract.contract_number}</p>
                    <p className="mt-0.5 text-[11px] text-mist-500">Version {contract.version} · created {formatDate(contract.created_at)}</p>
                  </div>
                  <div className="rounded-xl border border-line bg-night-900/40 p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Title</p>
                    <p className="mt-0.5 text-sm font-medium text-mist-100">{contract.title}</p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className={cn("rounded-xl border p-3.5", contract.buyer_signed_at ? "border-emerald-400/30 bg-emerald-500/[0.06]" : "border-line bg-night-900/40")}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-mist-100">Buyer signature</p>
                      {contract.buyer_signed_at ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <Badge tone="amber">Pending</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-mist-400">
                      {contract.buyer_signed_at ? `Signed ${formatDate(contract.buyer_signed_at, true)}` : "Not signed yet"}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border p-3.5", contract.vendor_signed_at ? "border-emerald-400/30 bg-emerald-500/[0.06]" : "border-line bg-night-900/40")}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-mist-100">Vendor signature</p>
                      {contract.vendor_signed_at ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <Badge tone="amber">Pending</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-mist-400">
                      {contract.vendor_signed_at ? `Signed ${formatDate(contract.vendor_signed_at, true)}` : "Not signed yet"}
                    </p>
                  </div>
                </div>

                {contract.body ? (
                  <details className="rounded-xl border border-line bg-night-900/30">
                    <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-mist-200 transition hover:text-white">
                      View full contract text
                    </summary>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap border-t border-line px-4 py-4 font-mono text-[11px] leading-relaxed text-mist-300">
                      {contract.body}
                    </pre>
                  </details>
                ) : null}

                <p className="rounded-xl border border-line bg-night-900/30 px-4 py-3 text-[11px] leading-relaxed text-mist-500">{contract.legal_disclaimer}</p>
              </div>
            )}
          </SectionCard>

          {/* Milestones */}
          <SectionCard
            title="Delivery milestones"
            description="The vendor marks milestones in progress and complete; the buyer confirms receipt. Confirming every milestone completes the order."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="slate">
                  {order.milestones.filter((m) => m.confirmed_by_buyer_at).length} / {order.milestones.length} confirmed
                </Badge>
                {cap.can_add_milestone ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setMsTitle("");
                      setMsDescription("");
                      setMsDue("");
                      setMsError(null);
                      setAddMsOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add milestone
                  </Button>
                ) : null}
              </div>
            }
          >
            {order.milestones.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="h-5 w-5" />}
                title="No milestones yet"
                description="Add delivery milestones so both parties can track progress and confirm completion step by step."
                action={
                  cap.can_add_milestone ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setMsTitle("");
                        setMsDescription("");
                        setMsDue("");
                        setMsError(null);
                        setAddMsOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" /> Add first milestone
                    </Button>
                  ) : undefined
                }
                className="py-8"
              />
            ) : (
              <div className="space-y-3">
                {order.milestones.map((ms) => {
                  const confirmed = Boolean(ms.confirmed_by_buyer_at);
                  return (
                    <article key={ms.id} className="rounded-2xl border border-line bg-night-900/40 p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[11px] font-bold text-mist-300">
                              {ms.sequence}
                            </span>
                            <p className="font-display text-sm font-semibold text-white">{ms.title}</p>
                            <StatusBadge status={ms.status} />
                            {confirmed ? (
                              <Badge tone="green">
                                <CheckCircle2 className="h-3 w-3" /> Confirmed
                              </Badge>
                            ) : null}
                          </div>
                          {ms.description ? <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-mist-300">{ms.description}</p> : null}
                          {ms.notes ? (
                            <p className="mt-2 rounded-lg border border-line bg-night-950/40 px-3 py-2 text-[11px] leading-relaxed text-mist-400">
                              <span className="font-semibold text-mist-300">Vendor notes:</span> {ms.notes}
                            </p>
                          ) : null}
                          <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-mist-500">
                            <span className="inline-flex items-center gap-1">
                              <CalendarClock className="h-3 w-3" /> {ms.due_date ? `Due ${formatDate(ms.due_date)}` : "No due date"}
                            </span>
                            {ms.started_at ? <span>Started {formatDate(ms.started_at, true)}</span> : null}
                            {ms.completed_at ? <span>Marked complete {formatDate(ms.completed_at, true)}</span> : null}
                            {confirmed ? <span className="text-emerald-300/90">Confirmed {formatDate(ms.confirmed_by_buyer_at, true)}</span> : null}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {cap.can_update_milestone && ms.status === "pending" ? (
                            <Button variant="secondary" size="sm" onClick={() => openUpdateMilestone(ms, "in_progress")}>
                              Start milestone
                            </Button>
                          ) : null}
                          {cap.can_update_milestone && ms.status === "in_progress" ? (
                            <Button size="sm" onClick={() => openUpdateMilestone(ms, "completed")}>
                              Mark complete
                            </Button>
                          ) : null}
                          {cap.can_update_milestone && ms.status === "completed" && !confirmed ? (
                            <span className="text-[11px] text-amber-200">Awaiting buyer confirmation</span>
                          ) : null}
                          {cap.can_confirm_milestone && ms.status === "completed" && !confirmed ? (
                            <Button size="sm" onClick={() => setConfirmMs(ms)}>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Confirm receipt
                            </Button>
                          ) : null}
                          {cap.can_confirm_milestone && ms.status !== "completed" ? (
                            <span className="text-[11px] text-mist-500">Awaiting vendor completion</span>
                          ) : null}
                          {!isBuyer && ms.status === "completed" && confirmed ? (
                            <span className="text-[11px] text-emerald-300">Confirmed by buyer</span>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {!closed && !cap.can_add_milestone && !cap.can_update_milestone && !cap.can_confirm_milestone ? (
              <p className="mt-4 text-[11px] text-mist-500">Only organisation administrators can manage milestones on this order.</p>
            ) : null}
            {!closed && isBuyer && order.my_role !== "org_admin" ? (
              <p className="mt-4 text-[11px] text-mist-500">Only organisation administrators can confirm milestones or record payments.</p>
            ) : null}
          </SectionCard>

          {/* Invoices & payments */}
          <SectionCard
            title="Invoices & payments"
            description="Payments are recorded by the buyer with a reference and confirmed by the vendor before the invoice is marked paid."
            action={
              cap.can_create_invoice ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setInvDue(futureDateInput(15));
                    setInvNotes("");
                    setInvError(null);
                    setInvoiceOpen(true);
                  }}
                >
                  <Receipt className="h-3.5 w-3.5" /> Raise invoice
                </Button>
              ) : undefined
            }
          >
            {order.invoices.length === 0 ? (
              <EmptyState
                icon={<Receipt className="h-5 w-5" />}
                title="No invoice raised yet"
                description={
                  isBuyer
                    ? "The vendor can raise an invoice once they have acknowledged the purchase order. It will appear here for payment."
                    : po.status === "completed" || po.status === "acknowledged"
                      ? "Raise an invoice for the full order value when you are ready to request payment. Only one invoice is allowed per order."
                      : "Acknowledge the purchase order first. You can then raise an invoice for the order value."
                }
                action={
                  cap.can_create_invoice ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setInvDue(futureDateInput(15));
                        setInvNotes("");
                        setInvError(null);
                        setInvoiceOpen(true);
                      }}
                    >
                      <Receipt className="h-4 w-4" /> Raise invoice
                    </Button>
                  ) : undefined
                }
                className="py-8"
              />
            ) : (
              <div className="space-y-5">
                {order.invoices.map((invoice) => {
                  const payable = cap.can_record_payment && ["issued", "partially_paid"].includes(invoice.status) && invoice.balance_due > 0;
                  return (
                    <article key={invoice.id} className="rounded-2xl border border-line bg-night-900/40 p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display text-base font-semibold text-white">{invoice.invoice_number}</p>
                            <StatusBadge status={invoice.status} />
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-mist-400">
                            <span>Issued {formatDate(invoice.issued_at, true)}</span>
                            <span>Due {formatDate(invoice.due_date)}</span>
                            {invoice.notes ? <span className="text-mist-500">Note: {invoice.notes}</span> : null}
                          </p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Invoice total</p>
                          <p className="font-display text-xl font-bold text-aqua-200">{inr(invoice.total_amount)}</p>
                        </div>
                      </div>

                      <div className="mt-4 grid gap-2 sm:grid-cols-4">
                        <div className="rounded-xl border border-line bg-night-950/40 px-3 py-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Subtotal</p>
                          <p className="mt-0.5 text-sm font-semibold text-mist-100">{inr(invoice.subtotal)}</p>
                        </div>
                        <div className="rounded-xl border border-line bg-night-950/40 px-3 py-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Tax ({invoice.tax_rate}%)</p>
                          <p className="mt-0.5 text-sm font-semibold text-mist-100">{inr(invoice.tax_amount)}</p>
                        </div>
                        <div className="rounded-xl border border-line bg-night-950/40 px-3 py-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Amount paid</p>
                          <p className="mt-0.5 text-sm font-semibold text-emerald-200">{inr(invoice.amount_paid)}</p>
                        </div>
                        <div className="rounded-xl border border-line bg-night-950/40 px-3 py-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Balance due</p>
                          <p className={cn("mt-0.5 text-sm font-semibold", invoice.balance_due > 0 ? "text-amber-200" : "text-emerald-200")}>{inr(invoice.balance_due)}</p>
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-mist-200">
                            <Wallet className="h-3.5 w-3.5 text-mist-500" /> Payments
                          </h3>
                          {payable ? (
                            <Button size="sm" onClick={() => openPayModal(invoice)}>
                              <CircleDollarSign className="h-3.5 w-3.5" /> Record payment
                            </Button>
                          ) : null}
                        </div>

                        {invoice.payments.length === 0 ? (
                          <p className="mt-2 rounded-xl border border-dashed border-line px-3 py-3 text-xs text-mist-500">
                            No payments recorded yet. Amounts shown here are what the buyer has recorded — payments count toward the balance as soon as
                            they are recorded and are marked paid once the vendor confirms receipt.
                          </p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {invoice.payments.map((payment) => (
                              <li key={payment.id} className="flex flex-col gap-2 rounded-xl border border-line bg-night-950/40 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-white">{inr(payment.amount)}</p>
                                    <StatusBadge status={payment.status} />
                                    <span className="text-[11px] text-mist-400">
                                      {PAYMENT_METHODS.find((m) => m.value === payment.method)?.label ?? payment.method}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-mist-500">
                                    Ref: {payment.reference} · recorded {formatDate(payment.recorded_at, true)}
                                    {payment.confirmed_at ? ` · confirmed ${formatDate(payment.confirmed_at, true)}` : ""}
                                  </p>
                                  {payment.notes ? <p className="mt-0.5 text-[11px] text-mist-400">{payment.notes}</p> : null}
                                </div>
                                {cap.can_confirm_payment && payment.status === "recorded" ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    className="shrink-0"
                                    onClick={() => setConfirmPay({ payment, invoiceNumber: invoice.invoice_number })}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Confirm receipt
                                  </Button>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )}
                        {invoice.status === "partially_paid" && invoice.balance_due === 0 && isBuyer ? (
                          <p className="mt-2 text-[11px] text-amber-200">
                            The full amount has been recorded. The invoice will be marked paid once the vendor confirms receipt.
                          </p>
                        ) : null}
                        {invoice.status === "partially_paid" && invoice.balance_due === 0 && !isBuyer ? (
                          <p className="mt-2 text-[11px] text-amber-200">
                            The buyer recorded the full invoice amount. Confirm receipt on the payment above to mark the invoice paid.
                          </p>
                        ) : null}
                        {!closed && isBuyer && order.my_role !== "org_admin" ? (
                          <p className="mt-2 text-[11px] text-mist-500">Only organisation administrators can record payments.</p>
                        ) : null}
                        {!closed && !isBuyer && order.my_role !== "vendor_admin" ? (
                          <p className="mt-2 text-[11px] text-mist-500">Only vendor administrators can raise invoices or confirm payments.</p>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </SectionCard>

          {/* Review */}
          <SectionCard
            title="Buyer review"
            description="Reviews are tied to completed purchase orders and are shown on the vendor's public profile."
            action={
              cap.can_review ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setReviewRating(0);
                    setReviewTitle("");
                    setReviewComment("");
                    setReviewError(null);
                    setReviewOpen(true);
                  }}
                >
                  <Star className="h-3.5 w-3.5" /> Write a review
                </Button>
              ) : undefined
            }
          >
            {order.review ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={cn("h-4 w-4", n <= order.review!.rating ? "fill-amber-300 text-amber-300" : "text-mist-600")} />
                    ))}
                    <span className="ml-1 text-sm font-semibold text-white">{order.review.rating}/5</span>
                  </span>
                  <span className="text-[11px] text-mist-500">{formatDate(order.review.created_at)}</span>
                </div>
                <p className="mt-2 font-display text-sm font-semibold text-white">{order.review.title}</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-300">{order.review.comment}</p>
              </div>
            ) : cap.can_review ? (
              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-mist-300">This order is complete and has not been reviewed yet. Share honest feedback to help other buyers.</p>
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    setReviewRating(0);
                    setReviewTitle("");
                    setReviewComment("");
                    setReviewError(null);
                    setReviewOpen(true);
                  }}
                >
                  <Star className="h-3.5 w-3.5" /> Leave a review
                </Button>
              </div>
            ) : (
              <p className="text-sm leading-relaxed text-mist-400">
                No review yet. {isBuyer ? "The buyer organisation administrator can review the vendor once every milestone is confirmed and the order is complete." : "The buyer can leave a review once the order is complete."}
              </p>
            )}
          </SectionCard>

          {/* Dispute */}
          <SectionCard
            title="Dispute"
            description="Raise a dispute if delivery, quality, payment or scope does not match the agreed order. ONVORA support reviews and resolves disputes."
            action={
              cap.can_dispute ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setDisputeCategory("delivery_delay");
                    setDisputeTitle("");
                    setDisputeDescription("");
                    setDisputeError(null);
                    setDisputeOpen(true);
                  }}
                >
                  <Scale className="h-3.5 w-3.5" /> Raise a dispute
                </Button>
              ) : undefined
            }
          >
            {order.dispute ? (
              (() => {
                const d = order.dispute;
                const active = d.status === "open" || d.status === "under_review";
                return (
                  <article className={cn("rounded-2xl border p-4", active ? "border-amber-400/30 bg-amber-500/[0.05]" : "border-line bg-night-900/40")}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-sm font-semibold text-white">{d.reference}</p>
                          <StatusBadge status={d.status} />
                          <Badge tone="slate">{DISPUTE_CATEGORIES.find((c) => c.value === d.category)?.label ?? d.category}</Badge>
                        </div>
                        <p className="mt-2 text-sm font-medium text-mist-100">{d.title}</p>
                        <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-mist-300">{d.description}</p>
                        <p className="mt-2 text-[11px] text-mist-500">
                          Raised by the {d.raised_by_party} · {formatDate(d.created_at, true)}
                        </p>
                      </div>
                      {cap.can_withdraw_dispute ? (
                        <Button size="sm" variant="ghost" className="shrink-0 text-rose-300 hover:bg-rose-500/10" onClick={() => setWithdrawOpen(true)}>
                          Withdraw dispute
                        </Button>
                      ) : null}
                    </div>
                    {d.resolution ? (
                      <div className="mt-3 rounded-xl border border-line bg-night-950/40 px-3.5 py-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Resolution{d.resolved_at ? ` · ${formatDate(d.resolved_at, true)}` : ""}</p>
                        <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-mist-200">{d.resolution}</p>
                      </div>
                    ) : null}
                    {active ? (
                      <p className="mt-3 text-[11px] leading-relaxed text-mist-400">
                        This dispute is {d.status === "open" ? "open and awaiting ONVORA support review" : "under review by ONVORA support"}. You can track all
                        disputes from the <Link href="/disputes" className="link">Disputes</Link> page.
                      </p>
                    ) : null}
                  </article>
                );
              })()
            ) : (
              <p className="text-sm leading-relaxed text-mist-400">
                No disputes have been raised for this order. If something goes wrong, raise a dispute so both parties and ONVORA support have a clear record.
              </p>
            )}
          </SectionCard>
        </div>

        {/* ------------------------------------------------------ right column */}
        <div className="space-y-6">
          {/* Financial summary */}
          <SectionCard title="Order summary">
            <dl className="divide-y divide-line/60">
              <DetailRow label="Items subtotal">{inr(po.items_subtotal)}</DetailRow>
              {po.negotiated_adjustment !== 0 ? <DetailRow label="Negotiated adjustment">{inr(po.negotiated_adjustment)}</DetailRow> : null}
              <DetailRow label="Taxable subtotal">{inr(po.subtotal)}</DetailRow>
              <DetailRow label={`Tax (${po.tax_rate}%)`}>{inr(po.tax_amount)}</DetailRow>
              {po.transport_amount !== 0 ? <DetailRow label="Transport">{inr(po.transport_amount)}</DetailRow> : null}
              {po.installation_amount !== 0 ? <DetailRow label="Installation">{inr(po.installation_amount)}</DetailRow> : null}
              {po.other_charges_amount !== 0 ? <DetailRow label="Other charges">{inr(po.other_charges_amount)}</DetailRow> : null}
            </dl>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-aqua-400/25 bg-aqua-400/[0.07] px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-aqua-200">Order total</span>
              <span className="font-display text-xl font-bold text-aqua-200">{inr(po.total_amount)}</span>
            </div>
            <dl className="mt-3 divide-y divide-line/60">
              <DetailRow label="Delivery">{po.delivery_days} days</DetailRow>
              <DetailRow label="Warranty">
                {po.warranty_months ? `${po.warranty_months} months` : po.warranty_terms || "Not specified"}
              </DetailRow>
              {po.warranty_months && po.warranty_terms ? <DetailRow label="Warranty terms">{po.warranty_terms}</DetailRow> : null}
              <DetailRow label="Payment terms">{po.payment_terms || "Not specified"}</DetailRow>
            </dl>
            {po.exclusions || po.assumptions || po.terms ? (
              <div className="mt-3 space-y-3 border-t border-line pt-3 text-xs leading-relaxed text-mist-300">
                {po.exclusions ? (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Exclusions</p>
                    <p className="mt-1 whitespace-pre-line">{po.exclusions}</p>
                  </div>
                ) : null}
                {po.assumptions ? (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Assumptions</p>
                    <p className="mt-1 whitespace-pre-line">{po.assumptions}</p>
                  </div>
                ) : null}
                {po.terms ? (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Terms</p>
                    <p className="mt-1 whitespace-pre-line">{po.terms}</p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </SectionCard>

          {/* Ordered items */}
          <SectionCard title="Ordered items" description={`Priced from quotation version ${po.quotation_version}.`}>
            {order.items.length === 0 ? (
              <p className="text-sm text-mist-400">No line items were recorded on the awarded quotation.</p>
            ) : (
              <ul className="space-y-3">
                {order.items.map((item, i) => (
                  <li key={item.id ?? i} className="rounded-xl border border-line bg-night-900/40 p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-mist-100">{item.description}</p>
                      <p className="shrink-0 text-sm font-semibold text-white">{inr(item.amount)}</p>
                    </div>
                    <p className="mt-1 text-[11px] text-mist-500">
                      {item.quantity} {item.unit} × {inr(item.unit_price)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-mist-500">
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Totals are calculated on the server with exact decimal arithmetic. Payment status is based on recorded and confirmed payments only — ONVORA does
              not process funds.
            </p>
          </SectionCard>

          <div className="card p-5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Timeline</p>
            <dl className="mt-2 divide-y divide-line/60">
              <DetailRow label="Purchase order created">{formatDate(po.created_at, true)}</DetailRow>
              <DetailRow label="Issued">{po.issued_at ? formatDate(po.issued_at, true) : "—"}</DetailRow>
              <DetailRow label="Acknowledged">{po.acknowledged_at ? formatDate(po.acknowledged_at, true) : "Pending"}</DetailRow>
              <DetailRow label="Completed">{po.completed_at ? formatDate(po.completed_at, true) : "In progress"}</DetailRow>
            </dl>
            <p className="mt-2 text-[11px] text-mist-500">Last updated {timeAgo(po.completed_at || po.acknowledged_at || po.issued_at || po.created_at)}</p>
            {!isBuyer && cap.can_acknowledge === false && po.status === "issued" && order.my_role !== "vendor_admin" ? (
              <p className="mt-2 text-[11px] text-mist-500">Only vendor administrators can acknowledge orders.</p>
            ) : null}
            {!isBuyer && order.my_role !== "vendor_admin" ? (
              <p className="mt-2 text-[11px] text-mist-500">Signed in as {order.my_role.replace(/_/g, " ")} — management actions are limited to vendor administrators.</p>
            ) : null}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- Modals */}
      <ConfirmDialog
        open={ackOpen}
        onClose={() => setAckOpen(false)}
        onConfirm={() => acknowledge.mutate()}
        title={`Acknowledge ${po.po_number}?`}
        description={
          <>
            Acknowledging confirms you accept the scope, pricing of <strong className="text-aqua-200">{inr(po.total_amount)}</strong> and delivery within{" "}
            <strong className="text-white">{po.delivery_days} days</strong>. You will then be able to sign the contract, update milestones and raise an invoice.
          </>
        }
        confirmLabel="Acknowledge order"
        tone="primary"
        loading={acknowledge.isPending}
      />

      <Modal
        open={signOpen}
        onClose={() => {
          if (!sign.isPending) setSignOpen(false);
        }}
        title="Sign contract"
        description={contract ? `${contract.contract_number} · version ${contract.version}` : undefined}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSignOpen(false)} disabled={sign.isPending}>
              Cancel
            </Button>
            <Button
              loading={sign.isPending}
              disabled={!signAgreed}
              onClick={() => contract && sign.mutate(contract.id)}
            >
              <FileSignature className="h-4 w-4" /> Sign contract
            </Button>
          </>
        }
      >
        {contract ? (
          <div className="space-y-4">
            {signError ? <Alert tone="danger">{signError}</Alert> : null}
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-black/30 p-4 font-mono text-[11px] leading-relaxed text-mist-200">
              {contract.body || "Contract text is not available."}
            </pre>
            <p className="rounded-xl border border-line bg-night-900/50 px-4 py-3 text-[11px] leading-relaxed text-mist-400">{contract.legal_disclaimer}</p>
            <Checkbox
              label="I have read and agree to the contract terms on behalf of my organisation"
              description="Your name, role and the current timestamp are recorded against this signature in the audit log."
              checked={signAgreed}
              onChange={(e) => setSignAgreed(e.target.checked)}
            />
          </div>
        ) : null}
      </Modal>

      {/* Add milestone */}
      <Modal
        open={addMsOpen}
        onClose={() => {
          if (!addMilestone.isPending) setAddMsOpen(false);
        }}
        title="Add delivery milestone"
        description="Break the delivery into clear, confirmable steps. You can add more milestones at any time before the order is completed."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddMsOpen(false)} disabled={addMilestone.isPending}>
              Cancel
            </Button>
            <Button
              loading={addMilestone.isPending}
              disabled={msTitle.trim().length < 2}
              onClick={() => {
                if (msTitle.trim().length < 2) {
                  setMsError("Milestone title must be at least 2 characters.");
                  return;
                }
                setMsError(null);
                addMilestone.mutate({
                  title: msTitle.trim(),
                  description: msDescription.trim() || null,
                  due_date: msDue || null,
                });
              }}
            >
              <Plus className="h-4 w-4" /> Add milestone
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {msError ? <Alert tone="danger">{msError}</Alert> : null}
          <Field label="Title" htmlFor="ms-title" required>
            <Input id="ms-title" value={msTitle} onChange={(e) => setMsTitle(e.target.value)} placeholder="e.g. Dispatch sample units" maxLength={200} />
          </Field>
          <Field label="Description" htmlFor="ms-description" hint="What needs to be delivered or completed for this milestone?">
            <Textarea id="ms-description" rows={3} value={msDescription} onChange={(e) => setMsDescription(e.target.value)} placeholder="Describe the expected deliverable, acceptance criteria or handover." />
          </Field>
          <Field label="Due date" htmlFor="ms-due" hint="Optional target date shown on the order timeline.">
            <Input id="ms-due" type="date" value={msDue} min={futureDateInput(0)} onChange={(e) => setMsDue(e.target.value)} />
          </Field>
        </div>
      </Modal>

      {/* Update milestone */}
      <Modal
        open={Boolean(msAction)}
        onClose={() => {
          if (!updateMilestone.isPending) setMsAction(null);
        }}
        title={msAction?.status === "completed" ? "Mark milestone complete" : "Start milestone"}
        description={
          msAction
            ? msAction.status === "completed"
              ? `Mark “${msAction.milestone.title}” as completed. The buyer will be asked to confirm receipt.`
              : `Mark “${msAction.milestone.title}” as in progress so the buyer can see work has started.`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMsAction(null)} disabled={updateMilestone.isPending}>
              Cancel
            </Button>
            <Button
              loading={updateMilestone.isPending}
              onClick={() => {
                if (!msAction) return;
                setMsActionError(null);
                updateMilestone.mutate({
                  milestoneId: msAction.milestone.id,
                  status: msAction.status,
                  notes: msNotes.trim() || null,
                });
              }}
            >
              {msAction?.status === "completed" ? "Mark complete" : "Start milestone"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {msActionError ? <Alert tone="danger">{msActionError}</Alert> : null}
          {msAction?.status === "completed" ? (
            <Alert tone="info" title="Before you mark this complete">
              Only mark a milestone complete when the deliverable has actually been handed over. Buyers rely on this status when confirming receipt.
            </Alert>
          ) : null}
          <Field label="Notes for the buyer" htmlFor="ms-notes" hint="Optional progress update, tracking reference or handover details.">
            <Textarea id="ms-notes" rows={3} value={msNotes} onChange={(e) => setMsNotes(e.target.value)} maxLength={2000} placeholder="e.g. Dispatched via BlueDart, tracking 1234567890." />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmMs)}
        onClose={() => setConfirmMs(null)}
        onConfirm={() => confirmMs && confirmMilestone.mutate(confirmMs.id)}
        title="Confirm milestone receipt?"
        description={
          confirmMs ? (
            <>
              You are confirming that <strong className="text-white">{confirmMs.title}</strong> has been delivered as agreed. This is recorded against
              the order and cannot be undone. {order.milestones.length > 1 ? "If this is the last unconfirmed milestone, the order will be marked completed." : "This is the only milestone, so the order will be marked completed."}
            </>
          ) : null
        }
        confirmLabel="Confirm receipt"
        tone="primary"
        loading={confirmMilestone.isPending}
      />

      {/* Raise invoice */}
      <Modal
        open={invoiceOpen}
        onClose={() => {
          if (!createInvoice.isPending) setInvoiceOpen(false);
        }}
        title="Raise invoice"
        description="One invoice is raised for the full order value. The buyer records payments against it and you confirm receipt."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setInvoiceOpen(false)} disabled={createInvoice.isPending}>
              Cancel
            </Button>
            <Button
              loading={createInvoice.isPending}
              onClick={() => {
                setInvError(null);
                createInvoice.mutate({ due_date: invDue || null, notes: invNotes.trim() || null });
              }}
            >
              <Receipt className="h-4 w-4" /> Raise invoice
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {invError ? <Alert tone="danger">{invError}</Alert> : null}
          <div className="rounded-xl border border-line bg-night-900/50 px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-mist-300">Invoice total (incl. tax)</span>
              <span className="font-display text-lg font-bold text-aqua-200">{inr(po.total_amount)}</span>
            </div>
            <p className="mt-1 text-[11px] text-mist-500">Copied from the purchase order subtotal, tax rate and total computed by the server.</p>
          </div>
          <Field label="Due date" htmlFor="inv-due" hint="Defaults to 15 days from today. Must not be in the past.">
            <Input id="inv-due" type="date" value={invDue} min={futureDateInput(0)} onChange={(e) => setInvDue(e.target.value)} />
          </Field>
          <Field label="Notes for the buyer" htmlFor="inv-notes" hint="Optional payment instructions or reference details.">
            <Textarea id="inv-notes" rows={3} value={invNotes} onChange={(e) => setInvNotes(e.target.value)} maxLength={1500} placeholder="e.g. Please quote invoice number with the bank transfer." />
          </Field>
        </div>
      </Modal>

      {/* Record payment */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => {
          if (!recordPayment.isPending) setPayTarget(null);
        }}
        title={payTarget ? `Record payment · ${payTarget.invoice_number}` : "Record payment"}
        description="Record a payment you have made against this invoice. The vendor must confirm receipt before the amount counts as settled."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPayTarget(null)} disabled={recordPayment.isPending}>
              Cancel
            </Button>
            <Button
              loading={recordPayment.isPending}
              onClick={() => {
                if (!payTarget) return;
                const amount = Number(payAmount);
                if (!payAmount.trim() || Number.isNaN(amount) || amount <= 0) {
                  setPayError("Enter a payment amount greater than zero.");
                  return;
                }
                if (amount > payTarget.balance_due + 0.001) {
                  setPayError(`Payment cannot exceed the outstanding balance of ${inr(payTarget.balance_due)}.`);
                  return;
                }
                if (payRef.trim().length < 2) {
                  setPayError("Enter a payment reference (at least 2 characters).");
                  return;
                }
                setPayError(null);
                recordPayment.mutate({
                  invoiceId: payTarget.id,
                  amount: payAmount.trim(),
                  method: payMethod,
                  reference: payRef.trim(),
                  notes: payNotes.trim() || null,
                });
              }}
            >
              <Wallet className="h-4 w-4" /> Record payment
            </Button>
          </>
        }
      >
        {payTarget ? (
          <div className="space-y-4">
            {payError ? <Alert tone="danger">{payError}</Alert> : null}
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Invoice total</p>
                <p className="mt-0.5 text-sm font-semibold text-white">{inr(payTarget.total_amount)}</p>
              </div>
              <div className="rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Already paid</p>
                <p className="mt-0.5 text-sm font-semibold text-emerald-200">{inr(payTarget.amount_paid)}</p>
              </div>
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Balance due</p>
                <p className="mt-0.5 text-sm font-semibold text-emerald-200">{inr(payTarget.balance_due)}</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount (INR)" htmlFor="pay-amount" required hint={`Up to ${inr(payTarget.balance_due)}`}>
                <Input
                  id="pay-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="0.00"
                />
              </Field>
              <Field label="Method" htmlFor="pay-method" required>
                <Select id="pay-method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Payment reference" htmlFor="pay-ref" required hint="UTR, transaction ID, cheque number or receipt reference so the vendor can verify it.">
              <Input id="pay-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={120} placeholder="e.g. UTR 2026123100042" />
            </Field>
            <Field label="Notes" htmlFor="pay-notes" hint="Optional details such as the bank, date of transfer or part-payment context.">
              <Textarea id="pay-notes" rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} maxLength={1000} />
            </Field>
            <p className="text-[11px] leading-relaxed text-mist-500">
              ONVORA does not process or hold payments. Recording a payment is a shared bookkeeping record between you and the vendor — never send money
              based only on a platform record without independently verifying the vendor&apos;s bank details.
            </p>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmPay)}
        onClose={() => setConfirmPay(null)}
        onConfirm={() => confirmPay && confirmPayment.mutate(confirmPay.payment.id)}
        title="Confirm payment received?"
        description={
          confirmPay ? (
            <>
              Confirm you have received <strong className="text-aqua-200">{inr(confirmPay.payment.amount)}</strong> against invoice{" "}
              <strong className="text-white">{confirmPay.invoiceNumber}</strong> (reference {confirmPay.payment.reference}). This marks the payment as
              confirmed and updates the invoice status. This cannot be undone.
            </>
          ) : null
        }
        confirmLabel="Confirm received"
        tone="primary"
        loading={confirmPayment.isPending}
      />

      {/* Review */}
      <Modal
        open={reviewOpen}
        onClose={() => {
          if (!createReview.isPending) setReviewOpen(false);
        }}
        title={`Review ${counterparty || "the vendor"}`}
        description="Your review is published on the vendor's public profile and tied to this completed order."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewOpen(false)} disabled={createReview.isPending}>
              Cancel
            </Button>
            <Button
              loading={createReview.isPending}
              onClick={() => {
                if (reviewRating < 1) {
                  setReviewError("Select a rating from 1 to 5 stars.");
                  return;
                }
                if (reviewTitle.trim().length < 2) {
                  setReviewError("Add a short title (at least 2 characters).");
                  return;
                }
                if (reviewComment.trim().length < 5) {
                  setReviewError("Add a comment (at least 5 characters).");
                  return;
                }
                setReviewError(null);
                createReview.mutate({
                  rating: reviewRating,
                  title: reviewTitle.trim(),
                  comment: reviewComment.trim(),
                });
              }}
            >
              <Star className="h-4 w-4" /> Publish review
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {reviewError ? <Alert tone="danger">{reviewError}</Alert> : null}
          <div>
            <p className="label">Rating<span className="ml-0.5 text-rose-300">*</span></p>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  aria-label={`${n} star${n === 1 ? "" : "s"}`}
                  aria-pressed={reviewRating === n}
                  className="rounded-lg p-1 transition hover:bg-white/[0.06]"
                >
                  <Star className={cn("h-7 w-7 transition", n <= reviewRating ? "fill-amber-300 text-amber-300" : "text-mist-600")} />
                </button>
              ))}
              <span className="ml-2 text-xs text-mist-400">{reviewRating > 0 ? `${reviewRating} / 5` : "Select a rating"}</span>
            </div>
          </div>
          <Field label="Title" htmlFor="review-title" required>
            <Input id="review-title" value={reviewTitle} onChange={(e) => setReviewTitle(e.target.value)} maxLength={140} placeholder="e.g. Delivered on time and well packed" />
          </Field>
          <Field label="Comment" htmlFor="review-comment" required hint="Describe your experience with quality, communication and delivery. Be specific and fair.">
            <Textarea id="review-comment" rows={4} value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} maxLength={3000} placeholder="What went well? What could have been better?" />
          </Field>
          <p className="text-[11px] leading-relaxed text-mist-500">Reviews are permanent once published and cannot be edited or deleted from the platform.</p>
        </div>
      </Modal>

      {/* Raise dispute */}
      <Modal
        open={disputeOpen}
        onClose={() => {
          if (!createDispute.isPending) setDisputeOpen(false);
        }}
        title={`Raise a dispute on ${po.po_number}`}
        description="Describe the issue clearly. The other party and ONVORA support will see this record, and a support admin will review and resolve it."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisputeOpen(false)} disabled={createDispute.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={createDispute.isPending}
              onClick={() => {
                if (disputeTitle.trim().length < 4) {
                  setDisputeError("Add a short title (at least 4 characters).");
                  return;
                }
                if (disputeDescription.trim().length < 10) {
                  setDisputeError("Describe the issue in at least 10 characters.");
                  return;
                }
                setDisputeError(null);
                createDispute.mutate({
                  purchase_order_id: po.id,
                  category: disputeCategory,
                  title: disputeTitle.trim(),
                  description: disputeDescription.trim(),
                });
              }}
            >
              <AlertTriangle className="h-4 w-4" /> Submit dispute
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {disputeError ? <Alert tone="danger">{disputeError}</Alert> : null}
          <Alert tone="warning" title="Try resolving directly first">
            Most issues are resolved faster by talking to the other party. Raise a dispute when an issue needs a formal record and platform review.
          </Alert>
          <Field label="Category" htmlFor="dispute-category" required>
            <Select id="dispute-category" value={disputeCategory} onChange={(e) => setDisputeCategory(e.target.value)}>
              {DISPUTE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title" htmlFor="dispute-title" required>
            <Input id="dispute-title" value={disputeTitle} onChange={(e) => setDisputeTitle(e.target.value)} maxLength={200} placeholder="e.g. Delivery delayed beyond agreed date" />
          </Field>
          <Field label="Description" htmlFor="dispute-description" required hint="Include what was agreed, what happened, dates and any references. Minimum 10 characters.">
            <Textarea id="dispute-description" rows={5} value={disputeDescription} onChange={(e) => setDisputeDescription(e.target.value)} maxLength={4000} placeholder="Explain the issue with facts and dates." />
          </Field>
          <p className="text-[11px] leading-relaxed text-mist-500">Only one active dispute can be open per order at a time. You can withdraw a dispute you raised while it is still open or under review.</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={() => order.dispute && withdrawDispute.mutate(order.dispute.id)}
        title="Withdraw this dispute?"
        description="The dispute will be closed as withdrawn and the other party will be notified. You can raise a new dispute later if needed."
        confirmLabel="Withdraw dispute"
        loading={withdrawDispute.isPending}
      />

    </div>
  );
}
