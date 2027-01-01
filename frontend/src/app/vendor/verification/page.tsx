"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileCheck2, ShieldCheck, ShieldAlert, Upload } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  DetailRow,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  SectionCard,
  Select,
  StatusBadge,
  Textarea,
} from "@/components/ui";
import { api, ApiError, downloadDocument, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { VerificationRecord } from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

const DOC_TYPES = [
  { value: "gst_certificate", label: "GST registration certificate", hint: "GST REG-06 / REG-01" },
  { value: "pan_card", label: "PAN card (business)", hint: "Business PAN" },
  { value: "incorporation_certificate", label: "Certificate of incorporation / partnership deed", hint: "MCA certificate or firm deed" },
  { value: "udyam_registration", label: "Udyam / MSME registration", hint: "Udyam certificate" },
  { value: "trade_license", label: "Trade licence / shop & establishment", hint: "Municipal or state licence" },
  { value: "other", label: "Other supporting document", hint: "ISO certificate, quality certification, etc." },
];

function docTypeLabel(value: string): string {
  return DOC_TYPES.find((d) => d.value === value)?.label ?? value.replace(/_/g, " ");
}

export default function VendorVerificationPage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <VerificationView />
      </AppShell>
    </RequireAuth>
  );
}

function VerificationView() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { refreshMe } = useAuth();
  const [documentType, setDocumentType] = useState("gst_certificate");
  const [documentNumber, setDocumentNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [downloading, setDownloading] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  const me = useQuery({
    queryKey: ["vendor", "me"],
    queryFn: () => api<{ verification_status: string; verified: boolean; verification_expires_at: string | null; display_name: string }>("/vendors/me"),
  });
  const list = useQuery({
    queryKey: ["vendor", "verifications"],
    queryFn: () => api<{ items: VerificationRecord[]; total: number }>("/vendors/me/verifications"),
  });

  const submit = useMutation({
    mutationFn: (formData: FormData) => api<VerificationRecord>("/vendors/me/verifications", { method: "POST", formData }),
    onSuccess: async () => {
      toast.success("Document submitted", "An ONVORA verification admin will review it. You'll be notified of the outcome.");
      setDocumentNumber("");
      setNotes("");
      setFile(null);
      setFileInputKey((k) => k + 1);
      setFieldErrors({});
      queryClient.invalidateQueries({ queryKey: ["vendor", "verifications"] });
      queryClient.invalidateQueries({ queryKey: ["vendor", "me"] });
      await refreshMe();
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

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!file) {
      setFieldErrors({ file: "Choose a document file (PDF, JPEG or PNG) to upload" });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFieldErrors({ file: "File must be 10 MB or smaller" });
      return;
    }
    setFieldErrors({});
    const fd = new FormData();
    fd.append("document_type", documentType);
    if (documentNumber.trim()) fd.append("document_number", documentNumber.trim());
    if (notes.trim()) fd.append("notes", notes.trim());
    fd.append("file", file);
    submit.mutate(fd);
  }

  async function handleDownload(documentId: string) {
    setDownloading(documentId);
    try {
      await downloadDocument(documentId);
    } catch (err) {
      toast.error("Download failed", errorMessage(err));
    } finally {
      setDownloading(null);
    }
  }

  const status = me.data?.verification_status ?? "not_submitted";
  const items = list.data?.items ?? [];
  const verified = status === "verified";

  return (
    <div>
      <PageHeader
        eyebrow="Trust & compliance"
        title="Business Verification"
        description="Verification is a manual document review by ONVORA admins. It confirms that submitted business documents appear valid — it is not a quality rating or a guarantee of performance."
      />

      {me.isError ? <ErrorState message={errorMessage(me.error)} onRetry={() => me.refetch()} /> : null}

      <div className="mb-6 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="card p-5">
          <div className="flex items-start gap-3">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset ${verified ? "bg-emerald-500/12 text-emerald-300 ring-emerald-400/25" : status === "rejected" ? "bg-rose-500/12 text-rose-300 ring-rose-400/25" : "bg-brand-500/12 text-brand-300 ring-brand-400/25"}`}>
              {verified ? <ShieldCheck className="h-5 w-5" /> : status === "rejected" ? <ShieldAlert className="h-5 w-5" /> : <FileCheck2 className="h-5 w-5" />}
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-mist-400">Current status</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <StatusBadge status={status} />
                {verified && me.data?.verification_expires_at ? (
                  <span className="text-xs text-mist-400">Valid until {formatDate(me.data.verification_expires_at)}</span>
                ) : null}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-mist-400">
                {verified
                  ? "Your business is marked Verified. Upload renewed documents before the expiry date to keep the badge active."
                  : status === "pending"
                    ? "Your documents are queued for admin review. You'll receive a notification with the outcome."
                    : status === "rejected"
                      ? "One or more documents were not accepted. Check the reviewer's reason below, then submit corrected documents."
                      : status === "expired"
                        ? "Your previous verification has expired. Submit current documents for a fresh review."
                        : "Submit your GST certificate and incorporation or PAN document to apply for verification."}
              </p>
            </div>
          </div>
        </div>
        <div className="card p-5">
          <h2 className="font-display text-sm font-semibold text-white">How verification works</h2>
          <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-mist-400">
            <li className="flex gap-2.5"><span className="font-bold text-brand-300">1.</span> Upload a clear scan or photo of each document (PDF/JPG/PNG, up to 10 MB). Files are stored privately.</li>
            <li className="flex gap-2.5"><span className="font-bold text-brand-300">2.</span> An ONVORA verification admin opens the document through a short-lived signed link and compares it with your profile details.</li>
            <li className="flex gap-2.5"><span className="font-bold text-brand-300">3.</span> The admin marks the document <strong className="text-mist-100">verified</strong>, <strong className="text-mist-100">rejected</strong> (with a reason) or <strong className="text-mist-100">expired</strong>. Every action is recorded in the audit log.</li>
            <li className="flex gap-2.5"><span className="font-bold text-brand-300">4.</span> Your business shows a Verified badge only while at least one document is verified and none has expired.</li>
          </ol>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <SectionCard title="Submit a document" description="Only the vendor admin who owns this business can upload verification documents.">
          {error ? <Alert tone="danger" className="mb-4" title="Submission failed">{error}</Alert> : null}
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <Field label="Document type" htmlFor="v-type" required error={fieldErrors.document_type}>
              <Select id="v-type" value={documentType} onChange={(e) => setDocumentType(e.target.value)}>
                {DOC_TYPES.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Document number" htmlFor="v-number" error={fieldErrors.document_number} hint="Optional. Only the last 4 characters are stored after masking.">
              <Input id="v-number" placeholder="e.g. 27ABCDE1234F1Z5" value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value.toUpperCase())} />
            </Field>
            <Field label="Notes for the reviewer" htmlFor="v-notes" error={fieldErrors.notes}>
              <Textarea id="v-notes" rows={2} placeholder="Anything the reviewer should know about this document." value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <Field label="Document file" htmlFor="v-file" required error={fieldErrors.file} hint="PDF, JPEG or PNG up to 10 MB">
              <div className="rounded-xl border border-dashed border-line-strong bg-night-900/40 p-4">
                <input
                  key={fileInputKey}
                  id="v-file"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.file;
                      return next;
                    });
                  }}
                  className="block w-full cursor-pointer text-xs text-mist-300 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand-500/20 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-100 hover:file:bg-brand-500/30"
                />
                {file ? (
                  <p className="mt-2 text-xs text-mist-300">
                    <span className="font-semibold text-white">{file.name}</span> · {(file.size / 1024).toFixed(0)} KB
                  </p>
                ) : (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-mist-500"><Upload className="h-3 w-3" /> Select a file to upload</p>
                )}
              </div>
            </Field>
            <Button type="submit" loading={submit.isPending} disabled={!file}>
              <Upload className="h-4 w-4" /> Submit for review
            </Button>
          </form>
        </SectionCard>

        <SectionCard title="Submitted documents" description={`${items.length} submission${items.length === 1 ? "" : "s"}`}>
          {list.isLoading ? (
            <LoadingBlock label="Loading submissions…" />
          ) : list.isError ? (
            <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
          ) : items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-xs text-mist-500">
              No verification documents submitted yet.
            </p>
          ) : (
            <div className="space-y-3">
              {items.map((record) => (
                <div key={record.id} className="rounded-2xl border border-line bg-night-900/40 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{docTypeLabel(record.document_type)}</p>
                      <p className="mt-0.5 text-[11px] text-mist-500">
                        Submitted {formatDate(record.created_at, true)}
                        {record.document_number_masked ? ` · No. ${record.document_number_masked}` : ""}
                      </p>
                    </div>
                    <StatusBadge status={record.status} />
                  </div>
                  {record.notes ? <p className="mt-2 text-xs text-mist-400">Your note: {record.notes}</p> : null}
                  {record.outcome_reason ? (
                    <Alert tone={record.status === "verified" ? "success" : record.status === "rejected" ? "danger" : "warning"} className="mt-3">
                      <span className="block text-xs"><span className="font-semibold">Reviewer:</span> {record.outcome_reason}</span>
                      {record.reviewed_at ? <span className="mt-0.5 block text-[11px] opacity-75">Reviewed {formatDate(record.reviewed_at, true)}</span> : null}
                    </Alert>
                  ) : null}
                  {record.expires_at ? (
                    <div className="mt-3">
                      <DetailRow label="Expires">{formatDate(record.expires_at)}</DetailRow>
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" loading={downloading === record.document_id} onClick={() => handleDownload(record.document_id)}>
                      <Download className="h-3.5 w-3.5" /> Download your file
                    </Button>
                    {record.status === "verified" ? <Badge tone="green">Verified</Badge> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
