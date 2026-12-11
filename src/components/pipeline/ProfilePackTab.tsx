"use client";

import { useState } from "react";
import {
  Button, List, App, Tag, Modal, Form, Input, Select, DatePicker, Space,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import { errMsg } from "@/lib/pipeline";
import type { ProfilePackItem, ProfilePackStatus } from "@/lib/types";
import { Loading } from "@/components/ui";

const PP_STATUSES: { value: ProfilePackStatus; label: string }[] = [
  { value: "sent", label: "Sent" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "rejected", label: "Rejected" },
  { value: "interview", label: "Interview" },
  { value: "feedback_pending", label: "Feedback pending" },
];

function statusColor(s: ProfilePackStatus): string {
  switch (s) {
    case "shortlisted": return "green";
    case "interview": return "blue";
    case "rejected": return "red";
    case "feedback_pending": return "orange";
    default: return "default";
  }
}

interface Props { opportunityId: string }

export function ProfilePackTab({ opportunityId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [form] = Form.useForm();

  const { data, isLoading } = useQuery({
    queryKey: ["profile-pack", opportunityId],
    queryFn: () => api.get<ProfilePackItem[]>(`/pipeline/opportunities/${opportunityId}/profile-pack`),
    enabled: !!opportunityId,
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["profile-pack", opportunityId] }); }

  async function add() {
    try {
      const v = await form.validateFields();
      await api.post("/pipeline/profile-pack", {
        opportunity_id: opportunityId,
        candidate_name: v.candidate_name || undefined,
        candidate_id: v.candidate_id || undefined,
        discovery_meeting_at: v.discovery_meeting_at
          ? (v.discovery_meeting_at as dayjs.Dayjs).toISOString()
          : undefined,
      });
      message.success("Added");
      form.resetFields();
      setAdding(false);
      refetch();
    } catch (e) {
      if ((e as { errorFields?: unknown })?.errorFields) return;
      message.error(errMsg(e));
    }
  }

  async function update(item: ProfilePackItem, patch: { status?: ProfilePackStatus; client_feedback?: string }) {
    try {
      await api.patch(`/pipeline/profile-pack/${item.id}`, patch);
      message.success("Updated");
      refetch();
    } catch (e) {
      message.error(errMsg(e));
    }
  }

  return (
    <div>
      <Button type="primary" icon={<PlusOutlined />} className="mb-3" onClick={() => setAdding(true)}>
        Send profile
      </Button>

      {isLoading ? <Loading /> : (
        <List
          dataSource={data || []}
          locale={{
            emptyText: <EmptyState size="compact" title="No profiles sent" description="Track candidate profiles shared with the client and the feedback SLA." />,
          }}
          renderItem={(item) => (
            <List.Item>
              <div className="w-full">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{item.candidate_name || item.candidate_id || "Candidate"}</span>
                  <Space>
                    {item.sla_breached && <Tag color="red">SLA breached</Tag>}
                    {!item.sla_breached && item.sla_due_soon && <Tag color="orange">SLA due soon</Tag>}
                    <Select
                      size="small"
                      style={{ width: 150 }}
                      value={item.status}
                      options={PP_STATUSES}
                      onChange={(s) => update(item, { status: s })}
                    />
                  </Space>
                </div>
                <div className="text-xs text-ink-2 mt-1">
                  {item.sent_at && <>sent {formatDateTime(item.sent_at)} · </>}
                  {item.discovery_meeting_at && <>discovery {formatDateTime(item.discovery_meeting_at)} · </>}
                  {item.sla_hours_elapsed != null && <>{Math.round(item.sla_hours_elapsed)}h elapsed</>}
                </div>
                <div className="mt-2">
                  <Input.TextArea
                    size="small"
                    rows={2}
                    placeholder="Client feedback…"
                    defaultValue={item.client_feedback || ""}
                    onBlur={(e) => {
                      const val = e.target.value;
                      if (val !== (item.client_feedback || "")) update(item, { client_feedback: val });
                    }}
                  />
                </div>
              </div>
            </List.Item>
          )}
        />
      )}

      <Modal
        open={adding}
        title="Send profile to client"
        onCancel={() => { form.resetFields(); setAdding(false); }}
        onOk={add}
        okText="Send"
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item name="candidate_name" label="Candidate name">
            <Input placeholder="Name shown to the client" />
          </Form.Item>
          <Form.Item name="candidate_id" label="Candidate ID (optional)">
            <Input placeholder="Link to an existing candidate record" />
          </Form.Item>
          <Form.Item name="discovery_meeting_at" label="Discovery meeting (optional)">
            <DatePicker showTime className="w-full" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
