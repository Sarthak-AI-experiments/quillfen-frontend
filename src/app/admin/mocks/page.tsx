"use client";

/**
 * Mock interview tracking for bench resources / candidates.
 * Single page: list + create + edit modal. Status filter at the top.
 */
import { useState, useEffect } from "react";
import { App, Button, DatePicker, Empty, Input, InputNumber, Modal, Segmented, Select, Table, Tag, Tooltip } from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { resourcesApi } from "@/lib/resources";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";

interface UserRow { id: string; name: string; email: string; }

interface Mock {
  id: string;
  user_id: string | null;
  candidate_id: string | null;
  mock_date: string;
  mode: string | null;
  domain_skill: string | null;
  panel_member_ids: string[] | null;
  status: string;
  score: number | null;
  panel_feedback: string | null;
  improvement_areas: string | null;
  final_recommendation: string | null;
}

const STATUS_OPTIONS = ["pending", "completed", "qualified", "needs_improvement", "rejected"] as const;
const STATUS_COLORS: Record<string, string> = {
  pending: "default", completed: "blue", qualified: "green",
  needs_improvement: "gold", rejected: "red",
};

type Filter = "pending" | "completed" | "qualified" | "rejected" | "all";

export default function MocksPage() {
  useRequirePermission("timesheets", "view"); // reusing a reasonable scope
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<Mock | null>(null);
  const [creating, setCreating] = useState(false);

  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
  });
  const usersById = new Map((users || []).map((u) => [u.id, u]));

  const { data: roster } = useQuery({
    queryKey: ["resources", true],
    queryFn: () => resourcesApi.roster(true),
    staleTime: 60_000,
  });
  const resourceByCandidate = new Map((roster || []).map((r) => [r.candidate_id, r]));

  const { data: mocks, isLoading } = useQuery({
    queryKey: ["mocks", filter],
    queryFn: () => api.get<Mock[]>(
      filter === "all" ? "/mock-interviews" : `/mock-interviews?status=${filter}`,
    ),
  });

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-4 flex items-center gap-2 flex-wrap">
        <Segmented
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          options={[
            { value: "pending", label: "Pending" },
            { value: "completed", label: "Completed" },
            { value: "qualified", label: "Qualified" },
            { value: "rejected", label: "Rejected" },
            { value: "all", label: "All" },
          ]}
        />
        <div className="flex-1" />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
          Schedule mock
        </Button>
      </div>

      {isLoading ? <SkeletonRows rows={6} cols={5} /> : !mocks?.length ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            <span>
              No mocks in this view.
              <span className="block text-xs text-ink-3 mt-1">
                Mocks are the quality gate — a resource reaches the Bench by qualifying here.
              </span>
            </span>
          }
        />
      ) : (
        <Table<Mock>
          rowKey="id"
          dataSource={mocks}
          pagination={{ pageSize: 25, hideOnSinglePage: true, showTotal: (n) => `${n} mocks` }}
          onRow={(r) => ({ onClick: () => setEditing(r), style: { cursor: "pointer" } })}
          columns={[
            { title: "Date", dataIndex: "mock_date", width: 140,
              render: (v) => dayjs(v).format("MMM D, YYYY"),
              sorter: (a, b) => dayjs(a.mock_date).valueOf() - dayjs(b.mock_date).valueOf(),
              defaultSortOrder: "descend" },
            { title: "Subject", key: "subject", width: 200,
              // A raw id fragment is unreadable on its own — at least offer
              // the full value on hover.
              render: (_, r) => {
                if (r.user_id) return usersById.get(r.user_id)?.name
                  || <Tooltip title={r.user_id}><span className="font-mono text-xs">{r.user_id.slice(0, 8)}</span></Tooltip>;
                if (r.candidate_id) {
                  const res = resourceByCandidate.get(r.candidate_id);
                  return res ? res.name
                    : <Tooltip title={r.candidate_id}><span className="font-mono text-xs">{r.candidate_id.slice(0, 8)}</span></Tooltip>;
                }
                return "—";
              } },
            { title: "Skill / domain", dataIndex: "domain_skill", width: 160,
              render: (v) => v || <span className="text-ink-3">—</span> },
            { title: "Status", dataIndex: "status", width: 140,
              render: (s) => <Tag color={STATUS_COLORS[s] || "default"}>{s.replace(/_/g, " ")}</Tag> },
            { title: "Score", dataIndex: "score", width: 80,
              render: (v) => v != null ? <b>{v}</b> : <span className="text-ink-3">—</span>,
              sorter: (a, b) => (a.score ?? -1) - (b.score ?? -1) },
            { title: "Panel", dataIndex: "panel_member_ids", width: 190,
              render: (v: string[] | null) => {
                const names = (v || []).map((id) => usersById.get(id)?.name).filter(Boolean);
                if (names.length === 0) return <span className="text-ink-3">—</span>;
                return (
                  <span className="text-[12.5px] text-ink-2">
                    {names.slice(0, 2).join(", ")}{names.length > 2 ? ` +${names.length - 2}` : ""}
                  </span>
                );
              } },
          ]}
        />
      )}

      <MockModal
        open={creating || !!editing}
        record={editing}
        users={users || []}
        resources={roster || []}
        onClose={() => { setCreating(false); setEditing(null); }}
      />
    </div>
  );
}

