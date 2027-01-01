import Link from "next/link";
import { Compass, Home } from "lucide-react";

export default function NotFound() {
  return (
    <main className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div className="pointer-events-none absolute inset-0 grid-noise opacity-60" aria-hidden />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[42rem] -translate-x-1/2 rounded-full bg-brand-600/20 blur-3xl" aria-hidden />
      <div className="relative">
        <p className="font-display text-[84px] font-extrabold leading-none tracking-tight text-transparent sm:text-[120px]" style={{ WebkitTextStroke: "1.5px rgba(255,255,255,0.22)" }}>
          404
        </p>
        <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">This page could not be found</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-mist-400">
          The link may be broken, or the requirement, quotation or order may have been moved. Head back to a place you recognise.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link href="/" className="btn btn-primary btn-md">
            <Home className="h-4 w-4" /> Back to home
          </Link>
          <Link href="/vendors" className="btn btn-secondary btn-md">
            <Compass className="h-4 w-4" /> Browse vendors
          </Link>
        </div>
      </div>
    </main>
  );
}
