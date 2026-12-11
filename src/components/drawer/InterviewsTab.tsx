"use client";

import { useState } from "react";
import { List, Button, Modal, Form, Select, Input, InputNumber, DatePicker, App, Tag, Popconfirm } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { jdApi } from "@/lib/jds";
import { interviewReportsApi } from "@/lib/interviewReports";
import { formatDateTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import type { Interview, InterviewStage, InterviewStatus, InterviewFormat, UserRow } from "@/lib/types";

const STAGES: InterviewStage[] = ["screening", "l1", "l2", "managerial", "final", "offer"];
const STATUSES: InterviewStatus[] = ["scheduled", "completed", "on_hold", "next_round", "cancelled", "no_show"];
const FORMATS: { value: InterviewFormat; label: string }[] = [
  { value: "virtual", label: "Virtual" },
  { value: "in_person", label: "In-person" },
];

interface Props { candidateId: string }

export function InterviewsTab({ candidateId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [reportFor, setReportFor] = useState<Interview | null>(null);

  const { data } = useQuery({
    queryKey: ["interviews", candidateId],
    queryFn: () => api.get<Interview[]>(`/interviews?candidate_id=${candidateId}`),
  });
  // Resolve requirement (JD) codes for display on each interview row.
  const { data: jds } = useQuery({
    queryKey: ["jds-lookup-for-interviews"],
    queryFn: () => jdApi.search({ limit: 500 }),
    staleTime: 60_000,
  });
  const jdById = new Map((jds || []).map((j) => [j.id, j]));

  function refetch() { qc.invalidateQueries({ queryKey: ["interviews", candidateId] }); }

  async function remove(id: string) {
    try {
      await api.delete(`/interviews/${id}`);
      message.success("Deleted");
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)} className="mb-3">
        Schedule interview
      </Button>
      <List
        dataSource={data || []}
        locale={{
          emptyText: (
            <EmptyState
              size="compact"
              title="No interviews scheduled"
              description="Track screening, L1/L2, managerial rounds and feedback per stage."
              primaryAction={{ label: "Schedule interview", onClick: () => setCreating(true) }}
            />
          ),
        }}
        renderItem={(i) => (
          <List.Item
            actions={[
              <Button key="report" size="small" type="link" onClick={() => setReportFor(i)}>
                Submit report
              </Button>,
              <Popconfirm
                key="del"
                title="Delete this interview?"
                description={
                  i.feedback || i.score != null
                    ? "Feedback and scoring will be permanently lost."
                    : "This interview record will be removed."
                }
                okText="Delete"
                okButtonProps={{ danger: true }}
                onConfirm={() => remove(i.id)}
              >
                <Button size="small" danger>Delete</Button>
              </Popconfirm>,
            ]}
          >
            <div>
              <div className="font-medium">
                <Tag color="blue">{i.stage}</Tag>
                <Tag>{i.status.replace(/_/g, " ")}</Tag>
                {i.format && <Tag color={i.format === "virtual" ? "cyan" : "default"}>{i.format === "virtual" ? "Virtual" : "In-person"}</Tag>}
                {i.jd_id && jdById.get(i.jd_id) && (
                  <Tag color="geekblue">{jdById.get(i.jd_id)!.code}</Tag>
                )}
                {i.score != null && <span className="ml-2 text-sm">Score: {i.score}</span>}
              </div>
              <div className="text-xs text-ink-2 mt-1 flex items-center gap-2">
                <span>{i.scheduled_at ? formatDateTime(i.scheduled_at) : "no time set"}</span>
                {i.location && <span>· {i.location}</span>}
                {i.meet_link && (
                  <a href={i.meet_link} target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400">Join</a>
                )}
              </div>
              {i.feedback && <div className="text-sm text-ink-2 mt-2">{i.feedback}</div>}
            </div>
          </List.Item>
        )}
      />
      <CreateInterviewModal
        open={creating}
        candidateId={candidateId}
        onClose={() => { setCreating(false); refetch(); }}
      />
      <SubmitReportModal
        interview={reportFor}
        onClose={() => setReportFor(null)}
      />
    </div>
  );
}

function SubmitReportModal({
  interview, onClose,
}: { interview: Interview | null; onClose: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  async function onOk() {
    if (!interview) return;
    try {
      const v = await form.validateFields();
      await interviewReportsApi.submit({
        interview_id: interview.id,
        summary: v.summary || undefined,
        recommendation: v.recommendation || undefined,
        rating: v.rating ?? undefined,
      });
      message.success("Report submitted for approval");
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    }
  }

  return (
    <Modal
      open={!!interview}
      title="Submit interview report"
      onCancel={onClose}
      onOk={onOk}
      okText="Submit for approval"
      destroyOnClose
    >
      <p className="text-sm text-ink-2 mb-3">
        Goes to an admin for approval and feedback.
      </p>
      <Form form={form} layout="vertical">
        <Form.Item name="recommendation" label="Recommendation">
          <Select
            allowClear
            placeholder="e.g. Proceed"
            options={["Proceed", "Hold", "Reject"].map((s) => ({ value: s, label: s }))}
          />
        </Form.Item>
        <Form.Item name="rating" label="Rating (0-5)">
          <InputNumber min={0} max={5} step={0.5} className="w-full" />
        </Form.Item>
        <Form.Item name="summary" label="Summary" rules={[{ required: true, message: "Add a short summary" }]}>
          <Input.TextArea rows={4} placeholder="What happened in the interview, strengths, concerns…" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function CreateInterviewModal({
  open, candidateId, onClose,
}: { open: boolean; candidateId: string; onClose: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
  });
  // Open requirements (job descriptions) to attach this interview to.
  const { data: jds } = useQuery({
    queryKey: ["jds-open-for-interview"],
    queryFn: () => jdApi.search({ status: ["open"], limit: 200 }),
    enabled: open,
  });

  async function onOk() {
    try {
      const v = await form.validateFields();
      const created = await api.post<Interview>("/interviews", {
        candidate_id: candidateId,
        jd_id: v.jd_id || null,
        stage: v.stage,
        status: v.status,
        format: v.format || null,
        location: v.location || null,
        scheduled_at: v.scheduled_at ? (v.scheduled_at as dayjs.Dayjs).toISOString() : null,
        score: v.score ?? null,
        feedback: v.feedback || null,
        interviewer_user_ids: v.interviewer_user_ids || [],
      });
      message.success(
        created?.meet_link ? "Scheduled — calendar invite sent" : "Scheduled",
      );
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Failed");
    }
  }

  return (
    <Modal open={open} title="Schedule interview" onCancel={onClose} onOk={onOk} destroyOnClose>
      <Form form={form} layout="vertical" initialValues={{ stage: "screening", status: "scheduled" }}>
        <Form.Item name="jd_id" label="Requirement (Job Description)">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Link to a client requirement (optional)"
            options={(jds || []).map((j) => ({
              value: j.id,
              label: `${j.code} · ${j.title}${j.client_company_name ? ` — ${j.client_company_name}` : ""}`,
            }))}
          />
        </Form.Item>
        <Form.Item name="stage" label="Stage" rules={[{ required: true }]}>
          <Select options={STAGES.map((s) => ({ value: s, label: s }))} />
        </Form.Item>
        <Form.Item name="status" label="Status">
          <Select options={STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, " ") }))} />
        </Form.Item>
        <Form.Item name="format" label="Format">
          <Select allowClear placeholder="Virtual / In-person" options={FORMATS} />
        </Form.Item>
        <Form.Item name="location" label="Location" tooltip="Room/address for in-person; optional note otherwise">
          <Input placeholder="e.g. Meeting Room 2, or Bangalore office" />
        </Form.Item>
        <Form.Item name="scheduled_at" label="Scheduled at" tooltip="An invite with a Meet link is sent to the candidate + panel when a time is set.">
          <DatePicker showTime className="w-full" />
        </Form.Item>
        <Form.Item name="interviewer_user_ids" label="Interviewers">
          <Select
            mode="multiple"
            options={(users || []).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
          />
        </Form.Item>
        <Form.Item name="score" label="Score (0-5)">
          <InputNumber min={0} max={5} step={0.5} className="w-full" />
        </Form.Item>
        <Form.Item name="feedback" label="Feedback"><Input.TextArea rows={3} /></Form.Item>
      </Form>
    </Modal>
  );
}
