"use client";

/**
 * Browser API client for ONVORA.
 *
 * All requests are same-origin (`/api/v1/...`) and proxied by Next.js to the
 * FastAPI backend, so httpOnly auth cookies are first-party. On a 401 the client
 * performs a single-flight refresh and retries the original request once.
 */

export interface ApiFieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  fields: ApiFieldError[];
  requestId?: string;

  constructor(status: number, code: string, message: string, fields: ApiFieldError[] = [], requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.requestId = requestId;
  }
}

type ApiOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  formData?: FormData;
  skipRefresh?: boolean;
};

const NO_REFRESH_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
  "/auth/otp",
  "/auth/google",
];

let refreshPromise: Promise<boolean> | null = null;

export function refreshSession(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (!refreshPromise) {
    refreshPromise = fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json" },
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function extractError(status: number, payload: unknown): ApiError {
  const data = payload as
    | {
        error?: {
          code?: string;
          message?: string;
          details?: { fields?: ApiFieldError[] };
        };
        detail?: unknown;
        request_id?: string;
      }
    | null;
  const err = data?.error;
  if (err) {
    return new ApiError(
      status,
      err.code || "REQUEST_FAILED",
      err.message || "Something went wrong. Please try again.",
      err.details?.fields || [],
      data?.request_id,
    );
  }
  const fallback =
    typeof data?.detail === "string" ? data.detail : "Something went wrong. Please try again. Check your connection.";
  return new ApiError(status, "REQUEST_FAILED", fallback, [], data?.request_id);
}

export async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const { body, formData, skipRefresh, headers: rawHeaders, ...init } = options;
  const headers = new Headers(rawHeaders);
  headers.set("Accept", "application/json");
  let requestBody: BodyInit | undefined;
  if (formData) {
    requestBody = formData;
  } else if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    requestBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init,
      headers,
      body: requestBody,
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Cannot reach the ONVORA API. Check your connection or try again in a moment.",
    );
  }

  if (response.status === 401 && !skipRefresh && !NO_REFRESH_PATHS.some((p) => path.startsWith(p))) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return api<T>(path, { ...options, skipRefresh: true });
    }
  }

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw extractError(response.status, payload);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Build a query string skipping empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** Open an authenticated download using a short-lived signed URL. */
export async function downloadDocument(documentId: string): Promise<void> {
  const link = await api<{ url: string; filename: string }>(`/documents/${documentId}/link`);
  const anchor = document.createElement("a");
  anchor.href = link.url;
  anchor.download = link.filename;
  anchor.rel = "noopener";
  anchor.target = "_blank";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
