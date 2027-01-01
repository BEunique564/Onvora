"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, RefreshCw, ScrollText, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Pagination,
  SectionCard,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { AuditIntegrity, AuditEvent, Paginated } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

export default function AdminAuditPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <AuditView />
      </AppShell>
    </RequireAuth>
  );
}

function AuditView() {
  const [actionInput, setActionInput] = useState("");
  const [entityInput, setEntityInput] = useState("");
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [filters, setFilters] = useState({ action: "", entity_type: "", date_from: "", date_to: "" });
  const [page, setPage] = useState(1);

  const integrity = useQuery({
    queryKey: ["admin", "audit", "integrity"],
    queryFn: () => api<AuditIntegrity>("/admin/audit/integrity"),
  });

  const query = useQuery({
    queryKey: ["admin", "audit", "events", { ...filters, page }],
    queryFn: () =>
      api<Paginated<AuditEvent>>(
        `/admin/audit${qs({
          action: filters.action || undefined,
          entity_type: filters.entity_type || undefined,
          date_from: filters.date_from || undefined,
          date_to: filters.date_to || undefined,
          page,
          page_size: 25,
        })}`,
      ),
    placeholderData: (prev) => prev,
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFilters({
      action: actionInput.trim(),
      entity_type: entityInput.trim(),
      date_from: fromInput,
      date_to: toInput,
    });
    setPage(1);
  }

  function clear() {
    setActionInput("");
    setEntityInput("");
    setFromInput("");
    setToInput("");
    setFilters({ action: "", entity_type: "", date_from: "", date_to: "" });
    setPage(1);
  }

  const hasFilters = Boolean(filters.action || filters.entity_type || filters.date_from || filters.date_to);
  const integrityData = integrity.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Audit Log"
        description="Append-only, hash-chained record of security-relevant and business actions. Each entry links to the previous entry's hash so tampering is detectable."
        actions={
          <Badge tone="slate">
            {query.data ? `${query.data.total} event${query.data.total === 1 ? "" : "s"}` : "Events"}
          </Badge>
        }
      />

      {/* Integrity card */}
      <SectionCard
        title="Chain integrity"
        description="Verifies the stored hash chain across every audit event from the beginning of the log."
        action={
          <Button variant="secondary" size="sm" onClick={() => integrity.refetch()} loading={integrity.isFetching}>
            <RefreshCw className="h-3.5 w-3.5" /> Re-check
          </Button>
        }
      >
        {integrity.isLoading ? (
          <LoadingBlock label="Verifying audit chain…" className="py-6" />
        ) : integrity.isError || !integrityData ? (
          <ErrorState message={integrity.isError ? errorMessage(integrity.error) : "Integrity check unavailable."} onRetry={() => integrity.refetch()} />
        ) : integrityData.valid ? (
          <Alert tone="success" title="Audit chain is intact">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> {integrityData.checked} event{integrityData.checked === 1 ? "" : "s"} verified
              </span>
              {integrityData.head_hash ? (
                <span className="font-mono text-[10px] text-emerald-200/80">Head hash: {integrityData.head_hash}</span>
              ) : null}
            </div>
            {integrityData.message ? <p className="mt-1 text-xs text-emerald-100/80">{integrityData.message}</p> : null}
          </Alert>
        ) : (
          <Alert tone="danger" title="Audit chain verification failed">
            <p className="text-xs">
              {integrityData.message || "The stored audit chain does not match the expected hashes."}
              {typeof integrityData.first_invalid_seq === "number" ? ` First mismatch at event #${integrityData.first_invalid_seq}.` : ""}
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold">
              <ShieldAlert className="h-3.5 w-3.5" /> Investigate database access immediately.
            </p>
          </Alert>
        )}
      </SectionCard>

      {/* Filters */}
      <form onSubmit={submit} className="card grid gap-3 p-4 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto]" noValidate>
        <Field label="Action" htmlFor="audit-action">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <Input
              id="audit-action"
              value={actionInput}
              onChange={(e) => setActionInput(e.target.value)}
              placeholder="e.g. quotation.submitted"
              className="pl-9 font-mono text-xs"
              maxLength={80}
            />
          </div>
        </Field>
        <Field label="Entity type" htmlFor="audit-entity">
          <Input
            id="audit-entity"
            value={entityInput}
            onChange={(e) => setEntityInput(e.target.value)}
            placeholder="e.g. purchase_order"
            className="font-mono text-xs"
            maxLength={48}
          />
        </Field>
        <Field label="From date" htmlFor="audit-from">
          <Input id="audit-from" type="date" value={fromInput} onChange={(e) => setFromInput(e.target.value)} />
        </Field>
        <Field label="To date" htmlFor="audit-to">
          <Input id="audit-to" type="date" value={toInput} onChange={(e) => setToInput(e.target.value)} />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="submit">
            <Search className="h-4 w-4" /> Filter
          </Button>
          {hasFilters ? (
            <Button type="button" variant="ghost" onClick={clear}>
              Clear
            </Button>
          ) : null}
        </div>
        <p className="text-[11px] leading-relaxed text-mist-500 lg:col-span-5">
          Actions are lower-case dotted names such as <code className="text-mist-300">request.published</code>,{" "}
          <code className="text-mist-300">quotation.submitted</code>, <code className="text-mist-300">order.awarded</code> or{" "}
          <code className="text-mist-300">admin.user_status_changed</code>. Dates are interpreted in UTC.
        </p>
      </form>

      {query.isLoading ? (
        <LoadingBlock label="Loading audit events…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (query.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-5 w-5" />}
          title={hasFilters ? "No audit events match these filters" : "No audit events recorded yet"}
          description={
            hasFilters
              ? "Try widening the date range or clearing the action and entity filters."
              : "Every significant action across sign-in, requirements, quotations, orders, payments and administration is recorded here."
          }
          action={
            hasFilters ? (
              <Button variant="secondary" size="sm" onClick={clear}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="space-y-2.5">
            {query.data?.items.map((event) => (
              <article key={event.id} className="card p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 font-mono text-[10px] font-bold text-brand-200 ring-1 ring-inset ring-brand-400/20">
                      #{event.seq}
                    </span>
                    <div className="min-w-0">
                      <p className="break-all font-mono text-[13px] font-semibold text-white">{event.action}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-mist-400">
                        <span>
                          {event.actor ? `${event.actor.full_name} (${event.actor.email})` : "System / unauthenticated"}
                        </span>
                        {event.actor_role ? <Badge tone="slate">{event.actor_role}</Badge> : null}
                        <span className="text-mist-500">
                          {event.entity_type}
                          {event.entity_id ? ` · ${event.entity_id}` : ""}
                        </span>
                      </p>
                      {event.ip_address ? <p className="mt-0.5 text-[11px] text-mist-500">IP {event.ip_address}</p> : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-left sm:text-right">
                    <p className="text-xs font-medium text-mist-200">{formatDate(event.occurred_at, true)}</p>
                    {event.event_hash ? (
                      <p className="mt-0.5 font-mono text-[10px] text-mist-500" title={`Previous: ${event.prev_hash ?? "—"}`}>
                        hash {event.event_hash.slice(0, 16)}…
                      </p>
                    ) : null}
                  </div>
                </div>
                {event.metadata && Object.keys(event.metadata).length > 0 ? (
                  <details className="group mt-3 rounded-xl border border-line bg-night-900/40">
                    <summary className="cursor-pointer select-none px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-mist-400 transition hover:text-white">
                      Metadata
                    </summary>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all border-t border-line px-3.5 py-3 font-mono text-[11px] leading-relaxed text-mist-300">
                      {JSON.stringify(event.metadata, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </article>
            ))}
          </div>
          {query.data ? (
            <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
          ) : null}
        </>
      )}

      <div className="flex items-start gap-2.5 rounded-xl border border-line bg-night-900/40 px-4 py-3 text-[11px] leading-relaxed text-mist-500">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300/70" />
        <span>
          Audit events are written inside the same database transaction as the action they record where possible, and are never edited or deleted through the application.
          The integrity check recomputes each event hash from its content and the previous event&apos;s hash.
        </span>
      </div>
    </div>
  );
}
