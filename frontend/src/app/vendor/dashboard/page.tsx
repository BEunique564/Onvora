"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  FileText,
  Package,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Badge,
  EmptyState,
  ErrorState,
  LinkButton,
  ProgressBar,
  SkeletonCards,
  StatCard,
  StatusBadge,
  VerifiedBadge,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { deadlineLabel, formatDate, inr, num } from "@/lib/format";
import type { VendorDashboard } from "@/lib/types";
import { RequireAuth, useAuth } from "@/app/providers";

const QUICK_LINKS = [
  { href: "/vendor/opportunities", label: "Find Opportunities", desc: "Matched open requirements", icon: Sparkles, tone: "from-brand-500/30 to-brand-500/[0.04] text-brand-200" },
  { href: "/vendor/quotes", label: "My Quotes", desc: "Submitted and revised", icon: FileText, tone: "from-aqua-400/25 to-aqua-400/[0.04] text-aqua-200" },
  { href: "/orders", label: "Orders", desc: "Acknowledge and fulfil", icon: Package, tone: "from-emerald-400/25 to-emerald-400/[0.04] text-emerald-200" },
  { href: "/vendor/profile", label: "Vendor Profile", desc: "Capabilities and locations", icon: Building2, tone: "from-violet-400/25 to-violet-400/[0.04] text-violet-200" },
  { href: "/vendor/catalogue", label: "Catalogue", desc: "Products and services", icon: Store, tone: "from-amber-400/25 to-amber-400/[0.04] text-amber-200" },
  { href: "/vendor/verification", label: "Verification", desc: "Submit business documents", icon: ShieldCheck, tone: "from-sky-400/25 to-sky-400/[0.04] text-sky-200" },
];

export default function VendorDashboardPage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <VendorDashboardView />
      </AppShell>
    </RequireAuth>
  );
}

