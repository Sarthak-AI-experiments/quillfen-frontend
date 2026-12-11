"use client";

import { useState } from "react";
import { Popover, Skeleton, Tag } from "antd";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { StatusPill, UserAvatar } from "@/components/grid/cellRenderers";
import type { Lead, Candidate, Company } from "@/lib/types";

type EntityType = "lead" | "company" | "candidate";

interface Props {
  entityType: EntityType;
  entityId: string;
  children: React.ReactNode;
}

function fetcher(entityType: EntityType, entityId: string) {
  switch (entityType) {
    case "lead":      return () => api.get<Lead>(`/leads/${entityId}`);
    case "candidate": return () => api.get<Candidate>(`/candidates/${entityId}`);
    case "company":   return () => api.get<Company>(`/companies/${entityId}`);
  }
}

export function EntityProfilePopover({ entityType, entityId, children }: Props) {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useQuery<Lead | Candidate | Company>({
    queryKey: [`profile-${entityType}`, entityId],
    queryFn: fetcher(entityType, entityId) as () => Promise<Lead | Candidate | Company>,
    enabled: open,
    staleTime: 60_000,
  });

  return (
    <Popover
      placement="rightTop"
      mouseEnterDelay={0.4}
      mouseLeaveDelay={0.1}
      open={open}
      onOpenChange={setOpen}
      content={<MiniCard entityType={entityType} loading={isLoading} data={data} />}
      overlayStyle={{ maxWidth: 320 }}
    >
      {children}
    </Popover>
  );
}

function MiniCard({
  entityType, loading, data,
}: {
  entityType: EntityType;
  loading: boolean;
  data: Lead | Candidate | Company | undefined;
}) {
  if (loading || !data) {
    return <div className="w-72"><Skeleton active paragraph={{ rows: 3 }} /></div>;
  }

  if (entityType === "lead") {
    const lead = data as Lead;
    return (
      <div className="w-72 space-y-2">
        <div className="flex items-center gap-2">
          <UserAvatar name={lead.full_name} size={36} />
          <div className="min-w-0">
            <div className="font-semibold truncate">{lead.full_name}</div>
            <div className="text-xs text-ink-2 truncate">{lead.primary_email || "—"}</div>
          </div>
        </div>
        <Row label="State"><StatusPill value={lead.state} /></Row>
        {lead.source && <Row label="Source"><span className="text-sm">{lead.source}</span></Row>}
        {lead.primary_phone && <Row label="Phone"><span className="text-sm">{lead.primary_phone}</span></Row>}
      </div>
    );
  }

  if (entityType === "candidate") {
    const c = data as Candidate;
    return (
      <div className="w-72 space-y-2">
        <div className="flex items-center gap-2">
          <UserAvatar name={c.full_name} size={36} />
          <div className="min-w-0">
            <div className="font-semibold truncate">{c.full_name}</div>
            <div className="text-xs text-ink-2 truncate">{c.current_title || "—"}{c.current_company ? ` · ${c.current_company}` : ""}</div>
          </div>
        </div>
        <Row label="Status"><StatusPill value={c.status} /></Row>
        {c.location && <Row label="Location"><span className="text-sm">{c.location}</span></Row>}
        {c.primary_email && <Row label="Email"><span className="text-sm truncate">{c.primary_email}</span></Row>}
      </div>
    );
  }

  // company
  const co = data as Company;
  return (
    <div className="w-72 space-y-2">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center justify-center w-9 h-9 rounded bg-indigo-50 dark:bg-indigo-900/25 text-indigo-600 dark:text-indigo-400 font-bold">
          {(co.name || "?").slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <div className="font-semibold truncate">{co.name}</div>
          <div className="text-xs text-ink-2 truncate">{co.website || "—"}</div>
        </div>
      </div>
      <Row label="Type"><Tag>{co.company_type}</Tag></Row>
      <Row label="Status"><StatusPill value={co.status} /></Row>
      {(co.city || co.country) && (
        <Row label="Location"><span className="text-sm">{[co.city, co.country].filter(Boolean).join(", ")}</span></Row>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-16 text-ink-2 uppercase tracking-wide">{label}</span>
      <span className="flex-1 min-w-0">{children}</span>
    </div>
  );
}
