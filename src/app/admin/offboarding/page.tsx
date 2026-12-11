"use client";

/** HR/admin offboarding list. Mirrors the onboarding page but for kind=offboarding.
 *  - Initiate via "Start offboarding" → pick an existing user, no invite token.
 *  - Drawer reuses the same review/audit flow.
 */
import { useMemo, useState } from "react";
import {
  Alert, App, Button, Card, DatePicker, Drawer, Empty, Form, Input, Modal, Select, Table, Tag, Timeline, Tooltip, Upload,
} from "antd";
import { Loading, SkeletonRows, PAGE_SHELL } from "@/components/ui";
import {
  PlusOutlined, UploadOutlined, DownloadOutlined, CheckOutlined, CloseOutlined, HistoryOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import Link from "next/link";
import { api } from "@/lib/api";
import { useRequirePermission, Can } from "@/lib/permissions";
import { onboardingApi } from "@/lib/onboarding";
import type {
  Onboarding, ChecklistItem, OnboardingStatus, OnboardingStep, OnboardingDocument, UserRow,
} from "@/lib/types";

const STATUS_COLORS: Record<string, string> = {
  invited: "default", started: "blue", docs_in_progress: "blue",
  docs_submitted: "purple", bgv_in_progress: "purple",
  bgv_completed: "purple", hr_review: "gold",
  completed: "green", rejected: "red", withdrawn: "default",
};
const DOC_STATUS_COLORS: Record<string, string> = {
  pending_review: "gold", approved: "green",
  rejected: "red", resubmit_requested: "orange", superseded: "default",
};

const STATUSES: OnboardingStatus[] = [
  "started", "docs_in_progress", "docs_submitted", "hr_review",
  "completed", "rejected", "withdrawn",
];

export default function HrOffboardingPage() {
  useRequirePermission("onboarding", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<OnboardingStatus[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["offboardings", statusFilter],
    queryFn: () => onboardingApi.list({
      kind: "offboarding",
      status: statusFilter.length ? statusFilter : undefined,
      limit: 200,
    }),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["offboardings"] }); }

  return (
    <div className={PAGE_SHELL}>
      <Alert
        type="info"
        showIcon
        closable
        message={
          <span>
            This is the legacy offboarding view. The new unified{" "}
            <Link href="/admin/people?stage=offboarding" className="underline">
              People page
            </Link>{" "}
            shows leavers alongside everyone else.
          </span>
        }
        className="mb-4"
      />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">Offboarding</h1>
          <p className="text-sm text-ink-2">Manage employee exits, collect resignation + handover, issue relieving letters.</p>
        </div>
        <Can module="onboarding" action="create"><Button type="primary" icon={<PlusOutlined />} onClick={() => setStarting(true)}>Start offboarding</Button></Can>
      </div>

      <div className="mb-3">
        <Select
          mode="multiple" allowClear placeholder="Filter status"
          style={{ minWidth: 280 }}
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as OnboardingStatus[])}
          options={STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, " ") }))}
        />
      </div>

      <Card>
        <Table<Onboarding>
          rowKey="id"
          loading={isLoading}
          dataSource={data || []}
          pagination={false}
          onRow={(r) => ({ onClick: () => setDrawerId(r.id), style: { cursor: "pointer" } })}
          columns={[
            { title: "Employee", render: (_, r) => (
              <div>
                <div className="font-medium">{r.candidate_name}</div>
                <div className="text-xs text-ink-2">{r.candidate_email}</div>
              </div>
            )},
            { title: "Status", dataIndex: "status", render: (s) => <Tag color={STATUS_COLORS[s]}>{s.replace(/_/g, " ")}</Tag> },
            { title: "Last working day", dataIndex: "last_working_day", render: (d, r) => {
              if (!d) return "—";
              const overdue = !["completed", "rejected", "withdrawn"].includes(r.status) && dayjs(d).isBefore(dayjs(), "day");
              return <span className={overdue ? "text-red-600 dark:text-red-400 font-medium" : ""}>{dayjs(d).format("MMM D, YYYY")}</span>;
            }},
            { title: "Initiated", dataIndex: "invited_at", render: (d) => d ? dayjs(d).format("MMM D") : "—" },
          ]}
        />
      </Card>

      <StartOffboardingModal open={starting} onClose={() => setStarting(false)} onSaved={() => { refetch(); message.success("Offboarding started"); }} />
      <ReviewDrawer onboardingId={drawerId} onClose={() => setDrawerId(null)} onChanged={refetch} />
    </div>
  );
}

function StartOffboardingModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });
  const candidates = (users || []).filter((u) => u.active && u.profile_name !== "Candidate");

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Record<string, unknown> = { user_id: v.user_id, notes: v.notes };
      if (v.last_working_day) body.last_working_day = (v.last_working_day as dayjs.Dayjs).format("YYYY-MM-DD");
      await onboardingApi.initiateOffboarding(body as Parameters<typeof onboardingApi.initiateOffboarding>[0]);
      onSaved();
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
    <Modal open={open} title="Start offboarding" onCancel={onClose} onOk={submit} confirmLoading={submitting} destroyOnHidden width={520}>
      <Form form={form} layout="vertical">
        <Form.Item name="user_id" label="Employee" rules={[{ required: true }]}>
          <Select
            showSearch optionFilterProp="label"
            options={candidates.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
            placeholder="Pick the leaving employee"
          />
        </Form.Item>
        <Form.Item name="last_working_day" label="Last working day"><DatePicker className="w-full" /></Form.Item>
        <Form.Item name="notes" label="Notes (optional)"><Input.TextArea rows={3} /></Form.Item>
        <Alert showIcon type="info" message="The employee already has an Acme account, so no invite link is needed. They'll see the exit checklist on their /onboarding page." />
      </Form>
    </Modal>
  );
}

