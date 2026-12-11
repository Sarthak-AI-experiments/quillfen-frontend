"use client";

import { useEffect } from "react";
import { Form, Input, Select, DatePicker, Button, App, Empty, Descriptions } from "antd";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { errMsg } from "@/lib/pipeline";
import type { Handover, HandoverStatus } from "@/lib/types";
import { Loading } from "@/components/ui";

const STATUSES: { value: HandoverStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];

interface Props { opportunityId: string }

/** Shown only after CLOSED_WON. The checklist is generated server-side; the FE
 *  edits agreed_terms / onboarding_date / status / notes. */
export function HandoverTab({ opportunityId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();

  const { data, isLoading, error } = useQuery({
    queryKey: ["handover", opportunityId],
    queryFn: () => api.get<Handover>(`/pipeline/opportunities/${opportunityId}/handover`),
    enabled: !!opportunityId,
    retry: (count, e) => !(e instanceof ApiError && e.status === 404) && count < 2,
  });

  useEffect(() => {
    if (data) {
      form.setFieldsValue({
        agreed_terms: data.agreed_terms,
        onboarding_date: data.onboarding_date ? dayjs(data.onboarding_date) : null,
        status: data.status,
        notes: data.notes,
      });
    }
  }, [data, form]);

  async function save() {
    try {
      const v = await form.validateFields();
      await api.patch(`/pipeline/opportunities/${opportunityId}/handover`, {
        agreed_terms: v.agreed_terms ?? null,
        onboarding_date: v.onboarding_date ? (v.onboarding_date as dayjs.Dayjs).format("YYYY-MM-DD") : null,
        status: v.status,
        notes: v.notes ?? null,
      });
      message.success("Saved");
      qc.invalidateQueries({ queryKey: ["handover", opportunityId] });
    } catch (e) {
      if ((e as { errorFields?: unknown })?.errorFields) return;
      message.error(errMsg(e));
    }
  }

  if (isLoading) return <Loading />;
  if (error instanceof ApiError && error.status === 404) {
    return <Empty description="Handover becomes available once the deal is won (CLOSED_WON)." />;
  }
  if (!data) return <Empty description="No handover" />;

  return (
    <div className="max-w-xl">
      {data.requirement_summary && (
        <Descriptions size="small" column={1} bordered className="mb-4">
          <Descriptions.Item label="Requirement">{data.requirement_summary}</Descriptions.Item>
        </Descriptions>
      )}
      <Form form={form} layout="vertical">
        <Form.Item name="status" label="Status">
          <Select options={STATUSES} />
        </Form.Item>
        <Form.Item name="agreed_terms" label="Agreed terms">
          <Input.TextArea rows={3} />
        </Form.Item>
        <Form.Item name="onboarding_date" label="Onboarding date">
          <DatePicker className="w-full" />
        </Form.Item>
        <Form.Item name="notes" label="Notes">
          <Input.TextArea rows={3} />
        </Form.Item>
        <Button type="primary" onClick={save}>Save handover</Button>
      </Form>
    </div>
  );
}
