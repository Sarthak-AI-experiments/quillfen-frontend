"use client";

/** Deployments — who is running where, and what ends soon.
 *  The daily BD question, answered by one table sorted soonest-ending, with
 *  the Month-Grid stat-strip pattern (stats ARE the filters) and a drawer
 *  where the SOW chain reads as a timeline. Rates only exist in the payload
 *  for callers with the financial grant — the page renders cleanly without
 *  them (frozen plan, 30 Aug 2026). */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AutoComplete, App, Button, DatePicker, Drawer, Empty, Form, Input, InputNumber, Modal,
  Popconfirm, Segmented, Select, Table, Tag, Timeline, Tooltip,
  Upload,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useSearchParams } from "next/navigation";
import dayjs, { Dayjs } from "dayjs";

import { useRequirePermission, Can } from "@/lib/permissions";
import { resourcesApi } from "@/lib/resources";
import { jdApi } from "@/lib/jds";
import { deploymentApi, type Checkin, type Deployment, type DeploymentOrigin } from "@/lib/deployments";
import { usersLite } from "@/lib/mocks";
import { api, downloadAuthed } from "@/lib/api";
import { SowDownloadButton } from "@/components/deployments/SowAccess";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { ProgressBar, Avatar, StatusChip, SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { SaveIndicator } from "@/components/SaveIndicator";

const HEALTH_TONE: Record<string, string> = {
  good: "bg-emerald-500", watch: "bg-amber-500", problem: "bg-red-500",
};
const HEALTH_LABEL: Record<string, string> = { good: "Good", watch: "Watch", problem: "Problem" };

const ORIGIN_TONE: Record<string, string> = {
  new: "default", extension: "green", redeployment: "purple", replacement: "orange",
};

export default function DeploymentsPage() {
  return (
    <Suspense fallback={<div className={PAGE_SHELL}><SkeletonRows rows={8} cols={6} /></div>}>
      <DeploymentsInner />
    </Suspense>
  );
}

function DeploymentsInner() {
  useRequirePermission("vendors", "view");
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [focus, setFocus] = useState<"all" | "ending30" | "ending7" | "nosow" | "checkin">("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);

  // Email deep links: ?open=<deployment id> lands on the drawer.
  const searchParams = useSearchParams();
  useEffect(() => {
    const open = searchParams.get("open");
    if (open) setOpenId(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["deployments", statusFilter],
    queryFn: () => deploymentApi.list(statusFilter === "archived" ? { archived: true } : statusFilter === "all" ? {} : { status: statusFilter }),
  });
  const rows = useMemo(() => query.data || [], [query.data]);
  // The API omits rates without the financial grant — presence in the payload
  // IS the permission signal.
  const hasFinancial = rows.some((r) => r.monthly_rate != null);

  // Mirrors the server nudge: active, running >30d, nothing logged in 30d.
  const needsCheckin = (r: Deployment) => {
    if (r.status !== "active") return false;
    const started = r.billing_start || r.created_at;
    if (dayjs().diff(dayjs(started), "day") <= 30) return false;
    return !r.last_checkin_date || dayjs().diff(dayjs(r.last_checkin_date), "day") > 30;
  };

  const stats = useMemo(() => ({
    active: rows.filter((r) => r.status === "active").length,
    ending30: rows.filter((r) => r.status === "active" && r.days_remaining != null && r.days_remaining <= 30 && r.days_remaining >= 0).length,
    ending7: rows.filter((r) => r.status === "active" && r.days_remaining != null && r.days_remaining <= 7 && r.days_remaining >= 0).length,
    nosow: rows.filter((r) => r.status !== "ended" && r.sow_status === "missing").length,
    checkin: rows.filter(needsCheckin).length,
    runRate: rows.filter((r) => r.status === "active").reduce((s, r) => s + (r.monthly_rate || 0), 0),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows]);

  const [pageSize, setPageSize] = useState<number>(() => {
    try { return Number(localStorage.getItem("deployments-page-size")) || 25; } catch { return 25; }
  });
  const visible = useMemo(() => {
    let out = rows;
    if (focus === "ending30") out = out.filter((r) => r.days_remaining != null && r.days_remaining <= 30 && r.days_remaining >= 0);
    if (focus === "ending7") out = out.filter((r) => r.days_remaining != null && r.days_remaining <= 7 && r.days_remaining >= 0);
    if (focus === "nosow") out = out.filter((r) => r.sow_status === "missing");
    if (focus === "checkin") out = out.filter(needsCheckin);
    const q = search.trim().toLowerCase();
    if (q) out = out.filter((r) =>
      (r.contractor_name || "").toLowerCase().includes(q) ||
      (r.vendor_name || "").toLowerCase().includes(q) ||
      (r.jd_code || "").toLowerCase().includes(q));
    // Soonest-ending first; no end date sinks to the bottom.
    return [...out].sort((a, b) => (a.days_remaining ?? 9e9) - (b.days_remaining ?? 9e9));
  }, [rows, focus, search]);

  const columns = useMemo<ColumnsType<Deployment>>(() => [
    {
      title: "Contractor",
      fixed: "left" as const,
      width: 230,
      render: (_, r) => (
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={r.contractor_name || "?"} size={28} />
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink truncate">{r.contractor_name || r.candidate_id.slice(0, 8)}</div>
            <div className="text-[11px] text-ink-3 truncate">{r.payroll === "in_house" ? "In-house (Acme Payroll)" : (r.vendor_name || "Vendor —")}{r.role ? ` · ${r.role}` : ""}{r.ended_reason ? ` · ${r.ended_reason}` : ""}</div>
          </div>
        </div>
      ),
    },
    {
      title: "Requirement",
      width: 110,
      render: (_, r) => r.jd_code
        ? <a className="text-[13px]" href={`/admin/jds?id=${r.jd_id}`}>{r.jd_code}</a>
        : <span className="text-ink-3">—</span>,
    },
    {
      title: "Status",
      width: 100,
      render: (_, r) => <StatusChip status={r.status} domain="generic" />,
    },
    {
      title: "Origin",
      width: 120,
      render: (_, r) => <Tag color={ORIGIN_TONE[r.origin]}>{r.origin}</Tag>,
    },
    {
      title: "Health",
      width: 92,
      render: (_, r) => r.last_checkin_health ? (
        <Tooltip title={`Last check-in ${r.last_checkin_date ? dayjs(r.last_checkin_date).format("MMM D") : ""}`}>
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2">
            <span className={`inline-block w-2 h-2 rounded-full ${HEALTH_TONE[r.last_checkin_health]}`} />
            {HEALTH_LABEL[r.last_checkin_health]}
          </span>
        </Tooltip>
      ) : <span className="text-[12px] text-ink-3">—</span>,
    },
    {
      title: "Contract runway",
      width: 230,
      render: (_, r) => <Runway r={r} />,
    },
    {
      title: "SOW",
      width: 110,
      render: (_, r) => <SowChip r={r} />,
    },
    ...(hasFinancial ? [{
      title: "Rate / mo",
      width: 110,
      align: "right" as const,
      render: (_: unknown, r: Deployment) => r.monthly_rate != null
        ? <span className="tabular-nums text-[13px]">{r.rate_currency || "₹"}{r.monthly_rate.toLocaleString()}</span>
        : <span className="text-ink-3">—</span>,
    }] : []),
  ], [hasFinancial]);

  const statBtn = (active: boolean, tone: string) =>
    `inline-flex items-baseline gap-1 rounded-full px-2.5 py-0.5 border text-[12.5px] transition-colors ${
      active ? `${tone} font-semibold` : "border-transparent hover:border-line text-ink-2"
    }`;

  return (
    <div className="max-w-full mx-auto">
      <div className="sticky top-0 z-20 bg-surface-2/95 backdrop-blur border-b border-line px-4 md:px-6 pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={statusFilter}
            onChange={(v) => setStatusFilter(String(v))}
            options={[
              { label: "Active", value: "active" },
              { label: "Pending", value: "pending" },
              { label: "Ended", value: "ended" },
              { label: "All", value: "all" },
              { label: "Archived", value: "archived" },
            ]}
          />
          <Input.Search
            placeholder="Contractor / vendor / requirement"
            className="max-w-[260px]"
            allowClear
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex-1" />
          <Can module="vendors" action="edit">
            <Button type="primary" onClick={() => setNewOpen(true)}>New deployment</Button>
          </Can>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1">
          <span className="inline-flex items-baseline gap-1 px-2.5 py-0.5 text-[12.5px] text-ink-2">
            <b className="tabular-nums">{stats.active}</b> active
          </span>
          <button type="button" onClick={() => setFocus(focus === "ending30" ? "all" : "ending30")}
            className={statBtn(focus === "ending30", "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400")}>
            <b className="tabular-nums">{stats.ending30}</b> ending ≤30d
          </button>
          <button type="button" onClick={() => setFocus(focus === "ending7" ? "all" : "ending7")}
            className={statBtn(focus === "ending7", "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400")}>
            <b className="tabular-nums">{stats.ending7}</b> ending ≤7d
          </button>
          <button type="button" onClick={() => setFocus(focus === "nosow" ? "all" : "nosow")}
            className={statBtn(focus === "nosow", "border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-900/25 text-violet-700 dark:text-violet-400")}>
            <b className="tabular-nums">{stats.nosow}</b> missing SOW
          </button>
          <button type="button" onClick={() => setFocus(focus === "checkin" ? "all" : "checkin")}
            className={statBtn(focus === "checkin", "border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-900/25 text-sky-700 dark:text-sky-400")}>
            <b className="tabular-nums">{stats.checkin}</b> needs check-in
          </button>
          {hasFinancial && (
            <span className="inline-flex items-baseline gap-1 px-2.5 py-0.5 text-[12.5px] text-ink-2">
              run-rate <b className="tabular-nums">₹{stats.runRate.toLocaleString()}</b>/mo
            </span>
          )}
          {focus !== "all" && (
            <button type="button" className="text-[12px] text-ink-3 underline px-1" onClick={() => setFocus("all")}>
              clear filter
            </button>
          )}
        </div>
      </div>

      <div className="p-4 md:p-6 pt-3">
        {query.isLoading ? (
          <SkeletonRows rows={8} cols={6} />
        ) : visible.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <span>
                {rows.length === 0
                  ? "No deployments yet."
                  : "Nothing matches this filter."}
                <span className="block text-xs text-ink-3 mt-1">
                  A deployment starts automatically when a vendor profile is selected on a Requirement.
                </span>
              </span>
            }
          />
        ) : (
          <div className="rounded-xl border border-line bg-surface overflow-hidden">
            <Table<Deployment>
              size="middle"
              rowKey="id"
              columns={columns}
              dataSource={visible}
              pagination={{
                pageSize, pageSizeOptions: [25, 50, 100], showSizeChanger: true,
                onShowSizeChange: (_c, size) => { setPageSize(size); try { localStorage.setItem("deployments-page-size", String(size)); } catch { /* private mode */ } },
                showTotal: (total, [a, b]) => `${a}–${b} of ${total} ${statusFilter === "archived" ? "archived" : ""} deployment${total === 1 ? "" : "s"}`.replace("  ", " "),
              }}
              scroll={{ x: "max-content" }}
              onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: "pointer" } })}
            />
          </div>
        )}
      </div>

      <DeploymentDrawer
        id={openId}
        hasFinancial={hasFinancial}
        onClose={() => setOpenId(null)}
      />
      <NewDeploymentModal
        open={newOpen}
        hasFinancial={hasFinancial}
        onClose={() => setNewOpen(false)}
        onDone={(id) => { setNewOpen(false); qc.invalidateQueries({ queryKey: ["deployments"] }); setOpenId(id); }}
      />
    </div>
  );
}

