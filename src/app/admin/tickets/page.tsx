"use client";

import { useMemo, useState } from "react";
import {
  Segmented, Button, Input, Select, Tag, Drawer, Modal, Form, Upload, App, Empty,
  Popconfirm, Table, Tooltip,
} from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import {
  PlusOutlined, PaperClipOutlined, ReloadOutlined, CheckCircleFilled,
  ClockCircleOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ticketsApi, TICKET_CATEGORIES, TICKET_PRIORITIES,
  type Ticket, type TicketStatus, type TicketCategory, type TicketPriority,
  type TicketAttachment, type TicketDetail,
} from "@/lib/tickets";
import { formatDateTime } from "@/lib/datetime";

type Tab = "open" | "closed" | "all";
type Scope = "mine" | "assigned_to_me" | "all";

const PRIORITY_COLORS: Record<TicketPriority, string> = {
  low: "blue", medium: "default", high: "orange", critical: "red",
};

function categoryLabel(c: TicketCategory): string {
  return TICKET_CATEGORIES.find((x) => x.value === c)?.label ?? c;
}

export default function TicketsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();

  const [tab, setTab] = useState<Tab>("open");
  const [scope, setScope] = useState<Scope>("mine");
  const [category, setCategory] = useState<TicketCategory | undefined>();
  const [priority, setPriority] = useState<TicketPriority | undefined>();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const listParams = useMemo(() => ({
    status: tab === "all" ? undefined : (tab as TicketStatus),
    category,
    priority,
    search: search.trim() || undefined,
    mine_only: scope === "mine",
    assigned_to_me: scope === "assigned_to_me",
    page_size: 100,
  }), [tab, scope, category, priority, search]);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["tickets", listParams],
    queryFn: () => ticketsApi.list(listParams),
  });

  const tickets = data?.items ?? [];

  return (
    <div className={PAGE_SHELL}>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-xl font-semibold">Tickets</h1>
          <div className="text-sm text-ink-2">
            Raise and track queries — finance, HR, IT, ops, and more.
          </div>
        </div>
        <div className="flex gap-2">
          <Button icon={<ReloadOutlined />} loading={isFetching} onClick={() => refetch()} />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            Raise Ticket
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 items-center mb-3">
        <Segmented
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          options={[
            { label: "Open", value: "open" },
            { label: "Closed", value: "closed" },
            { label: "All", value: "all" },
          ]}
        />
        <Segmented
          value={scope}
          onChange={(v) => setScope(v as Scope)}
          options={[
            { label: "Raised by me", value: "mine" },
            { label: "Assigned to me", value: "assigned_to_me" },
            { label: "All visible", value: "all" },
          ]}
        />
        <Select
          allowClear placeholder="Category" style={{ width: 180 }}
          value={category} onChange={(v) => setCategory(v)}
          options={TICKET_CATEGORIES}
        />
        <Select
          allowClear placeholder="Priority" style={{ width: 140 }}
          value={priority} onChange={(v) => setPriority(v)}
          options={TICKET_PRIORITIES}
        />
        <Input.Search
          allowClear placeholder="Search code, subject, description"
          style={{ width: 280 }}
          onSearch={(v) => setSearch(v)}
        />
      </div>

      {isLoading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : tickets.length === 0 ? (
        <Empty description="No tickets" className="py-10" />
      ) : (
        /* A real Table (2026-08-27): sorting by age and priority is how you
           find the ticket waiting longest — the hand-built grid could not. */
        <Table
          rowKey="id"
          size="middle"
          dataSource={tickets}
          onRow={(t) => ({ onClick: () => setOpenId(t.id), style: { cursor: "pointer" } })}
          pagination={{ pageSize: 25, showSizeChanger: true, hideOnSinglePage: true,
            showTotal: (total) => `${total} ticket${total === 1 ? "" : "s"}` }}
          columns={[
            {
              title: "Code", dataIndex: "ticket_code", width: 130,
              render: (c: string) => <span className="font-mono text-ink">{c}</span>,
              sorter: (a, b) => a.ticket_code.localeCompare(b.ticket_code),
            },
            {
              title: "Subject", dataIndex: "subject",
              render: (_: string, t) => (
                <div className="min-w-0 max-w-[420px]">
                  <Tooltip title={t.subject}>
                    <div className="font-medium truncate">{t.subject}</div>
                  </Tooltip>
                  <div className="text-xs text-ink-2 truncate">
                    {t.created_by_name || "—"} {t.assignee_name && <> · → {t.assignee_name}</>}
                  </div>
                </div>
              ),
              sorter: (a, b) => a.subject.localeCompare(b.subject),
            },
            {
              title: "Category", dataIndex: "category", width: 150,
              render: (c: TicketCategory) => categoryLabel(c),
              filters: TICKET_CATEGORIES.map((c) => ({ text: c.label, value: c.value })),
              onFilter: (v, t) => t.category === v,
            },
            {
              title: "Priority", dataIndex: "priority", width: 110,
              render: (p: TicketPriority) => <Tag color={PRIORITY_COLORS[p]}>{p.toUpperCase()}</Tag>,
              // TICKET_PRIORITIES is ordered low → critical, so its index is
              // the severity rank: sorting descending puts critical on top.
              sorter: (a, b) =>
                TICKET_PRIORITIES.findIndex((p) => p.value === a.priority)
                - TICKET_PRIORITIES.findIndex((p) => p.value === b.priority),
              filters: TICKET_PRIORITIES.map((p) => ({ text: p.label, value: p.value })),
              onFilter: (v, t) => t.priority === v,
            },
            {
              title: "Status", dataIndex: "status", width: 110,
              render: (s: string) => s === "open"
                ? <Tag icon={<ClockCircleOutlined />} color="processing">Open</Tag>
                : <Tag icon={<CheckCircleFilled />} color="success">Closed</Tag>,
            },
            {
              title: "Created", dataIndex: "created_at", width: 170,
              render: (d: string) => <span className="text-xs text-ink-2">{formatDateTime(d)}</span>,
              sorter: (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
              defaultSortOrder: "descend",
            },
          ]}
        />
      )}

      <CreateTicketModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(t) => {
          qc.invalidateQueries({ queryKey: ["tickets"] });
          message.success(`Ticket ${t.ticket_code} raised`);
          setCreateOpen(false);
          setOpenId(t.id);
        }}
      />

      <TicketDrawer
        ticketId={openId}
        onClose={() => setOpenId(null)}
        onChanged={() => qc.invalidateQueries({ queryKey: ["tickets"] })}
      />
    </div>
  );
}


