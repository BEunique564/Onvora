"use client";

import { AppShell } from "@/components/app-shell";
import { RequirementComposer } from "@/components/requirement-composer";
import { RequireAuth } from "@/app/providers";

export default function NewRequirementPage() {
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <RequirementComposer />
      </AppShell>
    </RequireAuth>
  );
}
