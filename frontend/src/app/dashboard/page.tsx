"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardList,
  FileText,
  Package,
  Plus,
  Scale,
  Search,
  ShoppingCart,
  TrendingUp,
  UserRound,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Badge,
  EmptyState,
  ErrorState,
  LinkButton,
  SkeletonCards,
  StatCard,
  StatusBadge,
  VerifiedBadge,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { deadlineLabel, formatDate, inr, num, timeAgo } from "@/lib/format";
import type { BuyerDashboard } from "@/lib/types";
import { RequireAuth, useAuth } from "@/app/providers";

const QUICK_ACTIONS = [
  { href: "/requirements/new", label: "Post Requirement", desc: "AI-assisted brief to RFQ", icon: Plus, tone: "from-brand-500/30 to-brand-500/[0.04] text-brand-200" },
  { href: "/find-vendors", label: "Find Vendors", desc: "Search verified suppliers", icon: Search, tone: "from-aqua-400/25 to-aqua-400/[0.04] text-aqua-200" },
  { href: "/orders", label: "Track Orders", desc: "Milestones, invoices, payments", icon: Package, tone: "from-emerald-400/25 to-emerald-400/[0.04] text-emerald-200" },
  { href: "/requirements/new?mode=ai", label: "AI Assistant", desc: "Structure a rough requirement", icon: Bot, tone: "from-violet-400/25 to-violet-400/[0.04] text-violet-200" },
  { href: "/analytics", label: "Analytics", desc: "Spend, response and delivery", icon: BarChart3, tone: "from-amber-400/25 to-amber-400/[0.04] text-amber-200" },
  { href: "/settings", label: "My Account", desc: "Organisation & team", icon: UserRound, tone: "from-sky-400/25 to-sky-400/[0.04] text-sky-200" },
];

export default function BuyerDashboardPage() {
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <BuyerDashboardView />
      </AppShell>
    </RequireAuth>
  );
}