// ─── Create modal ────────────────────────────────────────────────────────
function CreateTicketModal({
  open, onClose, onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (t: Ticket) => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [attachments, setAttachments] = useState<TicketAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function uploadFile(file: File) {
    setUploading(true);
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign",
        { filename: file.name, content_type: file.type || undefined },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error(`Upload failed: ${r.status}`);
      setAttachments((prev) => [...prev, {
        s3_key: presign.s3_key, filename: file.name,
        content_type: file.type || undefined, size: file.size,
      }]);
    } catch (e: any) {
      message.error(e?.detail?.detail || e?.message || "Upload failed");
    } finally { setUploading(false); }
  }

  function close() {
    form.resetFields();
    setAttachments([]);
    onClose();
  }

  async function onOk() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const t = await ticketsApi.create({
        category: v.category, priority: v.priority,
        subject: v.subject.trim(), description: v.description.trim(),
        department: v.department?.trim() || undefined,
        attachments,
      });
      form.resetFields();
      setAttachments([]);
      onCreated(t);
    } catch (e: any) {
      if (e?.errorFields) return; // form validation
      message.error(e?.message || "Failed to create ticket");
    } finally { setSubmitting(false); }
  }

  return (
    <Modal
      open={open}
      title="Raise a ticket"
      onCancel={close}
      onOk={onOk}
      confirmLoading={submitting}
      okText="Submit"
      width={640}
      destroyOnClose
    >
      <Form form={form} layout="vertical" initialValues={{ priority: "medium" }} preserve={false}>
        <Form.Item name="subject" label="Subject" rules={[{ required: true, message: "Subject is required" }]}>
          <Input placeholder="Short summary of the issue" maxLength={240} />
        </Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="category" label="Category" rules={[{ required: true, message: "Pick a category" }]}>
            <Select options={TICKET_CATEGORIES} placeholder="Select" />
          </Form.Item>
          <Form.Item name="priority" label="Priority" rules={[{ required: true }]}>
            <Select options={TICKET_PRIORITIES} />
          </Form.Item>
        </div>
        <Form.Item name="department" label="Department (optional)">
          <Input placeholder="e.g. Engineering" maxLength={120} />
        </Form.Item>
        <Form.Item
          name="description" label="Description"
          rules={[{ required: true, message: "Describe the issue" }]}
        >
          <Input.TextArea rows={5} placeholder="Provide as much context as possible…" />
        </Form.Item>
        <Form.Item label="Attachments">
          <Upload
            multiple
            beforeUpload={(f) => { uploadFile(f as File); return false; }}
            fileList={[]}
          >
            <Button icon={<PaperClipOutlined />} loading={uploading}>
              {uploading ? "Uploading…" : "Add files"}
            </Button>
          </Upload>
          <div className="mt-2 flex flex-wrap gap-1">
            {attachments.map((a) => (
              <Tag
                key={a.s3_key}
                closable
                onClose={() => setAttachments((p) => p.filter((x) => x.s3_key !== a.s3_key))}
              >
                {a.filename}
              </Tag>
            ))}
          </div>
        </Form.Item>
      </Form>
    </Modal>
  );
}


