"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Bot,
  Building2,
  CheckCircle2,
  FileSearch,
  FileText,
  Handshake,
  Lock,
  Package,
  Search,
  Send,
  Shield,
  Sparkles,
  Store,
  TrendingUp,
  Trophy,
  UserRound,
} from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { CategoryIcon } from "@/lib/icons";
import { api } from "@/lib/api";
import { cn, num } from "@/lib/format";
import type { AIStatus, Category, LandingStats } from "@/lib/types";
import { useAuth, homeFor } from "@/app/providers";

const STEPS = [
  { icon: FileText, title: "Post a requirement", text: "Describe the need in plain language, attach specs and set your commercial terms." },
  { icon: Sparkles, title: "AI structures it", text: "Extract quantity, specs, budget and timeline — values you did not write are never invented." },
  { icon: FileSearch, title: "Matched vendors quote", text: "Verified vendors discover the opportunity or receive a direct invitation and submit versioned quotes." },
  { icon: BarChart3, title: "Compare & negotiate", text: "Side-by-side totals, compliance flags, clarification threads and counter-offers in one place." },
  { icon: Trophy, title: "Award with confidence", text: "Awarding generates a purchase order and contract with signature tracking and a full audit trail." },
  { icon: Package, title: "Track & close", text: "Milestones, invoices, payments, reviews and disputes stay documented until completion." },
];

const QUICK_ACTIONS = [
  { icon: FileText, label: "Post Requirement", tone: "from-brand-500/30 to-brand-500/5 text-brand-200" },
  { icon: Search, label: "Find Vendors", tone: "from-aqua-400/25 to-aqua-400/5 text-aqua-200" },
  { icon: Package, label: "Track Orders", tone: "from-emerald-400/25 to-emerald-400/5 text-emerald-200" },
  { icon: Bot, label: "AI Assistant", tone: "from-violet-400/25 to-violet-400/5 text-violet-200" },
  { icon: TrendingUp, label: "Analytics", tone: "from-amber-400/25 to-amber-400/5 text-amber-200" },
  { icon: UserRound, label: "My Account", tone: "from-sky-400/25 to-sky-400/5 text-sky-200" },
];

const TRUST_POINTS = [
  { icon: Lock, title: "Server-side permissions", text: "Role-based access and organisation isolation are enforced on every API request, not just hidden in the UI." },
  { icon: BadgeCheck, title: "Evidence-based verification", text: "Verified badges only appear after a platform reviewer checks submitted business documents." },
  { icon: Shield, title: "Honest AI", text: "Structured AI output is validated against your own words. No invented prices, budgets or market estimates." },
  { icon: CheckCircle2, title: "Traceable decisions", text: "Immutable quotation versions, server-computed totals, signed short-lived file links and a tamper-evident audit chain." },
];

