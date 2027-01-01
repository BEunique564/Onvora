"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FilterPills,
  LoadingBlock,
  PageHeader,
  Pagination,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DISPUTE_CATEGORIES } from "@/lib/status";
import type { Dispute, DisputeListResponse } from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

const FILTERS = [
  { value: "", label: "All" },
  { value: "open", label: "Open" },
  { value: "under_review", label: "Under Review" },
  { value: "resolved", label: "Resolved" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
];

export default function DisputesPage() {
  return (
    <RequireAuth roles={["buyer", "vendor"]}>
      <AppShell>
        <DisputesView />
      </AppShell>
    </RequireAuth>
  );
}

function DisputesView() {
  const { session } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const myParty = session?.user.account_type === "vendor" ? "vendor" : "buyer";

  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [withdrawTarget, setWithdrawTarget] = useState<Dispute | null>(null);

  const query = useQuery({
    queryKey: ["disputes", { status, page }],
    queryFn: () => api<DisputeListResponse>(`/disputes${qs({ status: status || undefined, page, page_size: 12 })}`),
    placeholderData: (prev) => prev,
  });

  const withdraw = useMutation({
    mutationFn: (disputeId: string) => api<Dispute>(`/disputes/${disputeId}/withdraw`, { method: "POST" }),
    onSuccess: () => {
      setWithdrawTarget(null);
      toast.success("Dispute withdrawn", "The dispute has been closed as withdrawn and the other party has been notified.");
      queryClient.invalidateQueries({ queryKey: ["disputes"] });
      queryClient.invalidateQueries({ queryKey: ["order"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (err) => {
      setWithdrawTarget(null);
      toast.error("Could not withdraw dispute", errorMessage(err));
    },
  });

  const data = query.data;

  return (
    <div>
      <PageHeader
        eyebrow="Issue resolution"
        title="Disputes"
        description="Disputes you raised or that were raised against your organisation on a purchase order. ONVORA support reviews every dispute; both parties can see the outcome here."
      />

      <Alert tone="info" className="mb-5" title="How disputes work">
        Either party can raise a dispute from an order when delivery, quality, payment or scope does not match what was agreed. An ONVORA support admin reviews
        the record and records a resolution. A dispute can be withdrawn by the party that raised it while it is open or under review.
      </Alert>

      <div className="mb-5">
        <FilterPills
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          options={FILTERS}
        />
      </div>

      {query.isLoading ? (
        <LoadingBlock label="Loading disputes…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Scale className="h-5 w-5" />}
          title={status ? "No disputes with this status" : "No disputes"}
          description={
            status
              ? "Try another status filter to see the rest of your disputes."
              : "There are no disputes on your orders. If an issue comes up during delivery or payment, open the order and use “Raise a dispute”."
          }
          action={
            status ? (
              <Button variant="secondary" size="sm" onClick={() => setStatus("")}>
                Show all disputes
              </Button>
            ) : (
              <Link href="/orders" className="btn btn-secondary btn-sm">
                View orders
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {data?.items.map((dispute) => {
              const canWithdraw =
                dispute.raised_by_party === myParty && (dispute.status === "open" || dispute.status === "under_review");
              const counterparty =
                myParty === "buyer"
                  ? dispute.vendor_name || "Vendor"
                  : dispute.organisation_name || "Buyer organisation";
              return (
                <article key={dispute.id} className="card p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-white">{dispute.reference}</span>
                        <StatusBadge status={dispute.status} />
                        <Badge tone="slate">
                          {DISPUTE_CATEGORIES.find((c) => c.value === dispute.category)?.label ?? dispute.category}
                        </Badge>
                        <Badge tone={dispute.raised_by_party === myParty ? "brand" : "amber"}>
                          {dispute.raised_by_party === myParty ? "Raised by your side" : `Raised by the ${dispute.raised_by_party}`}
                        </Badge>
                      </div>
                      <h2 className="mt-2.5 font-display text-base font-semibold text-white">{dispute.title}</h2>
                      <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-mist-300">{dispute.description}</p>
                      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-mist-500">
                        <span>
                          Order:{" "}
                          {dispute.purchase_order_id ? (
                            <Link href={`/orders/${dispute.purchase_order_id}`} className="link">
                              {dispute.po_number || "View order"}
                            </Link>
                          ) : (
                            dispute.po_number || "—"
                          )}
                        </span>
                        <span>{myParty === "buyer" ? "Vendor" : "Buyer"}: {counterparty}</span>
                        <span>Raised {formatDate(dispute.created_at, true)}</span>
                        {dispute.resolved_at ? <span>Closed {formatDate(dispute.resolved_at, true)}</span> : null}
                      </p>

                      {dispute.resolution ? (
                        <div className="mt-3 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] px-4 py-3">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200/80">Resolution</p>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-mist-100">{dispute.resolution}</p>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      {dispute.purchase_order_id ? (
                        <Link href={`/orders/${dispute.purchase_order_id}`} className="btn btn-secondary btn-sm">
                          Open order
                        </Link>
                      ) : null}
                      {canWithdraw ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-rose-300 hover:bg-rose-500/10"
                          onClick={() => setWithdrawTarget(dispute)}
                        >
                          Withdraw
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {dispute.status === "open" || dispute.status === "under_review" ? (
                    <p className="mt-3 flex items-start gap-2 border-t border-line pt-3 text-[11px] leading-relaxed text-mist-400">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                      {dispute.status === "open"
                        ? "Waiting for ONVORA support to review this dispute."
                        : "ONVORA support is reviewing this dispute and will record a resolution here."}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
          {data ? <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} /> : null}
        </>
      )}

      <ConfirmDialog
        open={Boolean(withdrawTarget)}
        onClose={() => setWithdrawTarget(null)}
        onConfirm={() => withdrawTarget && withdraw.mutate(withdrawTarget.id)}
        title="Withdraw this dispute?"
        description={
          withdrawTarget ? (
            <>
              Dispute <strong className="text-white">{withdrawTarget.reference}</strong> ({withdrawTarget.title}) will be closed as withdrawn. The other party
              and ONVORA support will be notified. You can raise a new dispute later if the issue is unresolved.
            </>
          ) : null
        }
        confirmLabel="Withdraw dispute"
        loading={withdraw.isPending}
      />
    </div>
  );
}
