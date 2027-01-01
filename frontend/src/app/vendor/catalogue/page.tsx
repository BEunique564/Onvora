"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Power, Store, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  SectionCard,
  Select,
  Textarea,
} from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { inr } from "@/lib/format";
import { useCategories } from "@/lib/hooks";
import type { CatalogueItem } from "@/lib/types";
import { RequireAuth, useToast } from "@/app/providers";

interface ItemForm {
  kind: "product" | "service";
  category_id: string;
  name: string;
  description: string;
  unit: string;
  indicative_price: string;
  is_active: boolean;
}

const EMPTY_FORM: ItemForm = { kind: "product", category_id: "", name: "", description: "", unit: "", indicative_price: "", is_active: true };

export default function VendorCataloguePage() {
  return (
    <RequireAuth roles={["vendor"]}>
      <AppShell>
        <CatalogueView />
      </AppShell>
    </RequireAuth>
  );
}

function CatalogueView() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const query = useQuery({
    queryKey: ["vendor", "catalogue"],
    queryFn: () => api<{ items: CatalogueItem[]; total: number }>("/vendors/me/catalogue"),
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogueItem | null>(null);
  const [form, setForm] = useState<ItemForm>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CatalogueItem | null>(null);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, category_id: categories.data?.items[0]?.id ?? "" });
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(item: CatalogueItem) {
    setEditing(item);
    setForm({
      kind: item.kind,
      category_id: item.category_id,
      name: item.name,
      description: item.description ?? "",
      unit: item.unit ?? "",
      indicative_price: item.indicative_price !== null && item.indicative_price !== undefined ? String(item.indicative_price) : "",
      is_active: item.is_active,
    });
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  }

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing
        ? api<CatalogueItem>(`/vendors/me/catalogue/${editing.id}`, { method: "PATCH", body: payload })
        : api<CatalogueItem>("/vendors/me/catalogue", { method: "POST", body: payload }),
    onSuccess: () => {
      toast.success(editing ? "Catalogue item updated" : "Catalogue item added", "Buyers can see your active catalogue items on your public profile.");
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["vendor", "catalogue"] });
      queryClient.invalidateQueries({ queryKey: ["vendor", "me"] });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const fields: Record<string, string> = {};
        for (const f of err.fields) fields[f.field.replace(/^body\./, "")] = f.message;
        setFieldErrors(fields);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
    },
  });

  const toggle = useMutation({
    mutationFn: (item: CatalogueItem) => api(`/vendors/me/catalogue/${item.id}`, { method: "PATCH", body: { is_active: !item.is_active } }),
    onSuccess: (_, item) => {
      toast.success(item.is_active ? "Item hidden" : "Item published", item.is_active ? "It is no longer shown as an active offering." : "It is now visible on your public profile.");
      queryClient.invalidateQueries({ queryKey: ["vendor", "catalogue"] });
      queryClient.invalidateQueries({ queryKey: ["vendor", "me"] });
    },
    onError: (err) => toast.error("Could not update item", errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: (item: CatalogueItem) => api(`/vendors/me/catalogue/${item.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Catalogue item removed");
      setDeleting(null);
      queryClient.invalidateQueries({ queryKey: ["vendor", "catalogue"] });
      queryClient.invalidateQueries({ queryKey: ["vendor", "me"] });
    },
    onError: (err) => toast.error("Could not delete item", errorMessage(err)),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = "Enter an item or service name";
    if (!form.category_id) errs.category_id = "Select a category";
    if (form.indicative_price !== "" && (!Number.isFinite(Number(form.indicative_price)) || Number(form.indicative_price) < 0)) {
      errs.indicative_price = "Indicative price must be a positive number";
    }
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    const payload: Record<string, unknown> = {
      kind: form.kind,
      name: form.name.trim(),
      description: form.description.trim() || null,
      unit: form.unit.trim() || null,
      indicative_price: form.indicative_price === "" ? null : Number(form.indicative_price),
      is_active: form.is_active,
    };
    if (!editing) payload.category_id = form.category_id;
    save.mutate(payload);
  }

  const items = query.data?.items ?? [];
  const grouped = new Map<string, CatalogueItem[]>();
  for (const item of items) {
    const key = item.category_name || "Uncategorised";
    grouped.set(key, [...(grouped.get(key) ?? []), item]);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Showcase"
        title="Catalogue"
        description="Add the products and services you regularly supply. Catalogue entries help buyers understand your range; they are never treated as binding quotes."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add item
          </Button>
        }
      />

      {query.isLoading ? (
        <LoadingBlock label="Loading catalogue…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Store className="h-5 w-5" />}
          title="Your catalogue is empty"
          description="Add a few representative products or services with an indicative price. Buyers see them on your public vendor profile — actual pricing always happens through quotations."
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Add your first item
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {[...grouped.entries()].map(([categoryName, list]) => (
            <SectionCard key={categoryName} title={categoryName} description={`${list.length} item${list.length === 1 ? "" : "s"}`}>
              <div className="grid gap-3 lg:grid-cols-2">
                {list.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-line bg-night-900/40 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold text-white">{item.name}</h3>
                          <Badge tone={item.kind === "service" ? "violet" : "brand"}>{item.kind}</Badge>
                          {!item.is_active ? <Badge tone="slate">Hidden</Badge> : null}
                        </div>
                        {item.description ? <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-mist-400">{item.description}</p> : null}
                        <p className="mt-2 text-xs text-mist-300">
                          {item.indicative_price !== null && item.indicative_price !== undefined ? (
                            <>
                              <span className="font-semibold text-aqua-200">{inr(item.indicative_price)}</span>
                              {item.unit ? ` / ${item.unit}` : ""} <span className="text-mist-500">· indicative only</span>
                            </>
                          ) : (
                            <span className="text-mist-500">Price on request</span>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <Button variant="ghost" size="sm" className="px-2" onClick={() => toggle.mutate(item)} aria-label={item.is_active ? "Hide item" : "Publish item"} title={item.is_active ? "Hide from public profile" : "Show on public profile"}>
                          <Power className={`h-4 w-4 ${item.is_active ? "text-emerald-300" : "text-mist-500"}`} />
                        </Button>
                        <Button variant="ghost" size="sm" className="px-2" onClick={() => openEdit(item)} aria-label="Edit item">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" className="px-2 text-rose-300 hover:text-rose-200" onClick={() => setDeleting(item)} aria-label="Delete item">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit catalogue item" : "Add catalogue item"}
        description={editing ? "Category cannot be changed after creation." : "Add a product or service you supply. You can change or hide it at any time."}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError ? <Alert tone="danger">{formError}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="cat-kind" required>
              <Select id="cat-kind" value={form.kind} onChange={(e) => setForm((p) => ({ ...p, kind: e.target.value as ItemForm["kind"] }))}>
                <option value="product">Product</option>
                <option value="service">Service</option>
              </Select>
            </Field>
            <Field label="Category" htmlFor="cat-category" required error={fieldErrors.category_id}>
              <Select id="cat-category" value={form.category_id} disabled={Boolean(editing)} invalid={Boolean(fieldErrors.category_id)} onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))}>
                <option value="">Select category</option>
                {(categories.data?.items ?? [])
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </Select>
            </Field>
            <Field label="Name" htmlFor="cat-name" required error={fieldErrors.name} className="sm:col-span-2">
              <Input id="cat-name" placeholder="e.g. Ergonomic mesh chair — Pro series" value={form.name} invalid={Boolean(fieldErrors.name)} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} />
            </Field>
            <Field label="Description" htmlFor="cat-desc" error={fieldErrors.description} className="sm:col-span-2">
              <Textarea id="cat-desc" rows={3} placeholder="Key features, materials, sizes, certifications, typical lead time." value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
            </Field>
            <Field label="Unit" htmlFor="cat-unit" error={fieldErrors.unit} hint="e.g. piece, kg, square feet, month">
              <Input id="cat-unit" placeholder="piece" value={form.unit} onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))} />
            </Field>
            <Field label="Indicative price (₹)" htmlFor="cat-price" error={fieldErrors.indicative_price} hint="Displayed clearly as indicative — not a binding price">
              <Input id="cat-price" inputMode="decimal" placeholder="Optional" value={form.indicative_price} invalid={Boolean(fieldErrors.indicative_price)} onChange={(e) => setForm((p) => ({ ...p, indicative_price: e.target.value }))} />
            </Field>
          </div>
          <Checkbox label="Show on public profile" description="Hidden items stay in your catalogue but are not shown to buyers." checked={form.is_active} onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {editing ? "Save changes" : "Add item"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        title="Delete catalogue item?"
        description={deleting ? `“${deleting.name}” will be permanently removed from your catalogue. This does not affect past quotations or orders.` : ""}
        confirmLabel="Delete item"
        loading={remove.isPending}
      />
    </div>
  );
}
