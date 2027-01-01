"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { SessionPayload } from "@/lib/types";

// ------------------------------------------------------------------ Toast
type ToastTone = "success" | "error" | "info";
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}
interface ToastApi {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}
const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside providers");
  return ctx;
}

function ToastViewport({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: (id: number) => void }) {
  const icons = {
    success: <CheckCircle2 className="h-5 w-5 text-emerald-300" />,
    error: <TriangleAlert className="h-5 w-5 text-rose-300" />,
    info: <Info className="h-5 w-5 text-aqua-300" />,
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex flex-col items-center gap-2 px-3 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:top-auto sm:items-end sm:px-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="animate-slide-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-line-strong bg-night-800/95 px-4 py-3 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur"
        >
          <div className="mt-0.5 shrink-0">{icons[t.tone]}</div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white">{t.title}</p>
            {t.description ? <p className="mt-0.5 break-words text-xs leading-relaxed text-mist-300">{t.description}</p> : null}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismiss(t.id)}
            className="rounded-lg p-1 text-mist-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Auth
type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  session: SessionPayload | null;
  status: AuthStatus;
  user: SessionPayload["user"] | null;
  login: (email: string, password: string) => Promise<SessionPayload>;
  register: (payload: {
    email: string;
    password: string;
    full_name: string;
    phone: string;
    account_type: "buyer" | "vendor";
  }) => Promise<SessionPayload>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<SessionPayload | null>;
  setSession: (session: SessionPayload | null) => void;
  establishSession: (session: SessionPayload) => void;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside providers");
  return ctx;
}

export function homeFor(session: SessionPayload | null): string {
  if (!session) return "/login";
  if (session.user.account_type === "admin") return "/admin";
  if (session.onboarding.required && session.onboarding.path) return session.onboarding.path;
  if (session.user.account_type === "vendor") return "/vendor/dashboard";
  return "/dashboard";
}

function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const queryClient = useQueryClient();

  const refreshMe = useCallback(async (): Promise<SessionPayload | null> => {
    try {
      const data = await api<SessionPayload>("/auth/me");
      setSession(data);
      setStatus("authenticated");
      return data;
    } catch {
      setSession(null);
      setStatus("unauthenticated");
      return null;
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await api<SessionPayload>("/auth/login", {
        method: "POST",
        body: { email, password },
        skipRefresh: true,
      });
      queryClient.clear();
      setSession(data);
      setStatus("authenticated");
      return data;
    },
    [queryClient],
  );

  const register = useCallback(
    async (payload: { email: string; password: string; full_name: string; phone: string; account_type: "buyer" | "vendor" }) => {
      const data = await api<SessionPayload>("/auth/register", {
        method: "POST",
        body: payload,
        skipRefresh: true,
      });
      queryClient.clear();
      setSession(data);
      setStatus("authenticated");
      return data;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST", skipRefresh: true });
    } catch {
      // Clear local state even if the server session was already gone.
    }
    setSession(null);
    setStatus("unauthenticated");
    queryClient.clear();
  }, [queryClient]);

  const establishSession = useCallback(
    (data: SessionPayload) => {
      queryClient.clear();
      setSession(data);
      setStatus("authenticated");
    },
    [queryClient],
  );

  const can = useCallback(
    (permission: string) => Boolean(session?.user.permissions?.includes(permission)),
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ session, status, user: session?.user ?? null, login, register, logout, refreshMe, setSession, establishSession, can }),
    [session, status, login, register, logout, refreshMe, establishSession, can],
  );

  return (
    <AuthContext.Provider value={value}>
      <ToastBoundary>{children}</ToastBoundary>
    </AuthContext.Provider>
  );
}

function ToastBoundary({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (tone: ToastTone, title: string, description?: string) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, description }]);
      const timer = setTimeout(() => dismiss(id), tone === "error" ? 6500 : 4500);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  const apiValue = useMemo<ToastApi>(
    () => ({
      success: (title, description) => push("success", title, description),
      error: (title, description) => push("error", title, description),
      info: (title, description) => push("info", title, description),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={apiValue}>
      {children}
      <ToastViewport toasts={toasts} dismiss={dismiss} />
    </ToastContext.Provider>
  );
}

// ------------------------------------------------------------------ root
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: (failureCount, error) => {
              if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
              return failureCount < 1;
            },
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
}

/** Redirect unauthenticated visitors (or wrong roles) to the right place. */
export function RequireAuth({
  children,
  roles,
  allowOnboarding = false,
}: {
  children: ReactNode;
  roles?: Array<"buyer" | "vendor" | "admin">;
  allowOnboarding?: boolean;
}) {
  const { session, status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated" || !session) {
      const next = typeof window !== "undefined" ? window.location.pathname + window.location.search : pathname;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
      return;
    }
    if (roles && !roles.includes(session.user.account_type)) {
      router.replace(homeFor(session));
      return;
    }
    if (!allowOnboarding && session.onboarding.required && session.onboarding.path) {
      if (pathname !== session.onboarding.path) router.replace(session.onboarding.path);
    }
  }, [status, session, roles, allowOnboarding, pathname, router]);

  if (status === "loading" || !session) {
    return <FullScreenLoader label="Securing your workspace…" />;
  }
  if (roles && !roles.includes(session.user.account_type)) {
    return <FullScreenLoader label="Redirecting…" />;
  }
  return <>{children}</>;
}

export function FullScreenLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="relative h-14 w-14">
        <div className="absolute inset-0 rounded-2xl border border-line bg-night-800" />
        <div className="absolute inset-0 animate-spin rounded-2xl border-2 border-transparent border-t-brand-400 border-r-aqua-400" />
        <div className="absolute inset-0 flex items-center justify-center font-display text-lg font-bold text-white">O</div>
      </div>
      <p className="text-sm text-mist-400">{label}</p>
    </div>
  );
}

export { errorMessage };
