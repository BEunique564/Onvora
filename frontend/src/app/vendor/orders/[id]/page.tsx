import { redirect } from "next/navigation";

/** Vendor order detail shares the unified /orders/[id] workspace. */
export default async function VendorOrderDetailRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/orders/${id}`);
}