// ─── Detail drawer ───────────────────────────────────────────────────────
function TicketDrawer({
  ticketId, onClose, onChanged,
}: {
  ticketId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [commentBody, setCommentBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeRemarks, setCloseRemarks] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: () => ticketsApi.get(ticketId!),
    enabled: !!ticketId,
  });

  async function addComment() {
    if (!ticketId || !commentBody.trim()) return;
    setPosting(true);
    try {
      await ticketsApi.comment(ticketId, commentBody.trim());
      setCommentBody("");
      qc.invalidateQueries({ queryKey: ["ticket", ticketId] });
    } catch (e: any) {
      message.error(e?.message || "Failed to add comment");
    } finally { setPosting(false); }
  }

  async function doClose() {
    if (!ticketId) return;
    // The error belongs on the field, not in a toast that vanishes while the
    // user is still looking at the empty box.
    if (!closeRemarks.trim()) {
      setCloseError("Summarise how this was resolved before closing.");
      return;
    }
    setCloseError(null);
    setClosing(true);
    try {
      await ticketsApi.close(ticketId, closeRemarks.trim());
      setCloseOpen(false);
      setCloseRemarks("");
      qc.invalidateQueries({ queryKey: ["ticket", ticketId] });
      onChanged();
      message.success("Ticket closed");
    } catch (e: any) {
      message.error(e?.message || "Failed to close ticket");
    } finally { setClosing(false); }
  }

  async function reopen() {
    if (!ticketId) return;
    try {
      await ticketsApi.reopen(ticketId);
      qc.invalidateQueries({ queryKey: ["ticket", ticketId] });
      onChanged();
      message.success("Ticket reopened");
    } catch (e: any) {
      message.error(e?.message || "Failed to reopen");
    }
  }

  const t = data as TicketDetail | undefined;

  return (
    <Drawer
      open={!!ticketId}
      onClose={onClose}
      width={680}
      title={
        t ? (
          <div className="flex items-center gap-2">
            <span className="font-mono">{t.ticket_code}</span>
            {t.status === "open" ? (
              <Tag color="processing">Open</Tag>
            ) : (
              <Tag color="success">Closed</Tag>
            )}
            <Tag color={PRIORITY_COLORS[t.priority]}>{t.priority.toUpperCase()}</Tag>
          </div>
        ) : "Ticket"
      }
      extra={
        t ? (
          t.status === "open" ? (
            <Button type="primary" onClick={() => setCloseOpen(true)}>Close ticket</Button>
          ) : (
            /* Closing asks for remarks; reopening should not be the one
               careless direction — it re-notifies every stakeholder. */
            <Popconfirm
              title="Reopen this ticket?"
              description="It goes back to the open queue and stakeholders are notified again."
              okText="Reopen"
              onConfirm={reopen}
            >
              <Button>Reopen</Button>
            </Popconfirm>
          )
        ) : null
      }
      destroyOnClose
    >
      {isLoading || !t ? (
        <SkeletonRows rows={5} cols={4} />
      ) : (
        <div className="space-y-5">
          <section>
            <h3 className="text-base font-semibold mb-1">{t.subject}</h3>
            <div className="text-xs text-ink-2 mb-3">
              {categoryLabel(t.category)} · raised by {t.created_by_name || "—"} on {formatDateTime(t.created_at)}
            </div>
            <div className="whitespace-pre-wrap bg-surface-2 rounded p-3 text-sm">
              {t.description}
            </div>
          </section>

          <section className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <Field label="Assignee" value={t.assignee_name || "Unassigned"} />
            <Field label="Reporting Manager" value={t.reporting_manager_name || "—"} />
            <Field label="Department" value={t.department || "—"} />
            <Field label="Created" value={formatDateTime(t.created_at)} />
            {t.closed_at && (
              <Field label="Closed" value={formatDateTime(t.closed_at)} />
            )}
          </section>

          {t.attachments.length > 0 && (
            <section>
              <div className="text-xs font-medium text-ink-2 mb-1">Attachments</div>
              <div className="flex flex-wrap gap-2">
                {t.attachments.map((a) => (
                  <Tag key={a.s3_key} icon={<PaperClipOutlined />}>{a.filename}</Tag>
                ))}
              </div>
            </section>
          )}

          {t.closure_remarks && (
            <section>
              <div className="text-xs font-medium text-ink-2 mb-1">Closure remarks</div>
              <div className="whitespace-pre-wrap bg-green-50 dark:bg-green-900/25 rounded p-3 text-sm">{t.closure_remarks}</div>
            </section>
          )}

          <section>
            <div className="text-xs font-medium text-ink-2 mb-2">Activity</div>
            <div className="space-y-2">
              {t.comments.length === 0 && (
                <div className="text-xs text-ink-3">No activity yet.</div>
              )}
              {t.comments.map((c) => (
                <CommentRow key={c.id} comment={c} />
              ))}
            </div>
          </section>

          {t.status === "open" && (
            <section>
              <Input.TextArea
                rows={3}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder="Add a comment…"
              />
              <div className="mt-2 text-right">
                <Button type="primary" loading={posting} onClick={addComment}
                  disabled={!commentBody.trim()}>
                  Post comment
                </Button>
              </div>
            </section>
          )}
        </div>
      )}

      <Modal
        open={closeOpen}
        title="Close ticket"
        onCancel={() => setCloseOpen(false)}
        onOk={doClose}
        confirmLoading={closing}
        okText="Close ticket"
      >
        <div className="text-sm text-ink-2 mb-2">
          Summarise how this was resolved. All stakeholders will be emailed.
        </div>
        <Input.TextArea
          rows={4}
          value={closeRemarks}
          status={closeError ? "error" : undefined}
          onChange={(e) => {
            setCloseRemarks(e.target.value);
            if (closeError && e.target.value.trim()) setCloseError(null);
          }}
          placeholder="Resolution summary…"
        />
        {closeError && <div className="mt-1 text-xs text-red-500">{closeError}</div>}
      </Modal>
    </Drawer>
  );
}


// ─── Small UI helpers ────────────────────────────────────────────────────
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-ink-2">{label}</div>
      <div>{value}</div>
    </div>
  );
}

function CommentRow({ comment }: { comment: TicketDetail["comments"][number] }) {
  const isEvent = comment.kind !== "comment";
  if (isEvent) {
    const label =
      comment.kind === "status_change" ? (comment.body || "Status changed") :
      comment.kind === "priority_change" ? (comment.body || "Priority changed") :
      comment.kind === "assignment" ? "Assignment changed" :
      comment.kind === "closure" ? "Closed" : comment.kind;
    return (
      <div className="text-xs text-ink-2 flex items-center gap-2">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-300" />
        <span>{label}</span>
        <span>· {comment.author_name || "system"}</span>
        <span>· {formatDateTime(comment.created_at)}</span>
      </div>
    );
  }
  return (
    <div className="bg-surface border rounded p-2">
      <div className="text-xs text-ink-2 mb-1">
        {comment.author_name || "Unknown"} · {formatDateTime(comment.created_at)}
      </div>
      <div className="whitespace-pre-wrap text-sm">{comment.body}</div>
    </div>
  );
}
