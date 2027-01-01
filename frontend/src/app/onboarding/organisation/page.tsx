"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Building2 } from "lucide-react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/format";
import { useCategories, useStates } from "@/lib/hooks";
import { BUSINESS_SIZES, ORG_TYPES } from "@/lib/status";
import type { Organisation } from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

const STEPS = ["Organisation", "Post requirements", "Compare & award"];

export default function OrganisationOnboardingPage() {
  return (
    <RequireAuth roles={["buyer"]} allowOnboarding>
      <OrganisationOnboarding />
    </RequireAuth>
  );
}

function OrganisationOnboarding() {
  const { session, refreshMe } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const categories = useCategories();
  const states = useStates();

  const [form, setForm] = useState({
    name: "",
    legal_name: "",
    org_type: "private_limited",
    industry: "",
    business_size: "small",
    gstin: "",
    pan: "",
    description: "",
    address_line1: "",
    address_line2: "",
    city: "",
    district: "",
    state: "",
    pincode: "",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    website: "",
    expected_needs: "",
  });
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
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
    if (session && !session.onboarding.required && session.user.account_type === "buyer") {
      router.replace("/dashboard");
    }
  }, [session, router]);

  const selectedSet = useMemo(() => new Set(categoryIds), [categoryIds]);

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const createOrg = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api<Organisation>("/organisations", { method: "POST", body: payload }),
    onSuccess: async () => {
      toast.success("Organisation created", "Your buyer workspace is ready.");
      await refreshMe();
      router.replace("/dashboard");
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setError(err.message);
      } else {
        setError("Could not create your organisation. Please try again.");
      }
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = "Enter your organisation name";
    if (form.industry.trim().length < 2) errs.industry = "Enter your industry";
    if (form.address_line1.trim().length < 3) errs.address_line1 = "Enter your registered address";
    if (form.city.trim().length < 2) errs.city = "Enter your city";
    if (!form.state) errs.state = "Select a state";
    if (!/^\d{6}$/.test(form.pincode.trim())) errs.pincode = "Enter a valid 6-digit PIN code";
    if (form.contact_name.trim().length < 2) errs.contact_name = "Enter a contact name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) errs.contact_email = "Enter a valid contact email";
    if (form.contact_phone.replace(/\D/g, "").length < 10) errs.contact_phone = "Enter a valid contact phone number";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      org_type: form.org_type,
      industry: form.industry.trim(),
      business_size: form.business_size,
      address_line1: form.address_line1.trim(),
      city: form.city.trim(),
      state: form.state,
      pincode: form.pincode.trim(),
      country: "IN",
      contact_name: form.contact_name.trim(),
      contact_email: form.contact_email.trim(),
      contact_phone: form.contact_phone.trim(),
      category_ids: categoryIds,
    };
    for (const key of ["legal_name", "gstin", "pan", "description", "address_line2", "district", "website", "expected_needs"] as const) {
      const value = form[key].trim();
      if (value) payload[key] = value;
    }
    createOrg.mutate(payload);
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8">
        <div className="flex items-center gap-2">
          {STEPS.map((step, i) => (
            <div key={step} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                  i === 0 ? "bg-gradient-to-br from-brand-500 to-aqua-400 text-white" : "border border-line bg-night-900 text-mist-400",
                )}
              >
                {i + 1}
              </span>
              <span className={cn("hidden text-xs font-semibold sm:inline", i === 0 ? "text-white" : "text-mist-500")}>{step}</span>
              {i < STEPS.length - 1 ? <span className="h-px flex-1 bg-line" /> : null}
            </div>
          ))}
        </div>
        <p className="eyebrow mt-8">Step 1 of 3 · Buyer onboarding</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white">Set up your organisation</h1>
        <p className="mt-2 text-sm leading-relaxed text-mist-400">
          This profile is shown to vendors you invite or who discover your public requirements. Fields marked
          optional can be completed later in Settings.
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
            <Building2 className="h-4 w-4 text-brand-300" />
            <h2 className="font-display text-base font-semibold text-white">Business identity</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organisation name" htmlFor="name" required error={fieldErrors.name} className="sm:col-span-2">
              <Input id="name" placeholder="e.g. Nova Retail India Pvt Ltd" value={form.name} invalid={Boolean(fieldErrors.name)} onChange={(e) => update("name", e.target.value)} />
            </Field>
            <Field label="Legal name" htmlFor="legal_name" error={fieldErrors.legal_name}>
              <Input id="legal_name" placeholder="As on GST / incorporation certificate" value={form.legal_name} invalid={Boolean(fieldErrors.legal_name)} onChange={(e) => update("legal_name", e.target.value)} />
            </Field>
            <Field label="Entity type" htmlFor="org_type" required error={fieldErrors.org_type}>
              <Select id="org_type" value={form.org_type} onChange={(e) => update("org_type", e.target.value)}>
                {ORG_TYPES.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Industry" htmlFor="industry" required error={fieldErrors.industry}>
              <Input id="industry" placeholder="e.g. Retail, Manufacturing, IT" value={form.industry} invalid={Boolean(fieldErrors.industry)} onChange={(e) => update("industry", e.target.value)} />
            </Field>
            <Field label="Business size" htmlFor="business_size" required error={fieldErrors.business_size}>
              <Select id="business_size" value={form.business_size} onChange={(e) => update("business_size", e.target.value)}>
                {BUSINESS_SIZES.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="GSTIN" htmlFor="gstin" error={fieldErrors.gstin} hint="15-character GSTIN, validated with checksum">
              <Input id="gstin" placeholder="27ABCDE1234F1Z5" value={form.gstin} invalid={Boolean(fieldErrors.gstin)} onChange={(e) => update("gstin", e.target.value.toUpperCase())} className="uppercase" maxLength={15} />
            </Field>
            <Field label="PAN" htmlFor="pan" error={fieldErrors.pan} hint="Format ABCDE1234F">
              <Input id="pan" placeholder="ABCDE1234F" value={form.pan} invalid={Boolean(fieldErrors.pan)} onChange={(e) => update("pan", e.target.value.toUpperCase())} className="uppercase" maxLength={10} />
            </Field>
            <Field label="Website" htmlFor="website" error={fieldErrors.website} className="sm:col-span-2">
              <Input id="website" placeholder="https://yourcompany.com" value={form.website} invalid={Boolean(fieldErrors.website)} onChange={(e) => update("website", e.target.value)} />
            </Field>
            <Field label="Brief description" htmlFor="description" error={fieldErrors.description} className="sm:col-span-2">
              <Textarea id="description" placeholder="What your organisation does and the kind of procurement you handle." value={form.description} onChange={(e) => update("description", e.target.value)} />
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
              <Input id="address_line2" placeholder="Landmark, floor, suite" value={form.address_line2} onChange={(e) => update("address_line2", e.target.value)} />
            </Field>
            <Field label="City" htmlFor="city" required error={fieldErrors.city}>
              <Input id="city" placeholder="e.g. Mumbai" value={form.city} invalid={Boolean(fieldErrors.city)} onChange={(e) => update("city", e.target.value)} />
            </Field>
            <Field label="District" htmlFor="district" error={fieldErrors.district}>
              <Input id="district" placeholder="e.g. Mumbai Suburban" value={form.district} onChange={(e) => update("district", e.target.value)} />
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
              <Input id="pincode" inputMode="numeric" maxLength={6} placeholder="400001" value={form.pincode} invalid={Boolean(fieldErrors.pincode)} onChange={(e) => update("pincode", e.target.value.replace(/\D/g, ""))} />
            </Field>
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">Procurement contact</h2>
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
          <div className="mt-5">
            <p className="label">Categories you typically procure <span className="font-normal normal-case tracking-normal text-mist-500">(optional)</span></p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(categories.data?.items ?? []).map((cat) => {
                const active = selectedSet.has(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setCategoryIds((prev) => (prev.includes(cat.id) ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]))
                    }
                    className={cn(
                      "rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition",
                      active
                        ? "border-brand-400/60 bg-brand-500/[0.14] text-white"
                        : "border-line bg-night-900/50 text-mist-300 hover:border-line-strong hover:text-white",
                    )}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>
          <Field label="Expected procurement needs" htmlFor="expected_needs" error={fieldErrors.expected_needs} className="mt-5">
            <Textarea id="expected_needs" placeholder="e.g. Quarterly office furniture, annual housekeeping contract, laptop refresh for 40 employees." value={form.expected_needs} onChange={(e) => update("expected_needs", e.target.value)} />
          </Field>
        </section>

        <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-[11px] leading-relaxed text-mist-500">
            By continuing you confirm you are authorised to create this workspace for your organisation.
          </p>
          <Button type="submit" size="lg" loading={createOrg.isPending} className="shrink-0">
            Create organisation & continue <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}
