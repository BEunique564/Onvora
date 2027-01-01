"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Plus, Send, Trash2 } from "lucide-react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn, futureDateInput, inr, toInputDate } from "@/lib/format";
import type { ComplianceEntry, Quotation, QuotationItem, RequestSpec } from "@/lib/types";
import { useToast } from "@/app/providers";

interface ItemRow {
  description: string;
  unit: string;
  quantity: string;
  unit_price: string;
}

interface ComplianceRow {
  specification: string;
  status: "" | ComplianceEntry["status"];
  note: string;
}

const COMPLIANCE_LABELS: Record<ComplianceEntry["status"], string> = {
  complies: "Complies",
  partial: "Partially complies",
  does_not_comply: "Does not comply",
  not_applicable: "Not applicable",
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function lineRows(items: QuotationItem[] | undefined, specs: RequestSpec[], requestQuantity?: number | null, requestUnit?: string | null): ItemRow[] {
  if (items && items.length > 0) {
    return items.map((item) => ({
      description: item.description,
      unit: item.unit,
      quantity: String(item.quantity),
      unit_price: String(item.unit_price),
    }));
  }
  return [
    {
      description: specs.length > 0 ? "" : "Supply as per requirement",
      unit: requestUnit || "units",
      quantity: requestQuantity ? String(requestQuantity) : "1",
      unit_price: "",
    },
  ];
}

function complianceRows(specs: RequestSpec[], existing: ComplianceEntry[] | undefined): ComplianceRow[] {
  const bySpec = new Map((existing ?? []).map((entry) => [entry.specification, entry]));
  return specs
    .filter((spec) => spec.name)
    .map((spec) => {
      const prior = bySpec.get(spec.name);
      return {
        specification: spec.name,
        status: (prior?.status as ComplianceRow["status"]) ?? "",
        note: prior?.note ?? "",
      };
    });
}

export function QuoteForm({
  requestId,
  quotationId,
  currency = "INR",
  specs,
  requestQuantity,
  requestUnit,
  initial,
  onSaved,
  onCancel,
  submitLabel,
}: {
  requestId?: string;
  quotationId?: string;
  currency?: string;
  specs: RequestSpec[];
  requestQuantity?: number | null;
  requestUnit?: string | null;
  initial?: Quotation;
  onSaved: (quote: Quotation) => void;
  onCancel?: () => void;
  submitLabel?: string;
}) {
  const toast = useToast();
  const revising = Boolean(quotationId);
  const [items, setItems] = useState<ItemRow[]>(() => lineRows(initial?.items, specs, requestQuantity, requestUnit));
  const [taxRate, setTaxRate] = useState(initial ? String(initial.tax_rate) : "18");
  const [transport, setTransport] = useState(initial ? String(initial.transport_amount) : "0");
  const [installation, setInstallation] = useState(initial ? String(initial.installation_amount) : "0");
  const [otherCharges, setOtherCharges] = useState(initial ? String(initial.other_charges_amount) : "0");
  const [otherDescription, setOtherDescription] = useState(initial?.other_charges_description ?? "");
  const [deliveryDays, setDeliveryDays] = useState(initial ? String(initial.delivery_days) : "");
  const [warrantyMonths, setWarrantyMonths] = useState(initial?.warranty_months !== null && initial?.warranty_months !== undefined ? String(initial.warranty_months) : "");
  const [validity, setValidity] = useState(initial?.validity_until ? toInputDate(initial.validity_until) : futureDateInput(30));
  const [paymentTerms, setPaymentTerms] = useState(initial?.payment_terms ?? "");
  const [warrantyTerms, setWarrantyTerms] = useState(initial?.warranty_terms ?? "");
  const [proposal, setProposal] = useState(initial?.technical_proposal ?? "");
  const [exclusions, setExclusions] = useState(initial?.exclusions ?? "");
  const [assumptions, setAssumptions] = useState(initial?.assumptions ?? "");
  const [additional, setAdditional] = useState(initial?.additional_conditions ?? "");
  const [compliance, setCompliance] = useState<ComplianceRow[]>(() => complianceRows(specs, initial?.spec_compliance));
  const [changeSummary, setChangeSummary] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function patchItem(index: number, patch: Partial<ItemRow>) {
    setItems((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
  function addItem() {
    setItems((prev) => [...prev, { description: "", unit: requestUnit || "units", quantity: "1", unit_price: "" }]);
  }
  function removeItem(index: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }
  function patchCompliance(index: number, patch: Partial<ComplianceRow>) {
    setCompliance((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  const totals = useMemo(() => {
    let subtotal = 0;
    for (const row of items) {
      const q = Number(row.quantity);
      const p = Number(row.unit_price);
      if (Number.isFinite(q) && q > 0 && row.unit_price !== "" && Number.isFinite(p) && p >= 0) {
        subtotal += round2(q * p);
      }
    }
    subtotal = round2(subtotal);
    const rate = Math.max(0, Math.min(50, Number(taxRate) || 0));
    const tax = round2((subtotal * rate) / 100);
    const extra = (Number(transport) || 0) + (Number(installation) || 0) + (Number(otherCharges) || 0);
    const total = round2(subtotal + tax + extra);
    return { subtotal, tax, total };
  }, [items, taxRate, transport, installation, otherCharges]);

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    const validItems = items.filter((row) => row.description.trim().length > 0);
    if (validItems.length === 0) errs.items = "Add at least one line item with a description";
    items.forEach((row, i) => {
      if (!row.description.trim() && (row.unit_price || row.quantity !== "1")) {
        errs[`item_${i}`] = "Add a description for this line item";
      }
      if (row.description.trim()) {
        const q = Number(row.quantity);
        const p = Number(row.unit_price);
        if (!row.quantity || !Number.isFinite(q) || q <= 0) errs[`item_qty_${i}`] = "Quantity must be greater than 0";
        if (row.unit_price === "" || !Number.isFinite(p) || p < 0) errs[`item_price_${i}`] = "Enter a unit price";
      }
    });
    const rate = Number(taxRate);
    if (taxRate === "" || !Number.isFinite(rate) || rate < 0 || rate > 50) errs.tax_rate = "Tax rate must be between 0 and 50";
    for (const [key, label, value] of [
      ["transport", "Transport", transport],
      ["installation", "Installation", installation],
      ["other", "Other charges", otherCharges],
    ] as const) {
      if (value !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0)) errs[key] = `${label} cannot be negative`;
    }
    if (Number(otherCharges) > 0 && otherDescription.trim().length < 2) errs.other_description = "Describe the other charges";
    const days = Number(deliveryDays);
    if (!deliveryDays || !Number.isInteger(days) || days < 1 || days > 3650) errs.delivery_days = "Enter delivery days (1–3650)";
    if (warrantyMonths !== "" && (!Number.isInteger(Number(warrantyMonths)) || Number(warrantyMonths) < 0 || Number(warrantyMonths) > 600)) {
      errs.warranty_months = "Enter warranty months (0–600)";
    }
    if (!validity) errs.validity = "Set a validity date";
    else if (validity < new Date().toISOString().slice(0, 10)) errs.validity = "Validity cannot be in the past";
    if (revising && changeSummary.trim().length < 3) errs.change_summary = "Briefly summarise what changed in this revision";
    return errs;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs = validate();
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError("Please fix the highlighted fields before submitting your quotation.");
      return;
    }
    setFieldErrors({});
    setSaving(true);
    const payload: Record<string, unknown> = {
      items: items
        .filter((row) => row.description.trim())
        .map((row) => ({
          description: row.description.trim(),
          unit: row.unit.trim() || "unit",
          quantity: Number(row.quantity),
          unit_price: Number(row.unit_price),
        })),
      tax_rate: Number(taxRate) || 0,
      transport_amount: Number(transport) || 0,
      installation_amount: Number(installation) || 0,
      other_charges_amount: Number(otherCharges) || 0,
      other_charges_description: otherDescription.trim() || null,
      delivery_days: Number(deliveryDays),
      warranty_months: warrantyMonths === "" ? null : Number(warrantyMonths),
      warranty_terms: warrantyTerms.trim() || null,
      payment_terms: paymentTerms.trim() || null,
      technical_proposal: proposal.trim() || null,
      exclusions: exclusions.trim() || null,
      assumptions: assumptions.trim() || null,
      additional_conditions: additional.trim() || null,
      validity_until: validity,
      currency: (initial?.currency || currency || "INR").toUpperCase(),
      spec_compliance: compliance
        .filter((row) => row.status !== "")
        .map((row) => ({ specification: row.specification, status: row.status, note: row.note.trim() || null })),
    };
    try {
      let saved: Quotation;
      if (revising) {
        payload.change_summary = changeSummary.trim();
        saved = await api<Quotation>(`/quotations/${quotationId}/revise`, { method: "POST", body: payload });
        toast.success("Quotation revised", `Version ${saved.version_number} is now live with the buyer.`);
      } else {
        saved = await api<Quotation>(`/opportunities/${requestId}/quotes`, { method: "POST", body: payload });
        toast.success("Quotation submitted", "The buyer has been notified and can now compare your offer.");
      }
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {error ? (
        <Alert tone="danger" title="Quotation not submitted">
          {error}
        </Alert>
      ) : null}
      {fieldErrors.items ? <p className="field-error">{fieldErrors.items}</p> : null}

      {/* Line items */}
      <section className="card p-5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Line items</h3>
            <p className="mt-0.5 text-xs text-mist-400">Price each item or service separately. Totals are recalculated and verified on the server.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={addItem} disabled={items.length >= 30}>
            <Plus className="h-3.5 w-3.5" /> Add line
          </Button>
        </div>
        <div className="mt-4 space-y-3">
          {items.map((row, idx) => (
            <div key={idx} className="rounded-xl border border-line bg-night-900/40 p-3">
              <div className="grid gap-3 sm:grid-cols-[1.8fr_0.6fr_0.6fr_0.8fr_auto]">
                <Field label="Item / service description" htmlFor={`q-desc-${idx}`} required error={fieldErrors[`item_${idx}`]}>
                  <Input
                    id={`q-desc-${idx}`}
                    placeholder="e.g. Ergonomic mesh chair — model X"
                    value={row.description}
                    invalid={Boolean(fieldErrors[`item_${idx}`])}
                    onChange={(e) => patchItem(idx, { description: e.target.value })}
                  />
                </Field>
                <Field label="Unit" htmlFor={`q-unit-${idx}`} required>
                  <Input id={`q-unit-${idx}`} placeholder="units" value={row.unit} onChange={(e) => patchItem(idx, { unit: e.target.value })} />
                </Field>
                <Field label="Quantity" htmlFor={`q-qty-${idx}`} required error={fieldErrors[`item_qty_${idx}`]}>
                  <Input
                    id={`q-qty-${idx}`}
                    inputMode="decimal"
                    value={row.quantity}
                    invalid={Boolean(fieldErrors[`item_qty_${idx}`])}
                    onChange={(e) => patchItem(idx, { quantity: e.target.value })}
                  />
                </Field>
                <Field label="Unit price (₹)" htmlFor={`q-price-${idx}`} required error={fieldErrors[`item_price_${idx}`]}>
                  <Input
                    id={`q-price-${idx}`}
                    inputMode="decimal"
                    placeholder="0.00"
                    value={row.unit_price}
                    invalid={Boolean(fieldErrors[`item_price_${idx}`])}
                    onChange={(e) => patchItem(idx, { unit_price: e.target.value })}
                  />
                </Field>
                <div className="flex items-end pb-0.5">
                  <Button variant="ghost" size="sm" className="h-10 px-2.5 text-rose-300 hover:text-rose-200" onClick={() => removeItem(idx)} disabled={items.length <= 1} aria-label={`Remove line ${idx + 1}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <p className="mt-2 text-right text-[11px] text-mist-500">
                Line amount:{" "}
                <span className="font-semibold text-mist-200">
                  {row.unit_price !== "" && Number.isFinite(Number(row.unit_price)) && Number.isFinite(Number(row.quantity))
                    ? inr(round2(Number(row.quantity) * Number(row.unit_price)))
                    : "—"}
                </span>
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Commercial terms */}
      <section className="card p-5">
        <h3 className="font-display text-base font-semibold text-white">Charges & taxes</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Tax rate (GST %)" htmlFor="q-tax" required error={fieldErrors.tax_rate}>
            <Input id="q-tax" inputMode="decimal" value={taxRate} invalid={Boolean(fieldErrors.tax_rate)} onChange={(e) => setTaxRate(e.target.value)} />
          </Field>
          <Field label="Transport / freight (₹)" htmlFor="q-transport" error={fieldErrors.transport}>
            <Input id="q-transport" inputMode="decimal" value={transport} invalid={Boolean(fieldErrors.transport)} onChange={(e) => setTransport(e.target.value)} />
          </Field>
          <Field label="Installation (₹)" htmlFor="q-install" error={fieldErrors.installation}>
            <Input id="q-install" inputMode="decimal" value={installation} invalid={Boolean(fieldErrors.installation)} onChange={(e) => setInstallation(e.target.value)} />
          </Field>
          <Field label="Other charges (₹)" htmlFor="q-other" error={fieldErrors.other}>
            <Input id="q-other" inputMode="decimal" value={otherCharges} invalid={Boolean(fieldErrors.other)} onChange={(e) => setOtherCharges(e.target.value)} />
          </Field>
        </div>
        {Number(otherCharges) > 0 ? (
          <Field label="Other charges description" htmlFor="q-other-desc" required error={fieldErrors.other_description} className="mt-4">
            <Input id="q-other-desc" placeholder="e.g. Site survey, training, packaging" value={otherDescription} invalid={Boolean(fieldErrors.other_description)} onChange={(e) => setOtherDescription(e.target.value)} />
          </Field>
        ) : null}

        <div className="mt-5 rounded-2xl border border-line bg-night-900/60 p-4">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-mist-300"><span>Items subtotal</span><span>{inr(totals.subtotal)}</span></div>
            <div className="flex justify-between text-mist-300"><span>Tax ({Number(taxRate) || 0}%)</span><span>{inr(totals.tax)}</span></div>
            {(Number(transport) || 0) !== 0 ? <div className="flex justify-between text-mist-300"><span>Transport</span><span>{inr(Number(transport) || 0)}</span></div> : null}
            {(Number(installation) || 0) !== 0 ? <div className="flex justify-between text-mist-300"><span>Installation</span><span>{inr(Number(installation) || 0)}</span></div> : null}
            {(Number(otherCharges) || 0) !== 0 ? <div className="flex justify-between text-mist-300"><span>Other charges</span><span>{inr(Number(otherCharges) || 0)}</span></div> : null}
            <div className="mt-2 flex justify-between border-t border-line pt-2.5 font-display text-base font-bold text-white">
              <span>Estimated total</span>
              <span className="text-aqua-200">{inr(totals.total)}</span>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-mist-500">Indicative preview only. ONVORA computes final totals on the server with decimal rounding when you submit.</p>
        </div>
      </section>

      {/* Delivery & validity */}
      <section className="card p-5">
        <h3 className="font-display text-base font-semibold text-white">Delivery, warranty & validity</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="Delivery days" htmlFor="q-days" required error={fieldErrors.delivery_days} hint="From order acknowledgement">
            <Input id="q-days" inputMode="numeric" placeholder="e.g. 21" value={deliveryDays} invalid={Boolean(fieldErrors.delivery_days)} onChange={(e) => setDeliveryDays(e.target.value.replace(/[^\d]/g, "").slice(0, 4))} />
          </Field>
          <Field label="Warranty months" htmlFor="q-warranty" error={fieldErrors.warranty_months}>
            <Input id="q-warranty" inputMode="numeric" placeholder="e.g. 24" value={warrantyMonths} invalid={Boolean(fieldErrors.warranty_months)} onChange={(e) => setWarrantyMonths(e.target.value.replace(/[^\d]/g, "").slice(0, 3))} />
          </Field>
          <Field label="Quote valid until" htmlFor="q-validity" required error={fieldErrors.validity}>
            <Input id="q-validity" type="date" value={validity} invalid={Boolean(fieldErrors.validity)} onChange={(e) => setValidity(e.target.value)} />
          </Field>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Payment terms" htmlFor="q-payment" hint="e.g. 30% advance, 70% on delivery">
            <Input id="q-payment" placeholder="e.g. 50% advance, 50% within 15 days of delivery" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
          </Field>
          <Field label="Warranty terms" htmlFor="q-warranty-terms" hint="What is covered, response times, exclusions">
            <Input id="q-warranty-terms" placeholder="e.g. 24 months on-site, excludes physical damage" value={warrantyTerms} onChange={(e) => setWarrantyTerms(e.target.value)} />
          </Field>
        </div>
      </section>

      {/* Proposal */}
      <section className="card p-5">
        <h3 className="font-display text-base font-semibold text-white">Technical proposal & conditions</h3>
        <div className="mt-4 space-y-4">
          <Field label="Technical proposal" htmlFor="q-proposal" hint="Scope, approach, team, timeline, after-sales support">
            <Textarea id="q-proposal" rows={4} placeholder="Describe how you will deliver this requirement — make, model, methodology, team, quality checks." value={proposal} onChange={(e) => setProposal(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Exclusions" htmlFor="q-exclusions">
              <Textarea id="q-exclusions" rows={3} placeholder="What is not included in this price" value={exclusions} onChange={(e) => setExclusions(e.target.value)} />
            </Field>
            <Field label="Assumptions" htmlFor="q-assumptions">
              <Textarea id="q-assumptions" rows={3} placeholder="Dependencies or assumptions behind this quote" value={assumptions} onChange={(e) => setAssumptions(e.target.value)} />
            </Field>
            <Field label="Additional conditions" htmlFor="q-additional">
              <Textarea id="q-additional" rows={3} placeholder="Anything else the buyer should know" value={additional} onChange={(e) => setAdditional(e.target.value)} />
            </Field>
          </div>
        </div>
      </section>

      {/* Compliance */}
      {compliance.length > 0 ? (
        <section className="card p-5">
          <h3 className="font-display text-base font-semibold text-white">Specification compliance</h3>
          <p className="mt-1 text-xs text-mist-400">
            Report honestly against each buyer specification. Unreported items reduce your completeness score in comparison.
          </p>
          <div className="mt-4 space-y-3">
            {compliance.map((row, idx) => (
              <div key={row.specification} className="grid gap-3 rounded-xl border border-line bg-night-900/40 p-3 sm:grid-cols-[1.1fr_0.8fr_1.5fr]">
                <div>
                  <p className="text-xs font-semibold text-mist-100">{row.specification}</p>
                  <p className="mt-0.5 text-[11px] text-mist-500">{specs.find((s) => s.name === row.specification)?.value || "No specific value requested"}</p>
                </div>
                <Field label="Status" htmlFor={`c-status-${idx}`}>
                  <Select
                    id={`c-status-${idx}`}
                    value={row.status}
                    onChange={(e) => patchCompliance(idx, { status: e.target.value as ComplianceRow["status"] })}
                    className={cn(row.status === "does_not_comply" && "border-rose-400/50")}
                  >
                    <option value="">Not reported</option>
                    {(Object.keys(COMPLIANCE_LABELS) as ComplianceEntry["status"][]).map((key) => (
                      <option key={key} value={key}>{COMPLIANCE_LABELS[key]}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Note" htmlFor={`c-note-${idx}`}>
                  <Input id={`c-note-${idx}`} placeholder="Optional clarification" value={row.note} onChange={(e) => patchCompliance(idx, { note: e.target.value })} />
                </Field>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {revising ? (
        <section className="card p-5">
          <Field label="Change summary" htmlFor="q-change" required error={fieldErrors.change_summary} hint="Shown in version history alongside this revision">
            <Input id="q-change" placeholder="e.g. Reduced unit price by 4%, delivery shortened to 18 days" value={changeSummary} invalid={Boolean(fieldErrors.change_summary)} onChange={(e) => setChangeSummary(e.target.value)} />
          </Field>
        </section>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="lg" loading={saving}>
          <Send className="h-4 w-4" /> {submitLabel ?? (revising ? "Submit revision" : "Submit quotation")}
        </Button>
      </div>
      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-mist-500">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Quotations are binding offers for the validity period you declare. Every revision is stored as an immutable version — earlier versions remain visible to the buyer.
      </p>
    </form>
  );
}
