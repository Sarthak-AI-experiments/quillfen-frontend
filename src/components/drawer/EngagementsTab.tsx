"use client";

import { useState } from "react";
import { List, Button, Modal, Form, Select, Input, App, Tag, Popconfirm } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { EmptyState } from "@/components/EmptyState";
import type { Company, Engagement, EngagementType } from "@/lib/types";

// vendor_submission retired for NEW records (2026-08-29): a vendor float on
// the requirement creates the tracked submission, with the rate and reply
// attached. Old rows still render via TYPE_LABEL.
const TYPES: EngagementType[] = ["client_pursuit", "placement"];

const TYPE_LABEL: Record<string, string> = {
  vendor_submission: "Vendor submission",
  client_pursuit: "Client pursuit",
  placement: "Placement",
};

interface Props { candidateId: string }

export function EngagementsTab({ candidateId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);

  const { data } = useQuery({
    queryKey: ["engagements", candidateId],
    queryFn: () => api.get<Engagement[]>(`/candidates/${candidateId}/engagements`),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["engagements", candidateId] }); }

  async function remove(id: string) {
    try {
      await api.delete(`/candidates/${candidateId}/engagements/${id}`);
      message.success("Removed");
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)} className="mb-3">
        Add engagement
      </Button>
      <List
        dataSource={data || []}
        locale={{
          emptyText: (
            <EmptyState
              size="compact"
              title="No engagements yet"
              description="Link this candidate to client pursuits or placements. Vendor submissions are tracked on the requirement itself."
              primaryAction={{ label: "Add engagement", onClick: () => setCreating(true) }}
            />
          ),
        }}
        renderItem={(e) => (
          <List.Item
            actions={[
              <Popconfirm
                key="del"
                title="Remove engagement?"
                description="This unlinks the candidate from the company. Past interviews stay but lose the engagement context."
                okText="Remove"
                okButtonProps={{ danger: true }}
                onConfirm={() => remove(e.id)}
              >
                <Button size="small" danger>Remove</Button>
              </Popconfirm>,
            ]}
          >
            <div>
              <CompanyName id={e.company_id} />
              <div className="text-xs text-ink-2 mt-1">
                <Tag>{TYPE_LABEL[e.engagement_type] || e.engagement_type}</Tag>
                <Tag color={e.status === "active" ? "green" : "default"}>{e.status}</Tag>
                {e.role_title}
              </div>
            </div>
          </List.Item>
        )}
      />
      <CreateEngagementModal
        open={creating}
        candidateId={candidateId}
        onClose={() => { setCreating(false); refetch(); }}
      />
    </div>
  );
}

function CompanyName({ id }: { id: string }) {
  const { data } = useQuery({
    queryKey: ["company", id],
    queryFn: () => api.get<Company>(`/companies/${id}`),
  });
  return <span className="font-medium">{data?.name || id}</span>;
}

function CreateEngagementModal({
  open, candidateId, onClose,
}: { open: boolean; candidateId: string; onClose: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [companyType, setCompanyType] = useState<"vendor" | "client">("vendor");

  // Fetch a small page of companies for the picker
  // Names only — the picker must work for recruiters, who hold no
  // `companies` grant (vendor names still require vendors.view server-side).
  const { data: companies } = useQuery({
    queryKey: ["companies-picker", companyType],
    queryFn: () => api.get<{ id: string; name: string }[]>(`/companies/options?company_type=${companyType}`),
  });

  async function onOk() {
    try {
      const v = await form.validateFields();
      await api.post(`/candidates/${candidateId}/engagements`, v);
      message.success("Added");
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Failed");
    }
  }

  return (
    <Modal open={open} title="Add engagement" onCancel={onClose} onOk={onOk} destroyOnClose>
      <Form form={form} layout="vertical" initialValues={{ engagement_type: "client_pursuit", status: "active" }}>
        <Form.Item label="Company type">
          <Select
            value={companyType}
            onChange={(v) => { setCompanyType(v); form.setFieldValue("company_id", undefined); }}
            options={[
              { value: "vendor", label: "Vendor" },
              { value: "client", label: "Client" },
            ]}
          />
        </Form.Item>
        <Form.Item name="company_id" label="Company" rules={[{ required: true }]}>
          <Select
            showSearch
            optionFilterProp="label"
            options={(companies || []).map((c) => ({ value: c.id, label: c.name }))}
          />
        </Form.Item>
        <Form.Item name="engagement_type" label="Type" rules={[{ required: true }]}>
          <Select options={TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
        </Form.Item>
        <Form.Item name="role_title" label="Role title"><Input /></Form.Item>
        <Form.Item name="status" label="Status">
          <Select options={[
            { value: "active", label: "active" },
            { value: "paused", label: "paused" },
            { value: "closed", label: "closed" },
          ]} />
        </Form.Item>
        <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} /></Form.Item>
      </Form>
    </Modal>
  );
}
