"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Library,
  LogOut,
  Package,
  Plus,
  Scale,
  ScrollText,
  Settings,
  SlidersHorizontal,
  Store,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/format";
import { statusLabel } from "@/lib/status";
import type { NotificationListResponse } from "@/lib/types";
import { Logo, LogoMark } from "@/components/logo";
import { Avatar, Badge, IconButton } from "@/components/ui";
import { homeFor, useAuth, useToast } from "@/app/providers";

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean; badge?: "unread" };
type NavGroup = { title: string; items: NavItem[] };

const BUYER_NAV: NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: true },
      { href: "/requirements", label: "Requirements", icon: ClipboardList },
      { href: "/find-vendors", label: "Find Vendors", icon: Store },
      { href: "/orders", label: "Orders", icon: Package },
    ],
  },
  {
    title: "Insights & account",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/disputes", label: "Disputes", icon: Scale },
      { href: "/notifications", label: "Notifications", icon: Bell, badge: "unread" },
      { href: "/settings", label: "Settings & Team", icon: Settings },
    ],
  },
];

const VENDOR_NAV: NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { href: "/vendor/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: true },
      { href: "/vendor/opportunities", label: "Opportunities", icon: Store },
      { href: "/vendor/quotes", label: "My Quotes", icon: FileText },
      { href: "/orders", label: "Orders", icon: Package },
    ],
  },
  {
    title: "Business profile",
    items: [
      { href: "/vendor/profile", label: "Vendor Profile", icon: Building2 },
      { href: "/vendor/catalogue", label: "Catalogue", icon: Library },
      { href: "/vendor/verification", label: "Verification", icon: BadgeCheck },
    ],
  },
  {
    title: "Insights & account",
    items: [
      { href: "/vendor/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/disputes", label: "Disputes", icon: Scale },
      { href: "/notifications", label: "Notifications", icon: Bell, badge: "unread" },
      { href: "/settings", label: "Account Settings", icon: Settings },
    ],
  },
];

const ADMIN_NAV: NavGroup[] = [
  {
    title: "Administration",
    items: [
      { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
      { href: "/admin/verifications", label: "Verifications", icon: BadgeCheck },
      { href: "/admin/disputes", label: "Disputes", icon: Scale },
      { href: "/admin/payments", label: "Finance & Payments", icon: Wallet },
      { href: "/admin/users", label: "Users", icon: Users },
      { href: "/admin/audit", label: "Audit Log", icon: ScrollText },
      { href: "/admin/matching", label: "Matching Weights", icon: SlidersHorizontal },
    ],
  },
];

const BUYER_MOBILE: Array<{ href: string; label: string; icon: LucideIcon; exact?: boolean }> = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard, exact: true },
  { href: "/requirements", label: "Requirements", icon: ClipboardList },
  { href: "/requirements/new", label: "Post", icon: Plus },
  { href: "/orders", label: "Orders", icon: Package },
  { href: "/settings", label: "Account", icon: UserRound },
];

const VENDOR_MOBILE: Array<{ href: string; label: string; icon: LucideIcon; exact?: boolean }> = [
  { href: "/vendor/dashboard", label: "Home", icon: LayoutDashboard, exact: true },
  { href: "/vendor/opportunities", label: "Discover", icon: Store },
  { href: "/vendor/quotes", label: "Quotes", icon: FileText },
  { href: "/orders", label: "Orders", icon: Package },
  { href: "/vendor/profile", label: "Profile", icon: Building2 },
];

const ADMIN_MOBILE: Array<{ href: string; label: string; icon: LucideIcon; exact?: boolean }> = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/verifications", label: "Verify", icon: BadgeCheck },
  { href: "/admin/disputes", label: "Disputes", icon: Scale },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/audit", label: "Audit", icon: ScrollText },
];

