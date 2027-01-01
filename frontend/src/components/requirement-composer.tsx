"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardList,
  Info,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn, futureDateTimeInput, toDateTimeLocal, toInputDate } from "@/lib/format";
import { useCategories, useStates } from "@/lib/hooks";
import type { AIStatus, ExtractionResult, RequestDetail } from "@/lib/types";
import { useToast } from "@/app/providers";

interface SpecRow {
  name: string;
  value: string;
  unit: string;
  is_required: boolean;
  source: string;
}

interface FormState {
  title: string;
  request_type: "rfq" | "rfp";
  procurement_kind: "product" | "service";
  category_id: string;
  description: string;
  quantity: string;
  unit: string;
  delivery_location_city: string;
  delivery_location_state: string;
  delivery_location_pincode: string;
  delivery_days: string;
  required_by_date: string;
  budget_min: string;
  budget_max: string;
  budget_visibility: "hidden" | "range" | "exact";
  quotation_deadline: string;
  visibility: "public" | "private" | "category";
  bidding_mode: "open" | "sealed";
  urgency: "standard" | "urgent";
  recurring: boolean;
  recurrence_rule: string;
  quality_standards: string;
  installation_required: boolean;
  installation_notes: string;
  warranty_required: string;
  payment_terms: string;
  specs: SpecRow[];
}

function emptyForm(): FormState {
  return {
    title: "",
    request_type: "rfq",
    procurement_kind: "product",
    category_id: "",
    description: "",
    quantity: "",
    unit: "units",
    delivery_location_city: "",
    delivery_location_state: "",
    delivery_location_pincode: "",
    delivery_days: "",
    required_by_date: "",
    budget_min: "",
    budget_max: "",
    budget_visibility: "hidden",
    quotation_deadline: futureDateTimeInput(14),
    visibility: "public",
    bidding_mode: "sealed",
    urgency: "standard",
    recurring: false,
    recurrence_rule: "",
    quality_standards: "",
    installation_required: false,
    installation_notes: "",
    warranty_required: "",
    payment_terms: "",
    specs: [],
  };
}

function fromDetail(detail: RequestDetail): FormState {
  return {
    title: detail.title,
    request_type: detail.request_type,
    procurement_kind: detail.procurement_kind,
    category_id: detail.category?.id ?? "",
    description: detail.description ?? "",
    quantity: detail.quantity !== null && detail.quantity !== undefined ? String(detail.quantity) : "",
    unit: detail.unit ?? "",
    delivery_location_city: detail.delivery_location_city ?? "",
    delivery_location_state: detail.delivery_location_state ?? "",
    delivery_location_pincode: detail.delivery_location_pincode ?? "",
    delivery_days: detail.delivery_days ? String(detail.delivery_days) : "",
    required_by_date: detail.required_by_date ? toInputDate(detail.required_by_date) : "",
    budget_min: detail.budget?.min !== null && detail.budget?.min !== undefined ? String(detail.budget.min) : "",
    budget_max: detail.budget?.max !== null && detail.budget?.max !== undefined ? String(detail.budget.max) : "",
    budget_visibility: (detail.budget_visibility as FormState["budget_visibility"]) || "hidden",
    quotation_deadline: toDateTimeLocal(detail.quotation_deadline) || futureDateTimeInput(14),
    visibility: detail.visibility as FormState["visibility"],
    bidding_mode: detail.bidding_mode as FormState["bidding_mode"],
    urgency: detail.urgency as FormState["urgency"],
    recurring: detail.recurring,
    recurrence_rule: detail.recurrence_rule ?? "",
    quality_standards: detail.quality_standards ?? "",
    installation_required: detail.installation_required,
    installation_notes: detail.installation_notes ?? "",
    warranty_required: detail.warranty_required ?? "",
    payment_terms: detail.payment_terms ?? "",
    specs: (detail.specs ?? []).map((s) => ({
      name: s.name,
      value: s.value ?? "",
      unit: s.unit ?? "",
      is_required: Boolean(s.is_required),
      source: s.source ?? "buyer",
    })),
  };
}