function MockModal({
  open, record, users, resources, onClose,
}: {
  open: boolean; record: Mock | null; users: UserRow[];
  resources: { id: string; candidate_id: string; name: string; stored_state: string; excluded_at?: string | null }[];
  onClose: () => void;
}) {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [subjectCandidateId, setSubjectCandidateId] = useState<string | undefined>();
  const [mockDate, setMockDate] = useState<dayjs.Dayjs | null>(dayjs());
  const [mode, setMode] = useState<string | undefined>();
  const [skill, setSkill] = useState("");
  const [panel, setPanel] = useState<string[]>([]);
  const [status, setStatus] = useState<string>("pending");
  const [score, setScore] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const [improvement, setImprovement] = useState("");
  const [recommendation, setRecommendation] = useState("");

  useEffect(() => {
    if (record) {
      setMockDate(dayjs(record.mock_date));
      setMode(record.mode || undefined);
      setSkill(record.domain_skill || "");
      setPanel(record.panel_member_ids || []);
      setStatus(record.status);
      setScore(record.score);
      setFeedback(record.panel_feedback || "");
      setImprovement(record.improvement_areas || "");
      setRecommendation(record.final_recommendation || "");
    } else {
      setSubjectCandidateId(undefined); setMockDate(dayjs());
      setMode(undefined); setSkill(""); setPanel([]);
      setStatus("pending"); setScore(null);
      setFeedback(""); setImprovement(""); setRecommendation("");
    }
  }, [record?.id, open]);

  async function save() {
    if (!mockDate) return;
    try {
      if (record) {
        await api.patch(`/mock-interviews/${record.id}`, {
          mock_date: mockDate.toISOString(), mode, domain_skill: skill || null,
          panel_member_ids: panel, status, score,
          panel_feedback: feedback || null,
          improvement_areas: improvement || null,
          final_recommendation: recommendation || null,
        });
      } else {
        if (!subjectCandidateId) { message.error("Pick a roster resource"); return; }
        await api.post("/mock-interviews", {
          candidate_id: subjectCandidateId,
          mock_date: mockDate.toISOString(),
          mode, domain_skill: skill || null, panel_member_ids: panel,
        });
      }
      message.success("Saved");
      qc.invalidateQueries({ queryKey: ["mocks"] });
      // The readiness gate: a qualifying mock on a training resource offers
      // the bench move right here — the moment it's earned, one click,
      // never automatic (frozen plan).
      if (record?.candidate_id && status === "qualified" && record.status !== "qualified") {
        const res = resources.find((x) => x.candidate_id === record.candidate_id);
        if (res && res.stored_state === "training" && !res.excluded_at) {
          modal.confirm({
            title: "Move to Bench?",
            content: "This mock qualified. Bench means client-facing and sellable.",
            okText: "Move to Bench",
            onOk: async () => {
              await resourcesApi.move(res.id, "bench");
              message.success("On the bench");
              qc.invalidateQueries({ queryKey: ["resources"] });
            },
          });
        }
      }
      onClose();
    } catch (e: any) {
      message.error(e?.detail?.detail || e?.message || "Failed");
    }
  }

  return (
    <Modal
      open={open} onCancel={onClose} width={680} centered
      title={record ? "Edit mock" : "Schedule mock"}
      onOk={save}
      okText="Save"
    >
      <div className="space-y-3 mt-3">
        {!record && (
          <Labeled label="Resource (from the roster)">
            <Select
              showSearch optionFilterProp="label" className="w-full"
              placeholder="Pick a roster resource"
              value={subjectCandidateId}
              onChange={(v) => setSubjectCandidateId(v)}
              options={resources.filter((r) => !r.excluded_at).map((r) => ({ value: r.candidate_id, label: r.name }))}
            />
          </Labeled>
        )}
        <Labeled label="Date">
          <DatePicker showTime className="w-full" value={mockDate} onChange={setMockDate} />
        </Labeled>
        <Labeled label="Mode">
          <Select
            allowClear className="w-full"
            value={mode} onChange={setMode}
            options={[
              { value: "video", label: "Video" },
              { value: "in_person", label: "In person" },
              { value: "phone", label: "Phone" },
              { value: "ai_screening", label: "AI Screening" },
            ]}
          />
        </Labeled>
        <Labeled label="Domain / skill">
          <Input value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="e.g. system design, python" />
        </Labeled>
        <Labeled label="Panel members">
          <Select
            mode="multiple" showSearch optionFilterProp="label" className="w-full"
            value={panel} onChange={setPanel}
            options={users.map((u) => ({ value: u.id, label: u.name }))}
          />
        </Labeled>
        {record && (
          <>
            <Labeled label="Status">
              <Segmented
                block options={STATUS_OPTIONS.map((s) => ({ value: s, label: s.replace(/_/g, " ") }))}
                value={status} onChange={(v) => setStatus(v as string)}
              />
            </Labeled>
            <Labeled label="Score (0-10)">
              <InputNumber className="w-full" min={0} max={10} step={0.5} value={score} onChange={setScore} />
            </Labeled>
            <Labeled label="Panel feedback">
              <Input.TextArea value={feedback} onChange={(e) => setFeedback(e.target.value)} autoSize={{ minRows: 2, maxRows: 6 }} />
            </Labeled>
            <Labeled label="Improvement areas">
              <Input.TextArea value={improvement} onChange={(e) => setImprovement(e.target.value)} autoSize={{ minRows: 2, maxRows: 6 }} />
            </Labeled>
            <Labeled label="Final recommendation">
              <Input.TextArea value={recommendation} onChange={(e) => setRecommendation(e.target.value)} autoSize={{ minRows: 2, maxRows: 6 }} />
            </Labeled>
          </>
        )}
      </div>
    </Modal>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-ink-2 mb-1">{label}</div>
      {children}
    </div>
  );
}
