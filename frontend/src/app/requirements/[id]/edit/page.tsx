"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { RequirementComposer } from "@/components/requirement-composer";
import { RequireAuth } from "@/app/providers";

export default function EditRequirementPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  return (
    <RequireAuth roles={["buyer"]}>
      <AppShell>
        <RequirementComposer editId={id} />
      </AppShell>
    </RequireAuth>
  );
}
