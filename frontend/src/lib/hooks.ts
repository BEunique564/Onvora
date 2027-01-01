"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Category, PublicConfig, StatesResponse } from "@/lib/types";

export function usePublicConfig() {
  return useQuery({
    queryKey: ["meta", "config"],
    queryFn: () => api<PublicConfig>("/meta/config"),
    staleTime: 5 * 60_000,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ["meta", "categories"],
    queryFn: () => api<{ items: Category[]; total: number }>("/meta/categories"),
    staleTime: 10 * 60_000,
  });
}

export function useStates() {
  return useQuery({
    queryKey: ["meta", "states"],
    queryFn: () => api<StatesResponse>("/meta/states"),
    staleTime: 60 * 60_000,
  });
}