/** The manual door (2026-08-31): the automatic one — placement on a
 *  Requirement — stays primary; this covers the existing deployed book and
 *  deals closed outside the pipeline. Typed names create the person / the
 *  client, same pattern as the interview modal. */
function NewDeploymentModal({ open, hasFinancial, onClose, onDone }: {
  open: boolean; hasFinancial: boolean; onClose: () => void; onDone: (id: string) => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [who, setWho] = useState<"roster" | "other">("roster");
  const [otherId, setOtherId] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const status = Form.useWatch("status", form);

  const roster = useQuery({
    queryKey: ["resources", false], queryFn: () => resourcesApi.roster(false),
    enabled: open && who === "roster", staleTime: 60_000,
  });
  const cands = useQuery({
    queryKey: ["candidates-for-deployment"],
    queryFn: () => api.post<{ rows: { id: string; full_name: string }[] }>("/candidates/list", { start_row: 0, end_row: 500 }).then((r) => r.rows),
    enabled: open && who === "other", staleTime: 60_000,
  });
  const clients = useQuery({
    queryKey: ["deployment-clients"], queryFn: deploymentApi.clients,
    enabled: open, staleTime: 60_000,
  });
  const jds = useQuery({
    queryKey: ["open-jds-for-deployment"],
    queryFn: () => jdApi.search({ status: ["open"], limit: 100 }),
    enabled: open, staleTime: 60_000,
  });

  async function onOk() {
    try {
      const v = await form.validateFields();
      const clientMatch = (clients.data || []).find((c) => c.name.toLowerCase() === String(v.client || "").trim().toLowerCase());
      const created = await deploymentApi.create({
        candidate_id: who === "roster" ? v.candidate_id : otherId || undefined,
        full_name: who === "other" && !otherId ? v.person_name?.trim() : undefined,
        client_company_id: clientId || clientMatch?.id || undefined,
        client_name: !clientId && !clientMatch ? String(v.client || "").trim() : undefined,
        jd_id: v.jd_id || null,
        origin: "new",
        status: "pending",
      });
      message.success("Created — dates, role and the client's SOW fill in here");
      form.resetFields(); setOtherId(null); setClientId(null);
      onDone(created.id);
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    }
  }

  return (
    <Modal open={open} centered width={560} title="New deployment" okText="Create"
      onCancel={onClose} onOk={onOk} destroyOnHidden>
      {/* Two facts create the record; everything else — dates, role,
          location, rate, the client's SOW — fills in the drawer that opens
          next, with autosave. Never require what isn't. */}
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item label="Who is deployed">
          <Segmented
            value={who}
            onChange={(v) => { setWho(v as "roster" | "other"); setOtherId(null); form.setFieldValue("candidate_id", undefined); form.setFieldValue("person_name", undefined); }}
            options={[
              { label: "From the roster", value: "roster" },
              { label: "Someone else — type the name", value: "other" },
            ]}
          />
        </Form.Item>
        {who === "roster" ? (
          <Form.Item name="candidate_id" label="Resource" rules={[{ required: true, message: "Pick who is deployed" }]}>
            <Select showSearch optionFilterProp="label" placeholder="Search the roster"
              options={(roster.data || []).map((r) => ({ value: r.candidate_id, label: `${r.name}${r.tech_stack ? ` — ${r.tech_stack}` : ""}` }))} />
          </Form.Item>
        ) : (
          <Form.Item name="person_name" label="Name" rules={[{ required: true, whitespace: true }]}
            extra={otherId ? "Matched an existing person." : "No match — a new person will be created."}>
            <AutoComplete placeholder="Start typing"
              onSelect={(_, opt) => setOtherId((opt as { id?: string }).id || null)}
              onChange={(val) => {
                const hit = (cands.data || []).find((c) => c.full_name.toLowerCase() === String(val || "").trim().toLowerCase());
                setOtherId(hit ? hit.id : null);
              }}
              options={(cands.data || []).map((c) => ({ value: c.full_name, id: c.id, label: c.full_name }))}
              filterOption={(input, opt) => String(opt?.value || "").toLowerCase().includes(input.toLowerCase())} />
          </Form.Item>
        )}
        <div className="grid grid-cols-2 gap-x-3">
          <Form.Item name="client" label="Client" rules={[{ required: true, whitespace: true, message: "Which client is billed?" }]}
            extra={clientId ? undefined : "An unknown name creates the client."}>
            <AutoComplete placeholder="Persistent, Nice Software…"
              onSelect={(_, opt) => setClientId((opt as { id?: string }).id || null)}
              onChange={(val) => {
                const hit = (clients.data || []).find((c) => c.name.toLowerCase() === String(val || "").trim().toLowerCase());
                setClientId(hit ? hit.id : null);
              }}
              options={(clients.data || []).map((c) => ({ value: c.name, id: c.id, label: c.name }))}
              filterOption={(input, opt) => String(opt?.value || "").toLowerCase().includes(input.toLowerCase())} />
          </Form.Item>
          <Form.Item name="jd_id" label="Requirement · optional">
            <Select allowClear showSearch optionFilterProp="label" placeholder="Link an open requirement"
              options={(jds.data || []).map((j) => ({ value: j.id, label: `${j.code} — ${j.title}` }))} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}

/** Contract elapsed vs total — the one number BD checks daily. */
function Runway({ r }: { r: Deployment }) {
  if (!r.billing_start || !r.billing_end) {
    return <span className="text-[12px] text-amber-600 dark:text-amber-400">billing dates missing</span>;
  }
  const total = dayjs(r.billing_end).diff(dayjs(r.billing_start), "day") || 1;
  const gone = Math.min(total, Math.max(0, dayjs().diff(dayjs(r.billing_start), "day")));
  const pct = Math.round((gone / total) * 100);
  const d = r.days_remaining ?? 0;
  return (
    <div className="min-w-[190px]">
      <div className="flex justify-between text-[11px] text-ink-2 mb-0.5 tabular-nums">
        <span>{dayjs(r.billing_start).format("MMM D")} – {dayjs(r.billing_end).format("MMM D, YY")}</span>
        <span className={r.status === "ended" ? "text-ink-3" : d <= 7 ? "text-red-600 dark:text-red-400 font-semibold" : d <= 30 ? "text-amber-600 dark:text-amber-400 font-medium" : ""}>
          {r.status === "ended" ? "ended" : d < 0 ? `${-d}d over` : `${d}d left`}
        </span>
      </div>
      <ProgressBar pct={r.status === "ended" ? 100 : pct}
        tone={r.status === "ended" ? "complete" : d <= 7 ? "critical" : d <= 30 ? "attention" : "progress"}
        ariaLabel="Contract elapsed" />
    </div>
  );
}

function SowChip({ r }: { r: Deployment }) {
  if (r.sow_status === "missing") {
    return <Tag color="volcano">no SOW</Tag>;
  }
  const tone = r.sow_status === "signed" ? "green" : r.sow_status === "sent" ? "blue" : "default";
  return <Tag color={tone}>SOW {r.sow_status}</Tag>;
}

/** The contract, its paperwork and its lineage — autosave, no Save button.
 *  The chain (new → extension → …) reads as a Timeline, oldest first. */
function DeploymentDrawer({ id, hasFinancial, onClose }: {
  id: string | null;
  hasFinancial: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [payrollDraft, setPayrollDraft] = useState<"vendor" | null>(null);
  const [followOnOpen, setFollowOnOpen] = useState(false);
  const chainQ = useQuery({
    queryKey: ["deployment-chain", id],
    queryFn: () => deploymentApi.chain(id!),
    enabled: !!id,
  });
  const chain = chainQ.data || [];
  const d = chain.length ? chain[chain.length - 1] : null; // newest = the one opened or its latest successor

  function refetch() {
    qc.invalidateQueries({ queryKey: ["deployments"] });
    qc.invalidateQueries({ queryKey: ["deployment-chain", id] });
  }

  const { schedule, flush, status: saveStatus, error: saveError, lastSavedAt } = useDebouncedSave(
    async (patch: Record<string, unknown>) => {
      if (!d) return;
      await deploymentApi.update(d.id, patch);
      refetch();
    },
  );

  // The client issues the SOW; we file it. Upload, never generate — the
  // reverse of the vendor engagement flow, deliberately unmixed.
  async function uploadSow(file: File) {
    if (!d) return false;
    try {
      await deploymentApi.uploadSow(d.id, file);
      message.success(`SOW filed — ${file.name}`);
      refetch();
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  }

  return (
    <Drawer
      open={!!id}
      onClose={() => { flush(); onClose(); }}
      width={typeof window !== "undefined" ? Math.min(640, window.innerWidth - 24) : 640}
      title={d ? `${d.contractor_name || "Deployment"} — ${d.payroll === "in_house" ? "In-house (Acme Payroll)" : (d.vendor_name || "Vendor")}` : "Deployment"}
      extra={d && <SaveIndicator status={saveStatus} error={saveError} lastSavedAt={lastSavedAt} />}
    >
      {!d ? (
        <SkeletonRows rows={6} cols={2} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={d.status} domain="generic" />
            {d.archived_at && <Tag className="!m-0">archived {dayjs(d.archived_at).format("MMM D")}</Tag>}
            <Tag color={ORIGIN_TONE[d.origin]}>{d.origin}</Tag>
            {d.jd_code && <a href={`/admin/jds?id=${d.jd_id}`} className="text-[13px]">{d.jd_code}</a>}
            <div className="flex-1" />
            <Can module="vendors" action="edit">
              {d.status !== "ended" && (
                <Upload accept=".pdf,.doc,.docx" showUploadList={false} beforeUpload={uploadSow}>
                  <Button size="small" type={d.sow_status === "missing" ? "primary" : "default"}>
                    {d.sow_status === "missing" ? "Upload client SOW" : "Replace SOW…"}
                  </Button>
                </Upload>
              )}
              {d.sow_document_id && <SowDownloadButton deploymentId={d.id} filename={`sow-${d.jd_code || d.id.slice(0, 8)}.pdf`} />}
              {d.status === "active" && !d.archived_at && (
                <Button size="small" onClick={() => setFollowOnOpen(true)}>Extend…</Button>
              )}
              {d.archived_at ? (
                <Button size="small" onClick={async () => {
                  await deploymentApi.restore(d.id);
                  message.success("Restored — back on the list");
                  qc.invalidateQueries({ queryKey: ["deployments"], exact: false });
                  qc.invalidateQueries({ queryKey: ["deployment", d.id] });
                }}>Restore</Button>
              ) : (
                <Popconfirm
                  title="Archive this deployment?"
                  description="It leaves the list and keeps its history. Find it under Archived; Restore brings it back."
                  okText="Archive" onConfirm={async () => {
                    await deploymentApi.archive(d.id);
                    message.success("Archived — find it under the Archived lens");
                    qc.invalidateQueries({ queryKey: ["deployments"], exact: false });
                    onClose();
                  }}>
                  <Button size="small" danger>Archive</Button>
                </Popconfirm>
              )}
            </Can>
          </div>

          <Can module="vendors" action="edit" fallback={
            <div className="text-[13px] text-ink-2 space-y-1">
              <div>Billing: {d.billing_start || "—"} → {d.billing_end || "—"}</div>
              <div>Location: {d.work_location || "—"}</div>
            </div>
          }>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Billing start">
                <DatePicker
                  className="w-full"
                  value={d.billing_start ? dayjs(d.billing_start) : null}
                  onChange={(v: Dayjs | null) => v && schedule({ billing_start: v.format("YYYY-MM-DD") })}
                />
              </Field>
              <Field label="Billing end (= SOW expiry)">
                <DatePicker
                  className="w-full"
                  value={d.billing_end ? dayjs(d.billing_end) : null}
                  onChange={(v: Dayjs | null) => v && schedule({ billing_end: v.format("YYYY-MM-DD") })}
                />
              </Field>
              <Field label="Work location">
                <Input
                  defaultValue={d.work_location || ""}
                  onChange={(e) => schedule({ work_location: e.target.value || null })}
                />
              </Field>
              <Field label="Role">
                <Input
                  defaultValue={d.role || ""}
                  onChange={(e) => schedule({ role: e.target.value || null })}
                />
              </Field>
              {hasFinancial && (
                <Field label="Monthly rate">
                  <InputNumber
                    className="!w-full"
                    min={0}
                    defaultValue={d.monthly_rate ?? undefined}
                    onChange={(v) => schedule({ monthly_rate: v ?? null })}
                  />
                </Field>
              )}
              <Field label="Payroll">
                <Select
                  className="w-full"
                  value={d.payroll || "vendor"}
                  options={[{ value: "in_house", label: "In-house (Acme Payroll)" }, { value: "vendor", label: "Vendor" }]}
                  onChange={(v) => { if (v === "in_house") schedule({ payroll: "in_house" }); else if (d.vendor_company_id) schedule({ payroll: "vendor" }); else setPayrollDraft("vendor"); }}
                />
              </Field>
              {(payrollDraft === "vendor" || d.payroll === "vendor") && (
                <Field label="Vendor name">
                  <VendorPicker value={d.vendor_company_id} onChange={(id) => { setPayrollDraft(null); schedule({ payroll: "vendor", vendor_company_id: id }); }} />
                </Field>
              )}
              <Field label="Status">
                <Select
                  className="w-full"
                  value={d.status}
                  options={["pending", "active", "ended"].map((v) => ({ value: v, label: v }))}
                  onChange={(v) => schedule({ status: v })}
                />
              </Field>
              <Field label="RM owner">
                <RmOwnerSelect value={d.rm_owner_id} onChange={(v) => schedule({ rm_owner_id: v })} />
              </Field>
            </div>
            <Field label="Notes">
              <Input.TextArea
                rows={2}
                defaultValue={d.notes || ""}
                onChange={(e) => schedule({ notes: e.target.value || null })}
              />
            </Field>
          </Can>

          {d.billing_start && d.billing_end && <Runway r={d} />}

          <Checkins deploymentId={d.id} onChanged={refetch} />

          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-2">
              The chain — oldest first
            </div>
            <Timeline
              items={chain.map((c) => ({
                key: c.id,
                color: c.id === d.id ? "blue" : c.status === "ended" ? "gray" : "green",
                children: (
                  <div className="text-[13px]">
                    <span className="font-medium capitalize">{c.origin}</span>
                    <span className="text-ink-2 ml-2">
                      {c.billing_start || "?"} → {c.billing_end || "?"}
                    </span>
                    <Tag className="ml-2" color={c.sow_status === "signed" ? "green" : c.sow_status === "missing" ? "volcano" : "blue"}>
                      SOW {c.sow_status}
                    </Tag>
                    {c.id === d.id && <span className="text-[11px] text-blue-500 ml-1">← this one</span>}
                  </div>
                ),
              }))}
            />
          </div>
        </div>
      )}

      <FollowOnModal
        base={followOnOpen ? d : null}
        hasFinancial={hasFinancial}
        onClose={() => setFollowOnOpen(false)}
        onDone={() => { setFollowOnOpen(false); refetch(); message.success("Follow-on created — generate its SOW when terms are agreed"); }}
      />
    </Drawer>
  );
}

/** The RM team's periodic word on the engagement — written about the
 *  deployment, never requested from the deployed person. Three buttons and a
 *  required note; a Problem escalates by email the moment it is saved. */
function Checkins({ deploymentId, onChanged }: { deploymentId: string; onChanged: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [health, setHealth] = useState<Checkin["health"]>("good");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const q = useQuery({
    queryKey: ["deployment-checkins", deploymentId],
    queryFn: () => deploymentApi.checkins(deploymentId),
  });
  const rows = q.data || [];

  async function add() {
    if (!note.trim()) { message.error("The note is the record — it is required"); return; }
    setSaving(true);
    try {
      await deploymentApi.addCheckin(deploymentId, { health, note: note.trim() });
      setNote(""); setHealth("good");
      qc.invalidateQueries({ queryKey: ["deployment-checkins", deploymentId] });
      onChanged();
      message.success(health === "problem" ? "Logged — the team has been alerted" : "Logged");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-2">
        Check-ins — 30-day rhythm
      </div>
      <Can module="vendors" action="edit">
        <div className="rounded-lg border border-line p-2.5 mb-3 space-y-2">
          <Segmented
            size="small"
            value={health}
            onChange={(v) => setHealth(v as Checkin["health"])}
            options={[
              { label: "Good", value: "good" },
              { label: "Watch", value: "watch" },
              { label: "Problem", value: "problem" },
            ]}
          />
          <div className="flex gap-2">
            <Input.TextArea
              rows={1}
              autoSize={{ minRows: 1, maxRows: 3 }}
              placeholder="One line is enough — hours filling, client mood, blockers…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button size="small" type="primary" loading={saving} onClick={add}>Log</Button>
          </div>
        </div>
      </Can>
      {rows.length === 0 ? (
        <div className="text-[12.5px] text-ink-3">Nothing logged yet — the monthly nudge starts 30 days in.</div>
      ) : (
        <Timeline
          items={rows.map((c) => ({
            key: c.id,
            color: c.health === "problem" ? "red" : c.health === "watch" ? "orange" : "green",
            children: (
              <div className="text-[13px]">
                <span className="text-ink">{c.note}</span>
                <div className="text-[11px] text-ink-3 mt-0.5">
                  {dayjs(c.checkin_date).format("MMM D, YYYY")}{c.author_name ? ` · ${c.author_name}` : ""}
                </div>
              </div>
            ),
          }))}
        />
      )}
    </div>
  );
}

function RmOwnerSelect({ value, onChange }: {
  value?: string | null; onChange: (v: string | null) => void;
}) {
  const q = useQuery({ queryKey: ["users-lite"], queryFn: usersLite.list });
  return (
    <Select
      className="w-full"
      allowClear
      showSearch
      optionFilterProp="label"
      placeholder="Who runs this engagement"
      value={value || undefined}
      options={(q.data || []).map((u) => ({ value: u.id, label: u.name }))}
      onChange={(v) => onChange(v ?? null)}
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-1">{label}</div>
      {children}
    </div>
  );
}

/** An extension is a NEW deployment linked to its predecessor — never an edit
 *  of a signed SOW (the rule the backend enforces). */
function FollowOnModal({ base, hasFinancial, onClose, onDone }: {
  base: Deployment | null;
  hasFinancial: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  return (
    <Modal
      open={!!base}
      centered
      title={base ? `Follow-on for ${base.contractor_name || "this deployment"}` : ""}
      okText="Create"
      onCancel={onClose}
      destroyOnHidden
      onOk={async () => {
        try {
          const v = await form.validateFields();
          await deploymentApi.followOn(base!.id, {
            origin: v.origin,
            billing_start: (v.billing_start as Dayjs).format("YYYY-MM-DD"),
            billing_end: (v.billing_end as Dayjs).format("YYYY-MM-DD"),
            monthly_rate: v.monthly_rate ?? undefined,
            work_location: v.work_location || undefined,
          });
          onDone();
        } catch (e) {
          const err = e as { errorFields?: unknown; message?: string };
          if (!err.errorFields) message.error(err.message || "Failed");
        }
      }}
    >
      <Form form={form} layout="vertical" preserve={false} initialValues={{ origin: "extension" }}>
        <Form.Item name="origin" label="Kind" rules={[{ required: true }]}>
          <Select options={(["extension", "redeployment", "replacement"] as const).map((v) => ({ value: v, label: v }))} />
        </Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="billing_start" label="Billing start" rules={[{ required: true }]}>
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="billing_end" label="Billing end" rules={[{ required: true }]}>
            <DatePicker className="w-full" />
          </Form.Item>
        </div>
        {hasFinancial && (
          <Form.Item name="monthly_rate" label="Monthly rate (blank = same as before)">
            <InputNumber className="!w-full" min={0} />
          </Form.Item>
        )}
        <Form.Item name="work_location" label="Work location (blank = same)">
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  );
}


/** Vendor company picker — search the vendor directory, or add a new vendor by name. */
function VendorPicker({ value, onChange }: { value: string | null | undefined; onChange: (id: string) => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const { data } = useQuery({ queryKey: ["companies", "options", "vendor"], queryFn: () => api.get<{ id: string; name: string }[]>("/companies/options?company_type=vendor") });
  const opts = (data || []).filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()));
  const exact = (data || []).some((c) => c.name.toLowerCase() === q.trim().toLowerCase());
  async function addVendor() {
    const name = q.trim(); if (!name) return;
    try {
      const row = await api.post<{ id: string; name: string }>("/companies", { company_type: "vendor", name });
      await qc.invalidateQueries({ queryKey: ["companies", "options", "vendor"] });
      onChange(row.id); setQ(""); message.success(`Added vendor ${row.name}`);
    } catch (e) { message.error((e as Error).message); }
  }
  return (
    <Select
      className="w-full" showSearch value={value || undefined} placeholder="Type the vendor's name…" filterOption={false} onSearch={setQ}
      options={[...opts.map((c) => ({ value: c.id, label: c.name })), ...(q.trim() && !exact ? [{ value: "__add__", label: `Add “${q.trim()}” as a new vendor` }] : [])]}
      onChange={(v) => { if (v === "__add__") void addVendor(); else onChange(v); }}
      notFoundContent={q ? "No vendor with that name — keep typing to add it" : "Type to search vendors"}
    />
  );
}
