"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CustomFieldDefinitionList } from "@/lib/types";

export function useLeadFieldDefinitions() {
  return useQuery({
    queryKey: ["lead-field-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/lead-custom-fields"),
  });
}
