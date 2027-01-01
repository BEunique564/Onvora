"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, FileText, MapPin, Plus, Search } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Button,
  EmptyState,
  ErrorState,
  FilterPills,
  Input,
  LinkButton,
  Pagination,
  PageHeader,
  SkeletonCards,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { deadlineLabel, formatDate, num } from "@/lib/format";
import { REQUEST_STATUS_FILTERS } from "@/lib/status";
import type { RequestListResponse } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

export default function RequirementsPage() {
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <RequirementsView />
      </AppShell>
    </RequireAuth>
  );
}

function RequirementsView() {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["requests", { status, q: submittedSearch, page }],
    queryFn: () =>
      api<RequestListResponse>(`/requests${qs({ status: status || undefined, q: submittedSearch || undefined, page, page_size: 12 })}`),
    placeholderData: (prev) => prev,
  });

  const counts = query.data?.counts ?? {};
  const totalAll = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const filterOptions = REQUEST_STATUS_FILTERS.map((f) => ({
    value: f.value,
    label: f.label,
    count: f.value === "" ? totalAll : (counts[f.value] ?? 0),
  }));

  function changeStatus(next: string) {
    setStatus(next);
    setPage(1);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Procurement pipeline"
        title="Requirements"
        description="Track drafts, open RFQs, quotes under review and awarded work. Publish a draft when you are ready for vendors to respond."
        actions={
          <LinkButton href="/requirements/new">
            <Plus className="h-4 w-4" /> Post Requirement
          </LinkButton>
        }
      />

      <div className="card mb-5 flex flex-col gap-3 p-4">
        <FilterPills options={filterOptions} value={status} onChange={changeStatus} />
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmittedSearch(search.trim());
            setPage(1);
          }}
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title or reference (e.g. REQ-2026)"
              className="pl-9"
              aria-label="Search requirements"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="secondary">Search</Button>
            {submittedSearch ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setSearch("");
                  setSubmittedSearch("");
                  setPage(1);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </div>

      {query.isLoading ? (
        <SkeletonCards count={6} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : !query.data || query.data.items.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" />}
          title={status || submittedSearch ? "No requirements match these filters" : "You haven't posted a requirement yet"}
          description={
            status || submittedSearch
              ? "Try clearing the filters or using a different search term."
              : "Start with a rough brief — ONVORA's AI assistant extracts quantity, specs, budget and timeline for you to review before publishing."
          }
          action={
            status || submittedSearch ? (
              <Button variant="secondary" size="sm" onClick={() => { setStatus(""); setSearch(""); setSubmittedSearch(""); setPage(1); }}>
                Clear filters
              </Button>
            ) : (
              <LinkButton href="/requirements/new" size="sm">
                <Plus className="h-3.5 w-3.5" /> Post your first requirement
              </LinkButton>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {query.data.items.map((req) => (
              <Link
                key={req.id}
                href={`/requirements/${req.id}`}
                className="card card-hover block p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                      {req.reference_code} · {req.request_type.toUpperCase()} · {req.category?.name ?? "Uncategorised"}
                    </p>
                    <h2 className="mt-1 line-clamp-2 font-display text-base font-semibold text-white">{req.title}</h2>
                  </div>
                  <StatusBadge status={req.status} />
                </div>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-mist-400">{req.description}</p>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs text-mist-400 sm:grid-cols-4">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-mist-500">Quantity</p>
                    <p className="mt-0.5 font-medium text-mist-100">{num(req.quantity)} {req.unit}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-mist-500">Quotes</p>
                    <p className="mt-0.5 inline-flex items-center gap-1 font-medium text-mist-100"><FileText className="h-3 w-3" /> {num(req.quote_count ?? 0)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-mist-500">Deadline</p>
                    <p className="mt-0.5 font-medium text-mist-100">{req.quotation_deadline ? formatDate(req.quotation_deadline) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-mist-500">Location</p>
                    <p className="mt-0.5 flex items-center gap-1 font-medium text-mist-100">
                      <MapPin className="h-3 w-3 shrink-0" /> <span className="truncate">{req.delivery_location_city || "—"}</span>
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-[11px] text-mist-500">
                  <span>
                    {req.status === "draft"
                      ? `Draft saved ${formatDate(req.updated_at)}`
                      : req.status === "open"
                        ? deadlineLabel(req.quotation_deadline)
                        : `Updated ${formatDate(req.updated_at)}`}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">
                    {req.visibility} · {req.bidding_mode}
                  </span>
                </div>
              </Link>
            ))}
          </div>
          <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}
