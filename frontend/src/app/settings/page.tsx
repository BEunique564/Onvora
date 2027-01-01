"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  KeyRound,
  Library,
  Mail,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  CopyButton,
  ErrorState,
  Field,
  Input,
  LinkButton,
  LoadingBlock,
  PageHeader,
  SectionCard,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
} from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn, formatDate } from "@/lib/format";
import { useCategories, useStates } from "@/lib/hooks";
import { BUSINESS_SIZES, ORG_TYPES, statusLabel } from "@/lib/status";
import type {
  MembersResponse,
  OrgInvitation,
  OrgMember,
  Organisation,
  SessionPayload,
  VendorMe,
} from "@/lib/types";
import { RequireAuth, useAuth, useToast } from "@/app/providers";

export default function SettingsPage() {
  return (
    <RequireAuth roles={["buyer", "vendor"]}>
      <AppShell>
        <SettingsView />
      </AppShell>
    </RequireAuth>
  );
}

function SettingsView() {
  const { session } = useAuth();
  const isBuyer = session?.user.account_type === "buyer";
  const [tab, setTab] = useState("profile");

  const tabs = isBuyer
    ? [
        { key: "profile", label: "Profile" },
        { key: "security", label: "Security" },
        { key: "organisation", label: "Organisation" },
        { key: "team", label: "Team & access" },
      ]
    : [
        { key: "profile", label: "Profile" },
        { key: "security", label: "Security" },
        { key: "business", label: "Business workspace" },
      ];

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description={
          isBuyer
            ? "Manage your personal profile, sign-in security, organisation details and team access."
            : "Manage your personal profile and sign-in security. Update your business profile, catalogue and verification from the vendor workspace."
        }
      />
      <Tabs className="mb-6" tabs={tabs} value={tab} onChange={setTab} />
      {tab === "profile" ? <ProfileSection /> : null}
      {tab === "security" ? <SecuritySection /> : null}
      {isBuyer && tab === "organisation" ? <OrganisationSection /> : null}
      {isBuyer && tab === "team" ? <TeamSection /> : null}
      {!isBuyer && tab === "business" ? <VendorBusinessSection /> : null}
    </div>
  );
}

