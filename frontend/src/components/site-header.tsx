"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  Headphones,
  LayoutGrid,
  Menu,
  Search,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { LinkButton } from "@/components/ui";
import { useAuth, homeFor } from "@/app/providers";

const NAV_LINKS = [
  { href: "/#categories", label: "All Categories", icon: LayoutGrid },
  { href: "/vendors", label: "Verified Suppliers", icon: BadgeCheck },
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#buyers", label: "For Buyers" },
  { href: "/#vendors", label: "For Sellers" },
];

function HeaderSearch({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [term, setTerm] = useState("");
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = term.trim();
    router.push(q ? `/vendors?q=${encodeURIComponent(q)}` : "/vendors");
  }
  return (
    <form onSubmit={submit} className={`flex w-full items-center overflow-hidden rounded-xl border border-line-strong bg-white ${className}`} role="search">
      <span className="hidden h-full shrink-0 items-center gap-1.5 border-r border-line px-3 text-xs font-medium text-mist-400 sm:flex">
        All India <ChevronDown className="h-3 w-3" />
      </span>
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search products or suppliers"
          aria-label="Search ONVORA"
          className="h-10 w-full bg-transparent pl-9 pr-3 text-sm text-mist-50 placeholder:text-mist-500 focus:outline-none"
        />
      </div>
      <button type="submit" className="btn btn-primary h-10 shrink-0 rounded-none px-5 text-sm">
        <Search className="h-4 w-4" /> <span className="hidden sm:inline">Search</span>
      </button>
    </form>
  );
}

