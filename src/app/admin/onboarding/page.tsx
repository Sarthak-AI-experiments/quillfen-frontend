"use client";

/** HR/admin onboarding list + invite + drawer for review. */
import { useState } from "react";
import { PAGE_SHELL } from "@/components/ui";
import {
  Card, Button, Modal, Form, Input, Select, App, Switch, Tag, Table, Drawer,
  DatePicker, Tooltip, Alert,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import Link from "next/link";
import { api } from "@/lib/api";
import { useRequirePermission, Can } from "@/lib/permissions";
import { onboardingApi } from "@/lib/onboarding";
import { projectApi } from "@/lib/timesheets";
import { InvitePersonDrawer } from "@/components/people/InvitePersonDrawer";
import { OnboardingChecklistPanel, STATUS_COLORS } from "@/components/onboarding/OnboardingChecklistPanel";
import type { Onboarding, OnboardingStatus, UserRow } from "@/lib/types";

const ALL_STATUSES: OnboardingStatus[] = [
  "invited", "started", "docs_in_progress", "docs_submitted",
  "bgv_in_progress", "bgv_completed", "hr_review",
  "completed", "rejected", "withdrawn",
];

export default function HrOnboardingPage() {
  useRequirePermission("onboarding", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [inviting, setInviting] = useState(false);
  // New unified People invite. Replaces the legacy 'Invite candidate' modal
  // once HR has migrated; today both buttons are visible so people can ease
  // into the new form.
  const [invitingPerson, setInvitingPerson] = useState(false);
  const { data: usersForManagers } = useQuery({
    queryKey: ["users-for-people-invite"],
    queryFn: () => api.get<UserRow[]>("/users"),
    enabled: invitingPerson,
    staleTime: 60_000,
  });
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<OnboardingStatus[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["onboardings", statusFilter],
    queryFn: () => onboardingApi.list({
      kind: "onboarding",
      status: statusFilter.length ? statusFilter : undefined,
      limit: 200,
    }),
  });

  function refetch() {
    qc.invalidateQueries({ queryKey: ["onboardings"] });
  }

  return (
    <div className={PAGE_SHELL}>
      <Alert
        type="info"
        showIcon
        closable
        message={
          <span>
            This is the legacy onboarding view. The new unified{" "}
            <Link href="/admin/people?stage=onboarding" className="underline">
              People page
            </Link>{" "}
            shows candidates, active employees, and leavers in one place.
          </span>
        }
        className="mb-4"
      />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">Onboarding</h1>
          <p className="text-sm text-ink-2">Invite candidates, review documents, run BGV.</p>
        </div>
        <Can module="onboarding" action="create">
          <div className="flex items-center gap-2">
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setInvitingPerson(true)}
            >
              Invite person
            </Button>
            <Tooltip title="Legacy invite — collects only name + email. The 'Invite person' button captures designation, identity, and education in one go.">
              <Button onClick={() => setInviting(true)}>Legacy invite</Button>
            </Tooltip>
          </div>
        </Can>
      </div>

      <div className="mb-3">
        <Select
          mode="multiple" allowClear placeholder="Filter status"
          style={{ minWidth: 280 }}
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as OnboardingStatus[])}
          options={ALL_STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, " ") }))}
        />
      </div>

      <Card>
        <Table<Onboarding>
          rowKey="id"
          loading={isLoading}
          dataSource={data || []}
          pagination={false}
          locale={{
            emptyText: (
              <div className="py-10 text-center">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-900/25 text-indigo-600 dark:text-indigo-400 mb-3">
                  <PlusOutlined />
                </div>
                <div className="text-sm font-medium text-ink">No candidates yet</div>
                <p className="text-xs text-ink-2 max-w-sm mx-auto mb-3">
                  Invite your first candidate to kick off the onboarding flow. They'll get an
                  email with a link to upload documents, sign MSA/NDA, and complete video KYC.
                </p>
                <Can module="onboarding" action="create">
                  <Button type="primary" icon={<PlusOutlined />} onClick={() => setInvitingPerson(true)}>
                    Invite person
                  </Button>
                </Can>
              </div>
            ),
          }}
          onRow={(r) => ({ onClick: () => setDrawerId(r.id), style: { cursor: "pointer" } })}
          columns={[
            { title: "Candidate", render: (_, r) => (
              <div>
                <div className="font-medium">{r.candidate_name}</div>
                <div className="text-xs text-ink-2">{r.candidate_email}</div>
              </div>
            )},
            { title: "Role", dataIndex: "role_title" },
            { title: "Status", dataIndex: "status", render: (s) => <Tag color={STATUS_COLORS[s]}>{s.replace(/_/g, " ")}</Tag> },
            { title: "BGV", dataIndex: "bgv_status", render: (s) => s !== "not_started" ? <Tag>{s.replace(/_/g, " ")}</Tag> : "—" },
            { title: "KYC", dataIndex: "kyc_status", width: 130, render: (s) => {
              if (!s) return <span className="text-ink-3 text-xs">Not started</span>;
              const tone: Record<string, string> = {
                pending_review: "gold", approved: "green", rejected: "red",
                resubmit_requested: "orange", superseded: "default",
              };
              return <Tag color={tone[s] || "default"}>{s.replace(/_/g, " ")}</Tag>;
            }},
            { title: "Face match", dataIndex: "face_match_decision", width: 140, render: (d) => {
              if (!d) return <span className="text-ink-3 text-xs">—</span>;
              const tone: Record<string, string> = {
                match: "green", mismatch: "red", indeterminate: "default",
                hr_match: "green", hr_mismatch: "red",
              };
              const label = d.startsWith("hr_") ? `HR: ${d.slice(3)}` : d;
              return <Tag color={tone[d] || "default"}>{label}</Tag>;
            }},
            { title: "Start", dataIndex: "start_date", render: (d) => d ? dayjs(d).format("MMM D, YYYY") : "—" },
            { title: "Due", dataIndex: "due_date", render: (d, r) => {
              if (!d) return "—";
              const overdue = !["completed", "rejected", "withdrawn"].includes(r.status) && dayjs(d).isBefore(dayjs(), "day");
              return <span className={overdue ? "text-red-600 dark:text-red-400 font-medium" : ""}>{dayjs(d).format("MMM D, YYYY")}</span>;
            }},
            { title: "Invited", dataIndex: "invited_at", render: (d) => d ? dayjs(d).format("MMM D, YYYY") : "—" },
          ]}
        />
      </Card>

      <InviteModal open={inviting} onClose={() => setInviting(false)} onSaved={() => { refetch(); message.success("Invite sent"); }} />
      <InvitePersonDrawer
        open={invitingPerson}
        onClose={() => setInvitingPerson(false)}
        onCreated={() => {
          refetch();
          message.success("Person added");
        }}
        managers={usersForManagers}
      />
      <ReviewDrawer onboardingId={drawerId} onClose={() => setDrawerId(null)} onChanged={refetch} />
    </div>
  );
}

function InviteModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (ob: Onboarding) => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const projects = useQuery({ queryKey: ["projects", "active"], queryFn: () => projectApi.list({ status: "active" }), enabled: open, staleTime: 60_000 });

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Record<string, unknown> = { ...v };
      if (v.start_date) body.start_date = (v.start_date as dayjs.Dayjs).format("YYYY-MM-DD");
      if (v.due_date) body.due_date = (v.due_date as dayjs.Dayjs).format("YYYY-MM-DD");
      const ob = await onboardingApi.invite(body as Parameters<typeof onboardingApi.invite>[0]);
      onSaved(ob);
      // We don't expose the raw token through the standard API; show a "share manually" hint
      // by linking to the candidate's accept page. The HR sender may copy from email.
      form.resetFields();
      onClose();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} title="Invite candidate" onCancel={onClose} onOk={submit} confirmLoading={submitting} destroyOnHidden width={520}>
      <Form form={form} layout="vertical" initialValues={{ send_email: true }}>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="name" label="Full name" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: "email" }]}><Input /></Form.Item>
          <Form.Item name="phone" label="Phone"><Input placeholder="+91 9XXXXXXXXX" /></Form.Item>
          <Form.Item name="role_title" label="Role title"><Input /></Form.Item>
          <Form.Item name="department" label="Department"><Input /></Form.Item>
          <Form.Item name="project_ids" label="Projects" extra="Placed on these projects now, so their first timesheet is not empty."><Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="Projects they will log time to" options={(projects.data || []).map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))} /></Form.Item>
          <Form.Item name="location" label="Location"><Input /></Form.Item>
          <Form.Item name="start_date" label="Start date"><DatePicker className="w-full" /></Form.Item>
          <Form.Item name="due_date" label="Docs due"><DatePicker className="w-full" /></Form.Item>
          <Form.Item name="send_email" label="Send invite email" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Alert type="info" showIcon
          message="Invite emails are sent via SES from the workspace's verified sender. If SES is unavailable the invite is still created — copy the link from the audit log and share manually."
        />
      </Form>
    </Modal>
  );
}


function ReviewDrawer({
  onboardingId, onClose, onChanged,
}: { onboardingId: string | null; onClose: () => void; onChanged: () => void }) {
  const { data: ob } = useQuery({
    queryKey: ["onboarding", onboardingId],
    queryFn: () => onboardingApi.get(onboardingId!),
    enabled: !!onboardingId,
  });
  return (
    <Drawer open={!!onboardingId} onClose={onClose} width={760} title={ob ? `${ob.candidate_name} • ${ob.candidate_email}` : "Onboarding"}>
      <OnboardingChecklistPanel onboardingId={onboardingId} onChanged={onChanged} onClose={onClose} />
    </Drawer>
  );
}
