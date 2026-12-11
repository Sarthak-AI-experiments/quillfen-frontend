"use client";

import { Timeline, Tag } from "antd";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { EntityLink } from "@/components/EntityLink";
import type { Activity, UserRow } from "@/lib/types";
import { Loading } from "@/components/ui";

interface Props {
  entityType: string;
  entityId: string;
  users?: UserRow[];
}

// Maps known payload keys to the entity kind they reference.
const ID_KEY_MAP: Record<string, string> = {
  task_id: "task",
  meeting_id: "meeting",
  candidate_id: "candidate",
  company_id: "company",
  lead_id: "lead",
  engagement_id: "candidate", // engagements live under candidates
  interview_id: "candidate",
  conversion_id: "lead",
  enrollment_id: "lead",
};

export function ActivityTab({ entityType, entityId, users = [] }: Props) {
  const { data, isLoading } = useQuery({
    queryKey: ["activities", entityType, entityId],
    queryFn: () => api.get<Activity[]>(`/activities?entity_type=${entityType}&entity_id=${entityId}`),
  });

  const userById = new Map(users.map((u) => [u.id, u.name]));

  if (isLoading) return <Loading />;
  if (!data || data.length === 0)
    return <div className="text-ink-3 text-sm py-8 text-center">No activity yet</div>;

  return (
    <Timeline
      mode="left"
      items={data.map((a) => ({
        label: <span className="text-xs text-ink-2">{formatDateTime(a.created_at)}</span>,
        children: (
          <div>
            <div className="text-sm flex items-center gap-2 flex-wrap">
              <Tag color={tagColor(a.action)}>{a.action}</Tag>
              <span className="text-ink">
                by {a.actor_id ? (userById.get(a.actor_id) || a.actor_id.slice(0, 8)) : "system"}
              </span>
              {renderEntityLinks(a.payload || {})}
            </div>
            {a.payload && Object.keys(a.payload).length > 0 && (
              <pre className="text-xs text-ink-2 mt-1 whitespace-pre-wrap break-words">
                {summarizePayload(a.payload)}
              </pre>
            )}
          </div>
        ),
      }))}
    />
  );
}

function renderEntityLinks(payload: Record<string, unknown>): React.ReactNode {
  const links: React.ReactNode[] = [];
  for (const [k, v] of Object.entries(payload)) {
    const kind = ID_KEY_MAP[k];
    if (!kind || typeof v !== "string") continue;
    links.push(<EntityLink key={k} entityType={kind} entityId={v} label={`${kind} →`} />);
  }
  return links;
}

function tagColor(action: string): string {
  if (action === "created" || action.endsWith("_created")) return "green";
  if (action === "deleted" || action.endsWith("_deleted")) return "red";
  if (action.includes("status")) return "blue";
  return "default";
}

function summarizePayload(payload: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(payload)) {
    if (v && typeof v === "object" && "before" in (v as object) && "after" in (v as object)) {
      const d = v as { before: unknown; after: unknown };
      lines.push(`${k}: ${JSON.stringify(d.before)} → ${JSON.stringify(d.after)}`);
    } else if (ID_KEY_MAP[k]) {
      // ids already shown as chips; skip in the diff
      continue;
    } else {
      lines.push(`${k}: ${JSON.stringify(v)}`);
    }
  }
  return lines.join("\n");
}