export function RequirementComposer({ editId }: { editId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const categories = useCategories();
  const states = useStates();
  const aiStatus = useQuery({ queryKey: ["ai", "status"], queryFn: () => api<AIStatus>("/ai/status") });

  const existing = useQuery({
    queryKey: ["request", editId],
    queryFn: () => api<RequestDetail>(`/requests/${editId}`),
    enabled: Boolean(editId),
  });

  const [brief, setBrief] = useState("");
  const [hintCategory, setHintCategory] = useState("");
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [showEditor, setShowEditor] = useState(Boolean(editId));
  const [loadedEdit, setLoadedEdit] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [confirmed, setConfirmed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "publish" | null>(null);

  useEffect(() => {
    if (editId && existing.data && !loadedEdit) {
      if (existing.data.status !== "draft") {
        toast.info("Published requests are locked", "Only draft requirements can be edited.");
        router.replace(`/requirements/${editId}`);
        return;
      }
      setForm(fromDetail(existing.data));
      setBrief(existing.data.original_brief ?? "");
      setLoadedEdit(true);
    }
  }, [editId, existing.data, loadedEdit, router, toast]);

  const selectedCategory = useMemo(
    () => (categories.data?.items ?? []).find((c) => c.id === form.category_id) ?? null,
    [categories.data, form.category_id],
  );

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function selectCategory(categoryId: string) {
    const category = (categories.data?.items ?? []).find((c) => c.id === categoryId);
    setForm((prev) => {
      const currentDefault = (categories.data?.items ?? []).find((c) => c.id === prev.category_id)?.default_unit;
      const shouldReplaceUnit = !prev.unit || prev.unit === currentDefault;
      return {
        ...prev,
        category_id: categoryId,
        procurement_kind: category?.procurement_kind ?? prev.procurement_kind,
        request_type: category?.procurement_kind === "service" ? "rfp" : prev.request_type,
        unit: shouldReplaceUnit && category?.default_unit ? category.default_unit : prev.unit,
      };
    });
  }

  function setSpecs(specs: SpecRow[]) {
    update("specs", specs);
  }
  function addSpec(partial: Partial<SpecRow> = {}) {
    setSpecs([...form.specs, { name: "", value: "", unit: "", is_required: false, source: "buyer", ...partial }]);
  }
  function removeSpec(index: number) {
    setSpecs(form.specs.filter((_, i) => i !== index));
  }
  function patchSpec(index: number, patch: Partial<SpecRow>) {
    setSpecs(form.specs.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  const extract = useMutation({
    mutationFn: () =>
      api<ExtractionResult>("/ai/requirements/extract", {
        method: "POST",
        body: { text: brief.trim(), category_hint: hintCategory || undefined },
      }),
    onSuccess: (result) => {
      setExtraction(result);
      const next = emptyForm();
      next.title = result.title || "";
      next.request_type = result.request_type;
      next.procurement_kind = result.procurement_kind;
      next.category_id = result.category_id ?? "";
      next.description = result.original_text;
      next.quantity = result.quantity !== null && result.quantity !== undefined ? String(result.quantity) : "";
      next.unit = result.unit || "units";
      next.delivery_location_city = result.delivery_location?.city ?? "";
      next.delivery_location_state = result.delivery_location?.state ?? "";
      next.delivery_days = result.delivery_days ? String(result.delivery_days) : "";
      next.required_by_date = result.required_by_date ? toInputDate(result.required_by_date) : "";
      next.budget_visibility = (result.budget_visibility as FormState["budget_visibility"]) || "hidden";
      next.budget_min = result.budget_min !== null && result.budget_min !== undefined ? String(result.budget_min) : "";
      next.budget_max = result.budget_max !== null && result.budget_max !== undefined ? String(result.budget_max) : "";
      next.urgency = result.urgency === "urgent" ? "urgent" : "standard";
      next.recurring = Boolean(result.recurring);
      next.specs = (result.specifications ?? [])
        .filter((s) => s.name && (s.value || s.suggested))
        .map((s) => ({
          name: s.name,
          value: s.value ?? "",
          unit: "",
          is_required: false,
          source: s.source || "ai_extracted",
        }));
      setForm(next);
      setShowEditor(true);
      setFieldErrors({});
      setError(null);
    },
    onError: (err) => setError(errorMessage(err)),
  });

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (form.title.trim().length < 4) errs.title = "Give your requirement a clear title (4+ characters)";
    if (!form.category_id) errs.category_id = "Select a category";
    if (form.description.trim().length < 10) errs.description = "Add a description of at least 10 characters";
    const qty = Number(form.quantity);
    if (!form.quantity || !Number.isFinite(qty) || qty <= 0) errs.quantity = "Enter a quantity greater than 0";
    if (!form.unit.trim()) errs.unit = "Enter a unit (e.g. units, kg, months)";
    if (form.delivery_location_city.trim().length < 2) errs.delivery_location_city = "Enter the delivery city";
    if (!form.delivery_location_state) errs.delivery_location_state = "Select the delivery state";
    if (form.delivery_location_pincode && !/^\d{6}$/.test(form.delivery_location_pincode)) errs.delivery_location_pincode = "Enter a valid 6-digit PIN code";
    if (!form.quotation_deadline) errs.quotation_deadline = "Set the quotation deadline";
    else if (new Date(form.quotation_deadline).getTime() <= Date.now()) errs.quotation_deadline = "Deadline must be in the future";
    if (form.required_by_date && form.required_by_date < new Date().toISOString().slice(0, 10)) errs.required_by_date = "Required-by date cannot be in the past";
    if (form.delivery_days && (!/^\d+$/.test(form.delivery_days) || Number(form.delivery_days) < 1)) errs.delivery_days = "Enter days as a whole number";
    if (form.budget_visibility !== "hidden") {
      if (form.budget_visibility === "range") {
        const min = form.budget_min ? Number(form.budget_min) : null;
        const max = form.budget_max ? Number(form.budget_max) : null;
        if (min === null && max === null) errs.budget = "Enter a budget range or hide the budget";
        else if (min !== null && max !== null && min > max) errs.budget = "Minimum budget cannot exceed maximum";
        else if ((min !== null && min < 0) || (max !== null && max < 0)) errs.budget = "Budget cannot be negative";
      } else {
        const exact = Number(form.budget_max);
        if (!form.budget_max || !Number.isFinite(exact) || exact <= 0) errs.budget = "Enter the exact budget amount";
      }
    }
    return errs;
  }

  function buildPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      title: form.title.trim(),
      request_type: form.request_type,
      procurement_kind: form.procurement_kind,
      category_id: form.category_id,
      description: form.description.trim(),
      quantity: Number(form.quantity),
      unit: form.unit.trim(),
      currency: "INR",
      budget_visibility: form.budget_visibility,
      delivery_location_city: form.delivery_location_city.trim(),
      delivery_location_state: form.delivery_location_state,
      delivery_location_pincode: form.delivery_location_pincode.trim() || null,
      required_by_date: form.required_by_date || null,
      delivery_days: form.delivery_days ? Number(form.delivery_days) : null,
      warranty_required: form.warranty_required.trim() || null,
      installation_required: form.installation_required,
      installation_notes: form.installation_notes.trim() || null,
      payment_terms: form.payment_terms.trim() || null,
      quotation_deadline: new Date(form.quotation_deadline).toISOString(),
      visibility: form.visibility,
      bidding_mode: form.bidding_mode,
      urgency: form.urgency,
      recurring: form.recurring,
      recurrence_rule: form.recurring ? form.recurrence_rule.trim() || null : null,
      quality_standards: form.quality_standards.trim() || null,
      specs: form.specs
        .filter((s) => s.name.trim())
        .map((s) => ({
          name: s.name.trim(),
          value: s.value.trim() || null,
          unit: s.unit.trim() || null,
          is_required: s.is_required,
          source: ["buyer", "ai_extracted", "ai_suggested", "template"].includes(s.source) ? s.source : "buyer",
        })),
    };
    if (form.budget_visibility === "hidden") {
      payload.budget_min = null;
      payload.budget_max = null;
    } else if (form.budget_visibility === "exact") {
      payload.budget_min = Number(form.budget_max);
      payload.budget_max = Number(form.budget_max);
    } else {
      payload.budget_min = form.budget_min ? Number(form.budget_min) : null;
      payload.budget_max = form.budget_max ? Number(form.budget_max) : null;
    }
    if (!editId) {
      payload.original_brief = brief.trim() || form.description.trim();
      payload.ai_assisted = Boolean(extraction);
      payload.ai_interpretation = extraction
        ? {
            schema_version: extraction.schema_version,
            extraction_method: extraction.extraction_method,
            model: extraction.model,
            confidence: extraction.confidence,
            confidence_label: extraction.confidence_label,
            flags: extraction.flags,
            missing_details: extraction.missing_details,
            clarifying_questions: extraction.clarifying_questions,
            assumptions: extraction.assumptions,
            budget_estimate_note: extraction.budget_estimate_note,
            disclaimer: extraction.disclaimer,
          }
        : null;
      payload.ai_session_id = extraction?.session_id ?? null;
    }
    return payload;
  }

  async function save(mode: "draft" | "publish") {
    setError(null);
    const errs = validate();
    if (mode === "publish" && !confirmed) {
      errs.confirm = "Tick the confirmation box to publish this requirement";
    }
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError(mode === "publish" && errs.confirm && Object.keys(errs).length === 1 ? "Please confirm the requirement details before publishing." : "Please fix the highlighted fields before saving.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setFieldErrors({});
    setBusy(mode);
    try {
      const payload = buildPayload();
      let saved: RequestDetail;
      if (editId) {
        saved = await api<RequestDetail>(`/requests/${editId}`, { method: "PATCH", body: payload });
      } else {
        saved = await api<RequestDetail>("/requests", { method: "POST", body: payload });
      }
      if (mode === "publish") {
        try {
          await api<RequestDetail>(`/requests/${saved.id}/publish`, { method: "POST", body: { confirmed: true } });
          toast.success("Requirement published", "Matched vendors can now discover and quote on it.");
        } catch (publishErr) {
          toast.error("Saved as draft, but publishing failed", errorMessage(publishErr));
        }
      } else {
        toast.success(editId ? "Draft updated" : "Draft saved", "You can publish it whenever you are ready.");
      }
      router.push(`/requirements/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError("Could not save the requirement. Please try again.");
      }
      setBusy(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const templateSpecs = (selectedCategory?.spec_template ?? []).filter(
    (t) => !form.specs.some((s) => s.name.trim().toLowerCase() === t.label.toLowerCase()),
  );

  const aiModeLabel = aiStatus.data ? (aiStatus.data.mode === "llm" ? `LLM (${aiStatus.data.model})` : "Deterministic rules engine") : "Checking…";

  // ------------------------------------------------------------------ brief step
  if (!showEditor) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="mb-6">
          <button type="button" onClick={() => router.push("/requirements")} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-mist-400 transition hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to requirements
          </button>
          <p className="eyebrow">New requirement · Step 1</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">What do you need to procure?</h1>
          <p className="mt-2 text-sm leading-relaxed text-mist-400">
            Describe it like you would in an email to a supplier. ONVORA extracts quantity, specifications, location,
            timeline and budget — only where your text supports it — then you review and edit everything before saving.
          </p>
        </div>

        {error ? <Alert tone="danger" className="mb-4" title="Extraction failed">{error}</Alert> : null}

        <Card className="p-5 sm:p-6">
          <Field
            label="Describe your requirement"
            htmlFor="brief"
            required
            hint={`${brief.trim().length} characters · minimum 10 · up to 6,000`}
          >
            <Textarea
              id="brief"
              rows={8}
              placeholder="Example: We need 120 ergonomic office chairs with mesh backs and adjustable armrests for our Mumbai office. Delivery within 3 weeks. Budget is around ₹4,500–5,500 per chair including installation. Prefer brands with at least 2 years warranty."
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              className="min-h-[180px]"
            />
          </Field>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Category hint" htmlFor="hint" hint="Optional — helps the extractor pick the right template">
              <Select id="hint" value={hintCategory} onChange={(e) => setHintCategory(e.target.value)}>
                <option value="">Detect automatically</option>
                {[...(categories.data?.items ?? [])]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((c) => (
                    <option key={c.slug} value={c.slug}>{c.name}</option>
                  ))}
              </Select>
            </Field>
            <div className="flex flex-col justify-end gap-2">
              <div className="flex items-center gap-2 rounded-xl border border-line bg-night-900/60 px-3 py-2.5 text-xs text-mist-300">
                <Bot className="h-4 w-4 shrink-0 text-aqua-300" />
                <span className="min-w-0">
                  <span className="block font-semibold text-white">Engine: {aiModeLabel}</span>
                  <span className="block truncate text-[11px] text-mist-500">AI output is validated; nothing is invented or published automatically.</span>
                </span>
              </div>
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setExtraction(null);
                setShowEditor(true);
                setError(null);
              }}
            >
              Fill the form manually instead
            </Button>
            <Button
              size="lg"
              loading={extract.isPending}
              disabled={brief.trim().length < 10}
              onClick={() => extract.mutate()}
            >
              <Sparkles className="h-4 w-4" /> Structure with AI <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </Card>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            { icon: Wand2, title: "Extract, don't invent", text: "Numbers like quantity, budget and timelines are only kept when they appear in your brief." },
            { icon: Info, title: "Ask for what's missing", text: "The assistant lists missing details and clarifying questions for you to complete." },
            { icon: CheckCircle2, title: "You stay in control", text: "Every field stays editable. A human confirmation is required before publishing." },
          ].map((item) => (
            <div key={item.title} className="card p-4">
              <item.icon className="h-4 w-4 text-brand-300" />
              <p className="mt-2 text-xs font-semibold text-white">{item.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-mist-400">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (editId && existing.isLoading) {
    return <p className="py-10 text-center text-sm text-mist-400">Loading draft…</p>;
  }
  if (editId && existing.isError) {
    return (
      <Alert tone="danger" title="Could not load this draft">
        {errorMessage(existing.error)}
      </Alert>
    );
  }

  // ------------------------------------------------------------------ editor
  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <button
            type="button"
            onClick={() => (editId ? router.push(`/requirements/${editId}`) : setShowEditor(false))}
            className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-mist-400 transition hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {editId ? "Back to draft" : "Back to brief"}
          </button>
          <p className="eyebrow">{editId ? "Edit draft requirement" : extraction ? "New requirement · Step 2" : "New requirement · Manual entry"}</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">
            {editId ? "Refine your draft" : "Review, edit and confirm"}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mist-400">
            {extraction
              ? "These fields were pre-filled from your brief. Check each one — especially quantity, deadline and budget — then save as a draft or publish."
              : "Complete the structured requirement. You can save a draft at any time and publish it once every detail is confirmed."}
          </p>
        </div>
        {extraction ? (
          <Badge tone={extraction.fallback ? "amber" : "aqua"} className="shrink-0">
            <Sparkles className="h-3 w-3" />
            {extraction.fallback ? "Template draft (fallback)" : extraction.extraction_method === "llm" ? "LLM extracted" : "Rules extracted"}
          </Badge>
        ) : (
          <Badge tone="slate" className="shrink-0">Manual entry</Badge>
        )}
      </div>

      {error ? (
        <Alert tone="danger" className="mb-5" title="Check the form">
          {error}
        </Alert>
      ) : null}

      {extraction ? (
        <div className="mb-6 space-y-3">
          {extraction.fallback && extraction.fallback_notice ? (
            <Alert tone="warning" title="AI provider fallback">{extraction.fallback_notice}</Alert>
          ) : null}
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-aqua-400/12 text-aqua-300 ring-1 ring-inset ring-aqua-400/25">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">AI interpretation summary</p>
                  <p className="mt-0.5 text-[11px] text-mist-500">
                    {extraction.extraction_method} · {extraction.ai_provider}/{extraction.ai_model} · confidence{" "}
                    <span className="font-semibold text-mist-200">{extraction.confidence_label} ({Math.round(extraction.confidence * 100)}%)</span>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge tone={extraction.confidence_label === "high" ? "green" : extraction.confidence_label === "medium" ? "amber" : "rose"}>
                  Confidence: {extraction.confidence_label}
                </Badge>
                {extraction.missing_details?.length ? <Badge tone="amber">{extraction.missing_details.length} missing detail{extraction.missing_details.length === 1 ? "" : "s"}</Badge> : null}
                {extraction.flags?.length ? <Badge tone="rose">{extraction.flags.length} flag{extraction.flags.length === 1 ? "" : "s"}</Badge> : null}
              </div>
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {extraction.flags?.length ? (
                <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-100"><AlertTriangle className="h-3.5 w-3.5" /> Flags to review</p>
                  <ul className="mt-2 space-y-1.5 text-xs text-amber-50/90">
                    {extraction.flags.map((flag, i) => (
                      <li key={i} className="flex gap-2"><span className="text-amber-300">•</span><span>{flag.message}</span></li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {extraction.missing_details?.length ? (
                <div className="rounded-xl border border-line bg-night-900/50 p-3.5">
                  <p className="text-xs font-semibold text-white">Missing or unclear details</p>
                  <ul className="mt-2 space-y-2 text-xs text-mist-300">
                    {extraction.missing_details.map((m) => (
                      <li key={m.field}>
                        <span className="font-semibold text-mist-100">{m.label}:</span> {m.question}{" "}
                        <span className={cn("text-[10px] uppercase tracking-wider", m.importance === "high" ? "text-rose-300" : "text-mist-500")}>({m.importance})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {extraction.assumptions?.length ? (
                <div className="rounded-xl border border-line bg-night-900/50 p-3.5">
                  <p className="text-xs font-semibold text-white">Assumptions made</p>
                  <ul className="mt-2 space-y-1.5 text-xs text-mist-300">
                    {extraction.assumptions.map((a, i) => (
                      <li key={i} className="flex gap-2"><span className="text-brand-300">•</span><span>{a}</span></li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="rounded-xl border border-line bg-night-900/50 p-3.5">
                <p className="text-xs font-semibold text-white">Budget guidance</p>
                <p className="mt-1.5 text-xs leading-relaxed text-mist-400">{extraction.budget_estimate_note}</p>
                <p className="mt-2 text-[11px] leading-relaxed text-mist-500">{extraction.disclaimer}</p>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      <div className="space-y-6">
        {/* Basics */}
        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Requirement basics</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="title" required error={fieldErrors.title} className="sm:col-span-2" hint="Shown to vendors in opportunity listings">
              <Input id="title" placeholder="e.g. 120 ergonomic mesh office chairs with installation" value={form.title} invalid={Boolean(fieldErrors.title)} onChange={(e) => update("title", e.target.value)} />
            </Field>
            <Field label="Category" htmlFor="category" required error={fieldErrors.category_id}>
              <Select id="category" value={form.category_id} invalid={Boolean(fieldErrors.category_id)} onChange={(e) => selectCategory(e.target.value)}>
                <option value="">Select category</option>
                {[...(categories.data?.items ?? [])]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Document type" htmlFor="request_type" required>
                <Select id="request_type" value={form.request_type} onChange={(e) => update("request_type", e.target.value as FormState["request_type"])}>
                  <option value="rfq">RFQ — Request for Quotation</option>
                  <option value="rfp">RFP — Request for Proposal</option>
                </Select>
              </Field>
              <Field label="Procurement kind" htmlFor="procurement_kind" required>
                <Select id="procurement_kind" value={form.procurement_kind} onChange={(e) => update("procurement_kind", e.target.value as FormState["procurement_kind"])}>
                  <option value="product">Product</option>
                  <option value="service">Service</option>
                </Select>
              </Field>
            </div>
            <Field label="Detailed description" htmlFor="description" required error={fieldErrors.description} className="sm:col-span-2" hint="Scope, usage, expectations and anything vendors must know">
              <Textarea id="description" rows={5} value={form.description} invalid={Boolean(fieldErrors.description)} onChange={(e) => update("description", e.target.value)} />
            </Field>
            <Field label="Quantity" htmlFor="quantity" required error={fieldErrors.quantity}>
              <Input id="quantity" inputMode="decimal" placeholder="e.g. 120" value={form.quantity} invalid={Boolean(fieldErrors.quantity)} onChange={(e) => update("quantity", e.target.value)} />
            </Field>
            <Field label="Unit" htmlFor="unit" required error={fieldErrors.unit} hint={selectedCategory?.default_unit ? `Category default: ${selectedCategory.default_unit}` : "e.g. units, kg, square feet, months"}>
              <Input id="unit" placeholder="units" value={form.unit} invalid={Boolean(fieldErrors.unit)} onChange={(e) => update("unit", e.target.value)} />
            </Field>
          </div>
        </section>

        {/* Delivery */}
        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Delivery & timeline</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Delivery city" htmlFor="delivery_city" required error={fieldErrors.delivery_location_city}>
              <Input id="delivery_city" placeholder="e.g. Mumbai" value={form.delivery_location_city} invalid={Boolean(fieldErrors.delivery_location_city)} onChange={(e) => update("delivery_location_city", e.target.value)} />
            </Field>
            <Field label="Delivery state / UT" htmlFor="delivery_state" required error={fieldErrors.delivery_location_state}>
              <Select id="delivery_state" value={form.delivery_location_state} invalid={Boolean(fieldErrors.delivery_location_state)} onChange={(e) => update("delivery_location_state", e.target.value)}>
                <option value="">Select state</option>
                {(states.data?.items ?? []).map((s) => (
                  <option key={s.code} value={s.name}>{s.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Delivery PIN code" htmlFor="delivery_pincode" error={fieldErrors.delivery_location_pincode}>
              <Input id="delivery_pincode" inputMode="numeric" maxLength={6} placeholder="400001" value={form.delivery_location_pincode} invalid={Boolean(fieldErrors.delivery_location_pincode)} onChange={(e) => update("delivery_location_pincode", e.target.value.replace(/\D/g, ""))} />
            </Field>
            <Field label="Quotation deadline" htmlFor="quotation_deadline" required error={fieldErrors.quotation_deadline} hint="Vendors cannot submit quotes after this time (your local time)">
              <Input id="quotation_deadline" type="datetime-local" value={form.quotation_deadline} invalid={Boolean(fieldErrors.quotation_deadline)} onChange={(e) => update("quotation_deadline", e.target.value)} />
            </Field>
            <Field label="Required by date" htmlFor="required_by" error={fieldErrors.required_by_date}>
              <Input id="required_by" type="date" value={form.required_by_date} invalid={Boolean(fieldErrors.required_by_date)} onChange={(e) => update("required_by_date", e.target.value)} />
            </Field>
            <Field label="Expected delivery days" htmlFor="delivery_days" error={fieldErrors.delivery_days} hint="Maximum days from order acknowledgement">
              <Input id="delivery_days" inputMode="numeric" placeholder="e.g. 21" value={form.delivery_days} invalid={Boolean(fieldErrors.delivery_days)} onChange={(e) => update("delivery_days", e.target.value.replace(/\D/g, "").slice(0, 4))} />
            </Field>
          </div>
        </section>

        {/* Budget & terms */}
        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Budget & commercial terms</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Budget visibility" htmlFor="budget_visibility" required hint="Hidden means vendors quote without seeing a budget">
              <Select id="budget_visibility" value={form.budget_visibility} onChange={(e) => update("budget_visibility", e.target.value as FormState["budget_visibility"])}>
                <option value="hidden">Hidden from vendors</option>
                <option value="range">Show a range</option>
                <option value="exact">Show exact budget</option>
              </Select>
            </Field>
            {form.budget_visibility === "range" ? (
              <>
                <Field label="Budget minimum (INR)" htmlFor="budget_min" error={fieldErrors.budget}>
                  <Input id="budget_min" inputMode="decimal" placeholder="e.g. 450000" value={form.budget_min} invalid={Boolean(fieldErrors.budget)} onChange={(e) => update("budget_min", e.target.value)} />
                </Field>
                <Field label="Budget maximum (INR)" htmlFor="budget_max" error={fieldErrors.budget}>
                  <Input id="budget_max" inputMode="decimal" placeholder="e.g. 600000" value={form.budget_max} invalid={Boolean(fieldErrors.budget)} onChange={(e) => update("budget_max", e.target.value)} />
                </Field>
              </>
            ) : form.budget_visibility === "exact" ? (
              <Field label="Exact budget (INR)" htmlFor="budget_exact" error={fieldErrors.budget} className="sm:col-span-1">
                <Input id="budget_exact" inputMode="decimal" placeholder="e.g. 550000" value={form.budget_max} invalid={Boolean(fieldErrors.budget)} onChange={(e) => update("budget_max", e.target.value)} />
              </Field>
            ) : null}
            <Field label="Urgency" htmlFor="urgency" required>
              <Select id="urgency" value={form.urgency} onChange={(e) => update("urgency", e.target.value as FormState["urgency"])}>
                <option value="standard">Standard</option>
                <option value="urgent">Urgent</option>
              </Select>
            </Field>
            <Field label="Payment terms" htmlFor="payment_terms" hint="e.g. 30% advance, 70% on delivery">
              <Input id="payment_terms" placeholder="e.g. Net 30 after delivery" value={form.payment_terms} onChange={(e) => update("payment_terms", e.target.value)} />
            </Field>
            <Field label="Warranty requirement" htmlFor="warranty_required">
              <Input id="warranty_required" placeholder="e.g. 24 months on-site warranty" value={form.warranty_required} onChange={(e) => update("warranty_required", e.target.value)} />
            </Field>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Checkbox
              label="Installation / commissioning required"
              checked={form.installation_required}
              onChange={(e) => update("installation_required", e.target.checked)}
            />
            <Checkbox
              label="Recurring requirement"
              description="For repeat purchases or ongoing services."
              checked={form.recurring}
              onChange={(e) => update("recurring", e.target.checked)}
            />
          </div>
          {form.installation_required ? (
            <Field label="Installation notes" htmlFor="installation_notes" className="mt-4">
              <Textarea id="installation_notes" rows={2} placeholder="Site readiness, working hours, access constraints…" value={form.installation_notes} onChange={(e) => update("installation_notes", e.target.value)} />
            </Field>
          ) : null}
          {form.recurring ? (
            <Field label="Recurrence" htmlFor="recurrence_rule" className="mt-4" hint="e.g. Monthly, quarterly, annual contract">
              <Input id="recurrence_rule" placeholder="e.g. Quarterly for 12 months" value={form.recurrence_rule} onChange={(e) => update("recurrence_rule", e.target.value)} />
            </Field>
          ) : null}
          <Field label="Quality standards" htmlFor="quality_standards" className="mt-4" hint="Certifications, testing, compliance or acceptance criteria">
            <Textarea id="quality_standards" rows={2} placeholder="e.g. ISI/BIS certified, compliance with IS 1567, 5% sample inspection on delivery." value={form.quality_standards} onChange={(e) => update("quality_standards", e.target.value)} />
          </Field>
        </section>

        {/* Specifications */}
        <section className="card p-5 sm:p-6">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white">Technical specifications</h2>
            <Button variant="secondary" size="sm" onClick={() => addSpec()} disabled={form.specs.length >= 40}>
              <Plus className="h-3.5 w-3.5" /> Add specification
            </Button>
          </div>
          <p className="mb-4 text-xs text-mist-400">
            Vendors report compliance against each specification, and quote comparison shows coverage against this list.
          </p>

          {templateSpecs.length > 0 ? (
            <div className="mb-4 rounded-xl border border-line bg-night-900/40 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-mist-400">Suggested for {selectedCategory?.name}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {templateSpecs.slice(0, 12).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => addSpec({ name: t.label, value: "", is_required: t.importance === "required", source: "template" })}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-mist-200 transition hover:border-brand-400/60 hover:text-white"
                    title={t.hint ?? undefined}
                  >
                    <Plus className="h-3 w-3" /> {t.label}
                    {t.importance === "required" ? <span className="text-rose-300">*</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {form.specs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-mist-500">
              No specifications yet. Add the parameters vendors must meet — or start from the category suggestions above.
            </p>
          ) : (
            <div className="space-y-3">
              {form.specs.map((spec, idx) => (
                <div key={idx} className="rounded-xl border border-line bg-night-900/40 p-3">
                  <div className="grid gap-3 sm:grid-cols-[1.1fr_1.4fr_0.6fr_auto]">
                    <Field label="Specification" htmlFor={`spec-name-${idx}`}>
                      <Input id={`spec-name-${idx}`} placeholder="e.g. Backrest material" value={spec.name} onChange={(e) => patchSpec(idx, { name: e.target.value })} />
                    </Field>
                    <Field label="Required value / expectation" htmlFor={`spec-value-${idx}`}>
                      <Input id={`spec-value-${idx}`} placeholder="e.g. Breathable mesh, adjustable lumbar support" value={spec.value} onChange={(e) => patchSpec(idx, { value: e.target.value })} />
                    </Field>
                    <Field label="Unit" htmlFor={`spec-unit-${idx}`}>
                      <Input id={`spec-unit-${idx}`} placeholder="optional" value={spec.unit} onChange={(e) => patchSpec(idx, { unit: e.target.value })} />
                    </Field>
                    <div className="flex items-end gap-2 pb-0.5">
                      <label className="flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-line px-2.5 text-[11px] font-medium text-mist-300">
                        <input type="checkbox" className="h-3.5 w-3.5 accent-brand-500" checked={spec.is_required} onChange={(e) => patchSpec(idx, { is_required: e.target.checked })} />
                        Must
                      </label>
                      <Button variant="ghost" size="sm" onClick={() => removeSpec(idx)} aria-label={`Remove specification ${idx + 1}`} className="h-10 px-2.5 text-rose-300 hover:text-rose-200">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {spec.source !== "buyer" ? (
                    <p className="mt-2 text-[10px] uppercase tracking-wider text-mist-500">
                      Source: {spec.source.replace(/_/g, " ")}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Publication settings */}
        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Visibility & bidding</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Who can discover this requirement?" htmlFor="visibility" required hint="Public: all vendors. Category: vendors in this category. Private: invited vendors only.">
              <Select id="visibility" value={form.visibility} onChange={(e) => update("visibility", e.target.value as FormState["visibility"])}>
                <option value="public">Public — all eligible vendors</option>
                <option value="category">Category vendors only</option>
                <option value="private">Private — invited vendors only</option>
              </Select>
            </Field>
            <Field label="Bidding mode" htmlFor="bidding_mode" required hint="Sealed: vendors cannot see competitor quotes. Open: quote totals are visible to other vendors.">
              <Select id="bidding_mode" value={form.bidding_mode} onChange={(e) => update("bidding_mode", e.target.value as FormState["bidding_mode"])}>
                <option value="sealed">Sealed bids</option>
                <option value="open">Open bidding</option>
              </Select>
            </Field>
            <div className="flex items-end">
              <div className="w-full rounded-xl border border-line bg-night-900/50 px-3.5 py-2.5 text-[11px] leading-relaxed text-mist-400">
                You can invite specific vendors after saving the draft. Invited vendors are notified when you publish.
              </div>
            </div>
          </div>
        </section>

        {/* Save bar */}
        <section className="card p-5 sm:p-6">
          <Checkbox
            label="I have reviewed this requirement and confirm the details are accurate."
            description="Required to publish. AI-assisted fields were reviewed by me. Saving as a draft does not require confirmation."
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          {fieldErrors.confirm ? <p className="field-error">{fieldErrors.confirm}</p> : null}
          <div className="mt-5 flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] leading-relaxed text-mist-500">
              {editId ? "Updates apply to this draft only." : "Nothing is visible to vendors until you publish."}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="secondary" onClick={() => save("draft")} loading={busy === "draft"} disabled={busy !== null}>
                <Save className="h-4 w-4" /> {editId ? "Save changes" : "Save as draft"}
              </Button>
              <Button onClick={() => save("publish")} loading={busy === "publish"} disabled={busy !== null}>
                <ClipboardList className="h-4 w-4" /> {editId ? "Save & publish" : "Save & publish requirement"}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
