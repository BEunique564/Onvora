"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronDown,
  FileSearch,
  FileText,
  Handshake,
  Lock,
  Package,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { VendorCard } from "@/components/vendor-directory";
import { CategoryIcon } from "@/lib/icons";
import { api } from "@/lib/api";
import type { Category, LandingStats, VendorListResponse } from "@/lib/types";
import { useAuth, homeFor } from "@/app/providers";

const STEPS = [
  { icon: FileText, title: "Post your requirement", text: "Tell us what you need to buy or source. Attach specs, set delivery location, timeline and commercial terms." },
  { icon: Sparkles, title: "AI structures the RFQ", text: "Quantity, specs, budget and deadlines are extracted into a clean requirement — you review and confirm before publishing." },
  { icon: Users, title: "Verified suppliers respond", text: "Relevant vendors discover the opportunity or receive a direct invite. Every quote is versioned and comparable." },
  { icon: BarChart3, title: "Compare and negotiate", text: "Side-by-side totals, compliance flags, clarification threads and counter-offers — with server-computed money math." },
  { icon: Handshake, title: "Award with confidence", text: "Awarding generates a purchase order and contract with signature tracking and a complete audit trail." },
  { icon: Truck, title: "Track until delivery", text: "Milestones, invoices, payments, reviews and disputes stay documented in one shared workspace." },
];

const TRUST_POINTS = [
  { icon: BadgeCheck, title: "Document-verified suppliers", text: "Verification badges appear only after an ONVORA reviewer checks submitted business documents — never auto-generated." },
  { icon: Lock, title: "Isolation by design", text: "Roles and organisation boundaries are resolved from the database on every API request, not hidden in the browser." },
  { icon: ShieldCheck, title: "Honest, grounded AI", text: "AI output is schema-validated and tied to your own words. No invented prices, budgets or market estimates." },
  { icon: CheckCircle2, title: "Audit-ready by default", text: "Immutable quote versions, server-side totals, signed file links and a tamper-evident audit log chain." },
];

const POPULAR_SEARCHES = ["Office chairs", "Laptops", "Housekeeping", "Packaging"];

