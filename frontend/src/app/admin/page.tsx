"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BadgeCheck,
  Building2,
  ClipboardList,
  FileText,
  Package,
  Scale,
  ScrollText,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  BarSeries,
  Badge,
  EmptyState,
  ErrorState,
  LinkButton,
  LoadingBlock,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, inr, num, timeAgo } from "@/lib/format";
import type { AdminOverview } from "@/lib/types";
import { RequireAuth, useAuth } from "@/app/providers";

export default function AdminOverviewPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <AdminOverviewView />
      </AppShell>
    </RequireAuth>
  );
}

function dayLabel(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function AdminOverviewView() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => api<AdminOverview>("/admin/overview"),
  });

  if (query.isLoading) return <LoadingBlock label="Loading platform overview…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Overview unavailable."} onRetry={() => query.refetch()} />;
  }
  const data = query.data;
  const scope = session?.user.admin_scope;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Platform Overview"
        description={`Live operational picture across ONVORA. ${scope ? `Your admin scope: ${scope.replace(/_/g, " ")}.` : ""} Every figure is computed from real database records.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="slate">Generated {formatDate(data.generated_at, true)}</Badge>
            <Badge tone="violet">Admin console</Badge>
          </div>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Users"
          value={num(data.users.total)}
          sub={`${num(data.users.buyers)} buyers · ${num(data.users.vendors)} vendors · ${num(data.users.admins)} admins`}
          icon={<Users className="h-4 w-4" />}
          tone="brand"
          href="/admin/users"
        />
        <StatCard
          label="Vendor businesses"
          value={num(data.vendors.total)}
          sub={`${num(data.vendors.verified)} verified · ${num(data.vendors.pending_verification)} awaiting review`}
          icon={<Building2 className="h-4 w-4" />}
          tone="aqua"
          href="/admin/verifications"
        />
        <StatCard
          label="Requirements"
          value={num(data.requests.total)}
          sub={`${num(data.requests.open)} open · ${num(data.requests.under_review)} under review · ${num(data.requests.awarded)} awarded`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="violet"
        />
        <StatCard
          label="Quotations"
          value={num(data.quotations.total)}
          sub={`${num(data.quotations.active)} active · ${num(data.quotations.accepted)} accepted`}
          icon={<FileText className="h-4 w-4" />}
          tone="amber"
        />
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Gross awarded value"
          value={inr(data.orders.gross_value_awarded, { compact: true })}
          sub={`${num(data.orders.total)} orders · ${num(data.orders.completed)} completed`}
          icon={<ShoppingCart className="h-4 w-4" />}
          tone="green"
        />
        <StatCard
          label="Invoiced value"
          value={inr(data.invoices.invoiced_value, { compact: true })}
          sub={`${num(data.invoices.total)} invoices issued`}
          icon={<Wallet className="h-4 w-4" />}
          tone="aqua"
          href="/admin/payments"
        />
        <StatCard
          label="Confirmed payments"
          value={inr(data.invoices.payments_confirmed, { compact: true })}
          sub={`${inr(data.invoices.payments_recorded_pending, { compact: true })} recorded, awaiting vendor confirmation`}
          icon={<Activity className="h-4 w-4" />}
          tone="green"
        />
        <StatCard
          label="Open disputes"
          value={num(data.disputes.open + data.disputes.under_review)}
          sub={`${num(data.disputes.resolved)} resolved · ${num(data.disputes.rejected)} rejected`}
          icon={<Scale className="h-4 w-4" />}
          tone={data.disputes.open + data.disputes.under_review > 0 ? "rose" : "slate"}
          href="/admin/disputes"
        />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <SectionCard title="New requirements · last 14 days" description="Number of procurement requirements created each day across all organisations.">
          <BarSeries
            data={data.requests_by_day.map((d) => ({ label: dayLabel(d.date), value: d.requests }))}
            valueFormatter={(v) => `${v} requirement${v === 1 ? "" : "s"}`}
            emptyLabel="No requirements created in the last 14 days"
          />
        </SectionCard>

        <SectionCard title="Status breakdown" description="Where the platform's records currently stand.">
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mist-500">Requirements</p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["Draft", data.requests.draft, "slate"],
                    ["Open", data.requests.open, "aqua"],
                    ["Under review", data.requests.under_review, "amber"],
                    ["Awarded", data.requests.awarded, "green"],
                    ["Expired", data.requests.expired, "slate"],
                    ["Cancelled", data.requests.cancelled, "rose"],
                  ] as const
                ).map(([label, count, tone]) => (
                  <Badge key={label} tone={tone}>
                    {label}: {num(count)}
                  </Badge>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mist-500">Orders</p>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="brand">Issued: {num(data.orders.issued)}</Badge>
                <Badge tone="aqua">Acknowledged: {num(data.orders.acknowledged)}</Badge>
                <Badge tone="green">Completed: {num(data.orders.completed)}</Badge>
              </div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-mist-500">Disputes</p>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={data.disputes.open > 0 ? "rose" : "slate"}>Open: {num(data.disputes.open)}</Badge>
                <Badge tone={data.disputes.under_review > 0 ? "amber" : "slate"}>Under review: {num(data.disputes.under_review)}</Badge>
                <Badge tone="green">Resolved: {num(data.disputes.resolved)}</Badge>
                <Badge tone="slate">Rejected: {num(data.disputes.rejected)}</Badge>
              </div>
            </div>
          </div>
          <p className="mt-4 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-mist-500">{data.zero_state_note}</p>
        </SectionCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard
          title="Recent audit activity"
          description="Immutable, hash-chained record of significant actions on the platform."
          action={
            <Link href="/admin/audit" className="text-xs font-semibold text-aqua-300 hover:text-aqua-200">
              Open audit log
            </Link>
          }
        >
          {data.recent_audit.length === 0 ? (
            <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No audit events yet" description="Actions such as sign-ins, requirement publishing and reviews are recorded here." />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.recent_audit.map((event) => (
                <li key={event.seq} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-mist-100">{event.action}</p>
                    <p className="mt-0.5 truncate text-[11px] text-mist-500">
                      #{event.seq} · {event.entity_type}
                      {event.entity_id ? ` · ${event.entity_id.slice(0, 8)}…` : ""} · {event.actor_role ?? "system"}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-mist-400" title={formatDate(event.occurred_at, true)}>
                    {timeAgo(event.occurred_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Recent disputes needing attention"
          description="Open or under-review disputes raised by buyers or vendors."
          action={
            <Link href="/admin/disputes" className="text-xs font-semibold text-aqua-300 hover:text-aqua-200">
              Review disputes
            </Link>
          }
        >
          {data.recent_disputes.length === 0 ? (
            <EmptyState icon={<Scale className="h-5 w-5" />} title="No open disputes" description="There are no disputes awaiting review right now." />
          ) : (
            <ul className="space-y-2.5">
              {data.recent_disputes.map((dispute) => (
                <li key={dispute.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-aqua-200">{dispute.reference}</span>
                      <StatusBadge status={dispute.status} />
                    </div>
                    <p className="mt-1 truncate text-sm font-medium text-mist-100">{dispute.title}</p>
                    <p className="mt-0.5 text-[11px] text-mist-500">
                      {dispute.category.replace(/_/g, " ")} · raised {timeAgo(dispute.created_at)}
                    </p>
                  </div>
                  <LinkButton href="/admin/disputes" variant="secondary" size="sm">
                    View all
                  </LinkButton>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/admin/verifications" className="card card-hover group p-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-aqua-400/10 text-aqua-200 ring-1 ring-inset ring-aqua-400/20">
              <BadgeCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-white">Verifications</p>
              <p className="text-[11px] text-mist-500">{num(data.vendors.pending_verification)} pending review</p>
            </div>
          </div>
        </Link>
        <Link href="/admin/payments" className="card card-hover group p-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/15 text-brand-200 ring-1 ring-inset ring-brand-400/20">
              <Wallet className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-white">Finance & payments</p>
              <p className="text-[11px] text-mist-500">{num(data.invoices.total)} invoices tracked</p>
            </div>
          </div>
        </Link>
        <Link href="/admin/users" className="card card-hover group p-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-200 ring-1 ring-inset ring-violet-400/20">
              <Users className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-white">Users</p>
              <p className="text-[11px] text-mist-500">{num(data.users.new_last_7_days)} joined in last 7 days</p>
            </div>
          </div>
        </Link>
        <Link href="/admin/users" className="card card-hover group p-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-400/20">
              <Package className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-white">Organisations</p>
              <p className="text-[11px] text-mist-500">{num(data.organisations.total)} registered buyers</p>
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}
