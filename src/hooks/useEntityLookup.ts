"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface EntityLookupHit {
  entity_type: string;
  entity_id: string;
  name: string;
  deleted: boolean;
}

interface Item { entity_type: string; entity_id: string }

/** Resolve a list of (entity_type, entity_id) pairs to display names + deleted flags. */
export function useEntityLookup(items: Item[]) {
  // Stable cache key: sorted unique pairs.
  const unique = Array.from(new Set(items
    .filter((i) => i.entity_type && i.entity_id)
    .map((i) => `${i.entity_type}:${i.entity_id}`)));
  unique.sort();
  const dedup = unique.map((s) => {
    const [t, id] = s.split(":");
    return { entity_type: t, entity_id: id };
  });

  const { data } = useQuery({
    queryKey: ["entity-lookup", unique],
    queryFn: () => api.post<EntityLookupHit[]>("/entity-lookup", { items: dedup }),
    enabled: dedup.length > 0,
  });

  const map = new Map<string, EntityLookupHit>();
  for (const h of data || []) map.set(`${h.entity_type}:${h.entity_id}`, h);

  return {
    resolve(entity_type?: string | null, entity_id?: string | null): EntityLookupHit | null {
      if (!entity_type || !entity_id) return null;
      return map.get(`${entity_type}:${entity_id}`) || null;
    },
  };
}