export function SiteHeader() {
  const { session, status } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 shadow-[0_6px_24px_-20px_rgba(13,27,52,0.35)] backdrop-blur-xl">
      {/* Trust strip */}
      <div className="on-dark hidden bg-mist-50 text-white lg:block">
        <div className="mx-auto flex h-8 max-w-7xl items-center justify-between px-4 text-[11px] font-medium text-white/85 sm:px-6 lg:px-8">
          <p className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
            India&apos;s trust-first B2B procurement workspace — verified suppliers, structured RFQs, auditable orders
          </p>
          <div className="flex items-center gap-5">
            <Link href="/register?type=vendor" className="inline-flex items-center gap-1.5 transition hover:text-white">
              <Store className="h-3.5 w-3.5" /> Sell on ONVORA
            </Link>
            <Link href="/login" className="inline-flex items-center gap-1.5 transition hover:text-white">
              <Headphones className="h-3.5 w-3.5" /> Buyer &amp; seller sign in
            </Link>
          </div>
        </div>
      </div>

      {/* Main row */}
      <div className="mx-auto flex h-[68px] max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Logo href="/" />
        <HeaderSearch className="mx-auto hidden max-w-2xl flex-1 md:flex" />
        <div className="ml-auto hidden items-center gap-2 sm:flex md:ml-0">
          {status === "authenticated" && session ? (
            <>
              <LinkButton href="/vendors" variant="ghost" size="sm">
                Browse suppliers
              </LinkButton>
              <LinkButton href={homeFor(session)} size="sm">
                Open workspace <ArrowRight className="h-3.5 w-3.5" />
              </LinkButton>
            </>
          ) : (
            <>
              <Link href="/register?type=vendor" className="hidden items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-mist-300 transition hover:text-brand-600 xl:inline-flex">
                <Store className="h-3.5 w-3.5" /> List your business
              </Link>
              <LinkButton href="/login" variant="ghost" size="sm">
                Sign in
              </LinkButton>
              <LinkButton href="/register" size="sm">
                Get started
              </LinkButton>
            </>
          )}
        </div>
        <button
          type="button"
          className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line-strong text-mist-200 md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile search */}
      <div className="border-t border-line px-4 py-2.5 md:hidden">
        <HeaderSearch />
      </div>

      {/* Category/marketplace nav */}
      <div className="hidden border-t border-line bg-night-900/60 lg:block">
        <nav className="mx-auto flex h-10 max-w-7xl items-center justify-between px-4 text-xs font-semibold text-mist-300 sm:px-6 lg:px-8" aria-label="Marketplace">
          <div className="flex items-center gap-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition hover:bg-brand-500/[0.07] hover:text-brand-600"
              >
                {link.icon ? <link.icon className="h-3.5 w-3.5" /> : null}
                {link.label}
              </Link>
            ))}
          </div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-mist-500">
            <BadgeCheck className="h-3.5 w-3.5 text-aqua-300" /> Document-verified suppliers · No fabricated ratings
          </p>
        </nav>
      </div>

      {/* Mobile menu */}
      {open ? (
        <div className="border-t border-line bg-white px-4 py-4 md:hidden">
          <nav className="flex flex-col gap-1" aria-label="Mobile">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 text-sm font-medium text-mist-200 hover:bg-brand-500/[0.06] hover:text-brand-600"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
            {status === "authenticated" && session ? (
              <>
                <LinkButton href="/vendors" variant="secondary" className="w-full" onClick={() => setOpen(false)}>
                  Browse suppliers
                </LinkButton>
                <LinkButton href={homeFor(session)} className="w-full" onClick={() => setOpen(false)}>
                  Open workspace
                </LinkButton>
              </>
            ) : (
              <>
                <LinkButton href="/register?type=vendor" variant="secondary" className="w-full" onClick={() => setOpen(false)}>
                  <Store className="h-4 w-4" /> List your business
                </LinkButton>
                <LinkButton href="/login" variant="secondary" className="w-full" onClick={() => setOpen(false)}>
                  Sign in
                </LinkButton>
                <LinkButton href="/register" className="w-full" onClick={() => setOpen(false)}>
                  Create free account
                </LinkButton>
              </>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}

const FOOTER_CATEGORIES = [
  { label: "IT Hardware & Devices", slug: "it-hardware" },
  { label: "Office Furniture & Seating", slug: "office-furniture" },
  { label: "Facility & Housekeeping", slug: "facility-management" },
  { label: "Industrial Machinery & Tools", slug: "industrial-machinery" },
  { label: "Packaging & Materials", slug: "packaging-materials" },
  { label: "Logistics & Transportation", slug: "logistics-transport" },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-white">
      <div className="border-b border-line bg-brand-50/60">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-4 py-5 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <p className="font-display text-sm font-bold text-mist-50">Buying for your business? Post one requirement, compare real quotes.</p>
            <p className="mt-0.5 text-xs text-mist-400">Free for buyers. Structured RFQs, versioned quotations, purchase orders and contracts in one workspace.</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <LinkButton href="/register?type=buyer" size="sm">Post a requirement</LinkButton>
            <LinkButton href="/register?type=vendor" variant="secondary" size="sm">Sell on ONVORA</LinkButton>
          </div>
        </div>
      </div>
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div>
          <Logo withTagline />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-mist-400">
            ONVORA is an AI-assisted B2B procurement marketplace for Indian businesses — from requirement to structured
            quotations, negotiation, award and fulfilment in one transparent workspace.
          </p>
          <p className="mt-4 text-xs leading-relaxed text-mist-500">
            ONVORA is not a party to contracts, does not process payments and does not guarantee vendor performance.
            Verification indicates document review only. An original platform; all third-party names and marks belong to
            their respective owners.
          </p>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-mist-400">For buyers</h3>
          <ul className="mt-3 space-y-2 text-sm text-mist-300">
            <li><Link className="transition hover:text-brand-600" href="/register?type=buyer">Create buyer account</Link></li>
            <li><Link className="transition hover:text-brand-600" href="/#buyers">Post a requirement</Link></li>
            <li><Link className="transition hover:text-brand-600" href="/vendors">Find suppliers</Link></li>
            <li><Link className="transition hover:text-brand-600" href="/login">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-mist-400">Popular categories</h3>
          <ul className="mt-3 space-y-2 text-sm text-mist-300">
            {FOOTER_CATEGORIES.map((category) => (
              <li key={category.slug}>
                <Link className="transition hover:text-brand-600" href={`/vendors?category=${encodeURIComponent(category.slug)}`}>
                  {category.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-mist-400">Platform</h3>
          <ul className="mt-3 space-y-2 text-sm text-mist-300">
            <li><Link className="transition hover:text-brand-600" href="/register?type=vendor">List your business</Link></li>
            <li><Link className="transition hover:text-brand-600" href="/#how-it-works">How it works</Link></li>
            <li><a className="transition hover:text-brand-600" href="/api/docs" target="_blank" rel="noreferrer">API documentation</a></li>
            <li><a className="transition hover:text-brand-600" href="/api/v1/meta/categories" target="_blank" rel="noreferrer">Categories</a></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line px-4 py-5 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 text-xs text-mist-500 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} ONVORA. Built for Indian B2B procurement.</p>
          <p>Demo data is always labelled. Figures on this site come from live database records.</p>
        </div>
      </div>
    </footer>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
