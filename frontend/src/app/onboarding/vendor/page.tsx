"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, MapPin, Plus, Store, Trash2 } from "lucide-react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/format";
import { useCategories, useStates } from "@/lib/hooks";
import { BUSINESS_TYPES } from "@/lib/status";
import type { VendorMe } from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

const STEPS = ["Business profile", "Discover opportunities", "Submit quotes"];

type LocationRow = { state: string; city: string };

export default function VendorOnboardingPage() {
  return (
    <RequireAuth roles={["vendor"]} allowOnboarding>
      <VendorOnboarding />
    </RequireAuth>
  );
}

function VendorOnboarding() {
  const { session, refreshMe } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const categories = useCategories();
  const states = useStates();

  const [form, setForm] = useState({
    legal_name: "",
    display_name: "",
    business_type: "manufacturer",
    gstin: "",
    pan: "",
    description: "",
    years_experience: "0",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    website: "",
    delivery_capabilities: "",
    installation_capabilities: "",
    warranty_support: "",
    pricing_note: "",
    address_line1: "",
    address_line2: "",
    city: "",
    district: "",
    state: "",
    pincode: "",
  });
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [primaryCategoryId, setPrimaryCategoryId] = useState("");
  const [locations, setLocations] = useState<LocationRow[]>([{ state: "", city: "" }]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    if (prefilled || !session) return;
    setForm((prev) => ({
      ...prev,
      contact_name: session.user.full_name,
      contact_email: session.user.email,
      contact_phone: session.user.phone ?? "",
    }));
    setPrefilled(true);
  }, [session, prefilled]);

  useEffect(() => {
    if (session && !session.onboarding.required && session.user.account_type === "vendor") {
      router.replace("/vendor/dashboard");
    }
  }, [session, router]);

  const selectedCategories = useMemo(
    () => (categories.data?.items ?? []).filter((c) => categoryIds.includes(c.id)),
    [categories.data, categoryIds],
  );

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function toggleCategory(id: string) {
    setCategoryIds((prev) => {
      const next = prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id];
      if (primaryCategoryId && !next.includes(primaryCategoryId)) setPrimaryCategoryId("");
      return next;
    });
  }

  const onboard = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api<VendorMe>("/vendors/onboard", { method: "POST", body: payload }),
    onSuccess: async () => {
      toast.success("Business profile created", "Welcome to your vendor workspace.");
      await refreshMe();
      router.replace("/vendor/dashboard");
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError("Could not create your business profile. Please try again.");
      }
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (form.legal_name.trim().length < 2) errs.legal_name = "Enter your registered legal name";
    if (form.display_name.trim().length < 2) errs.display_name = "Enter your display name";
    if (form.description.trim().length < 20) errs.description = "Write at least a short paragraph (20+ characters)";
    if (!/^\d+$/.test(form.years_experience) || Number(form.years_experience) > 150) errs.years_experience = "Enter years of experience (0–150)";
    if (form.contact_name.trim().length < 2) errs.contact_name = "Enter a contact name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) errs.contact_email = "Enter a valid contact email";
    if (form.contact_phone.replace(/\D/g, "").length < 10) errs.contact_phone = "Enter a valid contact phone number";
    if (categoryIds.length === 0) errs.category_ids = "Select at least one category";
    if (categoryIds.length > 12) errs.category_ids = "Select up to 12 categories";
    if (form.address_line1.trim().length < 3) errs.address_line1 = "Enter your business address";
    if (form.city.trim().length < 2) errs.city = "Enter your city";
    if (!form.state) errs.state = "Select a state";
    if (!/^\d{6}$/.test(form.pincode.trim())) errs.pincode = "Enter a valid 6-digit PIN code";
    const validLocations = locations.filter((l) => l.state);
    if (validLocations.length === 0) errs.service_locations = "Add at least one serviceable location with a state";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    const payload: Record<string, unknown> = {
      legal_name: form.legal_name.trim(),
      display_name: form.display_name.trim(),
      business_type: form.business_type,
      description: form.description.trim(),
      years_experience: Number(form.years_experience),
      contact_name: form.contact_name.trim(),
      contact_email: form.contact_email.trim(),
      contact_phone: form.contact_phone.trim(),
      category_ids: categoryIds,
      primary_category_id: primaryCategoryId || categoryIds[0],
      service_locations: validLocations.map((l) => ({ state: l.state, city: l.city.trim() || null, country: "IN" })),
      address_line1: form.address_line1.trim(),
      city: form.city.trim(),
      state: form.state,
      pincode: form.pincode.trim(),
      country: "IN",
    };
    for (const key of ["gstin", "pan", "website", "delivery_capabilities", "installation_capabilities", "warranty_support", "pricing_note", "address_line2", "district"] as const) {
      const value = form[key].trim();
      if (value) payload[key] = value;
    }
    onboard.mutate(payload);
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-8">
        <div className="flex items-center gap-2">
          {STEPS.map((step, i) => (
            <div key={step} className="flex flex-1 items-center gap-2">
              <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold", i === 0 ? "bg-gradient-to-br from-brand-500 to-aqua-400 text-white" : "border border-line bg-night-900 text-mist-400")}>{i + 1}</span>
              <span className={cn("hidden text-xs font-semibold sm:inline", i === 0 ? "text-white" : "text-mist-500")}>{step}</span>
              {i < STEPS.length - 1 ? <span className="h-px flex-1 bg-line" /> : null}
            </div>
          ))}
        </div>
        <p className="eyebrow mt-8">Step 1 of 3 · Vendor onboarding</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">Tell buyers what your business does</h1>
        <p className="mt-2 text-sm leading-relaxed text-mist-400">
          Accurate capabilities, categories and service locations power your opportunity matches. You can update
          everything later, and verification is a separate document review.
        </p>
      </div>

      {error ? (
        <Alert tone="danger" className="mb-5" title="Please review the form">
          {error}
        </Alert>
      ) : null}

      <form onSubmit={submit} className="space-y-6" noValidate>
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <Store className="h-4 w-4 text-brand-300" />
            <h2 className="font-display text-base font-semibold text-white">Business identity</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Registered legal name" htmlFor="legal_name" required error={fieldErrors.legal_name}>
              <Input id="legal_name" placeholder="e.g. Kabir Office Systems Pvt Ltd" value={form.legal_name} invalid={Boolean(fieldErrors.legal_name)} onChange={(e) => update("legal_name", e.target.value)} />
            </Field>
            <Field label="Display name" htmlFor="display_name" required error={fieldErrors.display_name} hint="Shown to buyers in the directory and quotes">
              <Input id="display_name" placeholder="e.g. Kabir Office Systems" value={form.display_name} invalid={Boolean(fieldErrors.display_name)} onChange={(e) => update("display_name", e.target.value)} />
            </Field>
            <Field label="Business type" htmlFor="business_type" required error={fieldErrors.business_type}>
              <Select id="business_type" value={form.business_type} onChange={(e) => update("business_type", e.target.value)}>
                {BUSINESS_TYPES.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Years of experience" htmlFor="years_experience" required error={fieldErrors.years_experience}>
              <Input id="years_experience" inputMode="numeric" value={form.years_experience} invalid={Boolean(fieldErrors.years_experience)} onChange={(e) => update("years_experience", e.target.value.replace(/\D/g, "").slice(0, 3))} />
            </Field>
            <Field label="GSTIN" htmlFor="gstin" error={fieldErrors.gstin} hint="Required later for business verification; validated with checksum">
              <Input id="gstin" placeholder="27ABCDE1234F1Z5" value={form.gstin} invalid={Boolean(fieldErrors.gstin)} onChange={(e) => update("gstin", e.target.value.toUpperCase())} className="uppercase" maxLength={15} />
            </Field>
            <Field label="PAN" htmlFor="pan" error={fieldErrors.pan}>
              <Input id="pan" placeholder="ABCDE1234F" value={form.pan} invalid={Boolean(fieldErrors.pan)} onChange={(e) => update("pan", e.target.value.toUpperCase())} className="uppercase" maxLength={10} />
            </Field>
            <Field label="Website" htmlFor="website" error={fieldErrors.website} className="sm:col-span-2">
              <Input id="website" placeholder="https://yourbusiness.com" value={form.website} invalid={Boolean(fieldErrors.website)} onChange={(e) => update("website", e.target.value)} />
            </Field>
            <Field label="Business description" htmlFor="description" required error={fieldErrors.description} className="sm:col-span-2" hint="What you supply, your specialities and typical customers">
              <Textarea id="description" rows={4} placeholder="Describe your products/services, specialities, certifications and typical clients." value={form.description} invalid={Boolean(fieldErrors.description)} onChange={(e) => update("description", e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="mb-1 font-display text-base font-semibold text-white">Categories & primary offering</h2>
          <p className="mb-4 text-xs text-mist-400">Select up to 12 categories. Choose one as primary so buyers know your core business.</p>
          {fieldErrors.category_ids ? <p className="field-error mb-2">{fieldErrors.category_ids}</p> : null}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(categories.data?.items ?? []).map((cat) => {
              const active = categoryIds.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition",
                    active ? "border-brand-400/60 bg-brand-500/[0.14] text-white" : "border-line bg-night-900/50 text-mist-300 hover:border-line-strong hover:text-white",
                  )}
                >
                  <span className="block">{cat.name}</span>
                  <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-mist-500">{cat.procurement_kind}</span>
                </button>
              );
            })}
          </div>
          {selectedCategories.length > 0 ? (
            <div className="mt-5 max-w-md">
              <Field label="Primary category" htmlFor="primary_category_id" required error={fieldErrors.primary_category_id}>
                <Select id="primary_category_id" value={primaryCategoryId} onChange={(e) => setPrimaryCategoryId(e.target.value)}>
                  <option value="">Select primary category</option>
                  {selectedCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Capabilities</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Delivery capabilities" htmlFor="delivery_capabilities" error={fieldErrors.delivery_capabilities} hint="Lead times, fleet, coverage, handling limits">
              <Textarea id="delivery_capabilities" placeholder="e.g. Own fleet, pan-India delivery in 7–10 days, installation available in Maharashtra & Gujarat." value={form.delivery_capabilities} onChange={(e) => update("delivery_capabilities", e.target.value)} />
            </Field>
            <Field label="Installation capabilities" htmlFor="installation_capabilities" error={fieldErrors.installation_capabilities}>
              <Textarea id="installation_capabilities" placeholder="e.g. Certified installation teams in Pune, Mumbai, Nashik." value={form.installation_capabilities} onChange={(e) => update("installation_capabilities", e.target.value)} />
            </Field>
            <Field label="Warranty & support" htmlFor="warranty_support" error={fieldErrors.warranty_support}>
              <Textarea id="warranty_support" placeholder="e.g. 3-year manufacturer warranty, 48-hour service response." value={form.warranty_support} onChange={(e) => update("warranty_support", e.target.value)} />
            </Field>
            <Field label="Pricing note" htmlFor="pricing_note" error={fieldErrors.pricing_note} hint="Indicative basis only — never shown as a guaranteed price">
              <Textarea id="pricing_note" placeholder="e.g. Quotes depend on quantity, material and delivery location." value={form.pricing_note} onChange={(e) => update("pricing_note", e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Registered address</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Address line 1" htmlFor="address_line1" required error={fieldErrors.address_line1} className="sm:col-span-2">
              <Input id="address_line1" placeholder="Building, street, area" value={form.address_line1} invalid={Boolean(fieldErrors.address_line1)} onChange={(e) => update("address_line1", e.target.value)} />
            </Field>
            <Field label="Address line 2" htmlFor="address_line2" error={fieldErrors.address_line2} className="sm:col-span-2">
              <Input id="address_line2" placeholder="Landmark, floor, unit" value={form.address_line2} onChange={(e) => update("address_line2", e.target.value)} />
            </Field>
            <Field label="City" htmlFor="city" required error={fieldErrors.city}>
              <Input id="city" placeholder="e.g. Pune" value={form.city} invalid={Boolean(fieldErrors.city)} onChange={(e) => update("city", e.target.value)} />
            </Field>
            <Field label="District" htmlFor="district" error={fieldErrors.district}>
              <Input id="district" placeholder="e.g. Pune" value={form.district} onChange={(e) => update("district", e.target.value)} />
            </Field>
            <Field label="State / UT" htmlFor="state" required error={fieldErrors.state}>
              <Select id="state" value={form.state} invalid={Boolean(fieldErrors.state)} onChange={(e) => update("state", e.target.value)}>
                <option value="">Select state</option>
                {(states.data?.items ?? []).map((s) => (
                  <option key={s.code} value={s.name}>{s.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="PIN code" htmlFor="pincode" required error={fieldErrors.pincode}>
              <Input id="pincode" inputMode="numeric" maxLength={6} placeholder="411001" value={form.pincode} invalid={Boolean(fieldErrors.pincode)} onChange={(e) => update("pincode", e.target.value.replace(/\D/g, ""))} />
            </Field>
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <div className="mb-1 flex items-center gap-2">
            <MapPin className="h-4 w-4 text-brand-300" />
            <h2 className="font-display text-base font-semibold text-white">Serviceable locations</h2>
          </div>
          <p className="mb-4 text-xs text-mist-400">Where can you deliver or serve? At least one state is required.</p>
          {fieldErrors.service_locations ? <p className="field-error mb-2">{fieldErrors.service_locations}</p> : null}
          <div className="space-y-3">
            {locations.map((loc, idx) => (
              <div key={idx} className="grid gap-3 rounded-xl border border-line bg-night-900/40 p-3 sm:grid-cols-[1fr_1fr_auto]">
                <Field label="State / UT" htmlFor={`loc-state-${idx}`} required>
                  <Select
                    id={`loc-state-${idx}`}
                    value={loc.state}
                    onChange={(e) => setLocations((prev) => prev.map((l, i) => (i === idx ? { ...l, state: e.target.value } : l)))}
                  >
                    <option value="">Select state</option>
                    {(states.data?.items ?? []).map((s) => (
                      <option key={s.code} value={s.name}>{s.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="City" htmlFor={`loc-city-${idx}`}>
                  <Input
                    id={`loc-city-${idx}`}
                    placeholder="e.g. Pune (optional)"
                    value={loc.city}
                    onChange={(e) => setLocations((prev) => prev.map((l, i) => (i === idx ? { ...l, city: e.target.value } : l)))}
                  />
                </Field>
                <div className="flex items-end pb-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setLocations((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                    disabled={locations.length <= 1}
                    aria-label="Remove location"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => setLocations((prev) => [...prev, { state: "", city: "" }])}
            disabled={locations.length >= 10}
          >
            <Plus className="h-3.5 w-3.5" /> Add another location
          </Button>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Business contact</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Contact name" htmlFor="contact_name" required error={fieldErrors.contact_name}>
              <Input id="contact_name" value={form.contact_name} invalid={Boolean(fieldErrors.contact_name)} onChange={(e) => update("contact_name", e.target.value)} />
            </Field>
            <Field label="Contact email" htmlFor="contact_email" required error={fieldErrors.contact_email}>
              <Input id="contact_email" type="email" value={form.contact_email} invalid={Boolean(fieldErrors.contact_email)} onChange={(e) => update("contact_email", e.target.value)} />
            </Field>
            <Field label="Contact phone" htmlFor="contact_phone" required error={fieldErrors.contact_phone}>
              <Input id="contact_phone" type="tel" value={form.contact_phone} invalid={Boolean(fieldErrors.contact_phone)} onChange={(e) => update("contact_phone", e.target.value)} />
            </Field>
          </div>
        </section>

        <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-[11px] leading-relaxed text-mist-500">
            Your profile is listed in the vendor directory. Verification is optional and only granted after document review.
          </p>
          <Button type="submit" size="lg" loading={onboard.isPending} className="shrink-0">
            Create business profile & continue <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}
