"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  BookmarkCheck,
  Building2,
  CheckCircle2,
  MapPin,
  Search,
  SlidersHorizontal,
  Star,
  Store,
} from "lucide-react";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LinkButton,
  Pagination,
  Select,
  SkeletonCards,
  VerifiedBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { cn } from "@/lib/format";
import { useCategories, useStates } from "@/lib/hooks";
import { BUSINESS_TYPES } from "@/lib/status";
import type { VendorListResponse, VendorPublic } from "@/lib/types";
import { useAuth, useToast } from "@/app/providers";

const SORTS = [
  { value: "recommended", label: "Recommended (verified first)" },
  { value: "name", label: "Business name A–Z" },
  { value: "experience", label: "Most experience" },
];

function VendorRating({ vendor }: { vendor: VendorPublic }) {
  if (!vendor.rating || vendor.rating.count === 0 || vendor.rating.average === null) {
    return <span className="text-[11px] text-mist-500">No reviews yet</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200">
      <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
      {vendor.rating.average.toFixed(1)}
      <span className="font-normal text-mist-500">({vendor.rating.count} review{vendor.rating.count === 1 ? "" : "s"})</span>
    </span>
  );
}

export function VendorCard({
  vendor,
  saved,
  onToggleSave,
  saving,
}: {
  vendor: VendorPublic;
  saved?: boolean;
  onToggleSave?: () => void;
  saving?: boolean;
}) {
  const businessType = vendor.business_type ? BUSINESS_TYPES.find((b) => b.value === vendor.business_type)?.label : null;
  const locations = vendor.locations.slice(0, 3);
  return (
    <article className="card card-hover flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/25 to-aqua-400/15 font-display text-base font-bold text-white ring-1 ring-inset ring-white/10">
            {(vendor.display_name || "V").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <Link href={`/vendors/${vendor.id}`} className="font-display text-base font-semibold leading-snug text-white transition hover:text-aqua-200">
              {vendor.display_name}
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <VerifiedBadge verified={vendor.verified} status={vendor.verification_status} />
              {businessType ? <Badge tone="slate">{businessType}</Badge> : null}
            </div>
          </div>
        </div>
        {onToggleSave ? (
          <button
            type="button"
            onClick={onToggleSave}
            disabled={saving}
            aria-label={saved ? "Remove from saved vendors" : "Save vendor"}
            title={saved ? "Saved — click to remove" : "Save vendor for later"}
            className={cn(
              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-50",
              saved
                ? "border-aqua-400/50 bg-aqua-400/15 text-aqua-200"
                : "border-line bg-white/[0.03] text-mist-400 hover:border-line-strong hover:text-white",
            )}
          >
            {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          </button>
        ) : null}
      </div>

      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mist-400">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3 w-3 text-mist-500" />
          {[vendor.city, vendor.state].filter(Boolean).join(", ") || "India"}
        </span>
        {vendor.years_experience !== null && vendor.years_experience !== undefined ? (
          <span>{vendor.years_experience} yrs experience</span>
        ) : null}
        {vendor.completed_orders > 0 ? (
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <CheckCircle2 className="h-3 w-3" /> {vendor.completed_orders} completed order{vendor.completed_orders === 1 ? "" : "s"}
          </span>
        ) : null}
      </p>

      <p className="mt-3 line-clamp-3 flex-1 text-xs leading-relaxed text-mist-300">{vendor.description || "No business description provided yet."}</p>

      {vendor.categories.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {vendor.categories.slice(0, 4).map((c) => (
            <span key={c.id} className="chip bg-white/[0.05] text-mist-300 ring-1 ring-inset ring-white/10">
              {c.name}
            </span>
          ))}
          {vendor.categories.length > 4 ? <span className="chip bg-white/[0.05] text-mist-400 ring-1 ring-inset ring-white/10">+{vendor.categories.length - 4}</span> : null}
        </div>
      ) : null}

      {locations.length > 0 ? (
        <p className="mt-3 text-[11px] text-mist-500">
          <span className="font-semibold text-mist-400">Serves:</span>{" "}
          {locations.map((l) => [l.city, l.state].filter(Boolean).join(", ")).join(" · ")}
          {vendor.locations.length > 3 ? ` +${vendor.locations.length - 3} more` : ""}
        </p>
      ) : null}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
        <VendorRating vendor={vendor} />
        <LinkButton href={`/vendors/${vendor.id}`} variant="secondary" size="sm">
          View profile
        </LinkButton>
      </div>
    </article>
  );
}

export function VendorDirectory({ mode }: { mode: "public" | "buyer" }) {
  const { session } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const states = useStates();
  const isBuyer = mode === "buyer" && session?.user.account_type === "buyer";

  const [tab, setTab] = useState<"all" | "saved">("all");
  const [search, setSearch] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [city, setCity] = useState("");
  const [submittedCity, setSubmittedCity] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sort, setSort] = useState<"recommended" | "name" | "experience">("recommended");
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [pendingCategorySlug, setPendingCategorySlug] = useState("");

  // Deep links from the marketplace landing/search: /vendors?q=chairs&category=office-furniture
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q") ?? "";
    const slug = params.get("category") ?? "";
    if (q) {
      setSearch(q);
      setSubmitted(q);
    }
    if (slug) setPendingCategorySlug(slug);
    if (q || slug) setPage(1);
  }, []);

  useEffect(() => {
    if (!pendingCategorySlug) return;
    const items = categories.data?.items ?? [];
    if (items.length === 0) return;
    const match = items.find((c) => c.slug === pendingCategorySlug);
    if (match) {
      setCategoryId(match.id);
      setPage(1);
    }
    setPendingCategorySlug("");
  }, [pendingCategorySlug, categories.data]);

  const directoryQuery = useQuery({
    queryKey: ["vendors", "directory", { submitted, categoryId, stateCode, submittedCity, verifiedOnly, sort, page }],
    queryFn: () =>
      api<VendorListResponse>(
        `/vendors${qs({
          q: submitted || undefined,
          category_id: categoryId || undefined,
          state: stateCode || undefined,
          city: submittedCity || undefined,
          verified_only: verifiedOnly || undefined,
          sort,
          page,
          page_size: 12,
        })}`,
      ),
    enabled: tab === "all",
    placeholderData: (prev) => prev,
  });

  // Load the saved list for every signed-in buyer so bookmark state is accurate on both tabs.
  const savedQuery = useQuery({
    queryKey: ["vendors", "saved"],
    queryFn: () => api<{ items: VendorPublic[]; total: number }>("/vendors/saved"),
    enabled: isBuyer,
  });
  const savedSet = new Set((savedQuery.data?.items ?? []).map((v) => v.id));

  const toggleSave = useMutation({
    mutationFn: ({ vendorId, save }: { vendorId: string; save: boolean; name: string }) =>
      api(`/vendors/${vendorId}/save`, { method: save ? "POST" : "DELETE" }),
    onSuccess: (_, vars) => {
      toast.success(vars.save ? "Vendor saved" : "Vendor removed", vars.save ? `${vars.name} was added to your saved vendors.` : `${vars.name} was removed from your saved vendors.`);
      queryClient.invalidateQueries({ queryKey: ["vendors", "saved"] });
      queryClient.invalidateQueries({ queryKey: ["vendors", "directory"] });
    },
    onError: (err) => toast.error("Could not update saved vendors", errorMessage(err)),
  });

  function runSearch() {
    setSubmitted(search.trim());
    setSubmittedCity(city.trim());
    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    setSubmitted("");
    setCategoryId("");
    setStateCode("");
    setCity("");
    setSubmittedCity("");
    setVerifiedOnly(false);
    setSort("recommended");
    setPage(1);
  }

  const hasFilters = Boolean(submitted || categoryId || stateCode || submittedCity || verifiedOnly);

  const savedItems = (savedQuery.data?.items ?? []).filter((v) => {
    if (verifiedOnly && !v.verified) return false;
    if (categoryId && !v.categories.some((c) => c.id === categoryId)) return false;
    if (stateCode) {
      if (!v.locations.some((l) => l.state_code === stateCode)) return false;
    }
    const needle = submitted.toLowerCase();
    if (needle) {
      const hay = `${v.display_name} ${v.description ?? ""} ${v.categories.map((c) => c.name).join(" ")}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  return (
    <div>
      {/* Search & filters */}
      <div className="card mb-6 space-y-3 p-4">
        <div className="grid gap-2 md:grid-cols-[1fr_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") runSearch();
              }}
              placeholder="Search by business name, capability or keyword"
              className="pl-9"
              aria-label="Search vendors"
            />
          </div>
          <Button onClick={runSearch}>
            <Search className="h-4 w-4" /> Search
          </Button>
          <Button variant="secondary" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
            <SlidersHorizontal className="h-4 w-4" /> Filters{hasFilters ? " •" : ""}
          </Button>
        </div>

        <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-5", !showFilters && "hidden lg:grid")}>
          <Field label="Category" htmlFor="vd-category">
            <Select
              id="vd-category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All categories</option>
              {(categories.data?.items ?? [])
                .slice()
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Serviceable state" htmlFor="vd-state">
            <Select
              id="vd-state"
              value={stateCode}
              onChange={(e) => {
                setStateCode(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All states</option>
              {(states.data?.items ?? []).map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="City" htmlFor="vd-city">
            <Input
              id="vd-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") runSearch();
              }}
              placeholder="e.g. Pune"
            />
          </Field>
          <Field label="Sort by" htmlFor="vd-sort">
            <Select
              id="vd-sort"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as typeof sort);
                setPage(1);
              }}
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                setVerifiedOnly((v) => !v);
                setPage(1);
              }}
              aria-pressed={verifiedOnly}
              className={cn(
                "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition",
                verifiedOnly
                  ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                  : "border-line bg-night-900/50 text-mist-300 hover:border-line-strong hover:text-white",
              )}
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Verified only
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {isBuyer ? (
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setTab("all")}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                  tab === "all" ? "border-brand-400/60 bg-brand-500/20 text-white" : "border-line bg-white/[0.03] text-mist-300 hover:text-white",
                )}
              >
                All vendors
              </button>
              <button
                type="button"
                onClick={() => setTab("saved")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                  tab === "saved" ? "border-brand-400/60 bg-brand-500/20 text-white" : "border-line bg-white/[0.03] text-mist-300 hover:text-white",
                )}
              >
                <Bookmark className="h-3 w-3" /> Saved vendors
                {(savedQuery.data?.total ?? 0) > 0 ? <span className="text-[10px] text-mist-400">{savedQuery.data?.total}</span> : null}
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-mist-500">Vendor verification reflects document review by ONVORA admins. It is not a quality rating or performance guarantee.</p>
          )}
          {hasFilters ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {/* Results */}
      {tab === "all" ? (
        directoryQuery.isLoading ? (
          <SkeletonCards count={6} />
        ) : directoryQuery.isError ? (
          <ErrorState message={errorMessage(directoryQuery.error)} onRetry={() => directoryQuery.refetch()} />
        ) : (directoryQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyState
            icon={<Store className="h-5 w-5" />}
            title={hasFilters ? "No vendors match these filters" : "No vendors listed yet"}
            description={
              hasFilters
                ? "Try a different category, location or keyword, or clear the filters to see all listed businesses."
                : "Registered vendors appear here once they complete their business profile."
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <p className="mb-3 text-xs text-mist-400">
              Showing {directoryQuery.data?.items.length} of {directoryQuery.data?.total} vendor{directoryQuery.data?.total === 1 ? "" : "s"}
            </p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {directoryQuery.data?.items.map((vendor) => (
                <VendorCard
                  key={vendor.id}
                  vendor={vendor}
                  saved={isBuyer ? savedSet.has(vendor.id) : undefined}
                  saving={toggleSave.isPending && toggleSave.variables?.vendorId === vendor.id}
                  onToggleSave={
                    isBuyer
                      ? () => toggleSave.mutate({ vendorId: vendor.id, save: !savedSet.has(vendor.id), name: vendor.display_name })
                      : undefined
                  }
                />
              ))}
            </div>
            {directoryQuery.data ? (
              <Pagination page={directoryQuery.data.page} pageSize={directoryQuery.data.page_size} total={directoryQuery.data.total} onPage={setPage} />
            ) : null}
          </>
        )
      ) : savedQuery.isLoading ? (
        <SkeletonCards count={3} />
      ) : savedQuery.isError ? (
        <ErrorState message={errorMessage(savedQuery.error)} onRetry={() => savedQuery.refetch()} />
      ) : (savedQuery.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Bookmark className="h-5 w-5" />}
          title="No saved vendors yet"
          description="Tap the bookmark icon on any vendor card to shortlist businesses your team is considering for future requirements."
          action={
            <Button variant="secondary" size="sm" onClick={() => setTab("all")}>
              Browse all vendors
            </Button>
          }
        />
      ) : savedItems.length === 0 ? (
        <EmptyState
          icon={<Bookmark className="h-5 w-5" />}
          title="No saved vendors match these filters"
          description="Adjust the search or filters above, or switch back to all vendors."
          action={
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {savedItems.map((vendor) => (
            <VendorCard
              key={vendor.id}
              vendor={vendor}
              saved={savedSet.has(vendor.id)}
              saving={toggleSave.isPending && toggleSave.variables?.vendorId === vendor.id}
              onToggleSave={() => toggleSave.mutate({ vendorId: vendor.id, save: false, name: vendor.display_name })}
            />
          ))}
        </div>
      )}

      {!isBuyer && mode === "buyer" ? (
        <p className="mt-6 rounded-xl border border-line bg-night-900/40 px-4 py-3 text-xs text-mist-400">
          <Building2 className="mr-1.5 inline h-3.5 w-3.5" /> You are viewing the public directory. Sign in with a buyer account to save vendors.
        </p>
      ) : null}
      {mode === "public" && session?.user.account_type === "buyer" ? (
        <p className="mt-6 text-center text-xs text-mist-500">
          Tip: open <Link href="/find-vendors" className="font-semibold text-aqua-300 hover:text-aqua-200">Find Vendors</Link> in your workspace to save shortlists and invite vendors to requirements.
        </p>
      ) : null}
    </div>
  );
}
