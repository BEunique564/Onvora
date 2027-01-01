"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Building2,
  CalendarCheck2,
  ClipboardList,
  FileText,
  MessageSquareText,
  Package,
  Star,
  Timer,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  BarSeries,
  Badge,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  RatingStars,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, inr, num } from "@/lib/format";
import type { BuyerAnalytics } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

export default function BuyerAnalyticsPage() {
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <BuyerAnalyticsView />
      </AppShell>
    </RequireAuth>
  );
}

function monthLabel(month: string): string {
  const [year, m] = month.split("-").map((v) => Number(v));
  if (!year || !m) return month;
  return new Date(year, m - 1, 1).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
}

function BuyerAnalyticsView() {
  const query = useQuery({
    queryKey: ["analytics", "buyer"],
    queryFn: () => api<BuyerAnalytics>("/analytics/buyer"),
  });

  if (query.isLoading) return <LoadingBlock label="Computing analytics…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Analytics unavailable."} onRetry={() => query.refetch()} />;
  }
  const data = query.data;
  const requestStatusCounts = Object.entries(data.requests.by_status).filter(([, n]) => n > 0);
  const categoryShare = data.spend.by_category.slice(0, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights"
        title="Procurement Analytics"
        description="Every metric below is computed live from your organisation's requirements, quotations, orders, milestones and reviews. Metrics show “—” until there is enough data to be meaningful."
        actions={<Badge tone="slate">Generated {formatDate(data.generated_at, true)}</Badge>}
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Awarded spend"
          value={inr(data.spend.awarded_total, { compact: true })}
          sub={`${inr(data.spend.paid_total, { compact: true })} recorded/paid · ${inr(data.spend.invoiced_total, { compact: true })} invoiced`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="green"
        />
        <StatCard
          label="Requirements posted"
          value={num(data.requests.total)}
          sub={`${num(data.requests.published)} published · ${num(data.requests.awarded)} awarded`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="brand"
        />
        <StatCard
          label="Average days to award"
          value={data.requests.average_days_to_award === null ? "—" : `${data.requests.average_days_to_award} days`}
          sub={
            data.requests.award_rate_percent === null
              ? "No published requirements yet"
              : `${data.requests.award_rate_percent}% of published requirements awarded`
          }
          icon={<Timer className="h-4 w-4" />}
          tone="aqua"
        />
        <StatCard
          label="On-time delivery"
          value={data.delivery.on_time_rate_percent === null ? "—" : `${data.delivery.on_time_rate_percent}%`}
          sub={`${num(data.delivery.on_time_milestones)} of ${num(data.delivery.confirmed_milestones)} confirmed milestones on time`}
          icon={<CalendarCheck2 className="h-4 w-4" />}
          tone="amber"
        />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <SectionCard title="Monthly awarded spend" description="Purchase order value awarded by your organisation, by month of award.">
          <BarSeries
            data={data.spend.monthly.map((m) => ({
              label: monthLabel(m.month),
              value: m.value,
              sub: `${m.count} order${m.count === 1 ? "" : "s"}`,
            }))}
            valueFormatter={(v) => inr(v, { compact: true })}
            emptyLabel="No awarded orders yet"
          />
        </SectionCard>

        <SectionCard title="Vendor response" description="How vendors are responding to your published requirements.">
          <dl className="space-y-2.5">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
              <dt className="flex items-center gap-2 text-xs text-mist-300">
                <FileText className="h-3.5 w-3.5 text-mist-500" /> Active quotations received
              </dt>
              <dd className="text-sm font-semibold text-white">{num(data.quotations.total_active)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
              <dt className="text-xs text-mist-300">Requirements with at least one quote</dt>
              <dd className="text-sm font-semibold text-white">{num(data.quotations.requests_with_quotes)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
              <dt className="text-xs text-mist-300">Average quotes per quoted requirement</dt>
              <dd className="text-sm font-semibold text-white">
                {data.quotations.average_per_quoted_request === null ? "—" : data.quotations.average_per_quoted_request}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
              <dt className="text-xs text-mist-300">Invited vendors who responded</dt>
              <dd className="text-sm font-semibold text-white">
                {data.quotations.response_rate_percent === null ? "—" : `${data.quotations.response_rate_percent}%`}
              </dd>
            </div>
          </dl>
          <p className="mt-4 text-[11px] leading-relaxed text-mist-500">
            Response rate compares vendors invited to your requirements with those who submitted a quotation. It is only shown once invitations exist.
          </p>
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Spend by category" description="Awarded purchase order value grouped by procurement category.">
          {categoryShare.length === 0 ? (
            <EmptyState icon={<Package className="h-5 w-5" />} title="No awarded spend yet" description="Award your first quotation to see category spend breakdowns here." />
          ) : (
            <div className="space-y-2.5">
              {categoryShare.map((row) => {
                const share = data.spend.awarded_total > 0 ? Math.round((row.value / data.spend.awarded_total) * 100) : 0;
                return (
                  <div key={row.category_id} className="rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="truncate text-sm font-medium text-mist-100">{row.category}</p>
                      <span className="shrink-0 text-sm font-semibold text-aqua-200">{inr(row.value)}</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                      <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-aqua-400" style={{ width: `${share}%` }} />
                    </div>
                    <p className="mt-1.5 text-[11px] text-mist-500">
                      {share}% of awarded spend · {num(row.orders)} order{row.orders === 1 ? "" : "s"}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Top vendors by awarded value"
          description="Vendors your organisation has awarded the most work to."
          action={
            <Link href="/find-vendors" className="text-xs font-semibold text-aqua-300 hover:text-aqua-200">
              Find vendors
            </Link>
          }
        >
          {data.spend.by_vendor.length === 0 ? (
            <EmptyState icon={<Building2 className="h-5 w-5" />} title="No awarded vendors yet" description="Once you award a quotation, the vendor will appear here." />
          ) : (
            <div className="space-y-2.5">
              {data.spend.by_vendor.map((row, index) => (
                <div key={row.vendor_id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-xs font-bold text-brand-200">{index + 1}</span>
                    <div className="min-w-0">
                      <Link href={`/vendors/${row.vendor_id}`} className="block truncate text-sm font-medium text-white hover:text-aqua-200">
                        {row.vendor_name}
                      </Link>
                      <p className="text-[11px] text-mist-500">
                        {num(row.orders)} order{row.orders === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold text-aqua-200">{inr(row.value)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <SectionCard title="Requirements by status" description="Current status of every requirement your organisation has created.">
          {requestStatusCounts.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No requirements yet"
              description="Post your first requirement to start collecting quotations from vendors."
              action={
                <Link href="/requirements/new" className="btn btn-primary btn-sm">
                  Post Requirement
                </Link>
              }
            />
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {requestStatusCounts.map(([status, count]) => (
                <div key={status} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                  <StatusBadge status={status} />
                  <span className="text-sm font-semibold text-white">{num(count)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Reviews you have left" description="Vendor reviews are only possible after a completed order.">
          {data.reviews.count === 0 ? (
            <EmptyState
              icon={<Star className="h-5 w-5" />}
              title="No reviews yet"
              description="Complete an order with a vendor, then leave an honest review to help your team and other buyers."
            />
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-night-900/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Your average vendor rating</p>
                <div className="mt-1.5">
                  <RatingStars value={data.reviews.average_rating} count={data.reviews.count} size="md" />
                </div>
                <p className="mt-1.5 text-xs text-mist-400">
                  Based on {num(data.reviews.count)} review{data.reviews.count === 1 ? "" : "s"} you have submitted
                </p>
              </div>
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/10 text-amber-200 ring-1 ring-inset ring-amber-400/25">
                <MessageSquareText className="h-5 w-5" />
              </span>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5 text-xs text-mist-300">
            <span>Invoiced value (all statuses)</span>
            <span className="font-semibold text-white">{inr(data.spend.invoiced_total)}</span>
          </div>
        </SectionCard>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-mist-500">
        <span>{data.zero_state_note}</span>
        <span className="inline-flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5" /> Computed live from your organisation&apos;s records
        </span>
      </div>
    </div>
  );
}
