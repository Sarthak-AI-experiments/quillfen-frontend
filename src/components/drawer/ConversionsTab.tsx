"use client";

import { useState } from "react";
import { Button, List, Tag, Modal, Form, Select, Input, InputNumber, App, Popconfirm } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import type { Opportunity, OpportunityState } from "@/lib/types";

// TODO(phase4): full Opportunity UI — roles_required, engagement_model, probability,
// expected_close_date, requirement_summary, loss_reason. For now we create/display
// the core fields (state + estimated_value).
const STATES: OpportunityState[] = [
  "NEW", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "CLOSED_WON", "CLOSED_LOST",
];
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AUD", "SGD"];

interface Props { leadId: string }

export function ConversionsTab({ leadId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);

  const { data } = useQuery({
    queryKey: ["conversions", leadId],
    queryFn: () => api.get<Opportunity[]>(`/conversions?lead_id=${leadId}`),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["conversions", leadId] }); }

  async function remove(c: Opportunity) {
    try { await api.delete(`/conversions/${c.id}`); message.success("Removed"); refetch(); }
    catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)} className="mb-3">
        Log opportunity
      </Button>
      <List
        dataSource={data || []}
        locale={{
          emptyText: (
            <EmptyState
              size="compact"
              title="No opportunities yet"
              description="Track the deal — qualified, proposal sent, won — so reports stay accurate."
              primaryAction={{ label: "Log opportunity", onClick: () => setCreating(true) }}
            />
          ),
        }}
        renderItem={(c) => (
          <List.Item
            actions={[
              <Popconfirm key="del" title="Remove this opportunity?" onConfirm={() => remove(c)}>
                <Button size="small" danger>Remove</Button>
              </Popconfirm>,
            ]}
          >
            <List.Item.Meta
              title={
                <div>
                  <Tag color={tagColor(c.state)}>{c.state}</Tag>
                  {c.estimated_value != null && (
                    <span className="text-sm">{c.currency || ""} {c.estimated_value}</span>
                  )}
                </div>
              }
              description={
                <div className="text-xs text-ink-2">
                  {c.updated_at && formatDateTime(c.updated_at)}
                  {c.notes && <div className="mt-1 text-ink-2">{c.notes}</div>}
                </div>
              }
            />
          </List.Item>
        )}
      />
      <CreateOpportunityModal
        open={creating}
        leadId={leadId}
        onClose={() => { setCreating(false); refetch(); }}
      />
    </div>
  );
}

function tagColor(t: string): string {
  if (t === "CLOSED_WON") return "green";
  if (t === "CLOSED_LOST") return "red";
  if (t === "QUALIFIED") return "blue";
  if (t === "PROPOSAL_SENT" || t === "NEGOTIATION") return "geekblue";
  return "default";
}

function CreateOpportunityModal({
  open, leadId, onClose,
}: { open: boolean; leadId: string; onClose: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  async function onOk() {
    try {
      const v = await form.validateFields();
      // TODO(phase4): send the full Opportunity payload (roles_required,
      // engagement_model, probability, expected_close_date, requirement_summary).
      await api.post("/conversions", {
        lead_id: leadId,
        state: v.state,
        estimated_value: v.estimated_value ?? null,
        currency: v.currency || null,
        notes: v.notes || null,
      });
      message.success("Logged");
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Failed");
    }
  }

  return (
    <Modal open={open} title="Log opportunity" onCancel={onClose} onOk={onOk} destroyOnClose>
      <Form form={form} layout="vertical" initialValues={{ state: "NEW", currency: "INR" }}>
        <Form.Item name="state" label="State" rules={[{ required: true }]}>
          <Select options={STATES.map((t) => ({ value: t, label: t }))} />
        </Form.Item>
        <Form.Item name="estimated_value" label="Estimated value">
          <InputNumber min={0} className="w-full" />
        </Form.Item>
        <Form.Item name="currency" label="Currency">
          <Select options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        </Form.Item>
        <Form.Item name="notes" label="Notes"><Input.TextArea rows={3} /></Form.Item>
      </Form>
    </Modal>
  );
}
