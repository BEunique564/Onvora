"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Gavel, Scale, XCircle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  FilterPills,
  LoadingBlock,
  Modal,
  PageHeader,
  Pagination,
  Textarea,
} from "@/components/ui";
import { api, ApiError, errorMessage, qs } from "@/lib/api";
import { cn, formatDate } from "@/lib/format";
import { DISPUTE_CATEGORIES } from "@/lib/status";
import type { Dispute, Paginated } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

const STATUS_FILTERS = [
  { value: "", label: "Active & closed" },
  { value: "open", label: "Open" },
  { value: "under_review", label: "Under review" },
  { value: "resolved", label: "Resolved" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
];

function categoryLabel(value: string): string {
  return DISPUTE_CATEGORIES.find((c) => c.value === value)?.label ?? value.replace(/_/g, " ");
}

export default function AdminDisputesPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <AdminDisputesView />
      </AppShell>
    </RequireAuth>
  );
}

function AdminDisputesView() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<Dispute | null>(null);

  const query = useQuery({
    queryKey: ["admin", "disputes", { status, page }],
    queryFn: () => api<Paginated<Dispute>>(`/admin/disputes${qs({ status: status || undefined, page, page_size: 10 })}`),
    placeholderData: (prev) => prev,
  });

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Dispute Resolution"
        description="Review disputes raised by buyers or vendors against purchase orders. Resolution is recorded in the audit log and both parties are notified."
      />

      <div className="mb-5 overflow-x-auto pb-1">
        <FilterPills
          options={STATUS_FILTERS}
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          className="flex-nowrap"
        />
      </div>

      {query.isLoading ? (
        <LoadingBlock label="Loading disputes…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (query.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Scale className="h-5 w-5" />}
          title={status ? "No disputes with this status" : "No disputes raised"}
          description={
            status
              ? "Try another status filter to see other disputes."
              : "When a buyer or vendor raises a dispute on an order, it will appear here for ONVORA admin review."
          }
          action={
            status ? (
              <Button variant="secondary" size="sm" onClick={() => setStatus("")}>
                Clear filter
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <p className="mb-3 text-xs text-mist-400">
            Showing {query.data?.items.length} of {query.data?.total} dispute{query.data?.total === 1 ? "" : "s"}
          </p>
          <div className="space-y-4">
            {query.data?.items.map((dispute) => {
              const isActive = dispute.status === "open" || dispute.status === "under_review";
              return (
                <article key={dispute.id} className="card p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold tracking-wide text-aqua-200">{dispute.reference}</span>
                        <Badge tone="slate">{categoryLabel(dispute.category)}</Badge>
                        <Badge tone={dispute.raised_by_party === "buyer" ? "aqua" : "brand"}>
                          Raised by {dispute.raised_by_party === "buyer" ? "Buyer" : "Vendor"}
                        </Badge>
                        <Badge tone={isActive ? "amber" : dispute.status === "resolved" ? "green" : dispute.status === "rejected" ? "rose" : "slate"}>
                          {dispute.status === "under_review" ? "Under review" : dispute.status.replace(/^./, (c) => c.toUpperCase())}
                        </Badge>
                      </div>
                      <h2 className="mt-2 font-display text-lg font-semibold text-white">{dispute.title}</h2>
                      <p className="mt-2 whitespace-pre-line rounded-xl border border-line bg-night-900/40 px-3.5 py-3 text-sm leading-relaxed text-mist-200">
                        {dispute.description}
                      </p>
                      <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
                        <div className="flex gap-2">
                          <dt className="shrink-0 text-mist-500">Buyer</dt>
                          <dd className="text-mist-200">{dispute.organisation_name || "—"}</dd>
                        </div>
                        <div className="flex gap-2">
                          <dt className="shrink-0 text-mist-500">Vendor</dt>
                          <dd className="text-mist-200">{dispute.vendor_name || "—"}</dd>
                        </div>
                        <div className="flex gap-2">
                          <dt className="shrink-0 text-mist-500">Purchase order</dt>
                          <dd className="text-mist-200">{dispute.po_number || "—"}</dd>
                        </div>
                        <div className="flex gap-2">
                          <dt className="shrink-0 text-mist-500">Raised by</dt>
                          <dd className="text-mist-200">
                            {dispute.raised_by ? `${dispute.raised_by.full_name} (${dispute.raised_by.email})` : "—"}
                          </dd>
                        </div>
                        <div className="flex gap-2">
                          <dt className="shrink-0 text-mist-500">Raised</dt>
                          <dd className="text-mist-200">{formatDate(dispute.created_at, true)}</dd>
                        </div>
                        <div className="flex gap-2">
                          <dt className="shrink-0 text-mist-500">Last updated</dt>
                          <dd className="text-mist-200">{formatDate(dispute.updated_at, true)}</dd>
                        </div>
                      </dl>
                      {dispute.resolution ? (
                        <div
                          className={cn(
                            "mt-3 rounded-xl border px-3.5 py-3 text-sm leading-relaxed",
                            dispute.status === "resolved"
                              ? "border-emerald-400/25 bg-emerald-500/[0.06] text-emerald-100"
                              : "border-rose-400/25 bg-rose-500/[0.06] text-rose-100",
                          )}
                        >
                          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider opacity-80">Admin resolution</p>
                          <p className="whitespace-pre-line">{dispute.resolution}</p>
                          {dispute.resolved_at ? <p className="mt-1.5 text-[11px] opacity-75">Closed {formatDate(dispute.resolved_at, true)}</p> : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-col gap-2 lg:w-44">
                      {isActive ? (
                        <Button size="sm" onClick={() => setTarget(dispute)}>
                          <Gavel className="h-3.5 w-3.5" /> Resolve dispute
                        </Button>
                      ) : (
                        <span className="rounded-lg border border-line px-3 py-2 text-center text-[11px] text-mist-500">No action needed</span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {query.data ? (
            <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
          ) : null}
        </>
      )}

      {target ? <ResolveModal dispute={target} onClose={() => setTarget(null)} /> : null}
    </div>
  );
}

function ResolveModal({ dispute, onClose }: { dispute: Dispute; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<"resolved" | "rejected">("resolved");
  const [resolution, setResolution] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { outcome: "resolved" | "rejected"; resolution: string }) =>
      api(`/admin/disputes/${dispute.id}/resolve`, { method: "POST", body: payload }),
    onSuccess: () => {
      toast.success(
        outcome === "resolved" ? "Dispute resolved" : "Dispute rejected",
        `${dispute.reference} has been closed and both parties have been notified.`,
      );
      queryClient.invalidateQueries({ queryKey: ["admin", "disputes"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (resolution.trim().length < 5) {
      setFieldErrors({ resolution: "Explain the resolution decision (at least 5 characters)." });
      return;
    }
    setFieldErrors({});
    setError(null);
    mutation.mutate({ outcome, resolution: resolution.trim() });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Resolve dispute ${dispute.reference}`}
      description={dispute.title}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="admin-resolve-dispute-form" loading={mutation.isPending}>
            <Gavel className="h-4 w-4" /> Close dispute
          </Button>
        </div>
      }
    >
      <form id="admin-resolve-dispute-form" onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <fieldset>
          <legend className="label">Outcome</legend>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={outcome === "resolved"}
              onClick={() => setOutcome("resolved")}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                outcome === "resolved" ? "border-emerald-400/50 bg-emerald-500/10" : "border-line bg-night-900/40 hover:border-line-strong",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" /> Resolved
              </span>
              <span className="mt-1 block text-[11px] leading-relaxed text-mist-400">The dispute has merit and has been settled or addressed.</span>
            </button>
            <button
              type="button"
              aria-pressed={outcome === "rejected"}
              onClick={() => setOutcome("rejected")}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                outcome === "rejected" ? "border-rose-400/50 bg-rose-500/10" : "border-line bg-night-900/40 hover:border-line-strong",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <XCircle className="h-4 w-4 text-rose-300" /> Rejected
              </span>
              <span className="mt-1 block text-[11px] leading-relaxed text-mist-400">The claim is not supported by the records and is dismissed.</span>
            </button>
          </div>
        </fieldset>

        <Field
          label="Resolution note"
          htmlFor="resolve-note"
          required
          error={fieldErrors.resolution}
          hint="Visible to both buyer and vendor on the order and dispute records, and stored in the audit log."
        >
          <Textarea
            id="resolve-note"
            rows={5}
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
            invalid={Boolean(fieldErrors.resolution)}
            maxLength={4000}
            placeholder="Explain what was reviewed and why the dispute was resolved or rejected…"
          />
        </Field>

        <Alert tone="warning" title="This closes the dispute">
          Closing is final for this dispute. Both the buyer organisation admins and vendor team are notified. A party can raise a new dispute only if the purchase order
          has no other active dispute.
        </Alert>
      </form>
    </Modal>
  );
}
