"use client";

/**
 * Global Interviews surface (Candidates → Interviews sub-page).
 *
 * Filterable list of every interview across the org, plus "Schedule interview"
 * where the subject is EITHER an external candidate OR an internal employee
 * (no throwaway candidate is created for employees). Optionally tied to a
 * requirement (JD), which defaults the company.
 */
import { useMemo, useState } from "react";
import { AutoComplete, App, Button, Card, DatePicker, Empty, Select, Table, Tag, Modal, Form, Input, InputNumber } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { jdApi } from "@/lib/jds";
import { resourcesApi } from "@/lib/resources";
import { interviewsApi } from "@/lib/interviews";
import { InterviewDrawer } from "@/components/drawer/InterviewDrawer";
import type {
  Interview, InterviewStage, InterviewStatus, InterviewFormat, UserRow, JobDescription, Candidate,
} from "@/lib/types";

const STAGES: InterviewStage[] = ["screening", "l1", "l2", "managerial", "final", "offer"];
const STATUSES: InterviewStatus[] = ["scheduled", "completed", "on_hold", "next_round", "cancelled", "no_show"];
const STATUS_COLORS: Record<string, string> = {
  scheduled: "blue", completed: "green", on_hold: "orange",
  next_round: "purple", cancelled: "default", no_show: "red",
};

export function InterviewsView() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [fStage, setFStage] = useState<InterviewStage[]>([]);
  const [fStatus, setFStatus] = useState<InterviewStatus[]>([]);
  const [fSubject, setFSubject] = useState<"candidate" | "employee" | undefined>();
  const [fJd, setFJd] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    return new URLSearchParams(window.location.search).get("jd") || undefined;
  });
  const [openIv, setOpenIv] = useState<Interview | null>(null);

  const filters = useMemo(() => ({
    stage: fStage.length ? fStage : undefined,
    status: fStatus.length ? fStatus : undefined,
    subject_kind: fSubject,
    jd_id: fJd,
    limit: 300,
  }), [fStage, fStatus, fSubject, fJd]);

  const { data: rows, isLoading } = useQuery({
    queryKey: ["interviews-global", filters],
    queryFn: () => interviewsApi.list(filters),
  });
  const { data: jds } = useQuery({
    queryKey: ["jds-for-interview-filter"],
    queryFn: () => jdApi.search({ limit: 300 }),
    staleTime: 60_000,
  });
  const jdById = useMemo(() => new Map((jds || []).map((j) => [j.id, j])), [jds]);

  function refetch() { qc.invalidateQueries({ queryKey: ["interviews-global"] }); }

  return (
    <div className="space-y-3">
      {/* Toolbar: filters left, primary action right (hub PageHeader owns the heading). */}
      <Card size="small">
        <div className="flex flex-wrap items-center gap-2">
          <Select mode="multiple" allowClear style={{ minWidth: 200 }} placeholder="Stage"
            value={fStage} onChange={(v) => setFStage(v as InterviewStage[])}
            options={STAGES.map((s) => ({ value: s, label: s }))} />
          <Select mode="multiple" allowClear style={{ minWidth: 220 }} placeholder="Status"
            value={fStatus} onChange={(v) => setFStatus(v as InterviewStatus[])}
            options={STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, " ") }))} />
          <Select allowClear style={{ minWidth: 160 }} placeholder="Subject"
            value={fSubject} onChange={setFSubject}
            options={[{ value: "candidate", label: "Candidates" }, { value: "employee", label: "Employees" }]} />
          <Select allowClear showSearch optionFilterProp="label" style={{ minWidth: 240 }} placeholder="Requirement"
            value={fJd} onChange={setFJd}
            options={(jds || []).map((j) => ({
              value: j.id,
              label: `${j.code} · ${j.title}${(j.positions ?? 1) > 1 ? ` · ${j.positions} positions` : ""}`,
            }))} />
          <span className="flex-1" />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>Schedule interview</Button>
        </div>
      </Card>

      <Card>
        <Table<Interview>
          rowKey="id" loading={isLoading} size="middle"
          dataSource={rows || []}
          pagination={{ pageSize: 50, showSizeChanger: false }}
          onRow={(r) => ({ onClick: () => setOpenIv(r), style: { cursor: "pointer" } })}
          locale={{ emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span>
                  No interviews match these filters.
                  <span className="block text-xs text-ink-3 mt-1">
                    Client interviews for our resources — schedule one, or link it to a requirement.
                  </span>
                </span>
              }
            />
          ) }}
          columns={[
            {
              // Every subject is a person record now — a tag only marks the
              // legacy employee-subject rows, never the majority.
              title: "Who", key: "subject", width: 220,
              render: (_, r) => (
                <span className="font-medium">
                  {r.subject_name || "—"}
                  {r.subject_kind === "employee" && <Tag color="geekblue" className="!ml-2 !text-[11px]">employee</Tag>}
                </span>
              ),
            },
            {
              title: "Client", key: "client", width: 180,
              render: (_, r) => r.company_name || <span className="text-ink-3">—</span>,
            },
            { title: "Stage", dataIndex: "stage", width: 100, render: (s) => <span className="text-[13px]">{s}</span> },
            {
              title: "Status", dataIndex: "status", width: 120,
              render: (s) => <Tag color={STATUS_COLORS[s] || "default"}>{(s as string).replace(/_/g, " ")}</Tag>,
            },
            {
              title: "Format", dataIndex: "format", width: 100,
              render: (f) => f ? <span className="text-[13px] text-ink-2">{f === "virtual" ? "Virtual" : "In-person"}</span> : <span className="text-ink-3">—</span>,
            },
            {
              title: "Requirement", key: "jd", width: 140,
              render: (_, r) => r.jd_id && jdById.get(r.jd_id) ? jdById.get(r.jd_id)!.code : <span className="text-ink-3">—</span>,
            },
            {
              title: "When", dataIndex: "scheduled_at", width: 150,
              render: (d) => d ? dayjs(d).format("MMM D, HH:mm") : <span className="text-ink-3">—</span>,
            },
            {
              title: "", width: 70,
              render: (_, r) => r.meet_link
                ? <a href={r.meet_link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Join</a>
                : null,
            },
          ]}
        />
      </Card>

      <ScheduleModal open={creating} onClose={() => { setCreating(false); refetch(); }} jds={jds || []} />
      <InterviewDrawer
        interviewId={openIv?.id ?? null}
        initial={openIv}
        onClose={() => setOpenIv(null)}
        onChanged={refetch}
      />
    </div>
  );
}

