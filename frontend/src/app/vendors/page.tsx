"use client";

import { PublicShell } from "@/components/site-header";
import { VendorDirectory } from "@/components/vendor-directory";

export default function VendorDirectoryPage() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <p className="eyebrow mb-2">Vendor directory</p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Find the right business for your requirement</h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-mist-400">
          Browse businesses registered on ONVORA. Verification badges reflect document review by ONVORA admins — they are not a quality
          rating or a performance guarantee. Ratings only appear once a buyer has reviewed a completed order.
        </p>
        <div className="mt-8">
          <VendorDirectory mode="public" />
        </div>
      </div>
    </PublicShell>
  );
}