function BuyerDashboardView() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["dashboard", "buyer"],
    queryFn: () => api<BuyerDashboard>("/dashboard/buyer"),
  });
  const data = query.data;
  const firstName = session?.user.full_name.split(" ")[0] ?? "there";

  const actionItems = data
    ? [
        { label: "Contracts to sign", count: data.action_items.contracts_to_sign, href: "/orders", icon: FileText, tone: "amber" as const },
        { label: "Milestones to confirm", count: data.action_items.milestones_to_confirm, href: "/orders", icon: CheckCircle2, tone: "brand" as const },
        { label: "Invoices to pay", count: data.action_items.invoices_to_pay, href: "/orders", icon: Wallet, tone: "aqua" as const },
        { label: "Open disputes", count: data.action_items.open_disputes, href: "/disputes", icon: Scale, tone: "rose" as const },
      ].filter((item) => item.count > 0)
    : [];

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="hero-glass relative overflow-hidden rounded-3xl p-6 sm:p-8">
        <div className="grid-noise pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow">Buyer workspace</p>
            <h1 className="mt-2 font-display text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">
              Smarter Procurement for a{" "}
              <span className="bg-gradient-to-r from-brand-300 to-aqua-300 bg-clip-text text-transparent">Stronger Business</span>
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-mist-300">
              Welcome back, {firstName}. {data ? `${num(data.counts.requests_total)} requirement${data.counts.requests_total === 1 ? "" : "s"} · ${num(data.counts.active_quotes)} active quote${data.counts.active_quotes === 1 ? "" : "s"} · ${num(data.counts.orders_total)} order${data.counts.orders_total === 1 ? "" : "s"}.` : "Loading your workspace…"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton href="/requirements/new" size="lg">
              <Plus className="h-4 w-4" /> Post Requirement
            </LinkButton>
            <LinkButton href="/find-vendors" variant="secondary" size="lg">
              <Search className="h-4 w-4" /> Find Vendors
            </LinkButton>
          </div>
        </div>
      </section>

      {query.isError ? <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} /> : null}

      {/* Action items */}
      {actionItems.length > 0 ? (
        <section className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-1 text-xs font-semibold uppercase tracking-[0.14em] text-mist-400">Needs your attention</p>
            {actionItems.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/[0.08] px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:border-amber-300/60 hover:bg-amber-400/[0.14]"
              >
                <item.icon className="h-3.5 w-3.5" />
                {item.label}
                <span className="rounded-full bg-amber-400/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-50">{item.count}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Quick actions */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title">Quick actions</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {QUICK_ACTIONS.map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className="card card-hover group flex flex-col gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
            >
              <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ring-1 ring-inset ring-white/10 ${action.tone}`}>
                <action.icon className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-white">{action.label}</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-mist-400">{action.desc}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Stats */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active requirements"
          value={query.isLoading ? "—" : num((data?.counts.requests.open ?? 0) + (data?.counts.requests.under_review ?? 0))}
          sub={data ? `${num(data.counts.requests.open ?? 0)} open · ${num(data.counts.requests.under_review ?? 0)} under review` : undefined}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="brand"
          href="/requirements"
        />
        <StatCard
          label="Active quotations"
          value={query.isLoading ? "—" : num(data?.counts.active_quotes ?? 0)}
          sub="Submitted, revised or in clarification"
          icon={<FileText className="h-4 w-4" />}
          tone="aqua"
          href="/requirements"
        />
        <StatCard
          label="Awarded value"
          value={query.isLoading ? "—" : inr(data?.totals.awarded_value ?? 0, { compact: true })}
          sub="Total value of purchase orders issued"
          icon={<TrendingUp className="h-4 w-4" />}
          tone="green"
          href="/analytics"
        />
        <StatCard
          label="Orders in flight"
          value={query.isLoading ? "—" : num(data?.counts.orders_total ?? 0)}
          sub={data ? `${inr(data.totals.paid_value, { compact: true })} paid of ${inr(data.totals.invoiced_value, { compact: true })} invoiced` : undefined}
          icon={<ShoppingCart className="h-4 w-4" />}
          tone="amber"
          href="/orders"
        />
      </section>

      {query.isLoading ? (
        <SkeletonCards count={3} />
      ) : data ? (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          {/* Active requirements */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Active Requirements</h2>
              <Link href="/requirements" className="text-xs font-semibold text-aqua-300 transition hover:text-aqua-200">
                View all →
              </Link>
            </div>
            {data.active_requests.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" />}
                title="No active requirements yet"
                description="Describe what you need in plain language and ONVORA will help structure it into an RFQ or RFP."
                action={
                  <LinkButton href="/requirements/new" size="sm">
                    <Plus className="h-3.5 w-3.5" /> Post your first requirement
                  </LinkButton>
                }
              />
            ) : (
              <div className="space-y-3">
                {data.active_requests.map((req) => (
                  <Link
                    key={req.id}
                    href={req.link || `/requirements/${req.id}`}
                    className="card card-hover block p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                          {req.reference_code} · {req.category?.name ?? "General"}
                        </p>
                        <h3 className="mt-1 line-clamp-1 font-display text-sm font-semibold text-white">{req.title}</h3>
                      </div>
                      <StatusBadge status={req.status} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
                      <span>{req.procurement_kind === "service" ? "Service" : "Product"} · {num(req.quantity)} {req.unit}</span>
                      {req.delivery_location_city ? <span>{req.delivery_location_city}{req.delivery_location_state ? `, ${req.delivery_location_state}` : ""}</span> : null}
                      <span className="inline-flex items-center gap-1"><FileText className="h-3 w-3" /> {num(req.quote_count ?? 0)} quote{req.quote_count === 1 ? "" : "s"}</span>
                      <span className="ml-auto font-medium text-mist-300">{deadlineLabel(req.quotation_deadline)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <div className="space-y-6">
            {/* Recent quotes */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="section-title">Recent Quotations</h2>
              </div>
              <div className="card divide-y divide-line/70">
                {data.recent_quotes.length === 0 ? (
                  <div className="px-5 py-8 text-center">
                    <p className="text-sm font-medium text-mist-200">No quotations received yet</p>
                    <p className="mt-1 text-xs leading-relaxed text-mist-500">
                      Quotes appear here as vendors respond to your published requirements.
                    </p>
                  </div>
                ) : (
                  data.recent_quotes.map((q) => (
                    <Link key={q.id} href={q.link || `/quotes/${q.id}`} className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-white/[0.03]">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{q.vendor_name}</p>
                        <p className="truncate text-[11px] text-mist-400">{q.request_title} · v{q.version_number} · {q.delivery_days} days</p>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-xs font-semibold text-aqua-200">{inr(q.total_amount)}</span>
                          <VerifiedBadge verified={q.vendor_verified} />
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <StatusBadge status={q.status} />
                        <span className="text-[10px] text-mist-500">{timeAgo(q.revised_at || q.submitted_at)}</span>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </section>

            {/* Orders in flight */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="section-title">Orders in Flight</h2>
                <Link href="/orders" className="text-xs font-semibold text-aqua-300 transition hover:text-aqua-200">
                  View all →
                </Link>
              </div>
              {data.orders_in_flight.length === 0 ? (
                <div className="card px-5 py-6 text-center">
                  <p className="text-sm font-medium text-mist-200">No orders in flight</p>
                  <p className="mt-1 text-xs leading-relaxed text-mist-500">Awarding a quotation creates a purchase order and contract here.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.orders_in_flight.map((order) => (
                    <Link key={order.id} href={order.link || `/orders/${order.id}`} className="card card-hover block p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">{order.po_number}</p>
                          <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-white">{order.request_title}</p>
                          <p className="mt-0.5 text-xs text-mist-400">{order.vendor_name} · {inr(order.total_amount)}</p>
                        </div>
                        <StatusBadge status={order.status} />
                      </div>
                      {order.next_due_date ? (
                        <p className="mt-2 text-[11px] text-mist-500">Next milestone due {formatDate(order.next_due_date)}</p>
                      ) : null}
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-center pt-2">
        <Badge tone="slate">Figures are computed live from your organisation&apos;s records</Badge>
      </div>
    </div>
  );
}
