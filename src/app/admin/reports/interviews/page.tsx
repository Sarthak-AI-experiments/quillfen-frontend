"use client";

/**
 * Interview Reports (Report Management).
 *
 * Surfaces the recruitment pipeline — Client → Requirement(JD) → Interview →
 * Candidate — as reports a recruiter/BD submits and an admin approves with
 * feedback. The list is role-scoped server-side: admins see everything,
 * everyone else sees the reports they submitted.
 *
 * Admins get an Approve / Request revision / Reject action with a feedback box;
 * authors see read-only status + the admin's feedback.
 */
import { useMemo, useState } from "react";
import { App, Button, Drawer, Empty, Input, Segmented, Select, Space, Table, Tag } from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import {
  interviewReportsApi,
  type InterviewReport,
  type InterviewReportStatus,
  type ReportDecision,
} from "@/lib/interviewReports";
import { jdApi } from "@/lib/jds";
import { api } from "@/lib/api";
import type { Candidate, JobDescription } from "@/lib/types";

const STATUS_COLOURS: Record<InterviewReportStatus, string> = {
  pending: "gold",
  approved: "green",
  rejected: "red",
  needs_revision: "orange",
};

const STATUS_FILTERS: { value: "all" | InterviewReportStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "needs_revision", label: "Needs revision" },
  { value: "rejected", label: "Rejected" },
];

export default function InterviewReportsPage() {
  useRequirePermission("interviews", "view");
  const { scope } = usePermissions();
  const isAdmin = scope("interviews", "edit") === "all";

  const [filter, setFilter] = useState<"all" | InterviewReportStatus>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: reports, isLoading } = useQuery({
    queryKey: ["interview-reports", filter],
    queryFn: () =>
      interviewReportsApi.list(filter === "all" ? {} : { status: [filter] }),
  });

  // Resolve candidate + requirement names once for the table (no N+1).
  const { data: candResp } = useQuery({
    queryKey: ["candidates-lookup-for-reports"],
    queryFn: () =>
      api.post<{ rows: Candidate[]; total: number }>("/candidates/list", {
        start_row: 0,
        end_row: 1000,
      }),
    staleTime: 60_000,
  });
  const { data: jds } = useQuery({
    queryKey: ["jds-lookup-for-reports"],
    queryFn: () => jdApi.search({ limit: 500 }),
    staleTime: 60_000,
  });

  const candById = useMemo(() => {
    const m = new Map<string, Candidate>();
    (candResp?.rows ?? []).forEach((c) => m.set(c.id, c));
    return m;
  }, [candResp]);
  const jdById = useMemo(() => {
    const m = new Map<string, JobDescription>();
    (jds ?? []).forEach((j) => m.set(j.id, j));
    return m;
  }, [jds]);

  return (
    <div className={PAGE_SHELL}>
      <h1 className="text-xl font-semibold">Interview Reports</h1>
      <p className="text-sm text-ink-2 mb-4">
        Client → Requirement → Interview → Candidate. Submitted by recruiters/BD,
        approved by admin.
      </p>

      <div className="mb-3">
        <Segmented
          options={STATUS_FILTERS}
          value={filter}
          onChange={(v) => setFilter(v as typeof filter)}
        />
      </div>

      {isLoading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : !reports || reports.length === 0 ? (
        <div className="bg-surface border rounded-lg p-6">
          <Empty description="No interview reports in your view." />
        </div>
      ) : (
        <Table<InterviewReport>
          rowKey="id"
          dataSource={reports}
          size="middle"
          pagination={{ pageSize: 50, showSizeChanger: false }}
          onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: "pointer" } })}
          columns={[
            {
              title: "Candidate",
              key: "candidate",
              render: (_, r) => {
                const c = candById.get(r.candidate_id);
                return (
                  <div>
                    <div className="font-medium">{c?.full_name ?? r.candidate_id.slice(0, 8)}</div>
                    {c?.candidate_type && (
                      <Tag color={c.candidate_type === "V" ? "purple" : "blue"}>
                        {c.candidate_type === "V" ? "Vendor" : "Managed"}
                      </Tag>
                    )}
                  </div>
                );
              },
            },
            {
              title: "Requirement",
              key: "jd",
              render: (_, r) => {
                const j = r.jd_id ? jdById.get(r.jd_id) : undefined;
                return j ? `${j.code} · ${j.title}` : <span className="text-ink-3">—</span>;
              },
            },
            {
              title: "Client",
              key: "client",
              render: (_, r) => {
                const j = r.jd_id ? jdById.get(r.jd_id) : undefined;
                return j?.client_company_name || <span className="text-ink-3">—</span>;
              },
            },
            {
              title: "Recommendation",
              dataIndex: "recommendation",
              render: (v: string | null | undefined) => v || <span className="text-ink-3">—</span>,
            },
            {
              title: "Rating",
              dataIndex: "rating",
              width: 80,
              render: (v: number | null | undefined) => (v != null ? v : <span className="text-ink-3">—</span>),
            },
            {
              title: "Status",
              dataIndex: "status",
              width: 130,
              render: (s: InterviewReportStatus) => (
                <Tag color={STATUS_COLOURS[s]}>{s.replace(/_/g, " ")}</Tag>
              ),
            },
            {
              title: "Sent",
              dataIndex: "submitted_at",
              width: 120,
              render: (v: string) => dayjs(v).format("MMM D, YYYY"),
            },
          ]}
        />
      )}

      <ReportDrawer
        reportId={openId}
        isAdmin={isAdmin}
        candById={candById}
        jdById={jdById}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
}

