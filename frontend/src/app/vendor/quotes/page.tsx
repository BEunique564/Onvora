"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Search, Sparkles } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Button,
  EmptyState,
  ErrorState,
  FilterPills,
  Input,
  LinkButton,
  PageHeader,
  SkeletonCards,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, inr, timeAgo } from "@/lib/format";
import type { QuotationListItem } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

const STATUS_TABS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "submitted", label: "Submitted" },
  { value: "revised", label: "Revised" },
  { value: "clarification_requested", label: "Needs response" },
  { value: "accepted", label: "Awarded" },
  { value: "not_selected", label: "Not selected" },
  { value: "withdrawn", label: "Withdrawn" },
];

const ACTIVE = new Set(["submitted", "revised", "clarification_requested"]);

export default function VendorQuotesPage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <VendorQuotesView />
      </AppShell>
    </RequireAuth>
  );
}

function VendorQuotesView() {
  const [tab, setTab] = useState("");
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["quotations", "vendor"],
    queryFn: () => api<{ items: QuotationListItem[]; total: number }>("/quotations"),
  });

  const all = useMemo(() => query.data?.items ?? [], [query.data]);
  const counts = useMemo(() => {
    const map: Record<string, number> = { "": all.length, active: 0 };
    for (const q of all) {
      map[q.status] = (map[q.status] ?? 0) + 1;
      if (ACTIVE.has(q.status)) map.active += 1;
    }
    return map;
  }, [all]);

  const filtered = all.filter((q) => {
    if (tab === "active" && !ACTIVE.has(q.status)) return false;
    if (tab && tab !== "active" && q.status !== tab) return false;
    if (search.trim()) {
      const needle = search.trim().toLowerCase();
      return (
        (q.request_title ?? "").toLowerCase().includes(needle) ||
        (q.request_reference ?? "").toLowerCase().includes(needle) ||
        (q.buyer_organisation ?? "").toLowerCase().includes(needle)
      );
    }
    return true;
  });

  return (
    <div>
      <PageHeader
        eyebrow="Your offers"
        title="My Quotations"
        description="Every offer you've submitted, with revisions tracked as immutable versions. Open a quotation to chat with the buyer, respond to a counter-offer or revise before the deadline."
        actions={
          <LinkButton href="/vendor/opportunities">
            <Sparkles className="h-4 w-4" /> Find opportunities
          </LinkButton>
        }
      />

      <div className="card mb-5 space-y-3 p-4">
        <FilterPills
          options={STATUS_TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] ?? 0 }))}
          value={tab}
          onChange={setTab}
        />
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by requirement, reference or buyer" className="pl-9" aria-label="Search quotations" />
        </div>
      </div>

      {query.isLoading ? (
        <SkeletonCards count={5} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={all.length === 0 ? "You haven't submitted any quotations yet" : "No quotations match these filters"}
          description={
            all.length === 0
              ? "Browse open requirements matched to your profile and submit your first itemised offer."
              : "Try a different status tab or clear your search."
          }
          action={
            all.length === 0 ? (
              <LinkButton href="/vendor/opportunities" size="sm">
                Browse opportunities
              </LinkButton>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => { setTab(""); setSearch(""); }}>
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((q) => (
            <Link key={q.id} href={`/quotes/${q.id}`} className="card card-hover block p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                    {q.request_reference} · {q.buyer_organisation || "Buyer"}
                  </p>
                  <h2 className="mt-1 line-clamp-1 font-display text-base font-semibold text-white">{q.request_title}</h2>
                  <p className="mt-1.5 text-xs text-mist-400">
                    Version {q.version_number} · {q.delivery_days} days delivery
                    {q.validity_until ? ` · valid until ${formatDate(q.validity_until)}` : ""}
                    {" · "}
                    {q.revised_at ? `revised ${timeAgo(q.revised_at)}` : `submitted ${timeAgo(q.submitted_at)}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                  <span className="font-display text-lg font-bold text-aqua-200">{inr(q.total_amount)}</span>
                  <StatusBadge status={q.status} />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
