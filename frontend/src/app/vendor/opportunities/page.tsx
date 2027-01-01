"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, FileText, MapPin, Search, Sparkles } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FilterPills,
  Input,
  PageHeader,
  Pagination,
  Select,
  SkeletonCards,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { deadlineLabel, formatDate, num } from "@/lib/format";
import { useCategories } from "@/lib/hooks";
import type { OpportunityListResponse } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

export default function VendorOpportunitiesPage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <Suspense fallback={null}>
          <OpportunitiesView />
        </Suspense>
      </AppShell>
    </RequireAuth>
  );
}

type Tab = "all" | "invited" | "high" | "quoted" | "closed";

function OpportunitiesView() {
  const searchParams = useSearchParams();
  const initialFilter = searchParams.get("filter");
  const [tab, setTab] = useState<Tab>(initialFilter === "invited" ? "invited" : "all");
  const [search, setSearch] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [sort, setSort] = useState<"match" | "deadline" | "recent">("match");
  const [page, setPage] = useState(1);
  const categories = useCategories();
  const includeClosed = tab === "closed";

  const query = useQuery({
    queryKey: ["opportunities", { q: submitted, categoryId, sort, page, includeClosed }],
    queryFn: () =>
      api<OpportunityListResponse>(
        `/opportunities${qs({
          q: submitted || undefined,
          category_id: categoryId || undefined,
          sort,
          include_closed: includeClosed || undefined,
          page,
          page_size: includeClosed ? 15 : 30,
        })}`,
      ),
    placeholderData: (prev) => prev,
  });

  const counts = query.data?.counts;
  const items = (query.data?.items ?? []).filter((item) => {
    if (tab === "invited") return item.invitation && ["invited", "viewed"].includes(item.invitation.status);
    if (tab === "high") return item.match !== null && item.match.score >= 70;
    if (tab === "quoted") return item.my_quote !== null && ["submitted", "revised", "clarification_requested"].includes(item.my_quote.status);
    return true;
  });
  const localFilter = tab === "invited" || tab === "high" || tab === "quoted";

  function changeTab(next: string) {
    setTab(next as Tab);
    setPage(1);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Discover"
        title="Opportunities"
        description="Open requirements your business can quote for. Match scores are transparent decision support based on your profile — never a guarantee."
      />

      <div className="card mb-5 space-y-3 p-4">
        <FilterPills
          options={[
            { value: "all", label: "Open", count: counts?.open_total },
            { value: "invited", label: "Invited to you", count: counts?.invited_pending },
            { value: "high", label: "High match (70+)", count: counts?.high_match },
            { value: "quoted", label: "Quoted by you", count: counts?.quoted },
            { value: "closed", label: "Closed / past" },
          ]}
          value={tab}
          onChange={changeTab}
        />
        <div className="grid gap-2 md:grid-cols-[1fr_200px_170px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setSubmitted(search.trim());
                  setPage(1);
                }
              }}
              placeholder="Search open requirements by title, reference or keywords"
              className="pl-9"
              aria-label="Search opportunities"
            />
          </div>
          <Select
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {(categories.data?.items ?? [])
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
          </Select>
          <Select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as typeof sort);
              setPage(1);
            }}
            aria-label="Sort opportunities"
          >
            <option value="match">Best match first</option>
            <option value="deadline">Closing soonest</option>
            <option value="recent">Recently published</option>
          </Select>
          <Button
            variant="secondary"
            onClick={() => {
              setSubmitted(search.trim());
              setPage(1);
            }}
          >
            Search
          </Button>
        </div>
      </div>

      {query.isLoading ? (
        <SkeletonCards count={6} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title={submitted || categoryId ? "No opportunities match these filters" : "No opportunities to show yet"}
          description={
            submitted || categoryId
              ? "Try a different keyword, category or tab."
              : "Public requirements in your categories and direct buyer invitations will appear here. Keep your profile categories and service locations up to date to improve matching."
          }
          action={
            submitted || categoryId ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setSubmitted("");
                  setCategoryId("");
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {items.map((opp) => (
              <Link
                key={opp.id}
                href={`/vendor/opportunities/${opp.id}`}
                className="card card-hover block p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                        {opp.reference_code} · {opp.category?.name ?? "Uncategorised"} · {opp.request_type.toUpperCase()}
                      </p>
                      {opp.invitation && ["invited", "viewed"].includes(opp.invitation.status) ? (
                        <Badge tone="amber">Direct invitation</Badge>
                      ) : null}
                      {opp.recurring ? <Badge tone="violet">Recurring</Badge> : null}
                      {opp.urgency === "urgent" ? <Badge tone="rose">Urgent</Badge> : null}
                    </div>
                    <h2 className="mt-1.5 line-clamp-2 font-display text-base font-semibold text-white sm:text-lg">{opp.title}</h2>
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-mist-400">{opp.description}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-mist-300">
                      <span>{num(opp.quantity)} {opp.unit}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-mist-500" />
                        {opp.delivery_location_city || "Location not specified"}{opp.delivery_location_state ? `, ${opp.delivery_location_state}` : ""}
                      </span>
                      {opp.budget && opp.budget.visibility !== "hidden" && (opp.budget.min !== null || opp.budget.max !== null) ? (
                        <span>
                          Budget {opp.budget.min !== null && opp.budget.max !== null && opp.budget.min !== opp.budget.max ? `${num(opp.budget.min)}–` : ""}
                          {num(opp.budget.max ?? opp.budget.min)}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1 font-medium text-mist-200">
                        <CalendarClock className="h-3 w-3 text-mist-500" />
                        {opp.status !== "open" ? `Closed ${formatDate(opp.closed_at || opp.updated_at)}` : opp.deadline_passed ? "Deadline passed" : deadlineLabel(opp.quotation_deadline)}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-row items-center gap-3 lg:flex-col lg:items-end">
                    {opp.match ? (
                      <div className="rounded-2xl border border-line bg-night-900/60 px-4 py-2.5 text-center">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-mist-500">Match</p>
                        <p className={`font-display text-xl font-bold ${opp.match.score >= 70 ? "text-emerald-300" : opp.match.score >= 45 ? "text-brand-200" : "text-mist-300"}`}>
                          {Math.round(opp.match.score)}%
                        </p>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {opp.my_quote ? (
                        <StatusBadge status={opp.my_quote.status} />
                      ) : opp.can_quote ? (
                        <Badge tone="green">Open for quotes</Badge>
                      ) : (
                        <Badge tone="slate">{opp.status !== "open" ? "Closed" : "Not accepting quotes"}</Badge>
                      )}
                      {opp.my_quote ? (
                        <span className="inline-flex items-center gap-1 text-xs text-aqua-200">
                          <FileText className="h-3 w-3" /> {opp.my_quote.currency} {num(opp.my_quote.total_amount)} · v{opp.my_quote.version_number}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
          {localFilter ? (
            <p className="mt-4 text-center text-[11px] text-mist-500">
              Showing {items.length} filtered result{items.length === 1 ? "" : "s"} on this page. Use the tabs without filters or search to page through everything.
            </p>
          ) : query.data ? (
            <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
          ) : null}
        </>
      )}
    </div>
  );
}
