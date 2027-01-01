"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Briefcase,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Globe,
  Library,
  Mail,
  MapPin,
  Phone,
  Star,
  UserRound,
  Wrench,
} from "lucide-react";
import { PublicShell } from "@/components/site-header";
import {
  Alert,
  Badge,
  Button,
  DetailRow,
  EmptyState,
  ErrorState,
  LinkButton,
  LoadingBlock,
  Pagination,
  RatingStars,
  SectionCard,
  VerifiedBadge,
} from "@/components/ui";
import { api, errorMessage, qs } from "@/lib/api";
import { formatDate, inr, timeAgo } from "@/lib/format";
import { BUSINESS_TYPES } from "@/lib/status";
import type { CatalogueItem, VendorPublic, VendorReviewsResponse } from "@/lib/types";
import { useAuth, useToast } from "@/app/providers";

type VendorProfile = VendorPublic & { catalogue: CatalogueItem[]; is_saved?: boolean };

export default function VendorProfilePage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const { session } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reviewsPage, setReviewsPage] = useState(1);

  const isBuyer = session?.user.account_type === "buyer";

  const vendorQuery = useQuery({
    queryKey: ["vendor", "public", id],
    queryFn: () => api<VendorProfile>(`/vendors/${id}`),
    enabled: Boolean(id),
  });

  const reviewsQuery = useQuery({
    queryKey: ["vendor", "public", id, "reviews", reviewsPage],
    queryFn: () => api<VendorReviewsResponse>(`/vendors/${id}/reviews${qs({ page: reviewsPage, page_size: 5 })}`),
    enabled: Boolean(id),
  });

  const toggleSave = useMutation({
    mutationFn: () => api(`/vendors/${id}/save`, { method: vendorQuery.data?.is_saved ? "DELETE" : "POST" }),
    onSuccess: () => {
      toast.success(vendorQuery.data?.is_saved ? "Removed from saved vendors" : "Vendor saved", vendorQuery.data?.is_saved ? "The vendor was removed from your shortlist." : "Find them again under Saved vendors in Find Vendors.");
      queryClient.invalidateQueries({ queryKey: ["vendor", "public", id] });
      queryClient.invalidateQueries({ queryKey: ["vendors", "saved"] });
      queryClient.invalidateQueries({ queryKey: ["vendors", "directory"] });
    },
    onError: (err) => {
      toast.error("Could not update saved vendors", errorMessage(err));
      queryClient.invalidateQueries({ queryKey: ["vendor", "public", id] });
    },
  });

  const vendor = vendorQuery.data;
  const businessType = vendor?.business_type ? BUSINESS_TYPES.find((b) => b.value === vendor.business_type)?.label ?? null : null;

  return (
    <PublicShell>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Link href={isBuyer ? "/find-vendors" : "/vendors"} className="mb-5 inline-flex items-center gap-1.5 text-xs font-semibold text-mist-400 transition hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> {isBuyer ? "Back to Find Vendors" : "Back to vendor directory"}
        </Link>

        {vendorQuery.isLoading ? (
          <LoadingBlock label="Loading vendor profile…" />
        ) : vendorQuery.isError || !vendor ? (
          <ErrorState message={vendorQuery.isError ? errorMessage(vendorQuery.error) : "Vendor not found."} onRetry={() => vendorQuery.refetch()} />
        ) : (
          <div className="space-y-6">
            {/* Header card */}
            <section className="card overflow-hidden">
              <div className="relative border-b border-line bg-gradient-to-br from-brand-600/25 via-night-900 to-aqua-400/[0.07] px-5 py-6 sm:px-7">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/40 to-aqua-400/20 font-display text-2xl font-bold text-white ring-1 ring-inset ring-white/15">
                      {(vendor.display_name || "V").slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">{vendor.display_name}</h1>
                        <VerifiedBadge verified={vendor.verified} status={vendor.verification_status} />
                      </div>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist-300">
                        {businessType ? <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> {businessType}</span> : null}
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" /> {[vendor.city, vendor.state].filter(Boolean).join(", ") || "India"}
                        </span>
                        {vendor.years_experience !== null && vendor.years_experience !== undefined ? (
                          <span className="inline-flex items-center gap-1"><Briefcase className="h-3.5 w-3.5" /> {vendor.years_experience} years experience</span>
                        ) : null}
                        <span>Listed {timeAgo(vendor.created_at)}</span>
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <RatingStars value={vendor.rating?.average ?? null} count={vendor.rating?.count ?? 0} size="md" />
                        {vendor.completed_orders > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5" /> {vendor.completed_orders} completed order{vendor.completed_orders === 1 ? "" : "s"}
                          </span>
                        ) : (
                          <span className="text-xs text-mist-500">No completed orders yet</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    {isBuyer ? (
                      <Button variant={vendor.is_saved ? "primary" : "secondary"} loading={toggleSave.isPending} onClick={() => toggleSave.mutate()}>
                        {vendor.is_saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                        {vendor.is_saved ? "Saved" : "Save vendor"}
                      </Button>
                    ) : null}
                    {isBuyer ? (
                      <LinkButton href="/requirements/new" variant="primary">
                        Post a requirement
                      </LinkButton>
                    ) : !session ? (
                      <LinkButton href={`/register?type=buyer&next=${encodeURIComponent("/find-vendors")}`} variant="primary">
                        Join as a buyer
                      </LinkButton>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[1.6fr_1fr]">
                <div className="space-y-5">
                  {vendor.description ? (
                    <div>
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">About the business</h2>
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-mist-200">{vendor.description}</p>
                    </div>
                  ) : (
                    <p className="text-sm italic text-mist-500">This business has not added a description yet.</p>
                  )}

                  {vendor.categories.length > 0 ? (
                    <div>
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Categories</h2>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {vendor.categories.map((c) => (
                          <span key={c.id} className="chip bg-brand-500/12 text-brand-200 ring-1 ring-inset ring-brand-400/25">
                            {c.name}
                            {c.is_primary ? " · Primary" : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-4 rounded-2xl border border-line bg-night-900/40 p-4">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Business details</h2>
                  <dl className="divide-y divide-line/60">
                    <DetailRow label="Legal name">{vendor.legal_name || "Not provided"}</DetailRow>
                    <DetailRow label="Business type">{businessType || "Not provided"}</DetailRow>
                    <DetailRow label="Registered city">{vendor.city || "—"}</DetailRow>
                    {vendor.website ? (
                      <DetailRow label="Website">
                        <a href={vendor.website.startsWith("http") ? vendor.website : `https://${vendor.website}`} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-1">
                          <Globe className="h-3.5 w-3.5" /> {vendor.website.replace(/^https?:\/\//, "")}
                        </a>
                      </DetailRow>
                    ) : null}
                    <DetailRow label="Verification">
                      {vendor.verified ? (
                        <span className="text-emerald-200">Documents reviewed{vendor.verification_expires_at ? ` · valid until ${formatDate(vendor.verification_expires_at)}` : ""}</span>
                      ) : (
                        <span className="text-mist-400">{vendor.verification_status === "not_submitted" ? "Not submitted" : vendor.verification_status.replace(/_/g, " ")}</span>
                      )}
                    </DetailRow>
                  </dl>
                </div>
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
              <div className="space-y-6">
                {/* Capabilities */}
                <SectionCard title="Capabilities & service coverage">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Service locations</p>
                      {vendor.locations.length === 0 ? (
                        <p className="mt-1.5 text-sm text-mist-500">No service locations listed.</p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {vendor.locations.map((loc) => (
                            <li key={loc.id} className="flex items-center gap-2 text-sm text-mist-200">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-mist-500" />
                              {[loc.city, loc.state, loc.country !== "IN" ? loc.country : null].filter(Boolean).join(", ")}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="space-y-4">
                      <div>
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-500"><Briefcase className="h-3.5 w-3.5" /> Delivery capability</p>
                        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-mist-200">{vendor.delivery_capabilities || <span className="italic text-mist-500">Not stated</span>}</p>
                      </div>
                      <div>
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-500"><Wrench className="h-3.5 w-3.5" /> Installation & support</p>
                        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-mist-200">{vendor.installation_capabilities || <span className="italic text-mist-500">Not stated</span>}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Warranty & support</p>
                        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-mist-200">{vendor.warranty_support || <span className="italic text-mist-500">Not stated</span>}</p>
                      </div>
                    </div>
                  </div>
                  {vendor.pricing_note ? (
                    <div className="mt-5 rounded-xl border border-line bg-night-900/40 px-4 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">Pricing notes</p>
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-200">{vendor.pricing_note}</p>
                    </div>
                  ) : null}
                </SectionCard>

                {/* Catalogue */}
                <SectionCard
                  title="Catalogue"
                  description="Indicative listings shared by the business. Always confirm final pricing and scope in a quotation."
                  action={<Badge tone="slate">{vendor.catalogue.length} item{vendor.catalogue.length === 1 ? "" : "s"}</Badge>}
                >
                  {vendor.catalogue.length === 0 ? (
                    <EmptyState icon={<Library className="h-5 w-5" />} title="No catalogue items listed" description="This vendor has not published any products or services to their catalogue yet." className="py-8" />
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {vendor.catalogue.map((item) => (
                        <article key={item.id} className="rounded-2xl border border-line bg-night-900/40 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-display text-sm font-semibold text-white">{item.name}</p>
                            <Badge tone={item.kind === "product" ? "brand" : "aqua"}>{item.kind}</Badge>
                          </div>
                          {item.category_name ? <p className="mt-0.5 text-[11px] text-mist-500">{item.category_name}</p> : null}
                          {item.description ? <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-mist-300">{item.description}</p> : null}
                          {Object.keys(item.specifications ?? {}).length > 0 ? (
                            <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                              {Object.entries(item.specifications).slice(0, 6).map(([k, v]) => (
                                <div key={k} className="min-w-0">
                                  <dt className="truncate text-mist-500">{k}</dt>
                                  <dd className="truncate text-mist-200">{v}</dd>
                                </div>
                              ))}
                            </dl>
                          ) : null}
                          <div className="mt-3 border-t border-line pt-2.5 text-xs">
                            {item.indicative_price !== null && item.indicative_price !== undefined ? (
                              <span className="font-semibold text-aqua-200">{inr(item.indicative_price)}{item.unit ? ` / ${item.unit}` : ""}</span>
                            ) : (
                              <span className="text-mist-500">Price on request</span>
                            )}
                            <span className="ml-1.5 text-[10px] uppercase tracking-wider text-mist-500">indicative</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </SectionCard>

                {/* Reviews */}
                <SectionCard
                  title="Buyer reviews"
                  description="Reviews can only be written by buyers after a purchase order is completed."
                  action={
                    <div className="flex items-center gap-2">
                      <Star className="h-4 w-4 fill-amber-300 text-amber-300" />
                      <span className="text-sm font-semibold text-white">{reviewsQuery.data?.average !== null && reviewsQuery.data?.average !== undefined ? reviewsQuery.data.average.toFixed(1) : "—"}</span>
                      <span className="text-xs text-mist-500">({reviewsQuery.data?.count ?? vendor.rating?.count ?? 0})</span>
                    </div>
                  }
                >
                  {reviewsQuery.isLoading ? (
                    <LoadingBlock label="Loading reviews…" className="py-8" />
                  ) : reviewsQuery.isError ? (
                    <ErrorState message={errorMessage(reviewsQuery.error)} onRetry={() => reviewsQuery.refetch()} />
                  ) : (reviewsQuery.data?.items.length ?? 0) === 0 ? (
                    <EmptyState icon={<Star className="h-5 w-5" />} title="No reviews yet" description="This vendor has not received any buyer reviews. Ratings appear only after verified completed orders." className="py-8" />
                  ) : (
                    <>
                      <div className="space-y-3">
                        {reviewsQuery.data?.items.map((review) => (
                          <article key={review.id} className="rounded-2xl border border-line bg-night-900/40 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <RatingStars value={review.rating} />
                              <span className="text-[11px] text-mist-500">{formatDate(review.created_at)}</span>
                            </div>
                            {review.title ? <p className="mt-2 font-display text-sm font-semibold text-white">{review.title}</p> : null}
                            {review.comment ? <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-mist-300">{review.comment}</p> : null}
                            <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mist-500">
                              <span className="inline-flex items-center gap-1"><UserRound className="h-3 w-3" /> {review.reviewer_organisation || "Buyer organisation"}</span>
                              {review.order_reference ? <span className="inline-flex items-center gap-1"><CalendarCheck className="h-3 w-3" /> Order {review.order_reference}</span> : null}
                              {review.verified_purchase ? <Badge tone="green">Verified purchase</Badge> : null}
                            </p>
                          </article>
                        ))}
                      </div>
                      {reviewsQuery.data ? (
                        <Pagination page={reviewsQuery.data.page} pageSize={reviewsQuery.data.page_size} total={reviewsQuery.data.total} onPage={setReviewsPage} />
                      ) : null}
                      <p className="mt-4 text-[11px] leading-relaxed text-mist-500">{reviewsQuery.data?.note}</p>
                    </>
                  )}
                </SectionCard>
              </div>

              {/* Sidebar: contact & actions */}
              <div className="space-y-6">
                <SectionCard title="Contact">
                  {vendor.contact_visible ? (
                    <ul className="space-y-3 text-sm">
                      {vendor.contact_name ? (
                        <li className="flex items-start gap-2.5">
                          <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-mist-500" />
                          <span className="text-mist-100">{vendor.contact_name}</span>
                        </li>
                      ) : null}
                      {vendor.contact_email ? (
                        <li className="flex items-start gap-2.5">
                          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-mist-500" />
                          <a href={`mailto:${vendor.contact_email}`} className="link break-all">{vendor.contact_email}</a>
                        </li>
                      ) : null}
                      {vendor.contact_phone ? (
                        <li className="flex items-start gap-2.5">
                          <Phone className="mt-0.5 h-4 w-4 shrink-0 text-mist-500" />
                          <a href={`tel:${vendor.contact_phone}`} className="link">{vendor.contact_phone}</a>
                        </li>
                      ) : null}
                      {!vendor.contact_name && !vendor.contact_email && !vendor.contact_phone ? (
                        <li className="text-xs italic text-mist-500">No contact details provided.</li>
                      ) : null}
                    </ul>
                  ) : (
                    <>
                      <p className="text-sm leading-relaxed text-mist-300">
                        Contact details are visible to signed-in buyers so vendors do not receive unsolicited outreach from anonymous visitors.
                      </p>
                      <div className="mt-3 flex flex-col gap-2">
                        {!session ? (
                          <>
                            <LinkButton href={`/login?next=${encodeURIComponent(`/vendors/${id}`)}`} variant="secondary" size="sm">
                              Sign in to view contact details
                            </LinkButton>
                            <LinkButton href={`/register?type=buyer&next=${encodeURIComponent(`/vendors/${id}`)}`} size="sm">
                              Create a buyer account
                            </LinkButton>
                          </>
                        ) : (
                          <p className="rounded-xl border border-line bg-night-900/40 px-3 py-2 text-xs text-mist-400">
                            You are signed in as a {session.user.account_type}. Contact details are only shared with buyer accounts.
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </SectionCard>

                <SectionCard title="How ONVORA works">
                  <ol className="space-y-3 text-sm text-mist-300">
                    <li className="flex gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-500/15 text-[11px] font-bold text-brand-200">1</span> Post a requirement with your specifications and timeline.</li>
                    <li className="flex gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-500/15 text-[11px] font-bold text-brand-200">2</span> Invite this vendor, or compare their quotation with others side by side.</li>
                    <li className="flex gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-500/15 text-[11px] font-bold text-brand-200">3</span> Award, sign a contract and track delivery, invoices and payments in one place.</li>
                  </ol>
                </SectionCard>

                {!vendor.verified ? (
                  <Alert tone="warning" title="Verification not completed">
                    This business has not completed document verification on ONVORA. Treat the profile information as self-reported and do your own
                    due diligence before awarding work.
                  </Alert>
                ) : (
                  <Alert tone="info" title="What verification means">
                    ONVORA admins reviewed this business&apos;s submitted registration documents. Verification confirms the documents were reviewed —
                    it is not an endorsement, quality rating or guarantee of performance.
                  </Alert>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </PublicShell>
  );
}
