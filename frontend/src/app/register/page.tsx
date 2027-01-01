"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ArrowRight, Building2, Check, Store } from "lucide-react";
import { Logo } from "@/components/logo";
import { GoogleAuthButton } from "@/components/google-auth-button";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/format";
import type { SessionPayload } from "@/lib/types";
import { homeFor, useAuth } from "@/app/providers";

type AccountType = "buyer" | "vendor";

const PASSWORD_RULES = [
  { label: "At least 10 characters", test: (v: string) => v.length >= 10 },
  { label: "One uppercase letter", test: (v: string) => /[A-Z]/.test(v) },
  { label: "One lowercase letter", test: (v: string) => /[a-z]/.test(v) },
  { label: "One number", test: (v: string) => /[0-9]/.test(v) },
];

function RegisterForm() {
  const { register, establishSession } = useAuth();
  const router = useRouter();
  const [accountType, setAccountType] = useState<AccountType>("buyer");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [nextUrl, setNextUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);

  async function onGoogleCredential(credential: string) {
    setGoogleError(null);
    setGoogleNotice(null);
    setGoogleLoading(true);
    try {
      const session = await api<SessionPayload>("/auth/google", {
        method: "POST",
        skipRefresh: true,
        body: { credential, account_type: accountType },
      });
      establishSession(session);
      router.replace(nextUrl && nextUrl !== "/login" ? nextUrl : homeFor(session));
    } catch (err) {
      setGoogleError(errorMessage(err));
    } finally {
      setGoogleLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    if (type === "vendor" || type === "buyer") setAccountType(type);
    const next = params.get("next");
    if (next && next.startsWith("/") && !next.startsWith("//")) setNextUrl(next);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs.full_name = "Enter your full name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = "Enter a valid email address";
    if (phone.replace(/\D/g, "").length < 10) errs.phone = "Enter a valid 10-digit mobile number";
    for (const rule of PASSWORD_RULES) {
      if (!rule.test(password)) {
        errs.password = "Password does not meet the requirements below";
        break;
      }
    }
    if (password !== confirm) errs.confirm = "Passwords do not match";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setLoading(true);
    try {
      const session = await register({
        email: email.trim().toLowerCase(),
        password,
        full_name: fullName.trim(),
        phone: phone.trim(),
        account_type: accountType,
      });
      router.replace(nextUrl && nextUrl !== "/login" ? nextUrl : homeFor(session));
    } catch (err) {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field] = f.message;
        setFieldErrors(fields);
        setError(err.message);
        if (err.code === "EMAIL_ALREADY_REGISTERED" || err.status === 409) {
          setFieldErrors((prev) => ({ ...prev, email: prev.email || "An account with this email already exists. Try signing in." }));
        }
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col px-4 py-8 sm:px-6 lg:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <div className="flex items-center justify-between">
          <Logo href="/" withTagline />
          <Link href="/login" className="text-xs font-semibold text-mist-300 transition hover:text-white">
            Already have an account? <span className="text-aqua-300">Sign in</span>
          </Link>
        </div>

        <div className="card mt-8 p-6 sm:p-8">
          <p className="eyebrow">Create your account</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">Join ONVORA</h1>
          <p className="mt-2 text-sm leading-relaxed text-mist-400">
            Free to start. You&apos;ll set up your {accountType === "buyer" ? "organisation profile" : "vendor business profile"} in the
            next step.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Account type">
            {(
              [
                { value: "buyer", title: "I'm buying", label: "Buyer / Organisation", desc: "Post requirements, compare quotes, award and track orders.", icon: Building2 },
                { value: "vendor", title: "I'm selling", label: "Vendor / Supplier", desc: "List your business, discover opportunities and submit quotes.", icon: Store },
              ] as Array<{ value: AccountType; title: string; label: string; desc: string; icon: typeof Building2 }>
            ).map((opt) => {
              const active = accountType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setAccountType(opt.value)}
                  className={cn(
                    "rounded-2xl border p-4 text-left transition",
                    active
                      ? "border-brand-400/70 bg-brand-500/[0.12] shadow-[0_0_0_1px_rgba(90,167,255,0.25)]"
                      : "border-line bg-night-900/50 hover:border-line-strong",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", active ? "bg-brand-500/25 text-brand-100" : "bg-white/[0.05] text-mist-300")}>
                      <opt.icon className="h-4 w-4" />
                    </span>
                    {active ? <span className="flex h-5 w-5 items-center justify-center rounded-full bg-aqua-400 text-night-950"><Check className="h-3 w-3" /></span> : null}
                  </div>
                  <p className="mt-3 text-sm font-semibold text-white">{opt.label}</p>
                  <p className="mt-1 text-xs leading-relaxed text-mist-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="mt-5">
            <GoogleAuthButton
              accountType={accountType}
              disabled={googleLoading}
              onCredential={onGoogleCredential}
              onUnavailable={() =>
                setGoogleNotice(
                  "Google sign-up is ready but not configured on this deployment yet. Use the email form below — or set GOOGLE_CLIENT_ID on the API.",
                )
              }
            />
            {googleLoading ? <p className="mt-2 text-xs text-mist-400">Verifying with Google…</p> : null}
            {googleNotice ? (
              <Alert tone="info" className="mt-3">
                {googleNotice}
              </Alert>
            ) : null}
            {googleError ? (
              <Alert tone="danger" className="mt-3" title="Google sign-up failed">
                {googleError}
              </Alert>
            ) : null}
            <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-mist-500">
              <span className="h-px flex-1 bg-line" />
              or sign up with email
              <span className="h-px flex-1 bg-line" />
            </div>
          </div>

          {error ? (
            <Alert tone="danger" className="mt-5" title="Could not create account">
              {error}
            </Alert>
          ) : null}

          <form onSubmit={submit} className="mt-1 space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="full_name" required error={fieldErrors.full_name}>
                <Input id="full_name" autoComplete="name" placeholder="e.g. Priya Sharma" value={fullName} invalid={Boolean(fieldErrors.full_name)} onChange={(e) => setFullName(e.target.value)} />
              </Field>
              <Field label="Mobile number" htmlFor="phone" required error={fieldErrors.phone} hint="10-digit Indian mobile number">
                <Input id="phone" type="tel" autoComplete="tel" placeholder="98765 43210" value={phone} invalid={Boolean(fieldErrors.phone)} onChange={(e) => setPhone(e.target.value)} />
              </Field>
            </div>
            <Field label="Work email" htmlFor="email" required error={fieldErrors.email}>
              <Input id="email" type="email" autoComplete="email" placeholder="you@company.com" value={email} invalid={Boolean(fieldErrors.email)} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Password" htmlFor="password" required error={fieldErrors.password}>
                <Input id="password" type="password" autoComplete="new-password" placeholder="Create a strong password" value={password} invalid={Boolean(fieldErrors.password)} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Field label="Confirm password" htmlFor="confirm" required error={fieldErrors.confirm}>
                <Input id="confirm" type="password" autoComplete="new-password" placeholder="Re-enter password" value={confirm} invalid={Boolean(fieldErrors.confirm)} onChange={(e) => setConfirm(e.target.value)} />
              </Field>
            </div>
            <ul className="grid gap-1.5 rounded-xl border border-line bg-night-900/50 p-3 sm:grid-cols-2">
              {PASSWORD_RULES.map((rule) => {
                const ok = rule.test(password);
                return (
                  <li key={rule.label} className={cn("flex items-center gap-2 text-xs", ok ? "text-emerald-300" : "text-mist-400")}>
                    <span className={cn("flex h-4 w-4 items-center justify-center rounded-full border", ok ? "border-emerald-400/60 bg-emerald-400/15" : "border-line-strong")}>
                      {ok ? <Check className="h-2.5 w-2.5" /> : null}
                    </span>
                    {rule.label}
                  </li>
                );
              })}
            </ul>
            <Button type="submit" size="lg" loading={loading} className="w-full">
              Create {accountType === "buyer" ? "buyer" : "vendor"} account <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <p className="mt-5 text-center text-[11px] leading-relaxed text-mist-500">
            By creating an account you agree to use ONVORA lawfully and to provide accurate business information.
            Verification badges are issued only after document review and do not guarantee vendor performance.
          </p>
        </div>

        <p className="mt-6 text-center text-xs text-mist-500">
          <Link href="/" className="transition hover:text-white">
            ← Back to homepage
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
