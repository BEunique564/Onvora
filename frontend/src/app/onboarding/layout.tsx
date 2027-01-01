"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { IconButton } from "@/components/ui";
import { useAuth } from "@/app/providers";

export default function OnboardingLayout({ children }: { children: ReactNode }) {
  const { logout, session } = useAuth();
  const router = useRouter();
  return (
    <div className="min-h-[100dvh]">
      <header className="border-b border-line bg-night-950/70">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Logo href="/" withTagline />
          <div className="flex items-center gap-3">
            {session ? <span className="hidden text-xs text-mist-400 sm:inline">{session.user.email}</span> : null}
            <IconButton
              label="Sign out"
              onClick={async () => {
                await logout();
                router.replace("/login");
              }}
            >
              <LogOut className="h-4 w-4" />
            </IconButton>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}