// ------------------------------------------------------------------ profile
function ProfileSection() {
  const { session, setSession } = useAuth();
  const toast = useToast();
  const [fullName, setFullName] = useState(session?.user.full_name ?? "");
  const [phone, setPhone] = useState(session?.user.phone ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { full_name: string; phone: string }) =>
      api<SessionPayload>("/auth/me", { method: "PATCH", body: payload }),
    onSuccess: (data) => {
      setSession(data);
      setFieldErrors({});
      setError(null);
      toast.success("Profile updated", "Your personal details have been saved.");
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
    if (fullName.trim().length < 2) errs.full_name = "Enter your full name (at least 2 characters).";
    if (phone.trim() && phone.replace(/\D/g, "").length < 10) errs.phone = "Enter a valid 10-digit mobile number.";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setError(null);
    mutation.mutate({ full_name: fullName.trim(), phone: phone.trim() });
  }

  if (!session) return null;

  return (
    <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
      <SectionCard title="Personal profile" description="Your name and contact number appear on activity you record across ONVORA.">
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="profile-full-name" required error={fieldErrors.full_name}>
              <Input
                id="profile-full-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
                maxLength={120}
                invalid={Boolean(fieldErrors.full_name)}
              />
            </Field>
            <Field label="Mobile number" htmlFor="profile-phone" error={fieldErrors.phone} hint="10-digit Indian mobile number. Shown to counterparties when you interact with them.">
              <Input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                placeholder="98765 43210"
                invalid={Boolean(fieldErrors.phone)}
              />
            </Field>
          </div>
          <Field label="Email address" htmlFor="profile-email" hint="Email is used to sign in and cannot be changed from settings.">
            <Input id="profile-email" value={session.user.email} disabled readOnly />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" loading={mutation.isPending}>
              Save profile
            </Button>
          </div>
        </form>
      </SectionCard>

      <div className="space-y-6">
        <SectionCard title="Account overview">
          <div className="flex items-center gap-3.5">
            <Avatar name={session.user.full_name} size="lg" />
            <div className="min-w-0">
              <p className="font-display text-base font-semibold text-white">{session.user.full_name}</p>
              <p className="truncate text-xs text-mist-400">{session.user.email}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Badge tone={session.user.account_type === "buyer" ? "aqua" : "brand"}>{statusLabel(session.user.account_type)} account</Badge>
                {session.organisation ? <Badge tone="slate">{statusLabel(session.organisation.role)}</Badge> : null}
              </div>
            </div>
          </div>
          <dl className="mt-4 space-y-2 border-t border-line pt-3 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-mist-500">Account created</dt>
              <dd className="text-mist-200">{formatDate(session.user.created_at)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-mist-500">Last sign-in</dt>
              <dd className="text-mist-200">{session.user.last_login_at ? formatDate(session.user.last_login_at, true) : "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-mist-500">Email verified</dt>
              <dd className="text-mist-200">{session.user.email_verified ? "Yes" : "Not verified"}</dd>
            </div>
          </dl>
        </SectionCard>
        <Alert tone="info" title="Your data on ONVORA">
          Only information you provide is shown. ONVORA never invents ratings, verification badges or business metrics — reviews and verified status appear only
          after real completed orders and document review.
        </Alert>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ security
function SecuritySection() {
  const { setSession } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { current_password: string; new_password: string }) =>
      api<{ ok: boolean }>("/auth/me/password", { method: "POST", body: payload }),
    onSuccess: () => {
      toast.success("Password changed", "For your security every session was signed out. Sign in again with your new password.");
      setSession(null);
      router.replace("/login");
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
    if (!current) errs.current_password = "Enter your current password.";
    if (next.length < 10) errs.new_password = "Password must be at least 10 characters long.";
    else if (!/[A-Z]/.test(next)) errs.new_password = "Password must include an uppercase letter.";
    else if (!/[a-z]/.test(next)) errs.new_password = "Password must include a lowercase letter.";
    else if (!/[0-9]/.test(next)) errs.new_password = "Password must include a number.";
    else if (next === current) errs.new_password = "Choose a password different from your current one.";
    if (confirm !== next) errs.confirm = "Passwords do not match.";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setError(null);
    mutation.mutate({ current_password: current, new_password: next });
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
      <SectionCard title="Change password" description="Choose a strong password you do not use on other sites.">
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Field label="Current password" htmlFor="pw-current" required error={fieldErrors.current_password}>
            <Input
              id="pw-current"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              invalid={Boolean(fieldErrors.current_password)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="New password"
              htmlFor="pw-new"
              required
              error={fieldErrors.new_password}
              hint="At least 10 characters with an uppercase letter, a lowercase letter and a number."
            >
              <Input
                id="pw-new"
                type="password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
                invalid={Boolean(fieldErrors.new_password)}
              />
            </Field>
            <Field label="Confirm new password" htmlFor="pw-confirm" required error={fieldErrors.confirm}>
              <Input
                id="pw-confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                invalid={Boolean(fieldErrors.confirm)}
              />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={mutation.isPending}>
              <KeyRound className="h-4 w-4" /> Update password
            </Button>
          </div>
        </form>
      </SectionCard>
      <Alert tone="warning" title="Changing your password signs you out">
        All active sessions on every device are revoked, including this one. You will be taken to the sign-in page to log in again with your new password.
      </Alert>
    </div>
  );
}

// ------------------------------------------------------------------ organisation
function OrganisationSection() {
  const query = useQuery({
    queryKey: ["organisation", "me"],
    queryFn: () => api<Organisation>("/organisations/me"),
  });
  if (query.isLoading) return <LoadingBlock label="Loading organisation…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Organisation not found."} onRetry={() => query.refetch()} />;
  }
  return <OrgForm key={query.data.id} org={query.data} />;
}

function OrgForm({ org }: { org: Organisation }) {
  const { refreshMe } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const states = useStates();
  const canEdit = org.my_role === "org_admin";

  const [form, setForm] = useState({
    name: org.name ?? "",
    legal_name: org.legal_name ?? "",
    industry: org.industry ?? "",
    business_size: org.business_size ?? "small",
    description: org.description ?? "",
    gstin: org.gstin ?? "",
    website: org.website ?? "",
    contact_name: org.contact_name ?? "",
    contact_email: org.contact_email ?? "",
    contact_phone: org.contact_phone ?? "",
    address_line1: org.address_line1 ?? "",
    address_line2: org.address_line2 ?? "",
    city: org.city ?? "",
    district: org.district ?? "",
    state: org.state ?? "",
    pincode: org.pincode ?? "",
  });
  const [categoryIds, setCategoryIds] = useState<string[]>(org.category_ids ?? []);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(categoryIds), [categoryIds]);
  const stateOptions = useMemo(() => {
    const items = (states.data?.items ?? []).map((s) => s.name);
    return form.state && !items.includes(form.state) ? [form.state, ...items] : items;
  }, [states.data, form.state]);

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const mutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api<Organisation>("/organisations/me", { method: "PATCH", body: payload }),
    onSuccess: async () => {
      toast.success("Organisation updated", "Your organisation profile has been saved.");
      setError(null);
      setFieldErrors({});
      await refreshMe();
      queryClient.invalidateQueries({ queryKey: ["organisation", "me"] });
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
    if (!canEdit) return;
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = "Enter your organisation name.";
    if (form.industry.trim().length < 2) errs.industry = "Enter your industry.";
    if (form.address_line1.trim().length < 3) errs.address_line1 = "Enter your registered address.";
    if (form.city.trim().length < 2) errs.city = "Enter your city.";
    if (!form.state) errs.state = "Select a state.";
    if (!/^\d{6}$/.test(form.pincode.trim())) errs.pincode = "Enter a valid 6-digit PIN code.";
    if (form.contact_name.trim().length < 2) errs.contact_name = "Enter a contact name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) errs.contact_email = "Enter a valid contact email.";
    if (form.contact_phone.replace(/\D/g, "").length < 10) errs.contact_phone = "Enter a valid contact phone number.";
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setError(null);
    const optional = (value: string) => value.trim() || null;
    mutation.mutate({
      name: form.name.trim(),
      legal_name: optional(form.legal_name),
      industry: form.industry.trim(),
      business_size: form.business_size,
      description: optional(form.description),
      gstin: optional(form.gstin),
      website: optional(form.website),
      contact_name: form.contact_name.trim(),
      contact_email: form.contact_email.trim(),
      contact_phone: form.contact_phone.trim(),
      address_line1: form.address_line1.trim(),
      address_line2: optional(form.address_line2),
      city: form.city.trim(),
      district: optional(form.district),
      state: form.state,
      pincode: form.pincode.trim(),
      category_ids: categoryIds,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {!canEdit ? (
        <Alert tone="info" title="Read-only view">
          Only organisation administrators can edit these details or manage team access. You can still view the organisation profile here.
        </Alert>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <SectionCard title="Business identity" description="How your organisation is identified to vendors on requirements and purchase orders.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Organisation name" htmlFor="org-name" required error={fieldErrors.name}>
            <Input id="org-name" value={form.name} onChange={(e) => update("name", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.name)} maxLength={180} />
          </Field>
          <Field label="Legal name" htmlFor="org-legal" error={fieldErrors.legal_name}>
            <Input id="org-legal" value={form.legal_name} onChange={(e) => update("legal_name", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.legal_name)} maxLength={220} />
          </Field>
          <Field label="Organisation type" htmlFor="org-type" required>
            <Select id="org-type" value={org.org_type} disabled>
              {ORG_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Industry" htmlFor="org-industry" required error={fieldErrors.industry}>
            <Input id="org-industry" value={form.industry} onChange={(e) => update("industry", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.industry)} maxLength={120} />
          </Field>
          <Field label="Business size" htmlFor="org-size" required>
            <Select id="org-size" value={form.business_size} onChange={(e) => update("business_size", e.target.value)} disabled={!canEdit}>
              {BUSINESS_SIZES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="GSTIN" htmlFor="org-gstin" error={fieldErrors.gstin} hint="15-character GST identification number. Optional.">
            <Input id="org-gstin" value={form.gstin} onChange={(e) => update("gstin", e.target.value.toUpperCase())} disabled={!canEdit} invalid={Boolean(fieldErrors.gstin)} maxLength={15} placeholder="e.g. 27ABCDE1234F1Z5" />
          </Field>
          <Field label="Website" htmlFor="org-website" error={fieldErrors.website}>
            <Input id="org-website" value={form.website} onChange={(e) => update("website", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.website)} maxLength={255} placeholder="https://example.com" />
          </Field>
          <Field label="About your organisation" htmlFor="org-description" error={fieldErrors.description} className="sm:col-span-2">
            <Textarea id="org-description" rows={3} value={form.description} onChange={(e) => update("description", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.description)} maxLength={2000} placeholder="Brief description of what your organisation does and what you typically procure." />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Registered address" description="Used on purchase orders and contracts.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Address line 1" htmlFor="org-addr1" required error={fieldErrors.address_line1} className="sm:col-span-2">
            <Input id="org-addr1" value={form.address_line1} onChange={(e) => update("address_line1", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.address_line1)} maxLength={220} />
          </Field>
          <Field label="Address line 2" htmlFor="org-addr2" error={fieldErrors.address_line2} className="sm:col-span-2">
            <Input id="org-addr2" value={form.address_line2} onChange={(e) => update("address_line2", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.address_line2)} maxLength={220} />
          </Field>
          <Field label="City" htmlFor="org-city" required error={fieldErrors.city}>
            <Input id="org-city" value={form.city} onChange={(e) => update("city", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.city)} maxLength={100} />
          </Field>
          <Field label="District" htmlFor="org-district" error={fieldErrors.district}>
            <Input id="org-district" value={form.district} onChange={(e) => update("district", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.district)} maxLength={100} />
          </Field>
          <Field label="State / union territory" htmlFor="org-state" required error={fieldErrors.state}>
            <Select id="org-state" value={form.state} onChange={(e) => update("state", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.state)}>
              <option value="">Select a state</option>
              {stateOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="PIN code" htmlFor="org-pincode" required error={fieldErrors.pincode}>
            <Input id="org-pincode" value={form.pincode} onChange={(e) => update("pincode", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.pincode)} maxLength={6} inputMode="numeric" />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Procurement contact" description="The person vendors and ONVORA support should reach about this organisation.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Contact name" htmlFor="org-contact-name" required error={fieldErrors.contact_name}>
            <Input id="org-contact-name" value={form.contact_name} onChange={(e) => update("contact_name", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.contact_name)} maxLength={120} />
          </Field>
          <Field label="Contact email" htmlFor="org-contact-email" required error={fieldErrors.contact_email}>
            <Input id="org-contact-email" type="email" value={form.contact_email} onChange={(e) => update("contact_email", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.contact_email)} maxLength={255} />
          </Field>
          <Field label="Contact phone" htmlFor="org-contact-phone" required error={fieldErrors.contact_phone}>
            <Input id="org-contact-phone" type="tel" value={form.contact_phone} onChange={(e) => update("contact_phone", e.target.value)} disabled={!canEdit} invalid={Boolean(fieldErrors.contact_phone)} />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Categories you procure" description="Used to personalise vendor recommendations and category insights. Select all that apply.">
        {categories.isLoading ? (
          <LoadingBlock label="Loading categories…" className="py-6" />
        ) : (
          <div className="flex flex-wrap gap-2">
            {(categories.data?.items ?? []).map((category) => {
              const active = selectedSet.has(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  disabled={!canEdit}
                  aria-pressed={active}
                  onClick={() =>
                    setCategoryIds((prev) => (prev.includes(category.id) ? prev.filter((id) => id !== category.id) : [...prev, category.id]))
                  }
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60",
                    active
                      ? "border-brand-400/60 bg-brand-500/20 text-white"
                      : "border-line bg-white/[0.03] text-mist-300 hover:border-line-strong hover:text-white",
                  )}
                >
                  {category.name}
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>

      {canEdit ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <p className="mr-auto text-[11px] text-mist-500">Changes are recorded in the audit log with your name and timestamp.</p>
          <Button type="submit" loading={mutation.isPending}>
            Save organisation
          </Button>
        </div>
      ) : null}
    </form>
  );
}

// ------------------------------------------------------------------ team
function TeamSection() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"org_member" | "org_admin">("org_member");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<OrgMember | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<OrgInvitation | null>(null);

  const query = useQuery({
    queryKey: ["organisation", "members"],
    queryFn: () => api<MembersResponse>("/organisations/me/members"),
  });
  const data = query.data;
  const isAdmin = data?.my_role === "org_admin";

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["organisation", "members"] });
  }

  const invite = useMutation({
    mutationFn: (payload: { email: string; role: string }) =>
      api<{ invitation: OrgInvitation; invite_link?: string }>("/organisations/me/invitations", { method: "POST", body: payload }),
    onSuccess: (res) => {
      setInviteLink(res.invite_link ?? null);
      setEmail("");
      setInviteError(null);
      toast.success("Invitation created", `An invitation was created for ${res.invitation.email}. It expires in 7 days.`);
      invalidate();
    },
    onError: (err) => setInviteError(errorMessage(err)),
  });

  const changeRole = useMutation({
    mutationFn: ({ memberId, role: newRole }: { memberId: string; role: string }) =>
      api<OrgMember>(`/organisations/me/members/${memberId}`, { method: "PATCH", body: { role: newRole } }),
    onSuccess: () => {
      toast.success("Role updated", "The team member's access level has been changed.");
      invalidate();
    },
    onError: (err) => {
      toast.error("Could not change role", errorMessage(err));
      invalidate();
    },
  });

  const removeMember = useMutation({
    mutationFn: (memberId: string) => api(`/organisations/me/members/${memberId}`, { method: "DELETE" }),
    onSuccess: () => {
      setRemoveTarget(null);
      toast.success("Member removed", "They no longer have access to your organisation's workspace.");
      invalidate();
    },
    onError: (err) => {
      setRemoveTarget(null);
      toast.error("Could not remove member", errorMessage(err));
    },
  });

  const revokeInvitation = useMutation({
    mutationFn: (invitationId: string) => api(`/organisations/me/invitations/${invitationId}`, { method: "DELETE" }),
    onSuccess: () => {
      setRevokeTarget(null);
      toast.success("Invitation revoked");
      invalidate();
    },
    onError: (err) => {
      setRevokeTarget(null);
      toast.error("Could not revoke invitation", errorMessage(err));
    },
  });

  if (query.isLoading) return <LoadingBlock label="Loading team…" />;
  if (query.isError || !data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Team not available."} onRetry={() => query.refetch()} />;
  }

  function submitInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setInviteError("Enter a valid email address.");
      return;
    }
    setInviteError(null);
    invite.mutate({ email: email.trim(), role });
  }

  return (
    <div className="space-y-6">
      {!isAdmin ? (
        <Alert tone="info" title="You are a team member">
          Only organisation administrators can invite people, change roles or remove members. Ask an administrator if you need a change.
        </Alert>
      ) : null}

      {/* Members */}
      <SectionCard
        title="Team members"
        description="People who can access your organisation's workspace. Roles decide who can edit the organisation, confirm milestones and record payments."
        action={<Badge tone="slate">{data.items.length} member{data.items.length === 1 ? "" : "s"}</Badge>}
      >
        <div className="space-y-3">
          {data.items.map((member) => (
            <article key={member.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-night-900/40 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={member.full_name} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display text-sm font-semibold text-white">{member.full_name}</p>
                    {member.is_self ? <Badge tone="brand">You</Badge> : null}
                    <Badge tone={member.role === "org_admin" ? "brand" : "slate"}>{statusLabel(member.role)}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-mist-400">
                    {member.email}
                    {member.phone ? ` · ${member.phone}` : ""}
                  </p>
                  <p className="mt-0.5 text-[11px] text-mist-500">
                    Joined {formatDate(member.joined_at)}
                    {member.last_login_at ? ` · Last active ${formatDate(member.last_login_at)}` : " · Never signed in"}
                  </p>
                </div>
              </div>
              {isAdmin && !member.is_self ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Select
                    aria-label={`Role for ${member.full_name}`}
                    value={member.role}
                    disabled={changeRole.isPending}
                    onChange={(e) => changeRole.mutate({ memberId: member.id, role: e.target.value })}
                    className="h-9 w-40 py-1.5 text-xs"
                  >
                    <option value="org_admin">Org Admin</option>
                    <option value="org_member">Member</option>
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-rose-300 hover:bg-rose-500/10"
                    onClick={() => setRemoveTarget(member)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </Button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
        <p className="mt-4 text-[11px] leading-relaxed text-mist-500">
          Organisation administrators can manage the profile, invite or remove members, confirm delivery milestones and record payments. Members can draft and
          publish requirements, invite vendors and negotiate quotations.
        </p>
      </SectionCard>

      {/* Invite */}
      {isAdmin ? (
        <SectionCard
          title="Invite a team member"
          description="Send access to a colleague. They must register or sign in with the invited email address to accept."
        >
          <form onSubmit={submitInvite} className="space-y-4" noValidate>
            {inviteError ? <Alert tone="danger">{inviteError}</Alert> : null}
            {inviteLink ? (
              <Alert tone="success" title="Invitation created">
                <p className="text-xs text-mist-200">
                  Share this single-use link securely with the invited colleague. In production the link is delivered by email; in this demo/development
                  deployment email delivery is not configured, so copy it from here. It expires in 7 days.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-lg border border-line bg-black/30 px-3 py-2 text-[11px] text-aqua-200">{inviteLink}</code>
                  <CopyButton text={inviteLink} label="Copy link" />
                </div>
              </Alert>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-[1.6fr_1fr_auto] sm:items-end">
              <Field label="Email address" htmlFor="invite-email" required>
                <Input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  autoComplete="off"
                />
              </Field>
              <Field label="Role" htmlFor="invite-role" required>
                <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as "org_member" | "org_admin")}>
                  <option value="org_member">Member</option>
                  <option value="org_admin">Org Admin</option>
                </Select>
              </Field>
              <Button type="submit" loading={invite.isPending}>
                <UserPlus className="h-4 w-4" /> Send invite
              </Button>
            </div>
            <p className="text-[11px] leading-relaxed text-mist-500">
              Invitations are single-use, bound to the invited email address and expire after 7 days. Revoke an invitation below if it was sent by mistake.
            </p>
          </form>
        </SectionCard>
      ) : null}

      {/* Pending invitations */}
      {isAdmin ? (
        <SectionCard
          title="Pending invitations"
          description="Invitations that have not been accepted yet."
          action={<Badge tone={data.invitations.length > 0 ? "amber" : "slate"}>{data.invitations.length} pending</Badge>}
        >
          {data.invitations.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-mist-500">No pending invitations.</p>
          ) : (
            <div className="space-y-2.5">
              {data.invitations.map((inv) => (
                <div key={inv.id} className="flex flex-col gap-3 rounded-xl border border-line bg-night-900/40 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Mail className="h-3.5 w-3.5 text-mist-500" />
                      <p className="truncate text-sm font-medium text-mist-100">{inv.email}</p>
                      <Badge tone={inv.role === "org_admin" ? "brand" : "slate"}>{statusLabel(inv.role)}</Badge>
                      <StatusBadge status={inv.status} />
                    </div>
                    <p className="mt-1 text-[11px] text-mist-500">
                      Invited {formatDate(inv.created_at, true)}
                      {inv.invited_by_name ? ` by ${inv.invited_by_name}` : ""}
                      {inv.expires_at ? ` · expires ${formatDate(inv.expires_at, true)}` : ""}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" className="shrink-0 text-rose-300 hover:bg-rose-500/10" onClick={() => setRevokeTarget(inv)}>
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      ) : null}

      <div className="flex items-start gap-3 rounded-xl border border-line bg-night-900/40 px-4 py-3 text-[11px] leading-relaxed text-mist-500">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" />
        <span>
          Access is enforced on the server for every request: roles are read from the database, never from the browser. Team changes are written to the audit log.
        </span>
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && removeMember.mutate(removeTarget.id)}
        title="Remove team member?"
        description={
          removeTarget ? (
            <>
              <strong className="text-white">{removeTarget.full_name}</strong> ({removeTarget.email}) will immediately lose access to your organisation&apos;s
              requirements, quotes and orders. Their past actions remain in the audit log.
            </>
          ) : null
        }
        confirmLabel="Remove member"
        loading={removeMember.isPending}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => revokeTarget && revokeInvitation.mutate(revokeTarget.id)}
        title="Revoke invitation?"
        description={revokeTarget ? `The invitation for ${revokeTarget.email} will be cancelled and its link will stop working immediately.` : null}
        confirmLabel="Revoke invitation"
        loading={revokeInvitation.isPending}
      />
    </div>
  );
}

// ------------------------------------------------------------------ vendor business
function VendorBusinessSection() {
  const { session } = useAuth();
  const vendorQuery = useQuery({
    queryKey: ["vendor", "me"],
    queryFn: () => api<VendorMe>("/vendors/me"),
  });
  const vendor = vendorQuery.data;

  const links = [
    {
      href: "/vendor/profile",
      title: "Vendor profile",
      description: "Business description, categories, service locations and capabilities seen by buyers.",
      icon: Building2,
    },
    {
      href: "/vendor/catalogue",
      title: "Catalogue",
      description: "List the products and services you offer with indicative pricing for buyer discovery.",
      icon: Library,
    },
    {
      href: "/vendor/verification",
      title: "Verification",
      description: "Submit business documents for ONVORA admin review and track your verification status.",
      icon: BadgeCheck,
    },
  ];

  return (
    <div className="space-y-6">
      <SectionCard title="Workspace summary">
        {vendorQuery.isLoading ? (
          <LoadingBlock label="Loading vendor profile…" className="py-6" />
        ) : vendorQuery.isError ? (
          <ErrorState message={errorMessage(vendorQuery.error)} onRetry={() => vendorQuery.refetch()} />
        ) : vendor ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-lg font-semibold text-white">{vendor.display_name}</p>
                <StatusBadge status={vendor.verification_status} />
              </div>
              <p className="mt-1 text-xs text-mist-400">
                {[vendor.city, vendor.state].filter(Boolean).join(", ") || "Location not set"} · {vendor.categories.length} categor
                {vendor.categories.length === 1 ? "y" : "ies"} · {vendor.catalogue.length} catalogue item{vendor.catalogue.length === 1 ? "" : "s"}
              </p>
              <p className="mt-1 text-[11px] text-mist-500">
                Signed in as {session?.user.full_name} ({session?.vendor?.role ? statusLabel(session.vendor.role) : "vendor"})
              </p>
            </div>
            <LinkButton href="/vendor/profile" variant="secondary" size="sm">
              Open vendor profile
            </LinkButton>
          </div>
        ) : null}
      </SectionCard>

      <div className="grid gap-4 md:grid-cols-3">
        {links.map((link) => (
          <Link key={link.href} href={link.href} className="card card-hover group p-5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/15 text-brand-200">
              <link.icon className="h-5 w-5" />
            </span>
            <h2 className="mt-3 flex items-center gap-1.5 font-display text-base font-semibold text-white">
              {link.title}
              <ArrowRight className="h-3.5 w-3.5 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-mist-400">{link.description}</p>
          </Link>
        ))}
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-line bg-night-900/40 px-4 py-3 text-[11px] leading-relaxed text-mist-500">
        <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" />
        <span>
          The personal profile above is your sign-in identity. Business details — name, GSTIN, contact information, catalogue and verification documents — are
          managed from the vendor workspace links above so buyers always see your latest business information.
        </span>
      </div>
    </div>
  );
}
