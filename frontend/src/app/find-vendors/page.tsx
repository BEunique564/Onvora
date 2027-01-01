"use client";

import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/ui";
import { VendorDirectory } from "@/components/vendor-directory";
import { RequireAuth } from "@/app/providers";

export default function FindVendorsPage() {
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <PageHeader
          eyebrow="Vendor discovery"
          title="Find Vendors"
          description="Search listed businesses by capability, location and verification status. Save shortlists for future requirements, or invite vendors directly from a requirement."
        />
        <VendorDirectory mode="buyer" />
      </AppShell>
    </RequireAuth>
  );
}
