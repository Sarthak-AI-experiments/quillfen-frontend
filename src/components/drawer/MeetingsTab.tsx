"use client";

import { useState } from "react";
import { Button, List, Tag, App, Popconfirm } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatMeetingTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import type { Meeting } from "@/lib/types";
import { NewMeetingModal } from "./NewMeetingModal";

interface Props {
  entityType: "lead" | "company" | "candidate";
  entityId: string;
}

export function MeetingsTab({ entityType, entityId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);

  const { data } = useQuery({
    queryKey: ["meetings", entityType, entityId],
    queryFn: () => api.get<Meeting[]>(`/meetings?entity_type=${entityType}&entity_id=${entityId}`),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["meetings", entityType, entityId] }); }

  async function cancel(m: Meeting) {
    try {
      await api.delete(`/meetings/${m.id}`);
      message.success("Cancelled");
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)} className="mb-3">
        New meeting
      </Button>

      <List
        dataSource={data || []}
        locale={{
          emptyText: (
            <EmptyState
              size="compact"
              title="No meetings scheduled"
              description="Schedule a meeting and we'll push it to your Google Calendar with attendees notified."
              primaryAction={{ label: "New meeting", onClick: () => setCreating(true) }}
            />
          ),
        }}
        renderItem={(m) => (
          <List.Item
            actions={[
              m.gcal_html_link ? (
                <a key="open" href={m.gcal_html_link} target="_blank" rel="noopener noreferrer">
                  Open in Calendar
                </a>
              ) : null,
              m.status !== "cancelled" && !m.is_external ? (
                <Popconfirm
                  key="cancel"
                  title="Cancel meeting?"
                  description={`Google will notify ${(m.attendee_emails?.length || 0) + (m.attendee_user_ids?.length || 0)} attendee(s).`}
                  okText="Cancel meeting"
                  okButtonProps={{ danger: true }}
                  cancelText="Keep"
                  onConfirm={() => cancel(m)}
                >
                  <Button size="small" danger>Cancel</Button>
                </Popconfirm>
              ) : null,
            ].filter(Boolean) as React.ReactNode[]}
          >
            <List.Item.Meta
              title={
                <div>
                  <Tag color={m.status === "cancelled" ? "default" : "blue"}>{m.status}</Tag>
                  {m.is_external && <Tag color="orange">external</Tag>}
                  {m.title}
                </div>
              }
              description={
                <div className="text-xs text-ink-2">
                  {formatMeetingTime(m.start_at, m.end_at)}
                  {m.location ? ` · ${m.location}` : ""}
                </div>
              }
            />
          </List.Item>
        )}
      />

      <NewMeetingModal
        open={creating}
        entityType={entityType}
        entityId={entityId}
        onClose={() => { setCreating(false); refetch(); }}
      />
    </div>
  );
}
