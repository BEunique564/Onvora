"use client";

import { useEffect, useRef, useState } from "react";
import { usePublicConfig } from "@/lib/hooks";

type GoogleCredentialResponse = { credential?: string };

type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        ux_mode?: "popup" | "redirect";
      }) => void;
      renderButton: (element: HTMLElement, options: Record<string, unknown>) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const SCRIPT_ID = "onvora-google-gsi";

export function GoogleGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.6-.2-2.3H12v4.4h6.5c-.1 1.1-.9 2.7-2.5 3.8l3.9 3c2.3-2.2 3.6-5.3 3.6-8.9Z" />
      <path fill="#34A853" d="M12 24c3.3 0 6-1.1 8-2.9l-3.9-3c-1 .7-2.4 1.2-4.1 1.2-3.2 0-5.9-2.1-6.9-5H1.1v3.1C3.1 21.3 7.2 24 12 24Z" />
      <path fill="#FBBC05" d="M5.1 14.3c-.3-.8-.4-1.5-.4-2.3s.2-1.6.4-2.3V6.6H1.1C.4 8.3 0 10.1 0 12s.4 3.7 1.1 5.4l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.5l3.4-3.3C17.1 1.1 14.4 0 12 0 7.2 0 3.1 2.7 1.1 6.6l4 3.1c1-2.9 3.7-5 6.9-5Z" />
    </svg>
  );
}

export function GoogleAuthButton({
  accountType = "buyer",
  onCredential,
  onUnavailable,
  disabled = false,
}: {
  accountType?: "buyer" | "vendor";
  onCredential: (credential: string) => void | Promise<void>;
  onUnavailable?: () => void;
  disabled?: boolean;
}) {
  const config = usePublicConfig();
  const containerRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);
  const callbackRef = useRef(onCredential);

  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  const enabled = Boolean(config.data?.google_enabled && config.data?.google_client_id);

  useEffect(() => {
    if (!enabled || !config.data?.google_client_id) return;
    const init = () => {
      const google = window.google;
      const container = containerRef.current;
      if (!google?.accounts?.id || !container || !config.data?.google_client_id) return;
      google.accounts.id.initialize({
        client_id: config.data.google_client_id,
        callback: (response) => {
          if (response.credential) void callbackRef.current(response.credential);
        },
        ux_mode: "popup",
      });
      container.innerHTML = "";
      const width = Math.min(Math.max(container.clientWidth || 340, 220), 380);
      google.accounts.id.renderButton(container, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "left",
        width,
      });
      setScriptReady(true);
    };

    if (window.google?.accounts?.id) {
      init();
      return;
    }
    let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = init;
      script.onerror = () => setScriptFailed(true);
      document.head.appendChild(script);
    } else {
      script.addEventListener("load", init);
      return () => script?.removeEventListener("load", init);
    }
  }, [enabled, config.data?.google_client_id]);

  if (config.isLoading) {
    return <div className="h-11 w-full animate-pulse rounded-xl border border-line bg-night-900/50" aria-hidden />;
  }

  if (enabled && !scriptFailed) {
    return (
      <div className="w-full">
        <div ref={containerRef} className="flex min-h-11 w-full justify-center overflow-hidden [&>div]:!w-full" />
        {!scriptReady ? <span className="sr-only">Loading Google sign-in…</span> : null}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onUnavailable?.()}
      className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-line-strong bg-white px-4 text-sm font-semibold text-mist-100 shadow-sm transition hover:border-brand-400/60 hover:bg-brand-500/[0.04] disabled:opacity-60"
    >
      <GoogleGlyph className="h-[18px] w-[18px]" />
      Continue with Google
      <span className="ml-1 rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-300">
        {accountType === "vendor" ? "Vendor" : "Buyer"}
      </span>
    </button>
  );
}