// ─── Reuse the drawer pattern from /admin/onboarding ───────────────────
// (Same shape; copied to keep this file self-contained.)
function ReviewDrawer({
  onboardingId, onClose, onChanged,
}: { onboardingId: string | null; onClose: () => void; onChanged: () => void }) {
  const { message, modal } = App.useApp();
  const open = !!onboardingId;
  const qc = useQueryClient();

  const { data: ob } = useQuery({
    queryKey: ["onboarding", onboardingId],
    queryFn: () => onboardingApi.get(onboardingId!),
    enabled: open,
  });
  const { data: items } = useQuery({
    queryKey: ["onboarding-checklist", onboardingId],
    queryFn: () => onboardingApi.checklist(onboardingId!),
    enabled: open,
  });
  const { data: steps } = useQuery({
    queryKey: ["onboarding-steps", onboardingId],
    queryFn: () => onboardingApi.steps(onboardingId!),
    enabled: open,
  });

  function refetchAll() {
    qc.invalidateQueries({ queryKey: ["onboarding", onboardingId] });
    qc.invalidateQueries({ queryKey: ["onboarding-checklist", onboardingId] });
    qc.invalidateQueries({ queryKey: ["onboarding-steps", onboardingId] });
    onChanged();
  }

  async function decide(action: "complete" | "reject" | "withdraw" | "reopen") {
    if (!ob) return;
    let note: string | undefined;
    if (action !== "complete") {
      note = await promptNote(modal, action === "reject" ? "Reject reason" : action === "withdraw" ? "Withdraw reason" : "Reopen reason");
      if (note === undefined) return;
    }
    try {
      await onboardingApi.decide(ob.id, { action, note });
      message.success("Done");
      refetchAll();
      if (action !== "reopen") onClose();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  async function updateLwd(d: dayjs.Dayjs | null) {
    if (!ob) return;
    try {
      await onboardingApi.update(ob.id, { last_working_day: d ? d.format("YYYY-MM-DD") : undefined });
      refetchAll();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} width={760} title={ob ? `${ob.candidate_name} • ${ob.candidate_email}` : "Offboarding"}>
      {!ob ? <Loading /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Tag color={STATUS_COLORS[ob.status]}>{ob.status.replace(/_/g, " ")}</Tag>
            {ob.last_working_day && <span className="text-xs text-ink-2">LWD: {dayjs(ob.last_working_day).format("MMM D, YYYY")}</span>}
          </div>

          <Card size="small" title="Last working day">
            <DatePicker
              value={ob.last_working_day ? dayjs(ob.last_working_day) : null}
              onChange={updateLwd}
              className="w-full"
            />
            <p className="text-xs text-ink-2 mt-1">Setting LWD before completing seeds the employee's exit_date on completion.</p>
          </Card>

          <Card size="small" title="Documents">
            {!items ? <SkeletonRows rows={3} cols={2} /> : (items.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No exit checklist items yet." />
            ) : (
              <div className="space-y-2">
                {items.map((it) => (
                  <DocReviewRow
                    key={it.template.id}
                    item={it}
                    onboardingId={ob.id}
                    targetUserId={ob.candidate_user_id}
                    onChanged={refetchAll}
                  />
                ))}
              </div>
            ))}
          </Card>

          <Card size="small" title={<><HistoryOutlined /> Audit history</>}>
            <div className="max-h-60 overflow-y-auto">
              {(steps || []).length === 0 ? (
                <span className="text-sm text-ink-3">No history yet.</span>
              ) : (
                <Timeline
                  className="!mb-0"
                  items={(steps || []).map((s: OnboardingStep) => ({
                    key: s.id,
                    children: (
                      <div className="text-sm">
                        <span className="font-medium">{s.step}</span>
                        <span className="text-ink-2 ml-2 text-xs">{dayjs(s.created_at).format("MMM D, HH:mm")}</span>
                        {s.note && <div className="text-ink">{s.note}</div>}
                      </div>
                    ),
                  }))}
                />
              )}
            </div>
          </Card>

          <div className="flex flex-wrap gap-2">
            {!["completed", "rejected", "withdrawn"].includes(ob.status) && (
              <>
                <Button type="primary" icon={<CheckOutlined />} onClick={() => decide("complete")}>Mark complete</Button>
                <Button icon={<CloseOutlined />} onClick={() => decide("withdraw")}>Withdraw exit</Button>
                <Button danger onClick={() => decide("reject")}>Reject</Button>
              </>
            )}
            {["completed", "rejected", "withdrawn"].includes(ob.status) && (
              <Button onClick={() => decide("reopen")}>Reopen (admin)</Button>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function DocReviewRow({
  item, onboardingId, targetUserId, onChanged,
}: {
  item: ChecklistItem;
  onboardingId: string;
  targetUserId: string;
  onChanged: () => void;
}) {
  const { message } = App.useApp();
  const t = item.template;
  const cur = item.current_document;
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewAction, setReviewAction] = useState<"approve" | "reject" | "request_resubmit" | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [genOpen, setGenOpen] = useState(false);
  const canGenerate = !!t.html_body && t.merge_vars.length > 0;

  async function generateLetter(overrides: Record<string, unknown>) {
    try {
      const blob = await onboardingApi.renderLetter(t.id, {
        user_id: targetUserId,
        overrides,
      });
      const url = URL.createObjectURL(blob);
      // Open in a new tab — HR previews, can save from there, then re-upload via
      // the existing Upload button to attach to the offboarding record.
      window.open(url, "_blank");
      // Revoke after a delay so the new tab has a chance to load the blob.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setGenOpen(false);
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  async function uploadHr(file: File) {
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: file.name, content_type: file.type },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error("Upload to storage failed");
      await onboardingApi.registerDocument(onboardingId, {
        template_id: t.id, s3_key: presign.s3_key,
        filename: file.name, content_type: file.type, size: file.size,
      });
      message.success("Uploaded");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  }

  async function download(d: OnboardingDocument) {
    const r = await onboardingApi.downloadUrl(d.id);
    window.open(r.url, "_blank");
  }

  async function submitReview() {
    if (!cur || !reviewAction) return;
    try {
      await onboardingApi.reviewDocument(cur.id, { action: reviewAction, note: reviewNote || undefined });
      setReviewOpen(false);
      setReviewNote("");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  function open(action: "approve" | "reject" | "request_resubmit") {
    setReviewAction(action);
    setReviewNote("");
    setReviewOpen(true);
  }

  return (
    <div className="border rounded p-2 bg-surface">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{t.name}</span>
            {t.required && <Tag color="red">Required</Tag>}
            {t.hr_uploaded && <Tag>HR uploads</Tag>}
            {t.outbound && <Tag color="blue">Outbound</Tag>}
            {cur && <Tag color={DOC_STATUS_COLORS[cur.status]}>{cur.status.replace(/_/g, " ")}</Tag>}
          </div>
          {cur ? (
            <div className="text-xs text-ink-2 mt-1 flex items-center gap-2">
              <span>v{cur.version} • {cur.filename}</span>
              <Button size="small" type="link" icon={<DownloadOutlined />} onClick={() => download(cur)}>Download</Button>
              {item.history.length > 0 && (
                <Tooltip title={`${item.history.length} previous version(s)`}>
                  <span className="text-ink-3">+{item.history.length} old</span>
                </Tooltip>
              )}
            </div>
          ) : <div className="text-xs text-ink-3 mt-1">Not uploaded yet</div>}
          {cur?.candidate_note && <div className="text-xs text-ink-2 mt-1">Employee: "{cur.candidate_note}"</div>}
          {cur?.review_note && <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">Reviewer: "{cur.review_note}"</div>}
        </div>
        <div className="flex flex-col items-end gap-1">
          {canGenerate && (
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={() => setGenOpen(true)}
            >
              Generate
            </Button>
          )}
          {(t.hr_uploaded || t.outbound) && (
            <Upload beforeUpload={uploadHr} showUploadList={false} maxCount={1}>
              <Button size="small" icon={<UploadOutlined />}>{t.hr_uploaded ? "Upload" : "Share"}</Button>
            </Upload>
          )}
          {cur?.status === "pending_review" && (
            <div className="flex gap-1">
              <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => open("approve")}>Approve</Button>
              <Button size="small" onClick={() => open("request_resubmit")}>Resubmit</Button>
              <Button size="small" danger icon={<CloseOutlined />} onClick={() => open("reject")}>Reject</Button>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={reviewOpen} title={reviewAction === "approve" ? "Approve document" : reviewAction === "reject" ? "Reject document" : "Request resubmit"}
        onCancel={() => setReviewOpen(false)} onOk={submitReview} destroyOnHidden
      >
        <Input.TextArea rows={3} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)}
          placeholder={reviewAction === "approve" ? "Optional approval note" : "Tell the employee what to fix"} />
      </Modal>

      {canGenerate && (
        <GenerateLetterModal
          open={genOpen}
          template={t}
          onCancel={() => setGenOpen(false)}
          onSubmit={generateLetter}
        />
      )}
    </div>
  );
}

/** Modal that collects letter-specific fields (separation date, designation
 * snapshot, etc.) and POSTs them as `overrides` to the render endpoint. */
function GenerateLetterModal({
  open, template, onCancel, onSubmit,
}: {
  open: boolean;
  template: { id: string; name: string; merge_vars: string[] };
  onCancel: () => void;
  onSubmit: (overrides: Record<string, unknown>) => void | Promise<void>;
}) {
  const [form] = Form.useForm();
  // Variables that map to data we expect to already be on the user record
  // OR that are time-of-render (current_date, company_name). We don't surface
  // these in the form — the backend fills them automatically.
  const AUTO_VARS = new Set(["current_date", "company_name"]);
  // Variables that need a date picker rather than a text input.
  const DATE_VARS = new Set([
    "date_of_exit", "date_of_joining", "date_of_resignation",
    "separation_date", "date_of_request",
  ]);
  const visible = template.merge_vars.filter((v) => !AUTO_VARS.has(v));

  async function submit() {
    const v = await form.validateFields();
    const overrides: Record<string, unknown> = {};
    for (const k of Object.keys(v)) {
      const val = v[k];
      if (val == null) continue;
      // Dayjs values → ISO date string
      if (DATE_VARS.has(k) && val && typeof val.format === "function") {
        overrides[k] = val.format("YYYY-MM-DD");
      } else {
        overrides[k] = val;
      }
    }
    await onSubmit(overrides);
  }

  return (
    <Modal
      open={open}
      title={`Generate: ${template.name}`}
      onCancel={onCancel}
      onOk={submit}
      okText="Generate PDF"
      destroyOnHidden
    >
      <Alert
        type="info"
        showIcon
        className="mb-3"
        message="Fields left blank will appear empty in the PDF. You can edit the user record and re-generate if anything's missing."
      />
      <Form form={form} layout="vertical" preserve={false}>
        {visible.map((v) => (
          <Form.Item key={v} name={v} label={prettyLabel(v)}>
            {DATE_VARS.has(v) ? (
              <DatePicker className="w-full" />
            ) : (
              <Input placeholder={`Override ${prettyLabel(v).toLowerCase()}`} />
            )}
          </Form.Item>
        ))}
      </Form>
    </Modal>
  );
}

function prettyLabel(v: string): string {
  return v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function promptNote(modal: ReturnType<typeof App.useApp>["modal"], title: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let value = "";
    modal.confirm({
      title,
      content: <Input.TextArea rows={3} onChange={(e) => { value = e.target.value; }} />,
      onOk: () => resolve(value || undefined),
      onCancel: () => resolve(undefined),
    });
  });
}
