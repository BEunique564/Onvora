"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, MailCheck, TriangleAlert } from "lucide-react";
import { Logo } from "@/components/logo";
import { Alert, Button, LinkButton } from "@/components/ui";
import { api } from "@/lib/api";
import { FullScreenLoader, homeFor, useAuth } from "@/app/providers";

export default function InvitePage() {
  const params = useParams<{ token: string }>();
  const token = typeof params.token === "string" ? params.token : "";
  const { session, status, refreshMe } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function accept() {
    setLoading(true);
    setError(null);
    try {
      await api(`/auth/invitations/${encodeURIComponent(token)}/accept`, { method: "POST" });
      const next = await refreshMe();
      setDone(true);
      router.replace(next ? homeFor(next) : "/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept this invitation.");
      setLoading(false);
    }
  }

  if (status === "loading") return <FullScreenLoader label="Checking your session…" />;

  const nextUrl = `/invite/${token}`;

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="flex justify-center">
          <Logo href="/" size="lg" withTagline />
        </div>
        <div className="card mt-8 p-6 sm:p-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-200 ring-1 ring-inset ring-brand-400/25">
            <MailCheck className="h-5 w-5" />
          </span>
          <h1 className="mt-4 font-display text-2xl font-bold text-white">You&apos;ve been invited to join a team on ONVORA</h1>
          <p className="mt-2 text-sm leading-relaxed text-mist-400">
            Team invitations let you manage requirements, compare quotations and track orders on behalf of a buyer
            organisation.
          </p>

          {done ? (
            <Alert tone="success" className="mt-5" title="Invitation accepted">
              Redirecting you to your workspace…
            </Alert>
          ) : null}

          {error ? (
            <Alert tone="danger" className="mt-5" title="Invitation not accepted">
              <span className="flex items-start gap-2"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}</span>
            </Alert>
          ) : null}

          {status === "unauthenticated" || !session ? (
            <div className="mt-6 space-y-3">
              <LinkButton href={`/login?next=${encodeURIComponent(nextUrl)}`} className="w-full">
                Sign in to accept <ArrowRight className="h-4 w-4" />
              </LinkButton>
              <LinkButton href={`/register?type=buyer&next=${encodeURIComponent(nextUrl)}`} variant="secondary" className="w-full">
                Create a buyer account
              </LinkButton>
              <p className="text-center text-[11px] leading-relaxed text-mist-500">
                Sign in with the same email address the invitation was sent to. Invitations only work for buyer accounts.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <div className="rounded-xl border border-line bg-night-900/60 px-4 py-3 text-xs text-mist-300">
                Signed in as <span className="font-semibold text-white">{session.user.full_name}</span> ({session.user.email})
                {session.user.account_type !== "buyer" ? (
                  <span className="mt-1 block text-amber-300">Only buyer accounts can accept organisation invitations.</span>
                ) : null}
              </div>
              <Button onClick={accept} loading={loading} disabled={session.user.account_type !== "buyer" || done} className="w-full" size="lg">
                Accept invitation <ArrowRight className="h-4 w-4" />
              </Button>
              <p className="text-center text-[11px] text-mist-500">
                Not you?{" "}
                <Link href="/login" className="link">
                  Sign in with a different account
                </Link>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