function ScheduleModal({
  open, onClose, jds,
}: { open: boolean; onClose: () => void; jds: JobDescription[] }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  // "bench" picks from the roster (our own people — the usual case);
  // "other" is a typed name for market/vendor resources — matches an existing
  // candidate while typing, or creates the person (in the Pool) on save.
  const [subjectKind, setSubjectKind] = useState<"bench" | "other">("bench");
  const [otherId, setOtherId] = useState<string | null>(null);

  const { data: roster } = useQuery({
    queryKey: ["resources", false],
    queryFn: () => resourcesApi.roster(false),
    enabled: open && subjectKind === "bench",
    staleTime: 60_000,
  });
  const { data: candResp } = useQuery({
    queryKey: ["candidates-for-interview"],
    queryFn: () => api.post<{ rows: Candidate[] }>("/candidates/list", { start_row: 0, end_row: 500 }).then((r) => r.rows),
    enabled: open && subjectKind === "other",
    staleTime: 60_000,
  });
  // The interview links a Requirement it can still serve — active ones only.
  const openJds = jds.filter((j) => j.status === "open");

  async function onOk() {
    try {
      const v = await form.validateFields();
      let candidateId: string | undefined = subjectKind === "bench" ? v.subject_id : otherId || undefined;
      if (subjectKind === "other" && !candidateId) {
        // A market/vendor person we have never met — the typed name becomes a
        // real person (in the Pool, unmanaged) so the interview has a subject.
        const created = await resourcesApi.createPerson({ full_name: v.subject_name.trim(), start_training: false });
        candidateId = created.candidate_id;
      }
      const jd = jds.find((j) => j.id === v.jd_id);
      const created = await interviewsApi.create({
        candidate_id: candidateId,
        jd_id: v.jd_id || null,
        company_id: jd?.client_company_id || null,
        stage: v.stage,
        status: v.status,
        format: v.format || null,
        location: v.location || null,
        scheduled_at: v.scheduled_at ? (v.scheduled_at as dayjs.Dayjs).toISOString() : null,
      });
      message.success(created?.meet_link ? "Scheduled — calendar invite sent" : "Scheduled");
      form.resetFields();
      setOtherId(null);
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    }
  }

  return (
    <Modal open={open} centered title="Schedule interview" onCancel={onClose} onOk={onOk} destroyOnHidden width={560}>
      <Form form={form} layout="vertical" initialValues={{ stage: "screening", status: "scheduled", format: "virtual" }}>
        <Form.Item label="Interviewee">
          <Select
            value={subjectKind}
            onChange={(k) => { setSubjectKind(k); setOtherId(null); form.setFieldValue("subject_id", undefined); form.setFieldValue("subject_name", undefined); }}
            options={[
              { value: "bench", label: "From the bench (our roster)" },
              { value: "other", label: "Someone else — type the name" },
            ]}
          />
        </Form.Item>
        {subjectKind === "bench" ? (
          <Form.Item name="subject_id" label="Resource" rules={[{ required: true, message: "Pick who is being interviewed" }]}>
            <Select
              showSearch optionFilterProp="label" placeholder="Search the roster"
              options={(roster || []).map((r) => ({
                value: r.candidate_id,
                label: `${r.name}${r.tech_stack ? ` — ${r.tech_stack}` : ""}`,
              }))}
            />
          </Form.Item>
        ) : (
          <Form.Item name="subject_name" label="Name" rules={[{ required: true, whitespace: true, message: "Type the person's name" }]}
            extra={otherId ? "Matched an existing person — the interview attaches to their record." : "No match — a new person will be created with this name."}>
            <AutoComplete
              placeholder="Market or vendor resource — start typing"
              onSelect={(_, opt) => setOtherId((opt as { id?: string }).id || null)}
              onChange={(val) => {
                const hit = (candResp || []).find((c) => c.full_name.toLowerCase() === String(val || "").trim().toLowerCase());
                setOtherId(hit ? hit.id : null);
              }}
              options={(candResp || []).map((c) => ({
                value: c.full_name,
                id: c.id,
                label: `${c.full_name}${c.primary_email ? ` (${c.primary_email})` : ""}`,
              }))}
              filterOption={(input, opt) => String(opt?.value || "").toLowerCase().includes(input.toLowerCase())}
            />
          </Form.Item>
        )}
        <Form.Item name="jd_id" label="Requirement (optional)">
          <Select allowClear showSearch optionFilterProp="label" placeholder="Link to an active requirement"
            options={openJds.map((j) => ({
              value: j.id,
              label: `${j.code} · ${j.title}${(j.positions ?? 1) > 1 ? ` · ${j.positions} positions` : ""}`,
            }))} />
        </Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="stage" label="Stage" rules={[{ required: true }]}>
            <Select options={STAGES.map((st) => ({ value: st, label: st }))} />
          </Form.Item>
          <Form.Item name="status" label="Status">
            <Select options={STATUSES.map((st) => ({ value: st, label: st.replace(/_/g, " ") }))} />
          </Form.Item>
          <Form.Item name="format" label="Format">
            <Select options={[{ value: "virtual", label: "Virtual" }, { value: "in_person", label: "In-person" }]} />
          </Form.Item>
          <Form.Item name="scheduled_at" label="Scheduled at" tooltip="An invite with a Meet link is sent to the interviewee when a time is set — the panel is the client's, not ours.">
            <DatePicker showTime className="w-full" />
          </Form.Item>
        </div>
        <Form.Item name="location" label="Location"><Input placeholder="Room/address (in-person)" /></Form.Item>
      </Form>
    </Modal>
  );
}