export default function LandingPage() {
  const { session, status } = useAuth();
  const landing = useQuery({ queryKey: ["meta", "landing"], queryFn: () => api<LandingStats>("/meta/landing") });
  const categories = useQuery({ queryKey: ["meta", "categories"], queryFn: () => api<{ items: Category[] }>("/meta/categories") });
  const aiStatus = useQuery({ queryKey: ["ai", "status"], queryFn: () => api<AIStatus>("/ai/status") });

  const stats = landing.data?.stats;
  const signedIn = status === "authenticated" && session;
  const primaryHref = signedIn ? homeFor(session) : "/register?type=buyer";
  const primaryLabel = signedIn ? "Open your workspace" : "Start as a buyer";
  const aiMode = aiStatus.data?.mode === "llm" ? "LLM + validation" : "Deterministic rules engine";

  const statItems = [
    { label: "Verified vendors", value: stats?.verified_vendors ?? 0 },
    { label: "Open requirements", value: stats?.open_requirements ?? 0 },
    { label: "Categories", value: stats?.categories ?? 0 },
    { label: "States with vendor presence", value: stats?.states_with_vendor_presence ?? 0 },
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <SiteHeader />
      <main className="flex-1">
        {/* ---------------------------------------------------------------- Hero */}
        <section className="relative overflow-hidden">
          <div className="grid-noise pointer-events-none absolute inset-0 opacity-70" aria-hidden />
          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:px-8 lg:pb-28 lg:pt-20">
            <div className="animate-fade-up">
              <span className="inline-flex items-center gap-2 rounded-full border border-aqua-400/25 bg-aqua-400/[0.08] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-aqua-200">
                <Sparkles className="h-3.5 w-3.5" /> AI-assisted B2B procurement for India
              </span>
              <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-6xl">
                Smarter Procurement for a{" "}
                <span className="bg-gradient-to-r from-brand-300 via-aqua-300 to-brand-400 bg-clip-text text-transparent">
                  Stronger Business
                </span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-mist-300 sm:text-lg">
                Post what you need. ONVORA turns your brief into a structured requirement, connects you with relevant
                vendors, and keeps every quotation, negotiation, contract and delivery step in one auditable workspace.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link href={primaryHref} className="btn btn-primary btn-lg">
                  {primaryLabel} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href={signedIn ? "/vendors" : "/register?type=vendor"} className="btn btn-secondary btn-lg">
                  <Store className="h-4 w-4" /> {signedIn ? "Browse vendors" : "Join as a vendor"}
                </Link>
              </div>
              <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-mist-400">
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> Free to create an account</span>
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> No fabricated ratings or metrics</span>
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> Human approval on every step</span>
              </div>
            </div>

            {/* Product preview phone */}
            <div className="animate-fade-up mx-auto w-full max-w-[400px] lg:mx-0 lg:justify-self-end" style={{ animationDelay: "120ms" }}>
              <div className="hero-glass rounded-[2.2rem] p-3 shadow-[0_40px_120px_-40px_rgba(47,124,255,0.55)]">
                <div className="rounded-[1.8rem] border border-white/10 bg-night-950/85 p-4">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-mist-400">
                    <span>9:41</span>
                    <span className="flex items-center gap-1 text-aqua-300"><span className="h-1.5 w-1.5 rounded-full bg-aqua-400" /> ONVORA app preview</span>
                    <span>5G ▮▮▮</span>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <div>
                      <p className="text-[11px] text-mist-400">Welcome back</p>
                      <p className="font-display text-base font-bold text-white">Priya&apos;s Workspace</p>
                    </div>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/40 to-aqua-400/25 font-display text-xs font-bold text-white ring-1 ring-white/15">
                      PS
                    </span>
                  </div>
                  <div className="mt-4 rounded-2xl border border-brand-400/25 bg-gradient-to-br from-brand-500/25 via-night-800 to-night-900 p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-aqua-300">Live marketplace</p>
                    <p className="mt-1.5 font-display text-lg font-bold leading-snug text-white">
                      {stats ? `${num(stats.open_requirements)} open requirement${stats.open_requirements === 1 ? "" : "s"} right now` : "Loading live numbers…"}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-mist-300">
                      {stats
                        ? `${num(stats.verified_vendors)} verified vendor${stats.verified_vendors === 1 ? "" : "s"} across ${num(stats.states_with_vendor_presence)} state${stats.states_with_vendor_presence === 1 ? "" : "s"}. Counts are live from the ONVORA database.`
                        : "Counts come straight from the ONVORA database — never inflated."}
                    </p>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {QUICK_ACTIONS.map((action) => (
                      <div key={action.label} className={cn("rounded-xl border border-white/10 bg-gradient-to-br p-2.5 text-center", action.tone)}>
                        <action.icon className="mx-auto h-4 w-4" />
                        <p className="mt-1.5 text-[9.5px] font-semibold leading-tight text-white/90">{action.label}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <p className="text-xs font-semibold text-white">Active Requirements</p>
                    <span className="text-[10px] text-aqua-300">View all</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {[
                      { title: "Office chairs & workstations", meta: "RFQ · 120 units · Mumbai", tag: "Open", tone: "bg-aqua-400/15 text-aqua-200" },
                      { title: "Annual facility housekeeping", meta: "RFP · 12 months · Pune", tag: "Quotes in", tone: "bg-emerald-400/15 text-emerald-200" },
                      { title: "Server & networking refresh", meta: "RFQ · Sealed bids · Bengaluru", tag: "Review", tone: "bg-amber-400/15 text-amber-200" },
                    ].map((row) => (
                      <div key={row.title} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-semibold text-white">{row.title}</p>
                          <p className="truncate text-[10px] text-mist-400">{row.meta}</p>
                        </div>
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold", row.tone)}>{row.tag}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-center text-[9px] text-mist-500">Interface illustration. Live figures come from the API.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Live stats strip */}
          <div className="relative border-y border-line bg-night-900/50">
            <div className="mx-auto grid max-w-7xl grid-cols-2 gap-px px-4 sm:px-6 lg:grid-cols-4 lg:px-8">
              {statItems.map((item) => (
                <div key={item.label} className="px-2 py-6 text-center sm:py-7">
                  <p className="font-display text-3xl font-bold tracking-tight text-white">{landing.isLoading ? "—" : num(item.value)}</p>
                  <p className="mt-1 text-xs text-mist-400">{item.label}</p>
                </div>
              ))}
            </div>
            <p className="border-t border-line px-4 py-2.5 text-center text-[11px] text-mist-500">
              Live counts computed from the ONVORA database. New deployments start at zero — nothing here is inflated.
            </p>
          </div>
        </section>

        {/* ---------------------------------------------------------------- How it works */}
        <section id="how-it-works" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="eyebrow">From brief to delivery</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">How ONVORA works</h2>
            <p className="mt-3 text-sm leading-relaxed text-mist-400 sm:text-base">
              One continuous workflow replaces scattered email threads, spreadsheets and phone calls — with a clear record
              of who quoted what, when, and on which terms.
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((step, index) => (
              <div key={step.title} className="card card-hover relative overflow-hidden p-5">
                <span className="absolute right-4 top-3 font-display text-4xl font-extrabold text-white/[0.06]">0{index + 1}</span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25">
                  <step.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 font-display text-base font-semibold text-white">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-mist-400">{step.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------------------------- Categories */}
        <section className="border-y border-line bg-night-900/40 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="eyebrow">Built for Indian businesses</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Categories with real specification templates</h2>
                <p className="mt-3 text-sm leading-relaxed text-mist-400">
                  Every category carries structured fields — so quotations are compared on the same basis, not on formatting.
                </p>
              </div>
              <Link href="/register" className="btn btn-outline btn-sm shrink-0">
                Explore with an account <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(categories.data?.items ?? []).slice(0, 12).map((category) => (
                <div key={category.id} className="card card-hover flex items-start gap-3 p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/25 to-aqua-400/10 text-aqua-200 ring-1 ring-inset ring-white/10">
                    <CategoryIcon name={category.icon} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-semibold text-white">{category.name}</h3>
                      <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-mist-300">
                        {category.procurement_kind}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-mist-400">{category.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Buyers / Vendors */}
        <section className="mx-auto grid max-w-7xl gap-6 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div id="buyers" className="card scroll-mt-24 overflow-hidden">
            <div className="hero-glass p-6 sm:p-8">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500/25 text-brand-100 ring-1 ring-inset ring-white/15">
                <Building2 className="h-5 w-5" />
              </span>
              <h2 className="mt-4 font-display text-2xl font-bold text-white">For buyers & procurement teams</h2>
              <p className="mt-2 text-sm leading-relaxed text-mist-200">
                Turn a rough requirement into a structured RFQ or RFP, invite the right vendors and award with evidence.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-mist-100">
                {[
                  "AI requirement extraction you review and confirm before publishing",
                  "Public, private or category-only visibility with open or sealed bidding",
                  "Relative vendor matching with clear reasons — never a black box",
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
                  {signedIn ? "Buyer dashboard" : "Create buyer account"} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/vendors" className="btn btn-secondary">Find vendors</Link>
              </div>
            </div>
          </div>

          <div id="vendors" className="card scroll-mt-24 overflow-hidden">
            <div className="bg-gradient-to-br from-night-800 via-night-850 to-night-900 p-6 sm:p-8">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-aqua-400/15 text-aqua-200 ring-1 ring-inset ring-white/10">
                <Store className="h-5 w-5" />
              </span>
              <h2 className="mt-4 font-display text-2xl font-bold text-white">For vendors, manufacturers & service firms</h2>
              <p className="mt-2 text-sm leading-relaxed text-mist-300">
                Show what you do, get discovered by relevant buyers and win work with professional quotations.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-mist-100">
                {[
                  "Business profile, catalogue, service locations and capabilities",
                  "Opportunity discovery ranked by match score, with reasons you can act on",
                  "Direct invitations from buyers with clear request scope and attachments",
                  "Versioned quotations — each revision is preserved immutably",
                  "Neutral negotiation, award notifications, orders and payment tracking",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" /> {item}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href={signedIn && session?.user.account_type === "vendor" ? "/vendor/dashboard" : "/register?type=vendor"} className="btn btn-primary">
                  {signedIn && session?.user.account_type === "vendor" ? "Vendor dashboard" : "List your business"} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/login" className="btn btn-secondary">Vendor sign in</Link>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- AI */}
        <section className="border-y border-line bg-night-900/40 py-20">
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:px-8">
            <div>
              <p className="eyebrow">AI that shows its work</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Helpful assistance. Verified claims. No invented numbers.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-mist-400">
                ONVORA&apos;s AI runs with a deterministic fallback, so the platform stays fully usable even without an LLM
                provider configured. Current engine: <span className="font-semibold text-aqua-300">{aiMode}</span>.
              </p>
              <div className="mt-6 space-y-3">
                {[
                  { icon: FileSearch, title: "Requirement intelligence", text: "Extracts quantity, location, timeline, budget and specs only where your text supports them — and asks for what is missing." },
                  { icon: BarChart3, title: "Quotation comparison", text: "Computes totals, compliance coverage, completeness and objective flags. It is not a market price benchmark." },
                  { icon: Handshake, title: "Negotiation drafting", text: "Drafts clarification or counter-offer messages from facts on the quotation. Nothing is sent without your edit and approval." },
                ].map((item) => (
                  <div key={item.title} className="flex gap-3 rounded-2xl border border-line bg-night-900/60 p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-aqua-400/12 text-aqua-200 ring-1 ring-inset ring-aqua-400/20">
                      <item.icon className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-mist-400">{item.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              {TRUST_POINTS.map((point) => (
                <div key={point.title} className="card flex items-start gap-4 p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/12 text-brand-300 ring-1 ring-inset ring-brand-400/20">
                    <point.icon className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">{point.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-mist-400">{point.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Final CTA */}
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="hero-glass relative overflow-hidden rounded-3xl px-6 py-12 text-center sm:px-12 sm:py-16">
            <div className="grid-noise pointer-events-none absolute inset-0 opacity-60" aria-hidden />
            <div className="relative">
              <p className="eyebrow">Connect. Procure. Grow.</p>
              <h2 className="mx-auto mt-3 max-w-2xl font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Run your next procurement cycle on ONVORA
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-mist-300">
                Whether you are buying office furniture or onboarding a facility partner, start with a clear requirement
                and finish with a documented order.
              </p>
              <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href={signedIn ? homeFor(session) : "/register?type=buyer"} className="btn btn-primary btn-lg">
                  {signedIn ? "Open workspace" : "Post your first requirement"} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/login" className="btn btn-secondary btn-lg">
                  <Send className="h-4 w-4" /> Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
