import { redirect } from "next/navigation";

/** Vendor orders share the unified /orders workspace. */
export default function VendorOrdersRedirect() {
  redirect("/orders");
}
