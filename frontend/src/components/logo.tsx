import Link from "next/link";
import { cn } from "@/lib/format";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-brand-500 via-brand-600 to-aqua-400 shadow-[0_8px_24px_-8px_rgba(47,124,255,0.85)]",
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 36 36" className="h-full w-full" fill="none">
        <circle cx="18" cy="18" r="8.2" stroke="white" strokeWidth="3.1" opacity="0.96" />
        <path d="M23.5 12.5L29 7" stroke="white" strokeWidth="2.6" strokeLinecap="round" opacity="0.9" />
        <circle cx="18" cy="18" r="2.4" fill="white" opacity="0.95" />
      </svg>
    </span>
  );
}

export function Logo({
  href = "/",
  size = "md",
  withTagline = false,
  className,
}: {
  href?: string;
  size?: "sm" | "md" | "lg";
  withTagline?: boolean;
  className?: string;
}) {
  const markSize = size === "sm" ? "h-8 w-8" : size === "lg" ? "h-11 w-11" : "h-9 w-9";
  const textSize = size === "sm" ? "text-base" : size === "lg" ? "text-2xl" : "text-lg";
  return (
    <Link href={href} className={cn("group inline-flex items-center gap-2.5 focus-visible:outline-none", className)}>
      <LogoMark className={markSize} />
      <span className="flex flex-col leading-none">
        <span className={cn("font-display font-extrabold tracking-[0.2em] text-white", textSize)}>ONVORA</span>
        {withTagline ? (
          <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.22em] text-aqua-300/90">Connect. Procure. Grow.</span>
        ) : null}
      </span>
    </Link>
  );
}
