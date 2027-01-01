"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Bell,
  BellRing,
  CheckCheck,
  FileText,
  Handshake,
  Info,
  MessageSquare,
  Receipt,
  Scale,
  Send,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Button,
  EmptyState,
  ErrorState,
  FilterPills,
  LoadingBlock,
  PageHeader,
  Pagination,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import type { NotificationListResponse } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

const TYPE_ICONS: Record<string, { icon: LucideIcon; className: string }> = {
  invitation: { icon: Send, className: "bg-brand-500/15 text-brand-200" },
  quotation: { icon: FileText, className: "bg-brand-500/15 text-brand-200" },
  quotation_revised: { icon: FileText, className: "bg-aqua-400/15 text-aqua-200" },
  clarification: { icon: MessageSquare, className: "bg-amber-400/15 text-amber-200" },
  counter_offer: { icon: Handshake, className: "bg-violet-400/15 text-violet-200" },
  award: { icon: BadgeCheck, className: "bg-emerald-400/15 text-emerald-200" },
  order: { icon: Receipt, className: "bg-emerald-400/15 text-emerald-200" },
  verification: { icon: BadgeCheck, className: "bg-aqua-400/15 text-aqua-200" },
  dispute: { icon: Scale, className: "bg-rose-400/15 text-rose-200" },
  invoice: { icon: Receipt, className: "bg-amber-400/15 text-amber-200" },
  payment: { icon: Wallet, className: "bg-emerald-400/15 text-emerald-200" },
  message: { icon: MessageSquare, className: "bg-brand-500/15 text-brand-200" },
  system: { icon: Info, className: "bg-white/[0.08] text-mist-300" },
};

export default function NotificationsPage() {
  return (
    <RequireAuth roles={["buyer", "vendor"]}>
      <AppShell>
        <NotificationsView />
      </AppShell>
    </RequireAuth>
  );
}

function NotificationsView() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["notifications", "list", { filter, page }],
    queryFn: () =>
      api<NotificationListResponse>(
        `/notifications${qs({ unread_only: filter === "unread" || undefined, page, page_size: 15 })}`,
      ),
    placeholderData: (prev) => prev,
  });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  }

  const markRead = useMutation({
    mutationFn: (notificationId: string) => api(`/notifications/${notificationId}/read`, { method: "POST" }),
    onSuccess: () => invalidate(),
    onError: (err) => toast.error("Could not update notification", errorMessage(err)),
  });

  const markAllRead = useMutation({
    mutationFn: () => api<{ ok: boolean; updated: number }>("/notifications/read-all", { method: "POST" }),
    onSuccess: (res) => {
      toast.success("All caught up", res.updated > 0 ? `${res.updated} notification${res.updated === 1 ? "" : "s"} marked as read.` : "There was nothing unread.");
      invalidate();
    },
    onError: (err) => toast.error("Could not mark notifications as read", errorMessage(err)),
  });

  const data = query.data;
  const unread = data?.unread_count ?? 0;

  return (
    <div>
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        description="Updates about your requirements, quotations, negotiations, orders, invoices, payments and disputes. Click a notification to open what it refers to."
        actions={
          <Button variant="secondary" loading={markAllRead.isPending} disabled={unread === 0} onClick={() => markAllRead.mutate()}>
            <CheckCheck className="h-4 w-4" /> Mark all as read
          </Button>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <FilterPills
          value={filter}
          onChange={(value) => {
            setFilter(value as "all" | "unread");
            setPage(1);
          }}
          options={[
            { value: "all", label: "All notifications" },
            { value: "unread", label: "Unread", count: unread },
          ]}
        />
        {unread > 0 ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-aqua-200">
            <BellRing className="h-3.5 w-3.5" /> {unread} unread
          </p>
        ) : null}
      </div>

      {query.isLoading ? (
        <LoadingBlock label="Loading notifications…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title={filter === "unread" ? "No unread notifications" : "No notifications yet"}
          description={
            filter === "unread"
              ? "You're all caught up. Switch to “All notifications” to review earlier updates."
              : "When something happens on your requirements, quotes or orders, it will appear here so you never miss an update."
          }
          action={
            filter === "unread" ? (
              <Button variant="secondary" size="sm" onClick={() => setFilter("all")}>
                View all notifications
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="card divide-y divide-line overflow-hidden">
            {data?.items.map((notification) => {
              const meta = TYPE_ICONS[notification.type] ?? TYPE_ICONS.system;
              const Icon = meta.icon;
              const unreadItem = !notification.is_read;
              return (
                <div key={notification.id} className={cn("flex items-start gap-3.5 px-4 py-4 transition sm:px-5", unreadItem ? "bg-brand-500/[0.05]" : "bg-transparent")}>
                  <span className={cn("mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", meta.className)}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {unreadItem ? <span className="h-2 w-2 shrink-0 rounded-full bg-aqua-400" aria-label="Unread" /> : null}
                      <p className={cn("text-sm", unreadItem ? "font-semibold text-white" : "font-medium text-mist-200")}>{notification.title}</p>
                      <span className="text-[11px] text-mist-500">{timeAgo(notification.created_at)}</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-mist-400">{notification.body}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {notification.link ? (
                        <Link
                          href={notification.link}
                          onClick={() => {
                            if (unreadItem) markRead.mutate(notification.id);
                          }}
                          className="btn btn-secondary btn-sm"
                        >
                          Open
                        </Link>
                      ) : null}
                      {unreadItem ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={markRead.isPending && markRead.variables === notification.id}
                          onClick={() => markRead.mutate(notification.id)}
                        >
                          Mark as read
                        </Button>
                      ) : (
                        <span className="text-[11px] text-mist-500">Read</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {data ? <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} /> : null}
          <p className="mt-4 text-[11px] leading-relaxed text-mist-500">
            Notifications are delivered in-app to keep the demo and production deployments self-contained. Email delivery is intentionally not simulated — no
            messages are sent that did not actually happen.
          </p>
        </>
      )}
    </div>
  );
}
