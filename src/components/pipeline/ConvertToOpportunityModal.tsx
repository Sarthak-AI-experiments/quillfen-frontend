"use client";

import { Modal, Form, Input, InputNumber, Select, DatePicker, App } from "antd";
import dayjs from "dayjs";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { CURRENCIES, ENGAGEMENT_MODELS, errMsg } from "@/lib/pipeline";
import type { Opportunity } from "@/lib/types";

interface Props {
  open: boolean;
  leadId: string;
  accountId?: string | null;
  onClose: () => void;
  onConverted?: (opp: Opportunity) => void;
}

/** Convert a MEETING_SCHEDULED lead into an opportunity. Probability is set by
 *  the backend (not collected here). */
export function ConvertToOpportunityModal({
  open, leadId, accountId, onClose, onConverted,
}: Props) {
  const { message } = App.useApp();
  const router = useRouter();
  const [form] = Form.useForm();

  async function ok() {
    try {
      const v = await form.validateFields();
      const opp = await api.post<Opportunity>("/conversions", {
        lead_id: leadId,
        account_id: accountId || undefined,
        requirement_summary: v.requirement_summary || undefined,
        roles_required: v.roles_required?.length ? v.roles_required : undefined,
        engagement_model: v.engagement_model || undefined,
        estimated_value: v.estimated_value ?? undefined,
        currency: v.currency || undefined,
        expected_close_date: v.expected_close_date
          ? (v.expected_close_date as dayjs.Dayjs).format("YYYY-MM-DD")
          : undefined,
      });
      message.success("Converted to opportunity");
      form.resetFields();
      onConverted?.(opp);
      onClose();
      router.push(`/admin/opportunities?id=${opp.id}`);
    } catch (e) {
      if ((e as { errorFields?: unknown })?.errorFields) return;
      message.error(errMsg(e, "Conversion failed"));
    }
  }

  return (
    <Modal
      open={open}
      title="Convert to opportunity"
      onCancel={() => { form.resetFields(); onClose(); }}
      onOk={ok}
      okText="Convert"
      destroyOnClose
    >
      <Form form={form} layout="vertical" initialValues={{ currency: "INR" }}>
        <Form.Item name="requirement_summary" label="Requirement summary">
          <Input.TextArea rows={3} placeholder="What does the client need?" />
        </Form.Item>
        <Form.Item name="roles_required" label="Roles required">
          <Select mode="tags" placeholder="Add roles" />
        </Form.Item>
        <Form.Item name="engagement_model" label="Engagement model">
          <Select allowClear options={ENGAGEMENT_MODELS} />
        </Form.Item>
        <Form.Item name="estimated_value" label="Estimated value">
          <InputNumber min={0} className="w-full" />
        </Form.Item>
        <Form.Item name="currency" label="Currency">
          <Select options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        </Form.Item>
        <Form.Item name="expected_close_date" label="Expected close date">
          <DatePicker className="w-full" />
        </Form.Item>
        <div className="text-xs text-ink-3">
          Probability is set automatically by the system based on stage.
        </div>
      </Form>
    </Modal>
  );
}
