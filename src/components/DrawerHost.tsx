"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useDrawer } from "@/store/drawer";
import { LeadDrawer } from "@/components/drawer/LeadDrawer";
import { CompanyDrawer } from "@/components/drawer/CompanyDrawer";
import { CandidateDrawer } from "@/components/drawer/CandidateDrawer";
import { TaskDrawer } from "@/components/drawer/TaskDrawer";
import { PersonDrawer } from "@/components/drawer/PersonDrawer";
import type { CustomFieldDefinitionList } from "@/lib/types";

/**
 * Mounted once at the root. Listens to the global drawer store and renders the
 * right entity drawer. CompanyDrawer self-fetches the right vendor/client defs
 * after loading the company, so we never merge unrelated field sets.
 */
export function DrawerHost() {
  const open = useDrawer((s) => s.open);
  const close = useDrawer((s) => s.closeDrawer);
  const qc = useQueryClient();

  const leadDefs = useQuery({
    queryKey: ["lead-field-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/lead-custom-fields"),
    enabled: open?.kind === "lead",
    staleTime: 5 * 60_000,
  });
  const candidateDefs = useQuery({
    queryKey: ["candidate-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/candidate-custom-fields"),
    enabled: open?.kind === "candidate",
    staleTime: 5 * 60_000,
  });
  const taskDefs = useQuery({
    queryKey: ["task-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/task-custom-fields"),
    enabled: open?.kind === "task",
    staleTime: 5 * 60_000,
  });

  function onClose() {
    if (!open) { close(); return; }
    // Refresh only what this drawer might have changed.
    const kind = open.kind;
    const id = open.id;
    if (kind === "lead") {
      qc.invalidateQueries({ queryKey: ["activities", "lead", id] });
      qc.invalidateQueries({ queryKey: ["tasks-tab", "lead", id] });
      qc.invalidateQueries({ queryKey: ["conversions", id] });
      qc.invalidateQueries({ queryKey: ["enrollments", id] });
    } else if (kind === "company") {
      qc.invalidateQueries({ queryKey: ["activities", "company", id] });
      qc.invalidateQueries({ queryKey: ["tasks-tab", "company", id] });
    } else if (kind === "candidate") {
      qc.invalidateQueries({ queryKey: ["activities", "candidate", id] });
      qc.invalidateQueries({ queryKey: ["tasks-tab", "candidate", id] });
      qc.invalidateQueries({ queryKey: ["engagements", id] });
      qc.invalidateQueries({ queryKey: ["interviews", id] });
    } else if (kind === "task") {
      qc.invalidateQueries({ queryKey: ["activities", "task", id] });
      qc.invalidateQueries({ queryKey: ["my-tasks"] });
    } else if (kind === "person") {
      // Stage/profile edits in the drawer can change the person row and list.
      qc.invalidateQueries({ queryKey: ["person", id] });
      qc.invalidateQueries({ queryKey: ["people"] });
    }
    qc.invalidateQueries({ queryKey: ["entity-lookup"] });
    qc.invalidateQueries({ queryKey: ["notif-count"] });
    qc.invalidateQueries({ queryKey: ["notif-list"] });
    close();
  }

  if (!open) return null;

  if (open.kind === "lead") {
    return (
      <LeadDrawer
        leadId={open.id}
        defs={leadDefs.data?.definitions || []}
        onClose={onClose}
        onSaved={() => {}}
      />
    );
  }
  if (open.kind === "candidate") {
    return (
      <CandidateDrawer
        candidateId={open.id}
        defs={candidateDefs.data?.definitions || []}
        onClose={onClose}
      />
    );
  }
  if (open.kind === "task") {
    return (
      <TaskDrawer
        taskId={open.id}
        defs={taskDefs.data?.definitions || []}
        onClose={onClose}
      />
    );
  }
  if (open.kind === "company") {
    // CompanyDrawer fetches the right vendor or client defs internally.
    return <CompanyDrawer companyId={open.id} onClose={onClose} />;
  }
  if (open.kind === "person") {
    return <PersonDrawer personId={open.id} onClose={onClose} />;
  }
  return null;
}
