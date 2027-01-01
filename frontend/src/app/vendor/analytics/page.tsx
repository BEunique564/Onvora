"use client";

import { useQuery } from "@tanstack/react-query";
import { BarChart3, CalendarCheck2, FileText, Package, Star, TrendingUp, Wallet } from "lucide-react";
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
  VerifiedBadge,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, inr, num, titleCase } from "@/lib/format";
import type { VendorAnalytics } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

export default function VendorAnalyticsPage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <VendorAnalyticsView />
      </AppShell>
    </RequireAuth>
  );
}

function VendorAnalyticsView() {
  const query = useQuery({
    queryKey: ["analytics", "vendor"],
    queryFn: () => api<VendorAnalytics>("/analytics/vendor"),
  });

  if (query.isLoading) return <LoadingBlock label="Computing analytics…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Analytics unavailable."} onRetry={() => query.refetch()} />;
  }
  const data = query.data;
  const quoteStatusCounts = Object.entries(data.quotations.by_status).filter(([, n]) => n > 0);
  const orderStatusCounts = Object.entries(data.orders.by_status).filter(([, n]) => n > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights"
        title="Vendor Analytics"
        description="Every metric below is computed live from your own quotations, orders, milestones and payments. Metrics show “—” until there is enough data to be meaningful."
        actions={<Badge tone="slate">Generated {formatDate(data.generated_at, true)}</Badge>}
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Awarded value"
          value={inr(data.revenue.awarded_value, { compact: true })}
          sub={`${num(data.quotations.awarded)} of ${num(data.quotations.total)} quotations awarded`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="green"
        />
        <StatCard
          label="Win rate"
          value={data.quotations.win_rate_percent === null ? "—" : `${data.quotations.win_rate_percent}%`}
          sub={`${num(data.quotations.awarded)} awarded · ${num(data.quotations.not_selected)} not selected`}
          icon={<BarChart3 className="h-4 w-4" />}
          tone="brand"
        />
        <StatCard
          label="Confirmed payments"
          value={inr(data.revenue.confirmed_payments, { compact: true })}
          sub={`${inr(data.revenue.pending_payment_confirmation, { compact: true })} pending confirmation`}
          icon={<Wallet className="h-4 w-4" />}
          tone="aqua"
        />
        <StatCard
          label="On-time milestones"
          value={data.delivery.on_time_rate_percent === null ? "—" : `${data.delivery.on_time_rate_percent}%`}
          sub={`${num(data.delivery.on_time_milestones)} of ${num(data.delivery.confirmed_milestones)} confirmed on time`}
          icon={<CalendarCheck2 className="h-4 w-4" />}
          tone="amber"
        />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <SectionCard title="Monthly awarded value" description="Purchase order value awarded to you, by month of award.">
          <BarSeries
            data={data.orders.monthly_awarded.map((m) => ({ label: m.month, value: m.value, sub: `${m.count} order${m.count === 1 ? "" : "s"}` }))}
            valueFormatter={(v) => inr(v, { compact: true })}
            emptyLabel="No awarded orders yet"
          />
        </SectionCard>

        <SectionCard title="Quotation pipeline" description="Current status of all quotations you have submitted.">
          {quoteStatusCounts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-xs text-mist-500">No quotations submitted yet.</p>
          ) : (
            <div className="space-y-2.5">
              {quoteStatusCounts.map(([status, count]) => (
                <div key={status} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                  <StatusBadge status={status} />
                  <span className="text-sm font-semibold text-white">{num(count)}</span>
                </div>
              ))}
              <p className="pt-1 text-[11px] leading-relaxed text-mist-500">{data.quotations.win_rate_note}</p>
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Category performance" description="Where your quotes and awards come from.">
          {data.category_performance.length === 0 ? (
            <EmptyState icon={<FileText className="h-5 w-5" />} title="No category activity yet" description="Submit quotations in categories you serve to see performance here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wider text-mist-500">
                    <th className="py-2 pr-3 font-semibold">Category</th>
                    <th className="py-2 pr-3 text-right font-semibold">Quotes</th>
                    <th className="py-2 pr-3 text-right font-semibold">Orders</th>
                    <th className="py-2 text-right font-semibold">Awarded value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {data.category_performance.map((row) => (
                    <tr key={row.category_id}>
                      <td className="py-2.5 pr-3 font-medium text-mist-100">{row.category}</td>
                      <td className="py-2.5 pr-3 text-right text-mist-300">{num(row.quotes_submitted)}</td>
                      <td className="py-2.5 pr-3 text-right text-mist-300">{num(row.orders_awarded)}</td>
                      <td className="py-2.5 text-right font-semibold text-aqua-200">{inr(row.awarded_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Top buyers" description="Buyer organisations with the most awarded value to you.">
          {data.top_buyers.length === 0 ? (
            <EmptyState icon={<Package className="h-5 w-5" />} title="No awarded orders yet" description="Once a buyer awards your quotation you'll see them here." />
          ) : (
            <div className="space-y-2.5">
              {data.top_buyers.map((buyer, index) => (
                <div key={buyer.organisation_id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-xs font-bold text-brand-200">{index + 1}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{buyer.organisation_name}</p>
                      <p className="text-[11px] text-mist-500">{num(buyer.orders)} order{buyer.orders === 1 ? "" : "s"}</p>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold text-aqua-200">{inr(buyer.value)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Orders by status" description="All purchase orders issued to you.">
          {orderStatusCounts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-xs text-mist-500">No purchase orders yet.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {orderStatusCounts.map(([status, count]) => (
                <div key={status} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                  <StatusBadge status={status} />
                  <span className="text-sm font-semibold text-white">{num(count)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5 text-xs text-mist-300">
            <span>Invoiced value</span>
            <span className="font-semibold text-white">{inr(data.revenue.invoiced_value)}</span>
          </div>
        </SectionCard>

        <SectionCard
          title="Reviews from buyers"
          description="Only buyers with a completed order can leave a review. A vendor with no completed orders has no rating."
          action={
            data.reviews.count > 0 ? (
              <RatingStars value={data.reviews.average_rating} count={data.reviews.count} size="md" />
            ) : undefined
          }
        >
          {data.reviews.recent.length === 0 ? (
            <EmptyState icon={<Star className="h-5 w-5" />} title="No reviews yet" description="Complete your first order to collect a verified buyer review." />
          ) : (
            <div className="space-y-3">
              {data.reviews.recent.map((review) => (
                <div key={review.id} className="rounded-xl border border-line bg-night-900/40 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <RatingStars value={review.rating} />
                    <span className="text-[11px] text-mist-500">{formatDate(review.created_at)}</span>
                  </div>
                  {review.title ? <p className="mt-2 text-sm font-semibold text-white">{review.title}</p> : null}
                  {review.comment ? <p className="mt-1 text-xs leading-relaxed text-mist-300">{review.comment}</p> : null}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-mist-500">
        <span>{data.zero_state_note}</span>
        <span className="inline-flex items-center gap-2">
          {data.vendor.display_name} <VerifiedBadge verified={data.vendor.verification_status === "verified"} status={data.vendor.verification_status} />
          {titleCase(data.vendor.verification_status)}
        </span>
      </div>
    </div>
  );
}
