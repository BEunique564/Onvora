"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, ExternalLink, MapPin, Plus, Save, Store, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Button,
  ErrorState,
  Field,
  Input,
  LinkButton,
  LoadingBlock,
  PageHeader,
  SectionCard,
  Select,
  Textarea,
  VerifiedBadge,
} from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/format";
import { useCategories, useStates } from "@/lib/hooks";
import { BUSINESS_TYPES } from "@/lib/status";
import type { VendorMe } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

type LocationRow = { state: string; city: string };

export default function VendorProfilePage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <VendorProfileView />
      </AppShell>
    </RequireAuth>
  );
}

function VendorProfileView() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const states = useStates();
  const query = useQuery({
    queryKey: ["vendor", "me"],
    queryFn: () => api<VendorMe>("/vendors/me"),
  });

  const [form, setForm] = useState({
    display_name: "",
    legal_name: "",
    business_type: "manufacturer",
    years_experience: "0",
    description: "",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    website: "",
    delivery_capabilities: "",
    installation_capabilities: "",
    warranty_support: "",
    pricing_note: "",
    gstin: "",
    pan: "",
    address_line1: "",
    address_line2: "",
    city: "",
    district: "",
    state: "",
    pincode: "",
  });
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [primaryCategoryId, setPrimaryCategoryId] = useState("");
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!query.data || loaded) return;
    const v = query.data;
    setForm({
      display_name: v.display_name,
      legal_name: v.legal_name ?? "",
      business_type: v.business_type ?? "manufacturer",
      years_experience: String(v.years_experience ?? 0),
      description: v.description ?? "",
      contact_name: v.contact_name ?? "",
      contact_email: v.contact_email ?? "",
      contact_phone: v.contact_phone ?? "",
      website: v.website ?? "",
      delivery_capabilities: v.delivery_capabilities ?? "",
      installation_capabilities: v.installation_capabilities ?? "",
      warranty_support: v.warranty_support ?? "",
      pricing_note: v.pricing_note ?? "",
      gstin: "",
      pan: "",
      address_line1: "",
      address_line2: "",
      city: "",
      district: "",
      state: "",
      pincode: "",
    });
    setCategoryIds(v.categories.map((c) => c.id));
    setPrimaryCategoryId(v.categories.find((c) => c.is_primary)?.id ?? v.categories[0]?.id ?? "");
    setLocations(v.locations.length > 0 ? v.locations.map((l) => ({ state: l.state ?? "", city: l.city ?? "" })) : [{ state: "", city: "" }]);
    setLoaded(true);
  }, [query.data, loaded]);

  const selectedCategories = useMemo(
    () => (categories.data?.items ?? []).filter((c) => categoryIds.includes(c.id)),
    [categories.data, categoryIds],
  );

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api<VendorMe>("/vendors/me", { method: "PATCH", body: payload }),
    onSuccess: () => {
      toast.success("Profile updated", "Buyers will see your latest capabilities on your next quote or match.");
      setLoaded(false);
      queryClient.invalidateQueries({ queryKey: ["vendor", "me"] });
      queryClient.invalidateQueries({ queryKey: ["vendors"] });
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
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (form.display_name.trim().length < 2) errs.display_name = "Enter your display name";
    if (form.legal_name.trim().length < 2) errs.legal_name = "Enter your registered legal name";
    if (form.description.trim().length < 20) errs.description = "Write at least 20 characters";
    if (!/^\d+$/.test(form.years_experience) || Number(form.years_experience) > 150) errs.years_experience = "Enter years of experience (0–150)";
    if (form.contact_name.trim().length < 2) errs.contact_name = "Enter a contact name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) errs.contact_email = "Enter a valid contact email";
    if (form.contact_phone.replace(/\D/g, "").length < 10) errs.contact_phone = "Enter a valid contact phone";
    if (categoryIds.length === 0) errs.category_ids = "Select at least one category";
    if (categoryIds.length > 12) errs.category_ids = "Select up to 12 categories";
    if (primaryCategoryId && !categoryIds.includes(primaryCategoryId)) errs.primary_category_id = "Primary category must be one of your selected categories";
    const validLocations = locations.filter((l) => l.state);
    if (validLocations.length === 0) errs.service_locations = "Add at least one serviceable state";
    if (form.gstin.trim() && form.gstin.trim().length !== 15) errs.gstin = "GSTIN must be 15 characters";
    if (form.pan.trim() && form.pan.trim().length !== 10) errs.pan = "PAN must be 10 characters";
    if (form.pincode.trim() && !/^\d{6}$/.test(form.pincode.trim())) errs.pincode = "Enter a valid 6-digit PIN code";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError("Please fix the highlighted fields.");
      return;
    }
    setFieldErrors({});
    const payload: Record<string, unknown> = {
      display_name: form.display_name.trim(),
      legal_name: form.legal_name.trim(),
      business_type: form.business_type,
      years_experience: Number(form.years_experience),
      description: form.description.trim(),
      contact_name: form.contact_name.trim(),
      contact_email: form.contact_email.trim(),
      contact_phone: form.contact_phone.trim(),
      website: form.website.trim() || null,
      delivery_capabilities: form.delivery_capabilities.trim() || null,
      installation_capabilities: form.installation_capabilities.trim() || null,
      warranty_support: form.warranty_support.trim() || null,
      pricing_note: form.pricing_note.trim() || null,
      category_ids: categoryIds,
      primary_category_id: primaryCategoryId || categoryIds[0],
      service_locations: validLocations.map((l) => ({ state: l.state, city: l.city.trim() || null, country: "IN" })),
    };
    for (const key of ["gstin", "pan", "address_line1", "address_line2", "city", "district", "state", "pincode"] as const) {
      const value = form[key].trim();
      if (value) payload[key] = value;
    }
    save.mutate(payload);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Vendor workspace"
        title="Vendor Profile"
        description="Buyers and the matching engine use this profile to decide who to invite. Keep categories, service locations and capabilities accurate — verification is a separate document review."
        actions={
          query.data ? (
            <LinkButton href={`/vendors/${query.data.id}`} variant="secondary">
              <ExternalLink className="h-4 w-4" /> View public profile
            </LinkButton>
          ) : null
        }
      />

      {query.isLoading ? (
        <LoadingBlock label="Loading your vendor profile…" />
      ) : query.isError || !query.data ? (
        <ErrorState message={query.isError ? errorMessage(query.error) : "Profile unavailable."} onRetry={() => query.refetch()} />
      ) : (
        <>
          <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-200 ring-1 ring-inset ring-brand-400/25">
                <Store className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-base font-semibold text-white">{query.data.display_name}</p>
                  <VerifiedBadge verified={query.data.verified} status={query.data.verification_status} />
                </div>
                <p className="mt-0.5 text-xs text-mist-400">
                  {query.data.business_type ? BUSINESS_TYPES.find((b) => b.value === query.data?.business_type)?.label : "Business"} · {query.data.years_experience ?? 0} years experience
                  {query.data.completed_orders > 0 ? ` · ${query.data.completed_orders} completed orders` : ""}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <LinkButton href="/vendor/verification" variant="secondary" size="sm">Verification</LinkButton>
              <LinkButton href="/vendor/catalogue" variant="secondary" size="sm">Catalogue</LinkButton>
            </div>
          </div>

          {error ? <Alert tone="danger" className="mb-5" title="Could not save profile">{error}</Alert> : null}

          <form onSubmit={submit} className="space-y-6" noValidate>
            <SectionCard title="Business identity" description="Public details shown to buyers in the directory and on your quotations.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Display name" htmlFor="display_name" required error={fieldErrors.display_name}>
                  <Input id="display_name" value={form.display_name} invalid={Boolean(fieldErrors.display_name)} onChange={(e) => update("display_name", e.target.value)} />
                </Field>
                <Field label="Registered legal name" htmlFor="legal_name" required error={fieldErrors.legal_name}>
                  <Input id="legal_name" value={form.legal_name} invalid={Boolean(fieldErrors.legal_name)} onChange={(e) => update("legal_name", e.target.value)} />
                </Field>
                <Field label="Business type" htmlFor="business_type" required error={fieldErrors.business_type}>
                  <Select id="business_type" value={form.business_type} onChange={(e) => update("business_type", e.target.value)}>
                    {BUSINESS_TYPES.map((b) => (
                      <option key={b.value} value={b.value}>{b.label}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Years of experience" htmlFor="years_experience" required error={fieldErrors.years_experience}>
                  <Input id="years_experience" inputMode="numeric" value={form.years_experience} invalid={Boolean(fieldErrors.years_experience)} onChange={(e) => update("years_experience", e.target.value.replace(/\D/g, "").slice(0, 3))} />
                </Field>
                <Field label="Website" htmlFor="website" error={fieldErrors.website} className="sm:col-span-2">
                  <Input id="website" placeholder="https://yourbusiness.com" value={form.website} onChange={(e) => update("website", e.target.value)} />
                </Field>
                <Field label="Description" htmlFor="description" required error={fieldErrors.description} className="sm:col-span-2">
                  <Textarea id="description" rows={4} value={form.description} invalid={Boolean(fieldErrors.description)} onChange={(e) => update("description", e.target.value)} />
                </Field>
              </div>
            </SectionCard>

            <SectionCard title="Categories & primary offering" description="Which categories can you supply? Pick up to 12 and mark one as primary.">
              {fieldErrors.category_ids ? <p className="field-error mb-2">{fieldErrors.category_ids}</p> : null}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(categories.data?.items ?? []).map((cat) => {
                  const active = categoryIds.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() =>
                        setCategoryIds((prev) => {
                          const next = prev.includes(cat.id) ? prev.filter((id) => id !== cat.id) : [...prev, cat.id];
                          if (primaryCategoryId && !next.includes(primaryCategoryId)) setPrimaryCategoryId("");
                          return next;
                        })
                      }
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
                <div className="mt-4 max-w-sm">
                  <Field label="Primary category" htmlFor="primary_category_id" required error={fieldErrors.primary_category_id}>
                    <Select id="primary_category_id" value={primaryCategoryId} invalid={Boolean(fieldErrors.primary_category_id)} onChange={(e) => setPrimaryCategoryId(e.target.value)}>
                      <option value="">Select primary category</option>
                      {selectedCategories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </Field>
                </div>
              ) : null}
            </SectionCard>

            <SectionCard title="Capabilities" description="Concrete details help buyers trust your offer and improve your match score.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Delivery capabilities" htmlFor="delivery_capabilities" error={fieldErrors.delivery_capabilities}>
                  <Textarea id="delivery_capabilities" value={form.delivery_capabilities} onChange={(e) => update("delivery_capabilities", e.target.value)} />
                </Field>
                <Field label="Installation capabilities" htmlFor="installation_capabilities" error={fieldErrors.installation_capabilities}>
                  <Textarea id="installation_capabilities" value={form.installation_capabilities} onChange={(e) => update("installation_capabilities", e.target.value)} />
                </Field>
                <Field label="Warranty & support" htmlFor="warranty_support" error={fieldErrors.warranty_support}>
                  <Textarea id="warranty_support" value={form.warranty_support} onChange={(e) => update("warranty_support", e.target.value)} />
                </Field>
                <Field label="Pricing note" htmlFor="pricing_note" error={fieldErrors.pricing_note} hint="Indicative basis only — never shown as a guaranteed price">
                  <Textarea id="pricing_note" value={form.pricing_note} onChange={(e) => update("pricing_note", e.target.value)} />
                </Field>
              </div>
            </SectionCard>

            <SectionCard title="Serviceable locations" description="At least one state is required. Add cities for finer matching.">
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
                      <Button variant="ghost" size="sm" className="h-10 px-2.5 text-rose-300 hover:text-rose-200" onClick={() => setLocations((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))} disabled={locations.length <= 1} aria-label="Remove location">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => setLocations((prev) => [...prev, { state: "", city: "" }])} disabled={locations.length >= 10}>
                <Plus className="h-3.5 w-3.5" /> Add location
              </Button>
            </SectionCard>

            <SectionCard title="Business contact" description="Shown on quotations and to buyers who engage with you.">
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
            </SectionCard>

            <SectionCard
              title="Registered address & tax details"
              description="For your privacy, existing tax and address values are not pre-filled here. Fill any field only if you want to add or change it."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="GSTIN" htmlFor="gstin" error={fieldErrors.gstin} hint="15-character GSTIN, validated with checksum">
                  <Input id="gstin" placeholder="Only if adding/changing" value={form.gstin} invalid={Boolean(fieldErrors.gstin)} onChange={(e) => update("gstin", e.target.value.toUpperCase())} className="uppercase" maxLength={15} />
                </Field>
                <Field label="PAN" htmlFor="pan" error={fieldErrors.pan}>
                  <Input id="pan" placeholder="Only if adding/changing" value={form.pan} invalid={Boolean(fieldErrors.pan)} onChange={(e) => update("pan", e.target.value.toUpperCase())} className="uppercase" maxLength={10} />
                </Field>
                <Field label="Address line 1" htmlFor="address_line1" error={fieldErrors.address_line1} className="sm:col-span-2">
                  <Input id="address_line1" placeholder="Only if changing your address" value={form.address_line1} invalid={Boolean(fieldErrors.address_line1)} onChange={(e) => update("address_line1", e.target.value)} />
                </Field>
                <Field label="Address line 2" htmlFor="address_line2" error={fieldErrors.address_line2} className="sm:col-span-2">
                  <Input id="address_line2" value={form.address_line2} onChange={(e) => update("address_line2", e.target.value)} />
                </Field>
                <Field label="City" htmlFor="city" error={fieldErrors.city}>
                  <Input id="city" value={form.city} onChange={(e) => update("city", e.target.value)} />
                </Field>
                <Field label="State / UT" htmlFor="state" error={fieldErrors.state}>
                  <Select id="state" value={form.state} onChange={(e) => update("state", e.target.value)}>
                    <option value="">Unchanged</option>
                    {(states.data?.items ?? []).map((s) => (
                      <option key={s.code} value={s.name}>{s.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="PIN code" htmlFor="pincode" error={fieldErrors.pincode}>
                  <Input id="pincode" inputMode="numeric" maxLength={6} value={form.pincode} invalid={Boolean(fieldErrors.pincode)} onChange={(e) => update("pincode", e.target.value.replace(/\D/g, ""))} />
                </Field>
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-mist-500">
                <MapPin className="mr-1 inline h-3 w-3" /> Address changes require all related fields (address, city, state, PIN) together.{" "}
                <Building2 className="mx-1 inline h-3 w-3" />
                GSTIN/PAN are checked by format and checksum; business verification requires document review on the{" "}
                <Link href="/vendor/verification" className="link">Verification</Link> page.
              </p>
            </SectionCard>

            <div className="flex justify-end">
              <Button type="submit" size="lg" loading={save.isPending}>
                <Save className="h-4 w-4" /> Save profile
              </Button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