function VendorDashboardView() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["dashboard", "vendor"],
    queryFn: () => api<VendorDashboard>("/dashboard/vendor"),
  });
  const data = query.data;
  const firstName = session?.user.full_name.split(" ")[0] ?? "there";

  const actionItems = data
    ? [
        { label: "Pending invitations", count: data.action_items.pending_invitations, href: "/vendor/opportunities", icon: Sparkles },
        { label: "Orders to acknowledge", count: data.action_items.orders_to_acknowledge, href: "/orders", icon: Package },
        { label: "Contracts to sign", count: data.action_items.contracts_to_sign, href: "/orders", icon: FileText },
        { label: "Milestones in progress", count: data.action_items.milestones_in_progress, href: "/orders", icon: CheckCircle2 },
        { label: "Payments to confirm", count: data.action_items.payments_to_confirm, href: "/orders", icon: Wallet },
      ].filter((item) => item.count > 0)
    : [];

  return (
    <div className="space-y-6">
      <section className="hero-glass relative overflow-hidden rounded-3xl p-6 sm:p-8">
        <div className="grid-noise pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow">Vendor workspace</p>
            <h1 className="mt-2 font-display text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">
              New Business{" "}
              <span className="bg-gradient-to-r from-brand-300 to-aqua-300 bg-clip-text text-transparent">Opportunities Await</span>
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-mist-300">
              Welcome back, {firstName}. {data ? `${num(data.counts.open_opportunities)} open opportunit${data.counts.open_opportunities === 1 ? "y" : "ies"} · ${num(data.counts.invited_pending)} pending invitation${data.counts.invited_pending === 1 ? "" : "s"} · ${num(data.counts.orders_total)} order${data.counts.orders_total === 1 ? "" : "s"}.` : "Loading your workspace…"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton href="/vendor/opportunities" size="lg">
              Browse Opportunities <ArrowRight className="h-4 w-4" />
            </LinkButton>
            <LinkButton href="/vendor/profile" variant="secondary" size="lg">
              <Building2 className="h-4 w-4" /> Vendor Profile
            </LinkButton>
          </div>
        </div>
      </section>

      {query.isError ? <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} /> : null}

      {actionItems.length > 0 ? (
        <section className="card flex flex-wrap items-center gap-2 p-4 sm:p-5">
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
        </section>
      ) : null}

      <section>
        <h2 className="section-title mb-3">Quick actions</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {QUICK_LINKS.map((action) => (
            <Link key={action.label} href={action.href} className="card card-hover group flex flex-col gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70">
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

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Open opportunities"
          value={query.isLoading ? "—" : num(data?.counts.open_opportunities ?? 0)}
          sub={data ? `${num(data.counts.invited_pending)} direct invitation${data.counts.invited_pending === 1 ? "" : "s"} awaiting response` : undefined}
          icon={<Sparkles className="h-4 w-4" />}
          tone="brand"
          href="/vendor/opportunities"
        />
        <StatCard
          label="Active quotations"
          value={query.isLoading ? "—" : num((data?.counts.quotes.submitted ?? 0) + (data?.counts.quotes.revised ?? 0) + (data?.counts.quotes.clarification_requested ?? 0))}
          sub={data ? `${num(data.counts.quotes.accepted ?? 0)} accepted · ${num(data.counts.quotes_total)} total` : undefined}
          icon={<FileText className="h-4 w-4" />}
          tone="aqua"
          href="/vendor/quotes"
        />
        <StatCard
          label="Awarded value"
          value={query.isLoading ? "—" : inr(data?.totals.awarded_value ?? 0, { compact: true })}
          sub={data ? `${inr(data.totals.confirmed_payments, { compact: true })} payments confirmed` : undefined}
          icon={<BarChart3 className="h-4 w-4" />}
          tone="green"
          href="/vendor/analytics"
        />
        <StatCard
          label="Orders"
          value={query.isLoading ? "—" : num(data?.counts.orders_total ?? 0)}
          sub={data ? `${num(data.counts.orders.completed ?? 0)} completed` : undefined}
          icon={<Package className="h-4 w-4" />}
          tone="amber"
          href="/orders"
        />
      </section>

      {query.isLoading ? (
        <SkeletonCards count={3} />
      ) : data ? (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            {/* Invitations */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="section-title">Direct Invitations</h2>
                <Link href="/vendor/opportunities?filter=invited" className="text-xs font-semibold text-aqua-300 transition hover:text-aqua-200">
                  View all →
                </Link>
              </div>
              {data.invitations.length === 0 ? (
                <div className="card px-5 py-6 text-center">
                  <p className="text-sm font-medium text-mist-200">No pending invitations</p>
                  <p className="mt-1 text-xs leading-relaxed text-mist-500">When a buyer invites you directly to quote, it appears here and in your notifications.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {data.invitations.map((inv) => (
                    <Link key={inv.id} href={inv.link || `/vendor/opportunities/${inv.id}`} className="card card-hover block p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                            {inv.reference_code} · {inv.category?.name ?? "General"} · Direct invitation
                          </p>
                          <h3 className="mt-1 line-clamp-1 font-display text-sm font-semibold text-white">{inv.title}</h3>
                        </div>
                        <StatusBadge status={inv.invitation_status ?? "invited"} />
                      </div>
                      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
                        <span>{num(inv.quantity)} {inv.unit}</span>
                        {inv.delivery_location_city ? <span>{inv.delivery_location_city}</span> : null}
                        <span className="ml-auto font-medium text-mist-300">{deadlineLabel(inv.quotation_deadline)}</span>
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Opportunities */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="section-title">Active Opportunities</h2>
                <Link href="/vendor/opportunities" className="text-xs font-semibold text-aqua-300 transition hover:text-aqua-200">
                  View all →
                </Link>
              </div>
              {data.opportunities.length === 0 ? (
                <EmptyState
                  icon={<Sparkles className="h-5 w-5" />}
                  title="No matched opportunities yet"
                  description="Matching improves as you add categories, service locations and capabilities to your profile. Public requirements in your categories will appear here."
                  action={
                    <LinkButton href="/vendor/profile" variant="secondary" size="sm">
                      <Building2 className="h-3.5 w-3.5" /> Complete your profile
                    </LinkButton>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {data.opportunities.map((opp) => (
                    <Link key={opp.id} href={opp.link || `/vendor/opportunities/${opp.id}`} className="card card-hover block p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                            {opp.reference_code} · {opp.category?.name ?? "General"}
                            {opp.invited ? " · Invited" : ""}
                          </p>
                          <h3 className="mt-1 line-clamp-1 font-display text-sm font-semibold text-white">{opp.title}</h3>
                        </div>
                        {opp.my_quote ? <StatusBadge status={opp.my_quote.status} /> : <Badge tone="slate">Open</Badge>}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-400">
                        <span>{num(opp.quantity)} {opp.unit}</span>
                        {opp.delivery_location_city ? <span>{opp.delivery_location_city}</span> : null}
                        {opp.match_score !== null ? (
                          <span className="inline-flex items-center gap-1 text-aqua-200">
                            <Sparkles className="h-3 w-3" /> {Math.round(opp.match_score)}% match
                          </span>
                        ) : null}
                        <span className="ml-auto font-medium text-mist-300">{opp.deadline_passed ? "Deadline passed" : deadlineLabel(opp.quotation_deadline)}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="space-y-6">
            {/* Profile strength */}
            <section className="card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-white">Vendor profile & verification</h2>
                <VerifiedBadge verified={data.vendor.verification_status === "verified"} status={data.vendor.verification_status} />
              </div>
              <p className="mt-1 text-xs text-mist-400">{data.vendor.display_name}{data.vendor.city ? ` · ${data.vendor.city}` : ""}</p>
              <div className="mt-4 flex items-center justify-between text-xs text-mist-300">
                <span>Profile strength</span>
                <span className="font-semibold text-white">{data.profile_strength.percent}%</span>
              </div>
              <ProgressBar value={data.profile_strength.percent} tone={data.profile_strength.percent >= 80 ? "green" : data.profile_strength.percent >= 50 ? "brand" : "amber"} className="mt-2" />
              <ul className="mt-4 space-y-2">
                {data.profile_strength.items.map((item) => (
                  <li key={item.label} className="flex items-center justify-between gap-2 text-xs">
                    <span className={item.completed ? "text-mist-300" : "text-mist-100"}>
                      <span className={`mr-2 inline-block h-1.5 w-1.5 rounded-full ${item.completed ? "bg-emerald-400" : "bg-amber-400"}`} />
                      {item.label}
                    </span>
                    {item.completed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Link href={item.link} className="font-semibold text-aqua-300 transition hover:text-aqua-200">
                        Complete →
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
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
                  <p className="mt-1 text-xs leading-relaxed text-mist-500">When a buyer awards your quotation, the purchase order and contract appear here.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.orders_in_flight.map((order) => (
                    <Link key={order.id} href={order.link || `/orders/${order.id}`} className="card card-hover block p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">{order.po_number}</p>
                          <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-white">{order.request_title}</p>
                          <p className="mt-0.5 text-xs text-mist-400">{inr(order.total_amount)}</p>
                        </div>
                        <StatusBadge status={order.status} />
                      </div>
                      {order.next_due_date ? <p className="mt-2 text-[11px] text-mist-500">Next milestone due {formatDate(order.next_due_date)}</p> : null}
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-center pt-2">
        <Badge tone="slate">Figures are computed live from your vendor records</Badge>
      </div>
    </div>
  );
}
