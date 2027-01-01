"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, FileText, ReceiptIndianRupee, Wallet } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Pagination,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { formatDate, inr, num } from "@/lib/format";
import type { FinanceOverview } from "@/lib/types";
import { RequireAuth } from "@/app/providers";

export default function AdminPaymentsPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <AdminPaymentsView />
      </AppShell>
    </RequireAuth>
  );
}

function AdminPaymentsView() {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["admin", "finance", { page }],
    queryFn: () => api<FinanceOverview>(`/admin/finance${qs({ page, page_size: 10 })}`),
    placeholderData: (prev) => prev,
  });

  if (query.isLoading) return <LoadingBlock label="Loading finance overview…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Finance overview unavailable."} onRetry={() => query.refetch()} />;
  }
  const data = query.data;
  const t = data.totals;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Finance & Payments"
        description="Platform-wide view of invoices raised by vendors and payments recorded and confirmed by buyers. Read-only oversight across all organisations."
        actions={<Badge tone="slate">Read-only oversight</Badge>}
      />

      <Alert tone="info" title="ONVORA does not move money">{data.note}</Alert>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Invoiced value"
          value={inr(t.invoiced_value, { compact: true })}
          sub={`${num(t.invoices_total)} invoice${t.invoices_total === 1 ? "" : "s"} excluding cancelled`}
          icon={<ReceiptIndianRupee className="h-4 w-4" />}
          tone="brand"
        />
        <StatCard
          label="Confirmed payments"
          value={inr(t.confirmed_payments, { compact: true })}
          sub="Acknowledged as received by the vendor"
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="green"
        />
        <StatCard
          label="Pending confirmation"
          value={inr(t.pending_payments, { compact: true })}
          sub="Recorded by buyers, awaiting vendor confirmation"
          icon={<Clock className="h-4 w-4" />}
          tone="amber"
        />
        <StatCard
          label="Invoices paid in full"
          value={`${num(t.invoices_paid)} / ${num(t.invoices_total)}`}
          sub={`${num(t.invoices_issued)} issued · ${num(t.invoices_partially_paid)} partially paid · ${num(t.invoices_paid)} paid`}
          icon={<FileText className="h-4 w-4" />}
          tone="aqua"
        />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_auto]">
        <SectionCard
          title="Invoices"
          description="Every invoice raised against a purchase order, newest first, with recorded payments."
          action={<Badge tone="slate">{num(data.total)} total</Badge>}
        >
          {data.invoices.length === 0 ? (
            <EmptyState
              icon={<Wallet className="h-5 w-5" />}
              title="No invoices raised yet"
              description="When vendors raise invoices on acknowledged purchase orders, they appear here with their payment records."
            />
          ) : (
            <div className="space-y-4">
              {data.invoices.map((invoice) => {
                const outstanding = Math.max(0, Number(invoice.balance_due ?? 0));
                const overdue = outstanding > 0 && invoice.due_date ? new Date(`${invoice.due_date}T23:59:59`) < new Date() && invoice.status !== "paid" : false;
                return (
                  <article key={invoice.id} className="rounded-2xl border border-line bg-night-900/40 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold text-white">{invoice.invoice_number}</h3>
                          <StatusBadge status={invoice.status} />
                          {overdue ? (
                            <Badge tone="rose">
                              <AlertCircle className="h-3 w-3" /> Overdue
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-mist-400">
                          PO {invoice.po_number || "—"} · Buyer: <span className="text-mist-200">{invoice.organisation_name || "—"}</span> · Vendor:{" "}
                          <span className="text-mist-200">{invoice.vendor_name || "—"}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-mist-500">
                          Issued {formatDate(invoice.issued_at)} · Due {formatDate(invoice.due_date)}
                          {invoice.payments.length > 0 ? ` · ${invoice.payments.length} payment${invoice.payments.length === 1 ? "" : "s"} recorded` : ""}
                        </p>
                      </div>
                      <dl className="grid shrink-0 grid-cols-3 gap-4 text-right text-xs sm:block sm:space-y-1">
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-mist-500">Invoice total</dt>
                          <dd className="font-semibold text-white">{inr(invoice.total_amount)}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-mist-500">Recorded / confirmed</dt>
                          <dd className="text-mist-200">{inr(invoice.amount_paid)}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-mist-500">Balance due</dt>
                          <dd className={outstanding > 0 ? "font-semibold text-amber-200" : "font-semibold text-emerald-300"}>{inr(invoice.balance_due)}</dd>
                        </div>
                      </dl>
                    </div>

                    {invoice.payments.length > 0 ? (
                      <div className="mt-3 overflow-x-auto rounded-xl border border-line/80">
                        <table className="w-full min-w-[520px] text-left text-xs">
                          <thead>
                            <tr className="border-b border-line/80 text-[10px] uppercase tracking-wider text-mist-500">
                              <th className="px-3 py-2 font-semibold">Payment</th>
                              <th className="px-3 py-2 font-semibold">Method / reference</th>
                              <th className="px-3 py-2 text-right font-semibold">Amount</th>
                              <th className="px-3 py-2 font-semibold">Status</th>
                              <th className="px-3 py-2 font-semibold">Dates</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line/60">
                            {invoice.payments.map((payment) => (
                              <tr key={payment.id}>
                                <td className="px-3 py-2 text-mist-300">
                                  {payment.recorded_by ? "Recorded by buyer" : "Payment record"}
                                </td>
                                <td className="px-3 py-2 text-mist-200">
                                  {payment.method.replace(/_/g, " ")}
                                  {payment.reference ? <span className="text-mist-500"> · {payment.reference}</span> : null}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold text-white">{inr(payment.amount)}</td>
                                <td className="px-3 py-2">
                                  <StatusBadge status={payment.status} />
                                </td>
                                <td className="px-3 py-2 text-[11px] text-mist-500">
                                  {payment.recorded_at ? `Recorded ${formatDate(payment.recorded_at)}` : ""}
                                  {payment.confirmed_at ? `${payment.recorded_at ? " · " : ""}Confirmed ${formatDate(payment.confirmed_at)}` : ""}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-2.5 text-[11px] text-mist-500">No payments recorded against this invoice yet.</p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} />
        </SectionCard>

        <div className="space-y-4 xl:w-72">
          <SectionCard title="Invoice status breakdown">
            <ul className="space-y-2 text-xs">
              <li className="flex items-center justify-between rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                <span className="text-mist-300">Issued (unpaid)</span>
                <span className="font-semibold text-white">{num(t.invoices_issued)}</span>
              </li>
              <li className="flex items-center justify-between rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                <span className="text-mist-300">Partially paid</span>
                <span className="font-semibold text-white">{num(t.invoices_partially_paid)}</span>
              </li>
              <li className="flex items-center justify-between rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                <span className="text-mist-300">Paid in full</span>
                <span className="font-semibold text-emerald-300">{num(t.invoices_paid)}</span>
              </li>
              <li className="flex items-center justify-between rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
                <span className="text-mist-300">Total (excl. cancelled)</span>
                <span className="font-semibold text-white">{num(t.invoices_total)}</span>
              </li>
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-mist-500">
              “Partially paid” is used while any recorded or confirmed payments exist and confirmed payments are below the invoice total. An invoice becomes “Paid” only
              once the vendor confirms payments covering the full total.
            </p>
          </SectionCard>
          <Alert tone="info" title="Manual ledger">
            Buyers record payments made outside ONVORA (bank transfer, UPI, cheque) and vendors confirm receipt. This ledger is an audit trail, not a payment
            processor.
          </Alert>
        </div>
      </div>
    </div>
  );
}
