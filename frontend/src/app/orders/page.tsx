"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, FileText, Package, Search, UserRound, Wallet } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Button,
  EmptyState,
  ErrorState,
  FilterPills,
  Input,
  LinkButton,
  PageHeader,
  Pagination,
  ProgressBar,
  SkeletonCards,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { formatDate, inr, timeAgo } from "@/lib/format";
import { ORDER_STATUS_FILTERS } from "@/lib/status";
import type { OrderListResponse } from "@/lib/types";
import { RequireAuth, useAuth } from "@/app/providers";

export default function OrdersPage() {
  return (
    <RequireAuth roles={["buyer", "vendor"]}>
      <AppShell>
        <OrdersView />
      </AppShell>
    </RequireAuth>
  );
}

function OrdersView() {
  const { session } = useAuth();
  const isBuyer = session?.user.account_type === "buyer";

  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["orders", { status, submitted, page }],
    queryFn: () =>
      api<OrderListResponse>(
        `/orders${qs({ status: status || undefined, q: submitted || undefined, page, page_size: 12 })}`,
      ),
    placeholderData: (prev) => prev,
  });

  const data = query.data;
  const counts = data?.counts ?? {};

  function runSearch() {
    setSubmitted(search.trim());
    setPage(1);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Post-award"
        title={isBuyer ? "Orders & Contracts" : "Orders"}
        description={
          isBuyer
            ? "Track every awarded purchase order: contracts, delivery milestones, invoices, payments, reviews and disputes."
            : "Purchase orders awarded to you. Acknowledge orders, sign contracts, update milestones, raise invoices and confirm payments."
        }
      />

      <div className="card mb-5 space-y-4 p-4">
        <FilterPills
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          options={ORDER_STATUS_FILTERS.map((f) => ({
            value: f.value,
            label: f.label,
            count: f.value === "" ? countsIssuedTotal(counts) : counts[f.value] ?? 0,
          }))}
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") runSearch();
              }}
              placeholder="Search by PO number, requirement title or reference"
              className="pl-9"
              aria-label="Search orders"
            />
          </div>
          <Button onClick={runSearch}>
            <Search className="h-4 w-4" /> Search
          </Button>
          {submitted ? (
            <Button
              variant="ghost"
              onClick={() => {
                setSearch("");
                setSubmitted("");
                setPage(1);
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {query.isLoading ? (
        <SkeletonCards count={4} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={status || submitted ? "No orders match these filters" : "No purchase orders yet"}
          description={
            status || submitted
              ? "Try a different status or search term."
              : isBuyer
                ? "Award a quotation on any requirement to create a purchase order and contract. They will appear here for tracking."
                : "When a buyer awards one of your quotations, the purchase order appears here so you can acknowledge it and start delivery."
          }
          action={
            status || submitted ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStatus("");
                  setSearch("");
                  setSubmitted("");
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            ) : isBuyer ? (
              <LinkButton href="/requirements" size="sm" variant="secondary">
                View requirements
              </LinkButton>
            ) : (
              <LinkButton href="/vendor/opportunities" size="sm" variant="secondary">
                Browse opportunities
              </LinkButton>
            )
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {data?.items.map((order) => {
              const counterparty = isBuyer ? order.vendor?.display_name : order.organisation?.name;
              const milestonePct = order.milestones_total > 0 ? (order.milestones_confirmed / order.milestones_total) * 100 : 0;
              return (
                <article key={order.id} className="card card-hover overflow-hidden">
                  <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/orders/${order.id}`} className="font-display text-base font-semibold text-white transition hover:text-aqua-200">
                          {order.po_number}
                        </Link>
                        <StatusBadge status={order.status} />
                        <span className="text-[11px] text-mist-500">v{order.quotation_version} quote · created {timeAgo(order.created_at)}</span>
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-mist-100">{order.request_title || "Untitled requirement"}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
                        {counterparty ? (
                          <span className="inline-flex items-center gap-1">
                            <UserRound className="h-3.5 w-3.5" /> {isBuyer ? "Vendor" : "Buyer"}: {counterparty}
                          </span>
                        ) : null}
                        {order.next_due_date ? (
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="h-3.5 w-3.5" /> Next milestone due {formatDate(order.next_due_date)}
                          </span>
                        ) : null}
                        {order.invoice_count > 0 ? (
                          <span className="inline-flex items-center gap-1">
                            <FileText className="h-3.5 w-3.5" /> {order.invoice_count} invoice{order.invoice_count === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </p>
                      {order.milestones_total > 0 ? (
                        <div className="mt-3 max-w-sm">
                          <div className="mb-1 flex items-center justify-between text-[11px] text-mist-400">
                            <span>Milestones confirmed</span>
                            <span className="font-semibold text-mist-200">{order.milestones_confirmed} / {order.milestones_total}</span>
                          </div>
                          <ProgressBar value={milestonePct} tone={milestonePct >= 100 ? "green" : "brand"} />
                        </div>
                      ) : (
                        <p className="mt-2 text-[11px] text-mist-500">No delivery milestones yet</p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-row items-center gap-4 lg:flex-col lg:items-end lg:gap-2">
                      <div className="text-left lg:text-right">
                        <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-mist-500">
                          <Wallet className="h-3 w-3" /> Order value
                        </p>
                        <p className="font-display text-xl font-bold text-aqua-200">{inr(order.total_amount)}</p>
                        <p className="text-[11px] text-mist-500">{order.delivery_days} days delivery</p>
                      </div>
                      <LinkButton href={`/orders/${order.id}`} variant="secondary" size="sm">
                        Open order
                      </LinkButton>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {data ? <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} /> : null}
        </>
      )}
    </div>
  );
}

function countsIssuedTotal(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}
