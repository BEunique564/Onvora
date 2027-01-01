import { redirect } from "next/navigation";

/** Vendor quotation detail shares the unified /quotes/[id] workspace. */
export default async function VendorQuoteDetailRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/quotes/${id}`);
}