function ReportDrawer({
  reportId, isAdmin, candById, jdById, onClose,
}: {
  reportId: string | null;
  isAdmin: boolean;
  candById: Map<string, Candidate>;
  jdById: Map<string, JobDescription>;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<{ summary: string; recommendation?: string; rating?: number }>({ summary: "" });

  const { data: report } = useQuery({
    queryKey: ["interview-report", reportId],
    queryFn: () => interviewReportsApi.get(reportId!),
    enabled: !!reportId,
  });

  async function saveEdit() {
    if (!reportId) return;
    if (!editForm.summary.trim()) { message.error("Summary is required"); return; }
    setSubmitting(true);
    try {
      await interviewReportsApi.edit(reportId, {
        summary: editForm.summary,
        recommendation: editForm.recommendation || undefined,
        rating: editForm.rating ?? undefined,
      });
      message.success("Report updated");
      setEditing(false);
      refresh();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function refresh() {
    qc.invalidateQueries({ queryKey: ["interview-reports"] });
    qc.invalidateQueries({ queryKey: ["interview-report", reportId] });
  }

  async function decide(action: ReportDecision) {
    if (!reportId) return;
    setSubmitting(true);
    try {
      await interviewReportsApi.decide(reportId, { action, feedback: feedback || undefined });
      message.success(
        action === "approve" ? "Approved" : action === "reject" ? "Rejected" : "Sent back for revision",
      );
      setFeedback("");
      refresh();
      onClose();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const cand = report ? candById.get(report.candidate_id) : undefined;
  const jd = report?.jd_id ? jdById.get(report.jd_id) : undefined;
  const open = report?.status === "pending" || report?.status === "needs_revision";
  const decidable = isAdmin && open;
  // Non-admins only ever see their own reports (backend-scoped), so a non-admin
  // viewing an open report is its author and may edit/resubmit.
  const authorEditable = !isAdmin && open;

  function startEdit() {
    if (!report) return;
    setEditForm({
      summary: report.summary || "",
      recommendation: report.recommendation || undefined,
      rating: report.rating ?? undefined,
    });
    setEditing(true);
  }

  return (
    <Drawer
      open={!!reportId}
      onClose={onClose}
      width={560}
      title={cand ? `Report · ${cand.full_name}` : "Interview report"}
    >
      {!report ? (
        <SkeletonRows rows={5} cols={4} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Tag color={STATUS_COLOURS[report.status]}>{report.status.replace(/_/g, " ")}</Tag>
            {report.recommendation && <span className="text-sm">Rec: {report.recommendation}</span>}
            {report.rating != null && <span className="text-sm">· Rating {report.rating}</span>}
          </div>

          <div className="text-sm">
            <div className="text-ink-2">Requirement</div>
            <div>{jd ? `${jd.code} · ${jd.title}` : "—"}</div>
            {jd?.client_company_name && <div className="text-ink-2 text-xs">{jd.client_company_name}</div>}
          </div>

          <div>
            <div className="text-ink-2 text-sm mb-1">Summary</div>
            <div className="text-sm whitespace-pre-wrap bg-surface-2 border rounded p-2">
              {report.summary || <span className="text-ink-3">No summary provided.</span>}
            </div>
          </div>

          {report.approver_feedback && (
            <div>
              <div className="text-ink-2 text-sm mb-1">Approver feedback</div>
              <div className="text-sm whitespace-pre-wrap bg-amber-50 dark:bg-amber-900/25 border border-amber-200 dark:border-amber-800 rounded p-2">
                {report.approver_feedback}
              </div>
            </div>
          )}

          {decidable && (
            <div className="border-t pt-3">
              <div className="text-sm font-medium mb-2">Decision</div>
              <Input.TextArea
                rows={3}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Feedback for the recruiter (required for reject / revision)."
                className="mb-2"
              />
              <Space wrap>
                <Button type="primary" loading={submitting} onClick={() => decide("approve")}>
                  Approve
                </Button>
                <Button
                  loading={submitting}
                  disabled={!feedback.trim()}
                  onClick={() => decide("request_revision")}
                >
                  Request revision
                </Button>
                <Button danger loading={submitting} disabled={!feedback.trim()} onClick={() => decide("reject")}>
                  Reject
                </Button>
              </Space>
            </div>
          )}

          {/* Author (recruiter/BD) edit + resubmit. Editing a needs_revision
              report sends it back to pending for re-review. */}
          {authorEditable && !editing && (
            <div className="border-t pt-3">
              {report.status === "needs_revision" && (
                <div className="text-sm text-amber-700 dark:text-amber-400 mb-2">
                  An admin asked for changes. Edit your report and resubmit.
                </div>
              )}
              <Button onClick={startEdit}>Edit report</Button>
            </div>
          )}

          {authorEditable && editing && (
            <div className="border-t pt-3 space-y-3">
              <div className="text-sm font-medium">Edit report</div>
              <div>
                <div className="text-ink-2 text-sm mb-1">Recommendation</div>
                <Select
                  allowClear
                  className="w-full"
                  placeholder="e.g. Proceed"
                  value={editForm.recommendation}
                  onChange={(v) => setEditForm((f) => ({ ...f, recommendation: v }))}
                  options={["Proceed", "Hold", "Reject"].map((s) => ({ value: s, label: s }))}
                />
              </div>
              <div>
                <div className="text-ink-2 text-sm mb-1">Summary</div>
                <Input.TextArea
                  rows={4}
                  value={editForm.summary}
                  onChange={(e) => setEditForm((f) => ({ ...f, summary: e.target.value }))}
                  placeholder="What happened in the interview, strengths, concerns…"
                />
              </div>
              <Space>
                <Button type="primary" loading={submitting} onClick={saveEdit}>
                  {report.status === "needs_revision" ? "Resubmit" : "Save"}
                </Button>
                <Button onClick={() => setEditing(false)}>Cancel</Button>
              </Space>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
