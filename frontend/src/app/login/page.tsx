"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { ArrowRight, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/logo";
import { Alert, Button, Field, Input } from "@/components/ui";
import { ApiError, errorMessage } from "@/lib/api";
import { homeFor, useAuth } from "@/app/providers";

const DEMO_ACCOUNTS = [
  { label: "Buyer", email: "buyer@demo.onvora.app", desc: "Priya Sharma · Buyer workspace" },
  { label: "Vendor", email: "vendor@demo.onvora.app", desc: "Kabir Singh · Vendor workspace" },
  { label: "Admin", email: "admin@demo.onvora.app", desc: "Platform administration" },
];
const DEMO_PASSWORD = "OnvoraDemo#2026";

function safeNext(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return null;
  return raw;
}

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (!email.trim() || !password) {
      setFieldErrors({
        ...(email.trim() ? {} : { email: "Enter your email address" }),
        ...(password ? {} : { password: "Enter your password" }),
      });
      return;
    }
    setLoading(true);
    try {
      const session = await login(email.trim(), password);
      const params = new URLSearchParams(window.location.search);
      const next = safeNext(params.get("next"));
      router.replace(next && next !== "/login" ? next : homeFor(session));
    } catch (err) {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.05fr_0.95fr]">
      {/* Left brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-line p-10 lg:flex xl:p-14">
        <div className="grid-noise pointer-events-none absolute inset-0 opacity-80" aria-hidden />
        <div className="relative">
          <Logo href="/" size="lg" withTagline />
        </div>
        <div className="relative max-w-lg">
          <p className="eyebrow">Welcome back</p>
          <h2 className="mt-3 font-display text-4xl font-bold leading-tight tracking-tight text-white">
            Every requirement, quotation and order —{" "}
            <span className="bg-gradient-to-r from-brand-300 to-aqua-300 bg-clip-text text-transparent">in one place.</span>
          </h2>
          <div className="mt-8 space-y-4">
            {[
              { icon: Sparkles, title: "AI-assisted, never AI-decided", text: "Structured requirement extraction and quote analysis that you review and confirm." },
              { icon: ShieldCheck, title: "Server-enforced permissions", text: "Role-based access and organisation isolation on every request." },
              { icon: KeyRound, title: "Secure sessions", text: "Short-lived access tokens, rotating refresh sessions and Argon2 password hashing." },
            ].map((item) => (
              <div key={item.title} className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25">
                  <item.icon className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                  <p className="text-xs leading-relaxed text-mist-400">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-mist-500">© {new Date().getFullYear()} ONVORA · Connect. Procure. Grow.</p>
      </div>

      {/* Right form panel */}
      <div className="flex flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Logo href="/" size="lg" withTagline />
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">Sign in to ONVORA</h1>
          <p className="mt-2 text-sm text-mist-400">
            New to ONVORA?{" "}
            <Link href="/register" className="link">
              Create a free account
            </Link>
          </p>

          {error ? (
            <Alert tone="danger" className="mt-5" title="Could not sign in">
              {error}
            </Alert>
          ) : null}

          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <Field label="Work email" htmlFor="email" required error={fieldErrors.email}>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                invalid={Boolean(fieldErrors.email)}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Password" htmlFor="password" required error={fieldErrors.password}>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                invalid={Boolean(fieldErrors.password)}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" size="lg" loading={loading} className="w-full">
              Sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="mt-8 rounded-2xl border border-line bg-night-900/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mist-400">Seeded demo accounts</p>
            <p className="mt-1 text-[11px] leading-relaxed text-mist-500">
              Available only when the demo seed has been run. Password for all demo accounts:{" "}
              <code className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] text-aqua-200">{DEMO_PASSWORD}</code>
            </p>
            <div className="mt-3 grid gap-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setEmail(acct.email);
                    setPassword(DEMO_PASSWORD);
                    setError(null);
                    setFieldErrors({});
                  }}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-3 py-2.5 text-left transition hover:border-brand-400/50 hover:bg-brand-500/[0.07]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-white">{acct.label} · {acct.email}</span>
                    <span className="block truncate text-[11px] text-mist-500">{acct.desc}</span>
                  </span>
                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-aqua-300">Use</span>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-mist-500">
            <Link href="/" className="transition hover:text-white">
              ← Back to homepage
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
