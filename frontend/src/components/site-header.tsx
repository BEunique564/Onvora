"use client";

import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { LinkButton } from "@/components/ui";
import { useAuth, homeFor } from "@/app/providers";

const LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#buyers", label: "For buyers" },
  { href: "/#vendors", label: "For vendors" },
  { href: "/vendors", label: "Vendor directory" },
];

export function SiteHeader() {
  const { session, status } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-night-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Logo href="/" />
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-lg px-3 py-2 text-sm font-medium text-mist-300 transition hover:bg-white/[0.05] hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 sm:flex">
          {status === "authenticated" && session ? (
            <LinkButton href={homeFor(session)} size="sm">
              Open workspace <ArrowRight className="h-3.5 w-3.5" />
            </LinkButton>
          ) : (
            <>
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
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line text-mist-200 lg:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>
      {open ? (
        <div className="border-t border-line bg-night-950/95 px-4 py-4 lg:hidden">
          <nav className="flex flex-col gap-1">
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 text-sm font-medium text-mist-200 hover:bg-white/[0.05]"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
            {status === "authenticated" && session ? (
              <LinkButton href={homeFor(session)} className="w-full">
                Open workspace
              </LinkButton>
            ) : (
              <>
                <LinkButton href="/login" variant="secondary" className="w-full">
                  Sign in
                </LinkButton>
                <LinkButton href="/register" className="w-full">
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

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-night-950/70">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div>
          <Logo withTagline />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-mist-400">
            ONVORA is an AI-assisted procurement marketplace for Indian businesses — from requirement to structured
            quotations, negotiation, award and fulfilment in one transparent workspace.
          </p>
          <p className="mt-4 text-xs leading-relaxed text-mist-500">
            ONVORA is not a party to contracts, does not process payments and does not guarantee vendor performance.
            Verification indicates document review only.
          </p>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-mist-400">For buyers</h3>
          <ul className="mt-3 space-y-2 text-sm text-mist-300">
            <li><Link className="transition hover:text-white" href="/register?type=buyer">Create buyer account</Link></li>
            <li><Link className="transition hover:text-white" href="/#buyers">Post a requirement</Link></li>
            <li><Link className="transition hover:text-white" href="/vendors">Find vendors</Link></li>
            <li><Link className="transition hover:text-white" href="/login">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-mist-400">For vendors</h3>
          <ul className="mt-3 space-y-2 text-sm text-mist-300">
            <li><Link className="transition hover:text-white" href="/register?type=vendor">List your business</Link></li>
            <li><Link className="transition hover:text-white" href="/#vendors">Discover opportunities</Link></li>
            <li><Link className="transition hover:text-white" href="/vendors">Vendor directory</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-mist-400">Platform</h3>
          <ul className="mt-3 space-y-2 text-sm text-mist-300">
            <li><a className="transition hover:text-white" href="/api/docs" target="_blank" rel="noreferrer">API documentation</a></li>
            <li><a className="transition hover:text-white" href="/api/openapi.json" target="_blank" rel="noreferrer">OpenAPI schema</a></li>
            <li><a className="transition hover:text-white" href="/api/v1/meta/categories" target="_blank" rel="noreferrer">Categories</a></li>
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
