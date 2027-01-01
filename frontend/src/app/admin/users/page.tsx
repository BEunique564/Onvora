"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Search, Shield, UserCheck, UserX, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Pagination,
  SectionCard,
  Select,
  Td,
  Th,
  Table,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { statusLabel } from "@/lib/status";
import type { AdminUser, Paginated } from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

export default function AdminUsersPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <AdminUsersView />
      </AppShell>
    </RequireAuth>
  );
}

function AdminUsersView() {
  const { session } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [accountType, setAccountType] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [page, setPage] = useState(1);
  const [statusTarget, setStatusTarget] = useState<AdminUser | null>(null);

  const query = useQuery({
    queryKey: ["admin", "users", { q, accountType, activeFilter, page }],
    queryFn: () =>
      api<Paginated<AdminUser>>(
        `/admin/users${qs({
          q: q || undefined,
          account_type: accountType || undefined,
          is_active: activeFilter === "" ? undefined : activeFilter === "active",
          page,
          page_size: 20,
        })}`,
      ),
    placeholderData: (prev) => prev,
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      api<AdminUser>(`/admin/users/${userId}/status`, { method: "PATCH", body: { is_active: isActive } }),
    onSuccess: (updated, vars) => {
      setStatusTarget(null);
      toast.success(
        vars.isActive ? "Account reactivated" : "Account deactivated",
        vars.isActive
          ? `${updated.full_name} can sign in and use ONVORA again.`
          : `${updated.full_name} was signed out everywhere and can no longer sign in.`,
      );
      queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
    },
    onError: (err) => {
      setStatusTarget(null);
      toast.error("Could not update account status", errorMessage(err));
    },
  });

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    setQ(searchInput.trim());
    setPage(1);
  }

  function clearFilters() {
    setSearchInput("");
    setQ("");
    setAccountType("");
    setActiveFilter("");
    setPage(1);
  }

  const hasFilters = Boolean(q || accountType || activeFilter);

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Users & Access"
        description="Search every account on ONVORA and deactivate or reactivate access. Deactivating revokes sessions immediately. Administrators and your own account cannot be deactivated here."
        actions={<Badge tone="slate">{query.data ? `${query.data.total} account${query.data.total === 1 ? "" : "s"}` : "Accounts"}</Badge>}
      />

      <div className="card mb-5 space-y-3 p-4">
        <form onSubmit={submitSearch} className="grid gap-3 lg:grid-cols-[1.6fr_1fr_1fr_auto] lg:items-end" noValidate>
          <Field label="Search" htmlFor="admin-users-search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
              <Input
                id="admin-users-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Name or email address"
                className="pl-9"
                maxLength={120}
              />
            </div>
          </Field>
          <Field label="Account type" htmlFor="admin-users-type">
            <Select
              id="admin-users-type"
              value={accountType}
              onChange={(e) => {
                setAccountType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All types</option>
              <option value="buyer">Buyer</option>
              <option value="vendor">Vendor</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
          <Field label="Status" htmlFor="admin-users-status">
            <Select
              id="admin-users-status"
              value={activeFilter}
              onChange={(e) => {
                setActiveFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Deactivated</option>
            </Select>
          </Field>
          <div className="flex gap-2">
            <Button type="submit">
              <Search className="h-4 w-4" /> Search
            </Button>
            {hasFilters ? (
              <Button type="button" variant="ghost" onClick={clearFilters}>
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </div>

      {query.isLoading ? (
        <LoadingBlock label="Loading accounts…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (query.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={hasFilters ? "No accounts match these filters" : "No accounts yet"}
          description={hasFilters ? "Try a different name, email, account type or status." : "Registered buyers, vendors and administrators appear here."}
          action={
            hasFilters ? (
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <SectionCard bodyClassName="p-0">
          <Table>
            <thead>
              <tr>
                <Th>User</Th>
                <Th>Type</Th>
                <Th>Organisation / business</Th>
                <Th>Status</Th>
                <Th>Last sign-in</Th>
                <Th>Joined</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {query.data?.items.map((user) => {
                const isSelf = user.id === session?.user.id;
                const protectedAccount = user.account_type === "admin" || isSelf;
                return (
                  <tr key={user.id}>
                    <Td>
                      <p className="font-medium text-white">
                        {user.full_name} {isSelf ? <Badge tone="brand" className="ml-1">You</Badge> : null}
                      </p>
                      <p className="mt-0.5 text-xs text-mist-400">{user.email}</p>
                      {user.phone ? <p className="mt-0.5 text-[11px] text-mist-500">{user.phone}</p> : null}
                    </Td>
                    <Td>
                      <Badge tone={user.account_type === "admin" ? "violet" : user.account_type === "vendor" ? "brand" : "aqua"}>
                        {statusLabel(user.account_type)}
                      </Badge>
                      {user.admin_scope ? <p className="mt-1 text-[11px] text-mist-500">Scope: {user.admin_scope.replace(/_/g, " ")}</p> : null}
                    </Td>
                    <Td>
                      {user.organisation ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-mist-200">
                          <Building2 className="h-3.5 w-3.5 text-mist-500" /> {user.organisation.name}
                        </span>
                      ) : user.vendor ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-mist-200">
                          <Shield className="h-3.5 w-3.5 text-mist-500" /> {user.vendor.display_name}
                        </span>
                      ) : (
                        <span className="text-xs text-mist-500">—</span>
                      )}
                    </Td>
                    <Td>
                      <Badge tone={user.is_active ? "green" : "rose"} dot>
                        {user.is_active ? "Active" : "Deactivated"}
                      </Badge>
                    </Td>
                    <Td className="whitespace-nowrap text-xs">{user.last_login_at ? formatDate(user.last_login_at, true) : "Never"}</Td>
                    <Td className="whitespace-nowrap text-xs">{formatDate(user.created_at)}</Td>
                    <Td className="text-right">
                      {protectedAccount ? (
                        <span className="text-[11px] text-mist-500">{isSelf ? "Your account" : "Protected"}</span>
                      ) : user.is_active ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-rose-300 hover:bg-rose-500/10"
                          onClick={() => setStatusTarget(user)}
                          disabled={statusMutation.isPending}
                        >
                          <UserX className="h-3.5 w-3.5" /> Deactivate
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-emerald-300 hover:bg-emerald-500/10"
                          onClick={() => statusMutation.mutate({ userId: user.id, isActive: true })}
                          disabled={statusMutation.isPending}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Reactivate
                        </Button>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          <div className="px-4 pb-4">
            {query.data ? (
              <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
            ) : null}
          </div>
        </SectionCard>
      )}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => statusTarget && statusMutation.mutate({ userId: statusTarget.id, isActive: false })}
        title="Deactivate this account?"
        description={
          statusTarget ? (
            <>
              <strong className="text-white">{statusTarget.full_name}</strong> ({statusTarget.email}) will be signed out on every device immediately and will not be
              able to sign in until reactivated. Their past records and audit history are preserved.
            </>
          ) : null
        }
        confirmLabel="Deactivate account"
        loading={statusMutation.isPending}
      />
    </div>
  );
}