function isActive(pathname: string, href: string, exact?: boolean): boolean {
  if (exact) return pathname === href;
  if (href === "/requirements") return pathname === "/requirements" || (pathname.startsWith("/requirements/") && pathname !== "/requirements/new");
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { session, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [signingOut, setSigningOut] = useState(false);

  const role = session?.user.account_type ?? "buyer";
  const groups = role === "admin" ? ADMIN_NAV : role === "vendor" ? VENDOR_NAV : BUYER_NAV;
  const mobileNav = role === "admin" ? ADMIN_MOBILE : role === "vendor" ? VENDOR_MOBILE : BUYER_MOBILE;

  const unreadQuery = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => api<NotificationListResponse>("/notifications?unread_only=true&page_size=1"),
    enabled: Boolean(session) && role !== "admin",
    refetchInterval: 60_000,
  });
  const unread = unreadQuery.data?.unread_count ?? 0;

  async function handleLogout() {
    setSigningOut(true);
    await logout();
    toast.info("Signed out", "You have been securely signed out.");
    router.push("/");
    setSigningOut(false);
  }

  if (!session) return null;

  const orgName =
    role === "admin"
      ? "ONVORA Platform"
      : role === "vendor"
        ? session.vendor?.display_name || "Vendor workspace"
        : session.organisation?.name || "Buyer workspace";
  const roleLabel =
    role === "admin"
      ? `${statusLabel(session.user.admin_scope || "admin")} Admin`
      : role === "vendor"
        ? "Vendor"
        : session.organisation?.role === "org_admin"
          ? "Org Admin"
          : "Team Member";
  const quickAction =
    role === "buyer"
      ? { href: "/requirements/new", label: "Post Requirement", icon: Plus }
      : role === "vendor"
        ? { href: "/vendor/opportunities", label: "Find Opportunities", icon: Store }
        : null;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center border-b border-line px-5">
        <Logo href={homeFor(session)} />
      </div>
      <div className="mx-3 mt-4 rounded-2xl border border-line bg-gradient-to-br from-brand-500/[0.12] to-aqua-400/[0.05] p-3.5">
        <div className="flex items-center gap-3">
          <Avatar name={orgName} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{orgName}</p>
            <p className="mt-0.5 truncate text-[11px] text-mist-400">{roleLabel}</p>
          </div>
        </div>
        {role === "vendor" && session.vendor ? (
          <div className="mt-2.5 flex items-center gap-2">
            <Badge tone={session.vendor.verification_status === "verified" ? "green" : "slate"}>
              {session.vendor.verification_status === "verified" ? "Verified business" : `Verification: ${statusLabel(session.vendor.verification_status)}`}
            </Badge>
          </div>
        ) : null}
        {role === "buyer" && session.organisation ? (
          <p className="mt-2.5 truncate text-[11px] text-mist-500">
            {[session.organisation.city, session.organisation.state].filter(Boolean).join(", ") || "India"}
          </p>
        ) : null}
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Workspace">
        {groups.map((group) => (
          <div key={group.title}>
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-mist-500">{group.title}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href, item.exact);
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className={cn("nav-item", active && "nav-item-active")} aria-current={active ? "page" : undefined}>
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge === "unread" && unread > 0 ? (
                      <span className="rounded-full bg-aqua-400/20 px-1.5 py-0.5 text-[10px] font-bold text-aqua-300">{unread > 99 ? "99+" : unread}</span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="shrink-0 border-t border-line p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <Avatar name={session.user.full_name} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">{session.user.full_name}</p>
            <p className="truncate text-[11px] text-mist-500">{session.user.email}</p>
          </div>
          <IconButton label="Sign out" onClick={handleLogout} disabled={signingOut}>
            <LogOut className="h-4 w-4" />
          </IconButton>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-line bg-night-900/75 backdrop-blur-xl lg:block">
        {sidebar}
      </aside>

      <div className="lg:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-line bg-night-950/80 backdrop-blur-xl">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:h-16 lg:px-8">
            <div className="flex items-center gap-3 lg:hidden">
              <Link href={homeFor(session)} className="inline-flex items-center gap-2" aria-label="ONVORA home">
                <LogoMark className="h-8 w-8" />
                <span className="font-display text-sm font-extrabold tracking-[0.18em] text-white">ONVORA</span>
              </Link>
            </div>
            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <span className="text-xs font-medium text-mist-500">{role === "admin" ? "Admin console" : role === "vendor" ? "Vendor workspace" : "Buyer workspace"}</span>
              <span className="text-mist-500">/</span>
              <span className="truncate text-xs font-semibold text-mist-200">{orgName}</span>
            </div>
            <div className="flex items-center gap-2">
              {quickAction ? (
                <Link
                  href={quickAction.href}
                  className="btn btn-primary btn-sm hidden sm:inline-flex"
                >
                  <quickAction.icon className="h-3.5 w-3.5" /> {quickAction.label}
                </Link>
              ) : null}
              {role !== "admin" ? (
                <Link
                  href="/notifications"
                  aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white/[0.04] text-mist-300 transition hover:border-line-strong hover:text-white"
                >
                  <Bell className="h-4 w-4" />
                  {unread > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-aqua-400 px-1 text-[9px] font-bold text-night-950">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  ) : null}
                </Link>
              ) : null}
              <Link href={role === "admin" ? "/admin" : "/settings"} aria-label="Account" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70">
                <Avatar name={session.user.full_name} size="sm" />
              </Link>
            </div>
          </div>
        </header>

        <main className={cn("px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8", wide && "max-w-none")}>
          <div className={cn("mx-auto", wide ? "max-w-[1600px]" : "max-w-7xl")}>{children}</div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-night-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="mx-auto flex max-w-md items-stretch justify-around px-2">
          {mobileNav.map((item) => {
            const active = isActive(pathname, item.href, item.exact);
            const Icon = item.icon;
            const isPost = item.href === "/requirements/new";
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-semibold transition",
                  active ? "text-aqua-300" : "text-mist-400 hover:text-white",
                )}
                aria-current={active ? "page" : undefined}
              >
                {isPost ? (
                  <span className="-mt-5 mb-0.5 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-aqua-400 text-white shadow-[0_10px_28px_-8px_rgba(47,124,255,0.9)]">
                    <Plus className="h-5 w-5" />
                  </span>
                ) : (
                  <Icon className="h-5 w-5" />
                )}
                <span className="truncate">{item.label}</span>
                {active && !isPost ? <span className="absolute -top-px h-0.5 w-8 rounded-full bg-aqua-400" /> : null}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

/** A tiny helper for pages that need a placeholder "icon tile". */
export function IconTile({ icon: Icon, tone = "brand" }: { icon: LucideIcon; tone?: "brand" | "green" | "amber" | "rose" | "aqua" }) {
  const tones: Record<string, string> = {
    brand: "bg-brand-500/15 text-brand-300 ring-brand-400/25",
    green: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25",
    amber: "bg-amber-500/15 text-amber-300 ring-amber-400/25",
    rose: "bg-rose-500/15 text-rose-300 ring-rose-400/25",
    aqua: "bg-aqua-400/15 text-aqua-300 ring-aqua-400/25",
  };
  return (
    <span className={cn("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset", tones[tone])}>
      <Icon className="h-5 w-5" />
    </span>
  );
}
