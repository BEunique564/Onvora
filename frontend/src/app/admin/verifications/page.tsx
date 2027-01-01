"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarClock,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  ShieldQuestion,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  FilterPills,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Pagination,
  StatusBadge,
  Textarea,
} from "@/components/ui";
import { api, ApiError, errorMessage, qs } from "@/lib/api";
import { cn, fileSize, formatDate, futureDateInput, titleCase } from "@/lib/format";
import type { AdminVerification, Paginated } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "pending", label: "Pending review" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
];

const DOCUMENT_LABELS: Record<string, string> = {
  gst_certificate: "GST Registration Certificate",
  pan_card: "PAN Card",
  udyam_registration: "Udyam / MSME Registration",
  incorporation_certificate: "Certificate of Incorporation",
  msme_certificate: "MSME Certificate",
  other: "Supporting document",
};

interface DocumentLinkResponse {
  document_id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  url: string;
  expires_at: string;
}

export default function AdminVerificationsPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <VerificationsView />
      </AppShell>
    </RequireAuth>
  );
}

function VerificationsView() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [docTarget, setDocTarget] = useState<AdminVerification | null>(null);
  const [reviewTarget, setReviewTarget] = useState<AdminVerification | null>(null);

  const query = useQuery({
    queryKey: ["admin", "verifications", { status, page }],
    queryFn: () => api<Paginated<AdminVerification>>(`/admin/verifications${qs({ status: status || undefined, page, page_size: 12 })}`),
    placeholderData: (prev) => prev,
  });

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Vendor Verifications"
        description="Review business documents submitted by vendors. Verification reflects document review only — it is not a quality rating or performance guarantee."
        actions={
          <div className="flex items-center gap-2">
            <FilterPills
              options={STATUS_FILTERS}
              value={status}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
            />
          </div>
        }
      />

      {query.isLoading ? (
        <LoadingBlock label="Loading verification submissions…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (query.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<BadgeCheck className="h-5 w-5" />}
          title={status ? "No verification submissions with this status" : "No verification submissions yet"}
          description={
            status
              ? "Try a different status filter to see other submissions."
              : "When vendors upload business documents for review, they will appear here for approval, rejection or expiry marking."
          }
          action={
            status ? (
              <Button variant="secondary" size="sm" onClick={() => setStatus("")}>
                Show all submissions
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <p className="mb-3 text-xs text-mist-400">
            Showing {query.data?.items.length} of {query.data?.total} submission{query.data?.total === 1 ? "" : "s"}
          </p>
          <div className="space-y-3">
            {query.data?.items.map((record) => (
              <article key={record.id} className="card p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-semibold text-white">{record.vendor.display_name}</h2>
                      <StatusBadge status={record.status} />
                      <Badge tone="slate">{DOCUMENT_LABELS[record.document_type] ?? titleCase(record.document_type)}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-mist-400">
                      {record.vendor.legal_name ? `${record.vendor.legal_name} · ` : ""}
                      Vendor verification status: <span className="font-semibold text-mist-200">{titleCase(record.vendor.verification_status)}</span>
                      {record.vendor.gstin ? ` · GSTIN ${record.vendor.gstin}` : ""}
                    </p>
                    <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
                      <div className="flex gap-2">
                        <dt className="text-mist-500">Document</dt>
                        <dd className="text-mist-200">{DOCUMENT_LABELS[record.document_type] ?? titleCase(record.document_type)}</dd>
                      </div>
                      <div className="flex gap-2">
                        <dt className="text-mist-500">Number on document</dt>
                        <dd className="text-mist-200">{record.document_number_masked || "Not provided"}</dd>
                      </div>
                      <div className="flex gap-2">
                        <dt className="text-mist-500">Submitted</dt>
                        <dd className="text-mist-200">{formatDate(record.created_at, true)}</dd>
                      </div>
                      <div className="flex gap-2">
                        <dt className="text-mist-500">Reviewed</dt>
                        <dd className="text-mist-200">{record.reviewed_at ? formatDate(record.reviewed_at, true) : "Not yet"}</dd>
                      </div>
                      {record.expires_at ? (
                        <div className="flex gap-2">
                          <dt className="text-mist-500">Valid until</dt>
                          <dd className="text-mist-200">{formatDate(record.expires_at)}</dd>
                        </div>
                      ) : null}
                    </dl>
                    {record.notes ? (
                      <p className="mt-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5 text-xs leading-relaxed text-mist-300">
                        <span className="font-semibold text-mist-200">Vendor note:</span> {record.notes}
                      </p>
                    ) : null}
                    {record.outcome_reason ? (
                      <p
                        className={cn(
                          "mt-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed",
                          record.status === "verified"
                            ? "border-emerald-400/20 bg-emerald-500/[0.05] text-emerald-100"
                            : "border-rose-400/20 bg-rose-500/[0.05] text-rose-100",
                        )}
                      >
                        <span className="font-semibold">Review outcome note:</span> {record.outcome_reason}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
                    <Button variant="secondary" size="sm" onClick={() => setDocTarget(record)}>
                      <FileText className="h-3.5 w-3.5" /> View document
                    </Button>
                    {record.status === "pending" ? (
                      <>
                        <Button size="sm" onClick={() => setReviewTarget(record)}>
                          <FileCheck2 className="h-3.5 w-3.5" /> Review
                        </Button>
                      </>
                    ) : (
                      <span className="rounded-lg border border-line px-3 py-1.5 text-center text-[11px] text-mist-500">Already reviewed</span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
          {query.data ? (
            <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
          ) : null}
        </>
      )}

      {docTarget ? <DocumentModal record={docTarget} onClose={() => setDocTarget(null)} /> : null}
      {reviewTarget ? <ReviewModal record={reviewTarget} onClose={() => setReviewTarget(null)} /> : null}
    </div>
  );
}

function DocumentModal({ record, onClose }: { record: AdminVerification; onClose: () => void }) {
  const query = useQuery({
    queryKey: ["admin", "verification-document", record.id],
    queryFn: () => api<DocumentLinkResponse>(`/admin/verifications/${record.id}/document`),
    gcTime: 0,
    staleTime: 0,
  });
  const doc = query.data;

  return (
    <Modal
      open
      onClose={onClose}
      title="Verification document"
      description={`${record.vendor.display_name} · ${DOCUMENT_LABELS[record.document_type] ?? titleCase(record.document_type)}`}
    >
      {query.isLoading ? (
        <LoadingBlock label="Preparing secure document link…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : doc ? (
        <div className="space-y-4">
          <dl className="space-y-2 rounded-xl border border-line bg-night-900/40 p-4 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-mist-500">Filename</dt>
              <dd className="break-all text-right font-medium text-mist-100">{doc.filename}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-mist-500">Type</dt>
              <dd className="text-mist-100">{doc.content_type}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-mist-500">Size</dt>
              <dd className="text-mist-100">{fileSize(doc.size_bytes)}</dd>
            </div>
            {doc.sha256 ? (
              <div className="flex justify-between gap-4">
                <dt className="shrink-0 text-mist-500">SHA-256</dt>
                <dd className="break-all text-right font-mono text-[10px] text-mist-300">{doc.sha256}</dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-4">
              <dt className="text-mist-500">Link expires</dt>
              <dd className="text-mist-100">{formatDate(doc.expires_at, true)}</dd>
            </div>
          </dl>
          <Alert tone="info" title="Short-lived signed link">
            This download link is signed and expires at {formatDate(doc.expires_at, true)}. It grants access to this single document only. The file is served with a
            sandboxed content policy.
          </Alert>
          <div className="flex flex-wrap gap-2">
            <a href={doc.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
              <ExternalLink className="h-3.5 w-3.5" /> Open in new tab
            </a>
            <a href={doc.url} download={doc.filename} className="btn btn-secondary btn-sm">
              <Download className="h-3.5 w-3.5" /> Download
            </a>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

type ReviewOutcome = "verified" | "rejected" | "expired";

function ReviewModal({ record, onClose }: { record: AdminVerification; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<ReviewOutcome>("verified");
  const [reason, setReason] = useState("");
  const [expiryDate, setExpiryDate] = useState(futureDateInput(365));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { outcome: ReviewOutcome; reason: string; expires_at?: string }) =>
      api(`/admin/verifications/${record.id}/review`, { method: "POST", body: payload }),
    onSuccess: () => {
      toast.success(
        outcome === "verified" ? "Verification approved" : outcome === "rejected" ? "Verification rejected" : "Verification marked expired",
        `${record.vendor.display_name} has been notified with your reason.`,
      );
      queryClient.invalidateQueries({ queryKey: ["admin", "verifications"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (reason.trim().length < 3) errs.reason = "Give the vendor a clear reason (at least 3 characters).";
    let expiresAt: string | undefined;
    if (outcome === "verified" && expiryDate) {
      const parsed = new Date(`${expiryDate}T23:59:59`);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        errs.expires_at = "Choose a future expiry date, or leave blank to default to 12 months.";
      } else {
        expiresAt = parsed.toISOString();
      }
    }
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setError(null);
    mutation.mutate({ outcome, reason: reason.trim(), ...(expiresAt ? { expires_at: expiresAt } : {}) });
  }

  const outcomes: Array<{ value: ReviewOutcome; label: string; description: string; tone: "green" | "rose" | "amber" }> = [
    { value: "verified", label: "Approve", description: "Documents are valid. Vendor becomes verified until the expiry date.", tone: "green" },
    { value: "rejected", label: "Reject", description: "Documents are invalid or insufficient. Vendor can resubmit.", tone: "rose" },
    { value: "expired", label: "Mark expired", description: "Documents have lapsed and should be renewed.", tone: "amber" },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title="Review verification submission"
      description={`${record.vendor.display_name} · ${DOCUMENT_LABELS[record.document_type] ?? titleCase(record.document_type)}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="verification-review-form" loading={mutation.isPending}>
            <BadgeCheck className="h-4 w-4" /> Submit review
          </Button>
        </div>
      }
    >
      <form id="verification-review-form" onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <fieldset>
          <legend className="label">Outcome</legend>
          <div className="mt-1 grid gap-2 sm:grid-cols-3">
            {outcomes.map((opt) => {
              const active = outcome === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setOutcome(opt.value)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition",
                    active
                      ? opt.tone === "green"
                        ? "border-emerald-400/50 bg-emerald-500/10"
                        : opt.tone === "rose"
                          ? "border-rose-400/50 bg-rose-500/10"
                          : "border-amber-400/50 bg-amber-500/10"
                      : "border-line bg-night-900/40 hover:border-line-strong",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
                    {opt.value === "verified" ? <FileCheck2 className="h-4 w-4 text-emerald-300" /> : null}
                    {opt.value === "rejected" ? <XCircle className="h-4 w-4 text-rose-300" /> : null}
                    {opt.value === "expired" ? <CalendarClock className="h-4 w-4 text-amber-300" /> : null}
                    {opt.label}
                  </span>
                  <span className="mt-1 block text-[11px] leading-relaxed text-mist-400">{opt.description}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {outcome === "verified" ? (
          <Field
            label="Verification valid until"
            htmlFor="vr-expiry"
            error={fieldErrors.expires_at}
            hint="Leave blank to use the default of 12 months from today. Expired verifications are automatically detected."
          >
            <Input id="vr-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} invalid={Boolean(fieldErrors.expires_at)} />
          </Field>
        ) : null}

        <Field
          label="Reason shown to the vendor"
          htmlFor="vr-reason"
          required
          error={fieldErrors.reason}
          hint={
            outcome === "verified"
              ? "E.g. GST certificate matches the registered business name and GSTIN."
              : "Explain what is wrong or missing so the vendor can correct and resubmit."
          }
        >
          <Textarea
            id="vr-reason"
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            invalid={Boolean(fieldErrors.reason)}
            maxLength={1000}
            placeholder={outcome === "verified" ? "Documents verified against business records." : "Describe the issue with the submitted document…"}
          />
        </Field>

        <Alert tone="info" title="What happens next">
          The vendor receives a notification with your reason. Reviews are recorded in the immutable audit log with your admin account and timestamp. This decision
          is final for this submission; the vendor must submit a new document to be reviewed again.
        </Alert>
        <p className="flex items-center gap-1.5 text-[11px] text-mist-500">
          <ShieldQuestion className="h-3.5 w-3.5" /> Verification means documents were reviewed by ONVORA admins. It is not a quality or performance rating.
        </p>
      </form>
    </Modal>
  );
}