export default function LandingPage() {
  const router = useRouter();
  const { session, status } = useAuth();
  const [query, setQuery] = useState("");
  const [categorySlug, setCategorySlug] = useState("");

  const landing = useQuery({ queryKey: ["meta", "landing"], queryFn: () => api<LandingStats>("/meta/landing") });
  const categories = useQuery({ queryKey: ["meta", "categories"], queryFn: () => api<{ items: Category[] }>("/meta/categories") });
  const vendors = useQuery({
    queryKey: ["vendors", "landing"],
    queryFn: () => api<VendorListResponse>("/vendors?verified_only=true&sort=recommended&page=1&page_size=3"),
  });

  const stats = landing.data?.stats;
  const signedIn = status === "authenticated" && session;
  const primaryHref = signedIn ? homeFor(session) : "/register?type=buyer";
  const primaryLabel = signedIn ? "Open your workspace" : "Post a requirement";
  const categoryItems = categories.data?.items ?? [];

  const statItems = [
    { label: "Verified suppliers", value: stats?.verified_vendors ?? 0, icon: BadgeCheck },
    { label: "Open requirements", value: stats?.open_requirements ?? 0, icon: FileSearch },
    { label: "Business categories", value: stats?.categories ?? 0, icon: Package },
    { label: "States with supplier presence", value: stats?.states_with_vendor_presence ?? 0, icon: Store },
  ];

  function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (categorySlug) params.set("category", categorySlug);
    router.push(`/vendors${params.toString() ? `?${params.toString()}` : ""}`);
  }

  function searchPopular(term: string) {
    router.push(`/vendors?q=${encodeURIComponent(term)}`);
  }

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <SiteHeader />
      <main className="flex-1">
        {/* ---------------------------------------------------------------- Hero */}
        <section className="market-band relative overflow-hidden border-b border-line">
          <div className="grid-noise pointer-events-none absolute inset-0 opacity-60" aria-hidden />
          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-14 pt-10 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:px-8 lg:pb-20 lg:pt-14">
            <div className="animate-fade-up">
              <span className="inline-flex items-center gap-2 rounded-full border border-brand-400/35 bg-brand-500/[0.08] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] text-brand-600">
                <ShieldCheck className="h-3.5 w-3.5" /> India&apos;s trust-first B2B marketplace
              </span>
              <h1 className="mt-5 font-display text-[2.15rem] font-extrabold leading-[1.08] tracking-tight text-mist-50 sm:text-5xl lg:text-[3.65rem]">
                Smarter Procurement for a{" "}
                <span className="bg-gradient-to-r from-brand-600 via-brand-500 to-aqua-300 bg-clip-text text-transparent">
                  Stronger Business
                </span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-mist-300 sm:text-lg">
                Source smarter, sell wider and grow faster. Post what your business needs, connect with relevant Indian
                suppliers, compare structured quotes and manage every order — from RFQ to delivery — in one transparent
                workspace.
              </p>

              {/* Hero search */}
              <form onSubmit={runSearch} className="mt-7 flex flex-col gap-2 rounded-2xl border border-line-strong bg-white p-2 shadow-[0_18px_44px_-28px_rgba(13,27,52,0.35)] sm:flex-row sm:items-center">
                <div className="relative shrink-0 sm:w-44">
                  <select
                    aria-label="Search category"
                    value={categorySlug}
                    onChange={(e) => setCategorySlug(e.target.value)}
                    className="h-11 w-full appearance-none rounded-xl border border-line bg-night-800 pl-3.5 pr-8 text-xs font-semibold text-mist-200 focus:border-brand-400 focus:outline-none"
                  >
                    <option value="">All categories</option>
                    {categoryItems.map((category) => (
                      <option key={category.id} value={category.slug}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                </div>
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search products, services or suppliers"
                    aria-label="Search products, services or suppliers"
                    className="h-11 w-full bg-transparent pl-9 pr-3 text-sm text-mist-50 placeholder:text-mist-500 focus:outline-none"
                  />
                </div>
                <button type="submit" className="btn btn-primary h-11 shrink-0 rounded-xl px-5">
                  <Search className="h-4 w-4" /> Search suppliers
                </button>
              </form>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-mist-400">
                <span className="font-semibold text-mist-300">Popular:</span>
                {POPULAR_SEARCHES.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => searchPopular(term)}
                    className="rounded-full border border-line bg-white/70 px-2.5 py-1 font-medium text-mist-300 transition hover:border-brand-400/60 hover:text-brand-600"
                  >
                    {term}
                  </button>
                ))}
              </div>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Link href={primaryHref} className="btn btn-primary btn-lg">
                  {primaryLabel} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href={signedIn ? "/vendors" : "/register?type=vendor"} className="btn btn-secondary btn-lg">
                  <Store className="h-4 w-4" /> {signedIn ? "Browse suppliers" : "Sell on ONVORA"}
                </Link>
              </div>
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-mist-400">
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> Free for buyers</span>
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> Verified supplier documents</span>
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> No fabricated ratings or metrics</span>
              </div>
            </div>

            {/* Right: RFQ workflow preview */}
            <div className="animate-fade-up mx-auto w-full max-w-[480px] lg:mx-0 lg:justify-self-end" style={{ animationDelay: "120ms" }}>
              <div className="rounded-[1.75rem] border border-line-strong bg-white p-3 shadow-[0_34px_80px_-40px_rgba(13,27,52,0.4)]">
                <div className="rounded-[1.35rem] border border-line bg-night-950 p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-600">Buyer workspace preview</p>
                      <p className="mt-1 font-display text-lg font-bold text-mist-50">One requirement. Verified quotes.</p>
                    </div>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-amber-400 font-display text-xs font-bold text-white shadow-sm">
                      PS
                    </span>
                  </div>

                  <div className="mt-4 rounded-2xl border border-brand-400/25 bg-gradient-to-br from-brand-50 via-white to-aqua-100/50 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-600">Live marketplace</p>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live
                      </span>
                    </div>
                    <p className="mt-2 font-display text-xl font-bold leading-snug text-mist-50">
                      {stats ? `${stats.open_requirements} open requirement${stats.open_requirements === 1 ? "" : "s"} right now` : "Loading live numbers…"}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-mist-400">
                      {stats
                        ? `${stats.verified_vendors} document-verified supplier${stats.verified_vendors === 1 ? "" : "s"} across ${stats.states_with_vendor_presence} state${stats.states_with_vendor_presence === 1 ? "" : "s"} — counts read from the ONVORA database.`
                        : "Counts come straight from the ONVORA database — never inflated."}
                    </p>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {[
                      { step: "01", title: "Describe your requirement", meta: "Product or service · quantity · delivery location", icon: FileText, tone: "bg-brand-500/12 text-brand-600" },
                      { step: "02", title: "Suppliers submit structured quotes", meta: "Line items, taxes, delivery, warranty and compliance", icon: Users, tone: "bg-aqua-400/12 text-aqua-300" },
                      { step: "03", title: "Compare, negotiate and award", meta: "Server-computed totals · versioned offers · audit trail", icon: Handshake, tone: "bg-amber-400/15 text-amber-300" },
                    ].map((row) => (
                      <div key={row.step} className="flex items-center gap-3 rounded-xl border border-line bg-white px-3.5 py-3">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${row.tone}`}>
                          <row.icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-mist-50">{row.title}</p>
                          <p className="mt-0.5 truncate text-[10.5px] text-mist-400">{row.meta}</p>
                        </div>
                        <span className="text-[10px] font-bold tracking-wider text-mist-500">{row.step}</span>
                      </div>
                    ))}
                  </div>

                  <div className="on-dark mt-4 flex items-center justify-between gap-2 rounded-xl bg-mist-50 px-3.5 py-2.5 text-[11px] text-white/80">
                    <span className="inline-flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-amber-300" /> AI drafting with deterministic fallback</span>
                    <span className="font-semibold text-amber-300">Always reviewable</span>
                  </div>
                  <p className="mt-2.5 text-center text-[9.5px] text-mist-500">
                    Interface illustration. Live counts are fetched from the ONVORA API.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Live stats strip */}
          <div className="relative border-t border-line bg-white/85">
            <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 py-6 sm:px-6 lg:grid-cols-4 lg:gap-4 lg:px-8">
              {statItems.map((item) => (
                <div key={item.label} className="flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3.5 shadow-[0_6px_22px_-20px_rgba(13,27,52,0.35)]">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600">
                    <item.icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-2xl font-extrabold leading-none tracking-tight text-mist-50">{landing.isLoading ? "—" : item.value}</p>
                    <p className="mt-1 truncate text-[11px] font-medium text-mist-400">{item.label}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="border-t border-line px-4 py-2.5 text-center text-[11px] text-mist-500">
              Live counts computed from the ONVORA database. New deployments start at zero — nothing here is inflated.
            </p>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Trust strip */}
        <section className="border-b border-line bg-white py-8">
          <div className="mx-auto grid max-w-7xl gap-3 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
            {TRUST_POINTS.map((point) => (
              <div key={point.title} className="trust-tile">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-aqua-400/10 text-aqua-300 ring-1 ring-inset ring-aqua-400/20">
                  <point.icon className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-mist-50">{point.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-mist-400">{point.text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------------------------- Categories */}
        <section id="categories" className="scroll-mt-36 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="eyebrow">Browse the marketplace</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-mist-50 sm:text-4xl">Explore business categories</h2>
                <p className="mt-3 text-sm leading-relaxed text-mist-400">
                  {categoryItems.length > 0 ? `${categoryItems.length} ` : ""}categories built for Indian industry — each with structured
                  specification templates so every supplier quotes on the same basis.
                </p>
              </div>
              <Link href="/vendors" className="btn btn-outline btn-sm shrink-0">
                View all suppliers <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {categoryItems.map((category) => (
                <Link
                  key={category.id}
                  href={`/vendors?category=${encodeURIComponent(category.slug)}`}
                  className="category-tile"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/15 to-aqua-400/12 text-brand-600 ring-1 ring-inset ring-brand-400/20">
                    <CategoryIcon name={category.icon} className="h-5 w-5" />
                  </span>
                  <span className="font-display text-sm font-semibold leading-snug text-mist-50">{category.name}</span>
                  <span className="rounded-full bg-night-800 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-mist-400">
                    {category.procurement_kind === "service" ? "Service" : "Product"}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- How it works */}
        <section id="how-it-works" className="scroll-mt-36 border-y border-line bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="eyebrow">From brief to delivery</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-mist-50 sm:text-4xl">How ONVORA works</h2>
              <p className="mt-3 text-sm leading-relaxed text-mist-400 sm:text-base">
                One continuous workflow replaces scattered email threads, spreadsheets and phone calls — with a clear record
                of who quoted what, when, and on which terms.
              </p>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {STEPS.map((step, index) => (
                <div key={step.title} className="card card-hover relative overflow-hidden p-5">
                  <span className="absolute right-4 top-3 font-display text-4xl font-extrabold text-mist-50/[0.06]">0{index + 1}</span>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600 ring-1 ring-inset ring-brand-400/20">
                    <step.icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-4 font-display text-base font-semibold text-mist-50">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-mist-400">{step.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Verified suppliers */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="eyebrow">Verified on ONVORA</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-mist-50 sm:text-4xl">Meet verified suppliers</h2>
                <p className="mt-3 text-sm leading-relaxed text-mist-400">
                  Real businesses with reviewed documents, listed categories and serviceable locations. Ratings appear only
                  after a completed order is reviewed — never seeded.
                </p>
              </div>
              <Link href="/vendors" className="btn btn-outline btn-sm shrink-0">
                Explore supplier directory <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-8">
              {vendors.isLoading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {[0, 1, 2].map((item) => (
                    <div key={item} className="card h-64 animate-pulse p-5">
                      <div className="skeleton h-11 w-11 rounded-2xl" />
                      <div className="skeleton mt-4 h-4 w-2/3" />
                      <div className="skeleton mt-2 h-3 w-1/2" />
                      <div className="skeleton mt-5 h-16 w-full" />
                    </div>
                  ))}
                </div>
              ) : (vendors.data?.items.length ?? 0) > 0 ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {vendors.data?.items.map((vendor) => (
                    <VendorCard key={vendor.id} vendor={vendor} />
                  ))}
                </div>
              ) : (
                <div className="card flex flex-col items-center gap-3 p-8 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600"><Store className="h-5 w-5" /></span>
                  <p className="font-display text-base font-semibold text-mist-50">Verified suppliers will appear here</p>
                  <p className="max-w-md text-sm text-mist-400">Suppliers are listed after document review by an ONVORA admin. Be the first verified business in your category.</p>
                  <Link href="/register?type=vendor" className="btn btn-primary btn-sm mt-1">List your business <ArrowRight className="h-3.5 w-3.5" /></Link>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Buyers / Vendors */}
        <section className="border-y border-line bg-white py-16 sm:py-20">
          <div className="mx-auto grid max-w-7xl gap-6 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
            <div id="buyers" className="card scroll-mt-36 overflow-hidden">
              <div className="hero-glass p-6 sm:p-8">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-600 ring-1 ring-inset ring-brand-400/25">
                  <Building2 className="h-5 w-5" />
                </span>
                <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.16em] text-brand-600">For buyers &amp; procurement teams</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold text-mist-50">Source with evidence, not guesswork</h2>
                <p className="mt-2 text-sm leading-relaxed text-mist-400">
                  Turn a rough requirement into a structured RFQ or RFP, invite the right suppliers and award with a clear record.
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-mist-200">
                  {[
                    "AI requirement extraction you review and confirm before publishing",
                    "Public, private or category-only visibility with open or sealed bidding",
                    "Explainable supplier matching with clear reasons — never a black box",
                    "Side-by-side quote comparison, clarification threads and counter-offers",
                    "Purchase orders, contracts, milestones, invoices and disputes in one place",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-aqua-300" /> {item}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Link href={signedIn ? "/dashboard" : "/register?type=buyer"} className="btn btn-primary">
                    {signedIn ? "Buyer dashboard" : "Start buying free"} <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link href="/vendors" className="btn btn-secondary">Find suppliers</Link>
                </div>
              </div>
            </div>

            <div id="vendors" className="card scroll-mt-36 overflow-hidden">
              <div className="bg-gradient-to-br from-white via-night-950 to-aqua-100/40 p-6 sm:p-8">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-aqua-400/15 text-aqua-300 ring-1 ring-inset ring-aqua-400/25">
                  <Store className="h-5 w-5" />
                </span>
                <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.16em] text-aqua-300">For manufacturers, wholesalers &amp; service firms</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold text-mist-50">Get discovered. Quote professionally. Win work.</h2>
                <p className="mt-2 text-sm leading-relaxed text-mist-400">
                  Show what you do, receive relevant opportunities from verified buyers and grow with a trusted business profile.
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-mist-200">
                  {[
                    "Business profile, catalogue, service locations and capabilities",
                    "Opportunity discovery ranked by match score, with reasons you can act on",
                    "Direct invitations from buyers with clear request scope and attachments",
                    "Versioned quotations — each revision is preserved immutably",
                    "Neutral negotiation, award notifications, orders and payment tracking",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" /> {item}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Link href={signedIn && session?.user.account_type === "vendor" ? "/vendor/dashboard" : "/register?type=vendor"} className="btn btn-primary">
                    {signedIn && session?.user.account_type === "vendor" ? "Vendor dashboard" : "List your business free"} <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link href="/login" className="btn btn-secondary">Seller sign in</Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- AI & trust */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto grid max-w-7xl items-start gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_1fr] lg:px-8">
            <div>
              <p className="eyebrow">AI that shows its work</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-mist-50 sm:text-4xl">
                Helpful assistance. Verified claims. No invented numbers.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-mist-400">
                ONVORA&apos;s AI runs with a deterministic rules engine, so the platform stays fully usable even without an LLM
                provider configured. When an LLM is enabled, its output is schema-validated, grounded in your text and
                automatically falls back on any error.
              </p>
              <div className="mt-6 space-y-3">
                {[
                  { icon: FileSearch, title: "Requirement intelligence", text: "Extracts quantity, location, timeline, budget and specs only where your text supports them — and asks for what is missing." },
                  { icon: BarChart3, title: "Quotation comparison", text: "Computes totals, compliance coverage, completeness and objective flags. It is not a market price benchmark." },
                  { icon: TrendingUp, title: "Negotiation drafting", text: "Drafts clarification or counter-offer messages from facts on the quotation. Nothing is sent without your edit and approval." },
                ].map((item) => (
                  <div key={item.title} className="flex gap-3 rounded-2xl border border-line bg-white p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-aqua-400/10 text-aqua-300 ring-1 ring-inset ring-aqua-400/20">
                      <item.icon className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-mist-50">{item.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-mist-400">{item.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              <div className="card p-5 sm:p-6">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand-600" />
                  <h3 className="font-display text-base font-semibold text-mist-50">Built for Indian businesses</h3>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {[
                    { icon: BadgeCheck, title: "GSTIN & PAN aware", text: "Organisation and supplier onboarding with Indian state, PIN and tax identifiers." },
                    { icon: Lock, title: "Private documents", text: "Uploads live in private storage and download through short-lived signed links." },
                    { icon: ShieldCheck, title: "Human approval", text: "AI never prices, awards, signs, invoices or pays — your team decides every step." },
                    { icon: CheckCircle2, title: "Tamper-evident audit", text: "Sensitive actions are hash-chained so admin integrity checks detect edits." },
                  ].map((item) => (
                    <div key={item.title} className="rounded-xl border border-line bg-night-900 p-3.5">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600"><item.icon className="h-4 w-4" /></span>
                      <p className="mt-2.5 text-xs font-semibold text-mist-50">{item.title}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-mist-400">{item.text}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-aqua-400/25 bg-aqua-100/50 p-4 text-xs leading-relaxed text-mist-300">
                <span className="font-semibold text-aqua-300">Transparent by design:</span> demo records are always labelled{" "}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-mist-100">[DEMO DATA]</code>, and every metric
                you see comes from real database records on this deployment.
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Final CTA */}
        <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
          <div className="on-dark relative overflow-hidden rounded-3xl bg-mist-50 px-6 py-12 text-center sm:px-12 sm:py-16">
            <div className="pointer-events-none absolute inset-0 opacity-40" aria-hidden>
              <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-brand-500/40 blur-3xl" />
              <div className="absolute -bottom-24 -left-10 h-64 w-64 rounded-full bg-aqua-400/30 blur-3xl" />
            </div>
            <div className="relative">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300">Connect. Procure. Grow.</p>
              <h2 className="mx-auto mt-3 max-w-2xl font-display text-3xl font-bold tracking-tight text-[#ffffff] sm:text-4xl">
                Run your next procurement cycle on ONVORA
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#cbd5e1]">
                Whether you are buying office furniture or onboarding a facility partner, start with a clear requirement
                and finish with a documented order.
              </p>
              <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href={signedIn ? homeFor(session) : "/register?type=buyer"} className="btn btn-primary btn-lg">
                  {signedIn ? "Open workspace" : "Post your first requirement"} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/login" className="btn btn-secondary btn-lg">
                  <Send className="h-4 w-4" /> Sign in with OTP or Google
                </Link>
              </div>
              <p className="mt-4 text-[11px] text-[#94a3b8]">Free to join · Email OTP, Google and password sign-in · No credit card required</p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
