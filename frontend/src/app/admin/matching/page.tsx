"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, RotateCcw, Save, Scale, SlidersHorizontal } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  SectionCard,
  Select,
  Tabs,
} from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn, formatDate } from "@/lib/format";
import { useCategories } from "@/lib/hooks";
import type { MatchingWeightsResponse } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

const WEIGHT_KEYS = ["category", "specification", "location", "price", "delivery", "reliability"] as const;

export default function AdminMatchingWeightsPage() {
  return (
    <RequireAuth roles={["admin"]}>
      <AppShell>
        <MatchingWeightsView />
      </AppShell>
    </RequireAuth>
  );
}

function MatchingWeightsView() {
  const [tab, setTab] = useState<"default" | "category">("default");
  const [selectedCategoryId, setSelectedCategoryId] = useState("");

  const query = useQuery({
    queryKey: ["admin", "matching-weights"],
    queryFn: () => api<MatchingWeightsResponse>("/admin/matching-weights"),
  });
  const categories = useCategories();

  if (query.isLoading) return <LoadingBlock label="Loading matching weights…" />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.isError ? errorMessage(query.error) : "Matching weights unavailable."} onRetry={() => query.refetch()} />;
  }
  const data = query.data;
  const factorMap = new Map(data.factors.map((f) => [f.key, f]));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Matching Weights"
        description="Tune how vendor recommendations are scored for each requirement. Weights are relative importance points that must total 100. Changes apply to new match calculations and are recorded in the audit log."
        actions={<Badge tone="slate">Score version {data.score_version}</Badge>}
      />

      <Tabs
        tabs={[
          { key: "default", label: "Default weights", count: 1 },
          { key: "category", label: "Category overrides", count: data.category_overrides.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value as "default" | "category")}
      />

      {tab === "default" ? (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <SectionCard
            title="Default scoring weights"
            description="Used for every category that does not have its own override."
            action={<Badge tone="slate">Version {data.default.version}</Badge>}
          >
            <WeightsEditor
              key={`default:${data.default.version}:${JSON.stringify(data.default.weights)}`}
              initial={data.default.weights}
              factorMap={factorMap}
              categoryId={null}
              onSaved={() => query.refetch()}
            />
            <p className="mt-4 border-t border-line pt-3 text-[11px] text-mist-500">
              {data.default.updated_at
                ? `Last updated ${formatDate(data.default.updated_at, true)}${data.default.updated_by ? ` by admin ${data.default.updated_by}` : ""}.`
                : "These are the built-in defaults and have never been changed."}
            </p>
          </SectionCard>

          <SectionCard title="What each factor means" description="Every requirement is scored against these six signals, each normalised to 0–100 before weighting.">
            <ul className="space-y-2.5">
              {data.factors.map((factor) => (
                <li key={factor.key} className="rounded-xl border border-line bg-night-900/40 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">{factor.label}</p>
                    <code className="text-[10px] text-aqua-200">{factor.key}</code>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-mist-400">{factor.description}</p>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <SectionCard title="Override weights for a category" description="Pick a category to adjust its scoring weights. Categories without an override use the default weights.">
              <Field label="Category" htmlFor="matching-category">
                <Select id="matching-category" value={selectedCategoryId} onChange={(e) => setSelectedCategoryId(e.target.value)}>
                  <option value="">Select a category…</option>
                  {(categories.data?.items ?? [])
                    .slice()
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((category) => {
                      const hasOverride = data.category_overrides.some((o) => o.category_id === category.id);
                      return (
                        <option key={category.id} value={category.id}>
                          {category.name}
                          {hasOverride ? " (has override)" : ""}
                        </option>
                      );
                    })}
                </Select>
              </Field>

              {selectedCategoryId ? (
                <div className="mt-4 border-t border-line pt-4">
                  {(() => {
                    const existing = data.category_overrides.find((o) => o.category_id === selectedCategoryId);
                    const categoryName = categories.data?.items.find((c) => c.id === selectedCategoryId)?.name ?? existing?.category_name ?? "Selected category";
                    return (
                      <>
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold text-white">{categoryName}</h3>
                          {existing ? (
                            <Badge tone="brand">Override v{existing.version}</Badge>
                          ) : (
                            <Badge tone="slate">No override · starting from defaults</Badge>
                          )}
                        </div>
                        <WeightsEditor
                          key={`${selectedCategoryId}:${existing?.version ?? 0}:${JSON.stringify(existing?.weights ?? data.default.weights)}`}
                          initial={existing?.weights ?? data.default.weights}
                          factorMap={factorMap}
                          categoryId={selectedCategoryId}
                          onSaved={() => query.refetch()}
                        />
                      </>
                    );
                  })()}
                </div>
              ) : (
                <p className="mt-4 rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-mist-500">
                  Select a category above to view or edit its scoring weights.
                </p>
              )}
            </SectionCard>
          </div>

          <SectionCard
            title="Active category overrides"
            description="Categories currently scored differently from the default."
            action={<Badge tone={data.category_overrides.length > 0 ? "brand" : "slate"}>{data.category_overrides.length}</Badge>}
          >
            {data.category_overrides.length === 0 ? (
              <EmptyState
                icon={<SlidersHorizontal className="h-5 w-5" />}
                title="No category overrides"
                description="All categories currently use the default weights. Create an override using the selector on the left."
              />
            ) : (
              <ul className="space-y-3">
                {data.category_overrides.map((override) => (
                  <li key={override.category_id ?? "unknown"} className="rounded-xl border border-line bg-night-900/40 p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-white">{override.category_name ?? "Unknown category"}</p>
                        <p className="mt-0.5 text-[11px] text-mist-500">
                          Version {override.version}
                          {override.updated_at ? ` · updated ${formatDate(override.updated_at, true)}` : ""}
                        </p>
                      </div>
                      {override.category_id ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSelectedCategoryId(override.category_id ?? "");
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                      ) : null}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {WEIGHT_KEYS.map((key) => (
                        <span key={key} className="chip bg-white/[0.05] text-mist-300 ring-1 ring-inset ring-white/10">
                          {factorMap.get(key)?.label ?? key}: {override.weights[key] ?? 0}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-[11px] leading-relaxed text-mist-500">
              Overrides never change the default weights. Remove the need for an override by giving a category the same values as the default, or adjust the default
              weights directly.
            </p>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

function WeightsEditor({
  initial,
  factorMap,
  categoryId,
  onSaved,
}: {
  initial: Record<string, number>;
  factorMap: Map<string, { key: string; label: string; description: string }>;
  categoryId: string | null;
  onSaved: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const initialStrings = useMemo(() => {
    const out: Record<string, string> = {};
    for (const key of WEIGHT_KEYS) out[key] = String(initial[key] ?? 0);
    return out;
  }, [initial]);
  const [values, setValues] = useState<Record<string, string>>(initialStrings);
  const [error, setError] = useState<string | null>(null);

  const parsed = WEIGHT_KEYS.map((key) => {
    const raw = values[key]?.trim() ?? "";
    const n = raw === "" ? Number.NaN : Number(raw);
    return { key, n, valid: Number.isFinite(n) && n >= 0 && n <= 100 };
  });
  const allValid = parsed.every((p) => p.valid);
  const sum = allValid ? Math.round(parsed.reduce((acc, p) => acc + p.n, 0) * 100) / 100 : Number.NaN;
  const sumOk = allValid && Math.abs(sum - 100) <= 0.01;
  const dirty = WEIGHT_KEYS.some((key) => (values[key] ?? "") !== initialStrings[key]);

  const mutation = useMutation({
    mutationFn: (weights: Record<string, number>) =>
      api("/admin/matching-weights", {
        method: "PUT",
        body: categoryId ? { category_id: categoryId, weights } : { weights },
      }),
    onSuccess: () => {
      toast.success(
        "Matching weights saved",
        categoryId ? "The category override applies to future match calculations." : "The new default applies to categories without an override.",
      );
      setError(null);
      queryClient.invalidateQueries({ queryKey: ["admin", "matching-weights"] });
      onSaved();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    },
  });

  function save() {
    if (!sumOk) return;
    const weights: Record<string, number> = {};
    for (const p of parsed) weights[p.key] = Math.round(p.n * 100) / 100;
    setError(null);
    mutation.mutate(weights);
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="space-y-2.5">
        {WEIGHT_KEYS.map((key) => {
          const factor = factorMap.get(key);
          const entry = parsed.find((p) => p.key === key)!;
          return (
            <div key={key} className="grid items-start gap-2 rounded-xl border border-line bg-night-900/40 p-3 sm:grid-cols-[1fr_112px]">
              <div className="min-w-0">
                <label htmlFor={`weight-${categoryId ?? "default"}-${key}`} className="text-sm font-semibold text-white">
                  {factor?.label ?? key}
                </label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-mist-500">{factor?.description}</p>
                {!entry.valid ? <p className="mt-1 text-[11px] text-rose-300">Enter a number between 0 and 100.</p> : null}
              </div>
              <div className="relative">
                <Input
                  id={`weight-${categoryId ?? "default"}-${key}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step={0.5}
                  value={values[key] ?? ""}
                  onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                  invalid={!entry.valid}
                  className="pr-10 text-right tabular-nums"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-mist-500">pts</span>
              </div>
            </div>
          );
        })}
      </div>

      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-sm",
          sumOk ? "border-emerald-400/25 bg-emerald-500/[0.06] text-emerald-100" : "border-amber-400/30 bg-amber-500/[0.07] text-amber-100",
        )}
      >
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
          <Scale className="h-4 w-4" /> Total weight
        </span>
        <span className="tabular-nums font-semibold">
          {allValid ? sum.toFixed(2).replace(/\.?0+$/, "") : "—"} / 100 {sumOk ? "✓" : "· must equal 100"}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setValues(initialStrings)} disabled={!dirty || mutation.isPending}>
          <RotateCcw className="h-3.5 w-3.5" /> Reset
        </Button>
        <Button size="sm" onClick={save} loading={mutation.isPending} disabled={!sumOk || !dirty}>
          <Save className="h-3.5 w-3.5" /> {categoryId ? "Save category override" : "Save default weights"}
        </Button>
      </div>
      {!dirty ? <p className="text-right text-[11px] text-mist-500">No unsaved changes.</p> : null}
    </div>
  );
}
