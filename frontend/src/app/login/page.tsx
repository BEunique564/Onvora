"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ArrowRight, KeyRound, MailCheck, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/logo";
import { GoogleAuthButton } from "@/components/google-auth-button";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/format";
import type { OtpRequestResponse, SessionPayload } from "@/lib/types";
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

function fieldMap(err: ApiError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const f of err.fields) fields[f.field.replace(/^(body|query|path)\./, "")] = f.message;
  return fields;
}

type Method = "password" | "otp";
type OtpMode = "login" | "signup";

function LoginForm() {
  const { login, establishSession } = useAuth();
  const router = useRouter();
  const [nextUrl, setNextUrl] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("password");

  // Password form
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // OTP form
  const [otpMode, setOtpMode] = useState<OtpMode>("login");
  const [otpEmail, setOtpEmail] = useState("");
  const [otpName, setOtpName] = useState("");
  const [otpPhone, setOtpPhone] = useState("");
  const [otpAccountType, setOtpAccountType] = useState<"buyer" | "vendor">("buyer");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpInfo, setOtpInfo] = useState<OtpRequestResponse | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpFieldErrors, setOtpFieldErrors] = useState<Record<string, string>>({});
  const [cooldown, setCooldown] = useState(0);

  // Google
  const [googleAccountType, setGoogleAccountType] = useState<"buyer" | "vendor">("buyer");
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);

  useEffect(() => {
    setNextUrl(safeNext(new URLSearchParams(window.location.search).get("next")));
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((value) => (value <= 1 ? 0 : value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  function destination(session: SessionPayload): string {
    return nextUrl && nextUrl !== "/login" ? nextUrl : homeFor(session);
  }

  function switchMethod(next: Method) {
    setMethod(next);
    setError(null);
    setFieldErrors({});
    setOtpError(null);
    setOtpFieldErrors({});
    setGoogleError(null);
    setGoogleNotice(null);
  }

  async function submitPassword(e: React.FormEvent) {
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
      router.replace(destination(session));
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(fieldMap(err));
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }

  async function sendOtp(e?: React.FormEvent) {
    e?.preventDefault();
    setOtpError(null);
    setOtpFieldErrors({});
    const errs: Record<string, string> = {};
    const targetEmail = otpEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) errs.email = "Enter a valid email address";
    if (otpMode === "signup") {
      if (otpName.trim().length < 2) errs.full_name = "Enter your full name";
      if (otpPhone.replace(/\D/g, "").length < 10) errs.phone = "Enter a valid 10-digit mobile number";
    }
    if (Object.keys(errs).length) {
      setOtpFieldErrors(errs);
      return;
    }
    setOtpLoading(true);
    try {
      const response = await api<OtpRequestResponse>("/auth/otp/request", {
        method: "POST",
        skipRefresh: true,
        body:
          otpMode === "signup"
            ? {
                email: targetEmail,
                purpose: "signup",
                account_type: otpAccountType,
                full_name: otpName.trim(),
                phone: otpPhone.trim(),
              }
            : { email: targetEmail, purpose: "login" },
      });
      setOtpInfo(response);
      setOtpSent(true);
      setOtpCode(response.demo_code ?? "");
      setCooldown(response.resend_in);
    } catch (err) {
      if (err instanceof ApiError) {
        setOtpFieldErrors(fieldMap(err));
        setOtpError(err.message);
        if (err.code === "ACCOUNT_NOT_FOUND" && otpMode === "login") {
          setOtpFieldErrors((prev) => ({ ...prev, email: "No account found for this email — switch to “Create account”." }));
        }
      } else {
        setOtpError(errorMessage(err));
      }
    } finally {
      setOtpLoading(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setOtpError(null);
    setOtpFieldErrors({});
    const code = otpCode.replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) {
      setOtpFieldErrors({ code: "Enter the 6-digit code from your email" });
      return;
    }
    setOtpVerifying(true);
    try {
      const session = await api<SessionPayload>("/auth/otp/verify", {
        method: "POST",
        skipRefresh: true,
        body: { email: otpEmail.trim().toLowerCase(), code },
      });
      establishSession(session);
      router.replace(destination(session));
    } catch (err) {
      if (err instanceof ApiError) {
        setOtpFieldErrors(fieldMap(err));
        setOtpError(err.message);
      } else {
        setOtpError(errorMessage(err));
      }
    } finally {
      setOtpVerifying(false);
    }
  }

  async function onGoogleCredential(credential: string) {
    setGoogleError(null);
    setGoogleNotice(null);
    setGoogleLoading(true);
    try {
      const session = await api<SessionPayload>("/auth/google", {
        method: "POST",
        skipRefresh: true,
        body: { credential, account_type: googleAccountType },
      });
      establishSession(session);
      router.replace(destination(session));
    } catch (err) {
      setGoogleError(errorMessage(err));
    } finally {
      setGoogleLoading(false);
    }
  }

  function resetOtp() {
    setOtpSent(false);
    setOtpInfo(null);
    setOtpCode("");
    setOtpError(null);
    setOtpFieldErrors({});
  }

  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.02fr_0.98fr]">
      {/* Left brand panel */}
      <div className="hero-glass relative hidden flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14">
        <div className="grid-noise pointer-events-none absolute inset-0 opacity-70" aria-hidden />
        <div className="relative">
          <Logo href="/" size="lg" withTagline />
        </div>
        <div className="relative max-w-lg">
          <p className="eyebrow">Welcome to India&apos;s trust-first B2B marketplace</p>
          <h2 className="mt-3 font-display text-4xl font-bold leading-tight tracking-tight text-white">
            Every requirement, quotation and order —{" "}
            <span className="bg-gradient-to-r from-brand-500 to-aqua-400 bg-clip-text text-transparent">in one place.</span>
          </h2>
          <div className="mt-8 space-y-4">
            {[
              { icon: Sparkles, title: "AI-assisted, never AI-decided", text: "Structured requirement extraction and quote analysis that you review and confirm." },
              { icon: ShieldCheck, title: "Server-enforced permissions", text: "Role-based access and organisation isolation on every request." },
              { icon: KeyRound, title: "Flexible, secure sign-in", text: "Password, email OTP or Google — with rotating sessions and a strict CSRF guard." },
            ].map((item) => (
              <div key={item.title} className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-500 ring-1 ring-inset ring-brand-400/30">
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

          <div className="mt-6">
            <GoogleAuthButton
              accountType={googleAccountType}
              disabled={googleLoading}
              onCredential={onGoogleCredential}
              onUnavailable={() =>
                setGoogleNotice(
                  "Google sign-in is ready but not configured on this deployment yet. Use email OTP or password below — or set GOOGLE_CLIENT_ID on the API.",
                )
              }
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-mist-500">
              <span>New Google accounts join as</span>
              <span className="inline-flex overflow-hidden rounded-lg border border-line">
                {(["buyer", "vendor"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setGoogleAccountType(type)}
                    aria-pressed={googleAccountType === type}
                    className={cn(
                      "px-2.5 py-1 font-semibold capitalize transition",
                      googleAccountType === type ? "bg-brand-500 text-white" : "bg-transparent text-mist-400 hover:text-white",
                    )}
                  >
                    {type}
                  </button>
                ))}
              </span>
            </div>
            {googleLoading ? <p className="mt-2 text-xs text-mist-400">Verifying with Google…</p> : null}
            {googleNotice ? (
              <Alert tone="info" className="mt-3">
                {googleNotice}
              </Alert>
            ) : null}
            {googleError ? (
              <Alert tone="danger" className="mt-3" title="Google sign-in failed">
                {googleError}
              </Alert>
            ) : null}
          </div>

          <div className="my-6 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-mist-500">
            <span className="h-px flex-1 bg-line" />
            or continue with
            <span className="h-px flex-1 bg-line" />
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-night-900/70 p-1" role="tablist" aria-label="Sign-in method">
            {(
              [
                { value: "password", label: "Password", icon: KeyRound },
                { value: "otp", label: "Email OTP", icon: MailCheck },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={method === tab.value}
                onClick={() => switchMethod(tab.value)}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition",
                  method === tab.value ? "bg-white text-brand-600 shadow-sm ring-1 ring-line" : "text-mist-400 hover:text-white",
                )}
              >
                <tab.icon className="h-4 w-4" /> {tab.label}
              </button>
            ))}
          </div>

          {method === "password" ? (
            <>
              {error ? (
                <Alert tone="danger" className="mt-5" title="Could not sign in">
                  {error}
                </Alert>
              ) : null}
              <form onSubmit={submitPassword} className="mt-5 space-y-4" noValidate>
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
            </>
          ) : (
            <div className="mt-5">
              <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-line bg-night-900/50 p-1">
                {(
                  [
                    { value: "login", label: "Sign in with OTP" },
                    { value: "signup", label: "Create account" },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => {
                      setOtpMode(mode.value);
                      resetOtp();
                    }}
                    aria-pressed={otpMode === mode.value}
                    className={cn(
                      "rounded-lg px-2 py-1.5 text-xs font-semibold transition",
                      otpMode === mode.value ? "bg-brand-500/15 text-brand-500 ring-1 ring-inset ring-brand-400/30" : "text-mist-400 hover:text-white",
                    )}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {otpError ? (
                <Alert tone="danger" className="mb-4" title="Email OTP">
                  {otpError}
                </Alert>
              ) : null}

              {!otpSent ? (
                <form onSubmit={sendOtp} className="space-y-4" noValidate>
                  {otpMode === "signup" ? (
                    <>
                      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account type">
                        {(["buyer", "vendor"] as const).map((type) => (
                          <button
                            key={type}
                            type="button"
                            role="radio"
                            aria-checked={otpAccountType === type}
                            onClick={() => setOtpAccountType(type)}
                            className={cn(
                              "rounded-xl border px-3 py-2 text-xs font-semibold transition",
                              otpAccountType === type
                                ? "border-brand-400/70 bg-brand-500/10 text-brand-600"
                                : "border-line text-mist-400 hover:border-line-strong hover:text-white",
                            )}
                          >
                            {type === "buyer" ? "I'm buying" : "I'm selling"}
                          </button>
                        ))}
                      </div>
                      <Field label="Full name" htmlFor="otp-name" required error={otpFieldErrors.full_name}>
                        <Input
                          id="otp-name"
                          autoComplete="name"
                          placeholder="e.g. Priya Sharma"
                          value={otpName}
                          invalid={Boolean(otpFieldErrors.full_name)}
                          onChange={(e) => setOtpName(e.target.value)}
                        />
                      </Field>
                      <Field label="Mobile number" htmlFor="otp-phone" required error={otpFieldErrors.phone} hint="10-digit Indian mobile number">
                        <Input
                          id="otp-phone"
                          type="tel"
                          autoComplete="tel"
                          placeholder="98765 43210"
                          value={otpPhone}
                          invalid={Boolean(otpFieldErrors.phone)}
                          onChange={(e) => setOtpPhone(e.target.value)}
                        />
                      </Field>
                    </>
                  ) : null}
                  <Field label="Work email" htmlFor="otp-email" required error={otpFieldErrors.email}>
                    <Input
                      id="otp-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@company.com"
                      value={otpEmail}
                      invalid={Boolean(otpFieldErrors.email)}
                      onChange={(e) => setOtpEmail(e.target.value)}
                    />
                  </Field>
                  <Button type="submit" size="lg" loading={otpLoading} className="w-full">
                    Send 6-digit code <ArrowRight className="h-4 w-4" />
                  </Button>
                  <p className="text-center text-[11px] leading-relaxed text-mist-500">
                    We&apos;ll email a single-use code valid for 10 minutes. No password needed.
                  </p>
                </form>
              ) : (
                <form onSubmit={verifyOtp} className="space-y-4" noValidate>
                  <div className="rounded-xl border border-aqua-400/30 bg-aqua-400/5 p-3.5">
                    <p className="text-xs font-semibold text-white">
                      {otpMode === "signup" ? "Verify your email to create the account" : "Check your inbox"}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-mist-400">
                      Code sent to <span className="font-semibold text-mist-100">{otpEmail.trim().toLowerCase()}</span>.{" "}
                      {otpInfo?.delivery === "email"
                        ? "It expires in 10 minutes and can be used once."
                        : "This demo deployment shows the code below instead of sending an email."}{" "}
                      <button
                        type="button"
                        onClick={resetOtp}
                        className="font-semibold text-aqua-300 underline-offset-2 hover:underline"
                      >
                        Change email
                      </button>
                    </p>
                    {otpInfo?.demo_code ? (
                      <p className="mt-2 text-[11px] text-mist-400">
                        Demo code:{" "}
                        <code className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-xs font-bold tracking-[0.18em] text-white">
                          {otpInfo.demo_code}
                        </code>
                      </p>
                    ) : null}
                  </div>
                  <Field label="6-digit verification code" htmlFor="otp-code" required error={otpFieldErrors.code || otpFieldErrors.email}>
                    <Input
                      id="otp-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      maxLength={6}
                      value={otpCode}
                      invalid={Boolean(otpFieldErrors.code)}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      className="text-center font-mono text-xl font-bold tracking-[0.38em]"
                    />
                  </Field>
                  <Button type="submit" size="lg" loading={otpVerifying} className="w-full">
                    Verify &amp; {otpMode === "signup" ? "create account" : "sign in"} <ArrowRight className="h-4 w-4" />
                  </Button>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => void sendOtp()}
                      disabled={otpLoading || cooldown > 0}
                      className="font-semibold text-brand-600 transition hover:text-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {otpLoading ? "Sending…" : cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                    </button>
                    <button
                      type="button"
                      onClick={resetOtp}
                      className="font-medium text-mist-400 transition hover:text-white"
                    >
                      Use a different email
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="mt-8 rounded-2xl border border-line bg-night-900/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mist-400">Seeded demo accounts</p>
            <p className="mt-1 text-[11px] leading-relaxed text-mist-500">
              Available only when the demo seed has been run. Password for all demo accounts:{" "}
              <code className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] text-aqua-300">{DEMO_PASSWORD}</code>
            </p>
            <div className="mt-3 grid gap-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setMethod("password");
                    setEmail(acct.email);
                    setPassword(DEMO_PASSWORD);
                    setError(null);
                    setFieldErrors({});
                    setOtpError(null);
                    setGoogleError(null);
                    setGoogleNotice(null);
                  }}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-3 py-2.5 text-left transition hover:border-brand-400/50 hover:bg-brand-500/[0.06]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-white">{acct.label} · {acct.email}</span>
                    <span className="block truncate text-[11px] text-mist-500">{acct.desc}</span>
                  </span>
                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-brand-600">Use</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-mist-500">
              On this demo, email OTP also works for seeded accounts — choose <strong>Email OTP</strong> and a demo code appears on screen.
            </p>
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
