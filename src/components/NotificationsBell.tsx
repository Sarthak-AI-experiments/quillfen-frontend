"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Popover, Button, List, Tag, Empty, Segmented } from "antd";
import { SkeletonRows } from "@/components/ui";
import { BellOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useDrawer, type DrawerKind } from "@/store/drawer";
import { usePermissions } from "@/lib/permissions";
import { timeAgo } from "@/lib/datetime";

interface Notif {
  id: string;
  kind: string;
  title: string;
  body?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  payload?: { period_start?: string } | null;
  read_at?: string | null;
  created_at: string;
}

const OPENABLE: DrawerKind[] = ["lead", "company", "candidate", "task"];

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  // The bell answers "what's new?" first; read history is one click away.
  const [tab, setTab] = useState<"new" | "all">("new");
  const qc = useQueryClient();
  const router = useRouter();
  const { can } = usePermissions();
  const canSettings = can("settings", "view");
  const openDrawer = useDrawer((s) => s.openDrawer);

  const { data: count } = useQuery({
    queryKey: ["notif-count"],
    queryFn: () => api.get<{ count: number }>("/notifications/unread-count"),
    refetchInterval: 30_000,
  });

  const { data: items, isLoading } = useQuery({
    queryKey: ["notif-list", tab],
    queryFn: () => api.get<Notif[]>(`/notifications?limit=30${tab === "new" ? "&only_unread=true" : ""}`),
    enabled: open,
  });

  async function markAll() {
    try {
      await api.post("/notifications/mark-read?all=true");
      qc.invalidateQueries({ queryKey: ["notif-count"] });
      qc.invalidateQueries({ queryKey: ["notif-list"] });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[NotificationsBell] markAll failed:", e);
    }
  }

  async function markOne(id: string) {
    try {
      await api.post("/notifications/mark-read", { ids: [id] });
      qc.invalidateQueries({ queryKey: ["notif-count"] });
      // Don't refetch the New tab here — the row would vanish mid-click.
      // The list refreshes on the next open.
      if (tab === "all") qc.invalidateQueries({ queryKey: ["notif-list"] });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[NotificationsBell] markOne failed:", e);
    }
  }

  function onItem(n: Notif) {
    if (!n.read_at) markOne(n.id);
    // Timesheet events navigate to a page (no drawer exists for them):
    // reviewer-facing kinds go to the team queue, employee-facing kinds go
    // to My Timesheet — deep-linked to the week when the payload carries it.
    if (n.kind.startsWith("timesheet_")) {
      const toTeam = [
        "timesheet_pending", "timesheet_feedback_request",
        "timesheet_review_overdue", "timesheet_manager_digest",
      ].includes(n.kind);
      const week = n.payload?.period_start;
      const openParam = n.entity_id && n.kind !== "timesheet_manager_digest" ? `?open=${n.entity_id}` : "";
      router.push(toTeam ? `/admin/timesheets/team${openParam}` : `/admin/timesheets${week ? `?week=${week}` : ""}`);
      setOpen(false);
      return;
    }
    if (n.entity_type && n.entity_id && (OPENABLE as string[]).includes(n.entity_type)) {
      openDrawer(n.entity_type as DrawerKind, n.entity_id);
      setOpen(false);
    }
  }

  const footer = (
    <div className="flex items-center justify-between pt-2 mt-1 border-t border-line">
      {/* Only for those who have the Settings module — the page guards itself
          too, so this is about not offering a door that closes in their face. */}
      {canSettings ? <a className="text-xs" href="/admin/settings/notifications">Notification settings</a> : <span />}
      <span className="text-[11px] text-ink-3">latest 30 shown</span>
    </div>
  );

  const content = (
    <div className="w-80">
      <div className="flex items-center justify-between mb-2 gap-2">
        <Segmented
          size="small"
          value={tab}
          onChange={(v) => setTab(v as "new" | "all")}
          options={[
            {
              value: "new",
              // The unread count is the "needs attention" number — it keeps
              // its colour inside the control (house Segmented rule).
              label: count?.count ? (
                <span className="inline-flex items-center gap-1">
                  New <span className="text-red-600 dark:text-red-400 font-medium tabular-nums">{count.count}</span>
                </span>
              ) : "New",
            },
            { value: "all", label: "All" },
          ]}
        />
        {!!count?.count && <Button size="small" type="link" onClick={markAll}>Mark all read</Button>}
      </div>
      {isLoading ? (
        <div className="py-1">
          <SkeletonRows rows={4} cols={2} />
        </div>
      ) : (
        (items || []).length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={tab === "new" ? "You're all caught up" : "Nothing here yet"}
          />
        ) : (
          // Bounded to the viewport so 30 items scroll inside the panel
          // instead of running off the bottom of the screen.
          <div className="max-h-[min(70vh,560px)] overflow-y-auto -mr-1 pr-1">
          <List<Notif>
            dataSource={items}
            split={false}
            renderItem={(n) => (
              <List.Item
                onClick={() => onItem(n)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onItem(n);
                  }
                }}
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer", padding: "8px 4px", borderBottom: "1px solid rgb(var(--color-border))" }}
              >
                <div className="w-full">
                  <div className="flex items-center gap-2">
                    {!n.read_at && <span className="w-2 h-2 rounded-full bg-blue-500" />}
                    <Tag color={kindColor(n.kind)}>{n.kind.replace(/_/g, " ")}</Tag>
                    <span className="text-xs text-ink-3 ml-auto">
                      {timeAgo(n.created_at)}
                    </span>
                  </div>
                  <div className="text-sm mt-1">{n.title}</div>
                  {/* Two lines, not one: manager notes and date ranges were being cut mid-word. */}
                  {n.body && <div className="text-xs text-ink-2 line-clamp-2 whitespace-pre-line">{n.body}</div>}
                </div>
              </List.Item>
            )}
          />
          </div>
        )
      )}
      {footer}
    </div>
  );

  return (
    <Popover content={content} trigger="click" open={open} onOpenChange={setOpen} placement="bottomRight">
      <Badge count={count?.count || 0} size="small" offset={[-2, 4]}>
        <Button type="text" icon={<BellOutlined />} />
      </Badge>
    </Popover>
  );
}

function kindColor(k: string): string {
  if (k.startsWith("task")) return "orange";
  if (k.startsWith("meeting")) return "blue";
  if (k.startsWith("timesheet")) return "purple";
  if (k === "lead_won") return "green";
  return "default";
}

