"use client";

/** JD list + create + drawer (assign + submissions). */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  App, Button, Card, DatePicker, Drawer, Dropdown, Empty, Form, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Space, Spin, Switch, Table, Tag, Tooltip, Upload,
} from "antd";
import {
  CheckOutlined, CloseOutlined, CopyOutlined, DeleteOutlined, DownOutlined, EditOutlined, GlobalOutlined, LinkOutlined, PlusOutlined, RightOutlined, SendOutlined, ShopOutlined, UploadOutlined, UserAddOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/permissions";
import { jdApi } from "@/lib/jds";
import { mdLite } from "@/lib/mdLite";

/** Mirrors the API's public_title(): the client's name is never shown on
 *  /apply, so the placeholder previews what candidates will see. */
function publicTitle(jd: JobDescription): string {
  const client = (jd.client_company_name || "").trim();
  let t = jd.title || "";
  if (client.length >= 3) {
    const first = client.split(/[\s,.-]+/)[0];
    for (const n of [client, first].filter((x) => x && x.length >= 4)) {
      const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      t = t.replace(new RegExp(`\\s*[\\(\\[]\\s*${esc}\\s*[\\)\\]]`, "ig"), "")
           .replace(new RegExp(`\\s*(?:[-–—|:/@]|\\bfor\\b|\\bat\\b|\\bwith\\b)\\s*${esc}(?=$|\\s*[-–—|:/@])`, "ig"), "")
           .replace(new RegExp(`^${esc}\\s*(?:[-–—|:/@])\\s*`, "i"), "")
           .replace(new RegExp(`\\b${esc}\\b`, "ig"), "");
    }
  }
  t = t.replace(/\s{2,}/g, " ").replace(/^[\s\-–—|:/@,]+|[\s\-–—|:/@,]+$/g, "");
  return t || jd.title;
}

const NOTICE_LABEL: Record<string, string> = {
  immediate: "Immediately available", "15_days": "Up to 15 days", "30_days": "30 days",
  "60_days": "60 days", "90_days": "90 days", more: "More than 90 days",
};
import { offersApi, STATUS_TONE, type Offer } from "@/lib/offers";
import { resumeApi } from "@/lib/resume";
import { SubmitResourceModal } from "@/components/resources/SubmitResourceModal";
import type {
  JobDescription, JDStatus, JDSubmission, UserRow, Candidate, Company, Interview, DuplicateMatch,
} from "@/lib/types";
import { StatusChip, Avatar, SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { VendorShareBlock, ComposeModal } from "./_VendorShare";
import { uploadCandidateResume, downloadDocument } from "@/lib/candidates";
import { EmptyState } from "@/components/EmptyState";
import { ScreeningsBlock } from "./_Screenings";

const STATUS_COLORS: Record<string, string> = {
  open: "blue", on_hold: "orange", filled: "green", cancelled: "default",
};
const PRIORITY_COLORS: Record<string, string> = {
  high: "red", medium: "gold", low: "default",
};
const SUB_STATUS_COLORS: Record<string, string> = {
  submitted: "blue", interviewing: "purple", offered: "gold",
  placed: "green", rejected: "red", withdrawn: "default",
};

/** People pickers for requirements — recruiters only for the recruiter
 *  slots (assign / co-recruiters); Managers & Administrators for the account
 *  manager slot. Nobody else can be attached to a requirement, so nobody
 *  else is offered. Name is the label so nothing truncates; email is a hint. */
type PersonOpt = { value: string; label: string; email: string };
function peopleOptions(users: UserRow[] | undefined, opts: { exclude?: string | null; role?: "recruiter" | "manager" } = {}): PersonOpt[] {
  const role = opts.role ?? "recruiter";
  const fits = (u: UserRow) => role === "recruiter"
    ? u.profile_name === "Recruiter"
    : u.profile_name === "Manager" || u.profile_name === "Administrator";
  return (users || [])
    .filter((u) => u.active && fits(u) && u.id !== opts.exclude)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((u) => ({ value: u.id, label: u.name, email: u.email }));
}
const NO_RECRUITERS = "No users have the Recruiter profile — set it in People → Access control.";
const NO_MANAGERS = "No Manager or Administrator users found.";
const personFilter = (input: string, option?: { label?: unknown; email?: string }) => {
  const q = input.toLowerCase();
  return String(option?.label ?? "").toLowerCase().includes(q) || (option?.email || "").toLowerCase().includes(q);
};
const renderPerson = (o: { label?: React.ReactNode; data?: { email?: string } }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="truncate">{o.label}</span>
    <span className="text-[11px] text-ink-3 truncate">{o.data?.email}</span>
  </div>
);
/** Days a requirement has been open, for the "Open for" column. */
function ageLabel(iso?: string | null): string {
  const d = daysSince(iso); if (d == null) return "—";
  return d === 0 ? "today" : d < 30 ? `${d}d` : d < 365 ? `${Math.floor(d / 30)}mo` : `${Math.floor(d / 365)}y`;
}

/** "filled / total" openings — the standup number. Tone: all filled →
 *  green, some → default, none → muted. "—" until the API returns positions. */
function PositionsCell({ jd, size = "sm" }: { jd: JobDescription; size?: "sm" | "md" }) {
  if (jd.positions == null) return <span className="text-ink-3">—</span>;
  const total = jd.positions;
  const placed = jd.placed_count ?? 0;
  const full = placed >= total;
  const tone = full ? "text-emerald-700 dark:text-emerald-400" : placed > 0 ? "text-ink" : "text-ink-2";
  return (
    <Tooltip title={`${placed} of ${total} position${total === 1 ? "" : "s"} filled`}>
      <span className={`tabular-nums font-medium ${size === "md" ? "text-sm" : ""} ${tone}`}>
        {placed}<span className="text-ink-3 font-normal"> / </span>{total}
      </span>
    </Tooltip>
  );
}

/** One cell of the drawer's facts grid — label above, value below. */
function Fact({ label, value }: { label: string; value?: React.ReactNode }) {
  // One Fact for drawer and row-expander alike — the same requirement's
  // Client/Rate/Due used to render at two different type sizes depending on
  // where you were standing. Long values get a tooltip instead of vanishing.
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
      <Tooltip title={typeof value === "string" ? value : undefined}>
        <div className="text-[13px] text-ink truncate">{value ?? <span className="text-ink-3">—</span>}</div>
      </Tooltip>
    </div>
  );
}

// Canonical locations (free text allowed via tags mode, but the common ones
// stay consistent — "noida"/"NOida"/"Noida" was killing filterability).
const LOCATION_OPTIONS = ["Remote", "Noida", "Pune", "Gurgaon", "Bangalore", "Hyderabad", "Mumbai"]
  .map((l) => ({ value: l, label: l }));
/** tags-mode Select yields an array; the API wants one string. */
function normLocation(v: unknown): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() ? s.trim() : undefined;
}
/** CALENDAR days since an ISO timestamp — a requirement fed yesterday
 *  evening must read "yesterday", not "today" (the old rolling-24h maths
 *  called anything <24h old "today"). */
function daysSince(iso?: string | null): number | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (isNaN(then.getTime())) return null;
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.max(0, Math.round((startOfDay(new Date()) - startOfDay(then)) / 86400000));
}
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Generic temp upload (same presign the analyser uses) — lets the resume be
 *  parsed server-side for prefill before the candidate row even exists. */
async function uploadTempFile(file: File): Promise<{ s3_key: string; filename: string }> {
  const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
    "/uploads/presign", { filename: file.name, content_type: file.type },
  );
  const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
  if (!r.ok) throw new Error("Upload failed");
  return { s3_key: presign.s3_key, filename: file.name };
}

/** Minimal safe rendering for pasted client JDs: escape HTML first, then
 *  **bold** and bullet markers — no raw asterisks on screen. */
function JdsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const drawerId = searchParams.get("id");
  const { message } = App.useApp();
  const qc = useQueryClient();

  const [creating, setCreating] = useState(false);
  const [expandedRows, setExpandedRows] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<JDStatus[]>(["open"]);
  const [assignedTo, setAssignedTo] = useState<string | undefined>();
  // Client-side narrows over the loaded rows (locations are canonical now).
  const [locFilter, setLocFilter] = useState<string[]>([]);
  const [clientFilter, setClientFilter] = useState<string | undefined>();

  const filters = useMemo(() => ({
    q: q || undefined,
    status: status.length ? status : undefined,
    assigned_to_user_id: assignedTo,
    limit: 200,
  }), [q, status, assignedTo]);

  const { data, isLoading } = useQuery({
    queryKey: ["jds", filters],
    queryFn: () => jdApi.search(filters),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["jds"] }); }

  // Standup triage chips — one tap answers the meeting's real questions.
  type QuickKey = "all" | "high" | "stale" | "unassigned" | "underfilled" | "overdue" | "mine";
  const [quick, setQuickState] = useState<QuickKey>(() => {
    try {
      const saved = localStorage.getItem("jds-quick");
      if (saved && ["all", "high", "stale", "unassigned", "underfilled", "overdue", "mine"].includes(saved)) return saved as QuickKey;
    } catch { /* private mode etc. */ }
    return "all";
  });
  const setQuick = (k: QuickKey) => {
    setQuickState(k);
    try { localStorage.setItem("jds-quick", k); } catch { /* ignore */ }
  };
  // Open requirements with more than one seat that still have seats to fill.
  const isUnderFilled = (r: JobDescription) =>
    r.status === "open" && (r.positions ?? 1) > 1 && (r.placed_count ?? 0) < (r.positions ?? 1);
  const { data: me } = useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<{ id: string }>("/auth/me"),
    staleTime: 5 * 60_000,
  });
  const { data: allUsers } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });
  const isOverdue = (r: JobDescription) =>
    r.status === "open" && !!r.due_date && (daysSince(r.due_date) ?? 0) > 0;
  const isMine = (r: JobDescription) =>
    !!me && (
      r.assigned_to_user_id === me.id || r.handler_user_id === me.id ||
      (r.co_recruiters || []).some((c) => c.user_id === me.id)
    );
  // Location/client narrows apply first, so the chips count what you see.
  const baseRows = useMemo(() => {
    let rows = data || [];
    if (locFilter.length) rows = rows.filter((r) => r.location && locFilter.includes(r.location));
    if (clientFilter) rows = rows.filter((r) => r.client_company_id === clientFilter);
    return rows;
  }, [data, locFilter, clientFilter]);
  const displayRows = useMemo(() => {
    const rows = baseRows;
    if (quick === "high") return rows.filter((r) => r.priority === "high");
    if (quick === "stale") return rows.filter((r) => r.status === "open" && (daysSince(r.updated_at) ?? 0) >= 7);
    if (quick === "unassigned") return rows.filter((r) => !r.assigned_to_user_id);
    if (quick === "underfilled") return rows.filter(isUnderFilled);
    if (quick === "overdue") return rows.filter(isOverdue);
    if (quick === "mine") return rows.filter(isMine);
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRows, quick, me]);

  // "Confirm active" + bulk actions — the cheap gestures that keep the
  // staleness signal honest during standups.
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [warnExpanded, setWarnExpanded] = useState(false);
  async function confirmActive(ids: string[]) {
    setBulkBusy(true);
    // Count what lands: a failure at item 7 of 20 must not hide that six did.
    let done = 0;
    try {
      for (const id of ids) { await jdApi.touch(id); done += 1; }
      message.success(done === 1 ? "Confirmed active" : `Confirmed ${done} active`);
    } catch (e) {
      message.error(done > 0
        ? `Confirmed ${done} of ${ids.length}, then failed: ${(e as Error).message}`
        : (e as Error).message);
    } finally {
      setSelected([]);
      refetch();
      setBulkBusy(false);
    }
  }
  async function bulkStatus(ids: string[], s: JDStatus) {
    setBulkBusy(true);
    let done = 0;
    try {
      for (const id of ids) { await jdApi.update(id, { status: s }); done += 1; }
      message.success(`${done} moved to ${s.replace("_", " ")}`);
    } catch (e) {
      message.error(done > 0
        ? `Moved ${done} of ${ids.length}, then failed: ${(e as Error).message}`
        : (e as Error).message);
    } finally {
      setSelected([]);
      refetch();
      setBulkBusy(false);
    }
  }

  function open(id: string) { router.push(`/admin/jds?id=${id}`); }
  function close() { router.push(`/admin/jds`); }

  return (
    <div className={PAGE_SHELL}>
      {/* No page H1 (Satish, 2026-08-27): the header pill already names the
          page. New JD moved onto the filter row — creation sits with the
          controls that set up what you're looking at. */}
      <Card className="mb-3" size="small">
        <div className="flex flex-wrap items-center gap-2">
          <Input.Search style={{ maxWidth: 240 }} placeholder="Search title / code" value={q} onChange={(e) => setQ(e.target.value)} allowClear />
          <Select mode="multiple" style={{ minWidth: 150, maxWidth: 260 }} maxTagCount="responsive" placeholder="Status" value={status} onChange={(v) => setStatus(v as JDStatus[])}
            options={[
              { value: "open", label: "Open" },
              { value: "on_hold", label: "On hold" },
              { value: "filled", label: "Filled" },
              { value: "cancelled", label: "Closed" },
            ]} />
          <Select style={{ minWidth: 150 }} placeholder="Recruiter" allowClear value={assignedTo}
            onChange={(v) => setAssignedTo(v)}
            showSearch optionFilterProp="label"
            options={[
              { value: "me", label: "Me" },
              { value: "unassigned", label: "Unassigned" },
              ...peopleOptions(allUsers, { role: "recruiter" }),
            ]} />
          <Select mode="multiple" style={{ minWidth: 140, maxWidth: 220 }} placeholder="Location" allowClear
            value={locFilter} onChange={(v) => setLocFilter(v as string[])}
            maxTagCount="responsive"
            options={[...new Set((data || []).map((r) => r.location).filter(Boolean) as string[])]
              .sort()
              .map((l) => ({ value: l, label: l }))} />
          <Select style={{ minWidth: 150, maxWidth: 200 }} placeholder="Client" allowClear showSearch optionFilterProp="label"
            value={clientFilter} onChange={(v) => setClientFilter(v)}
            options={[...new Map(
              (data || [])
                .filter((r) => r.client_company_id)
                .map((r) => [r.client_company_id as string, r.client_company_name || "?"] as const),
            ).entries()]
              .map(([v, l]) => ({ value: v, label: l }))
              .sort((a, b) => a.label.localeCompare(b.label))} />
          <span className="flex-1 min-w-0" />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New JD</Button>
        </div>
        {/* Triage filters — Segmented for the control, per-count colour kept
            because red/amber here means "needs attention", not styling. */}
        <div className="mt-2 overflow-x-auto">
          <Segmented
            value={quick}
            onChange={(v) => setQuick(v as typeof quick)}
            options={([
              ["all", "All", baseRows.length, ""],
              ["high", "High priority", baseRows.filter((r) => r.priority === "high").length, "text-red-600 dark:text-red-400"],
              ["stale", "Stale 7d+", baseRows.filter((r) => r.status === "open" && (daysSince(r.updated_at) ?? 0) >= 7).length, "text-amber-600 dark:text-amber-400"],
              ["unassigned", "Unassigned", baseRows.filter((r) => !r.assigned_to_user_id).length, "text-amber-600 dark:text-amber-400"],
              ["underfilled", "Under-filled", baseRows.filter(isUnderFilled).length, "text-amber-600 dark:text-amber-400"],
              ["overdue", "Overdue", baseRows.filter(isOverdue).length, "text-red-600 dark:text-red-400"],
              ["mine", "Mine", me ? baseRows.filter(isMine).length : 0, ""],
            ] as const).map(([value, label, count, tone]) => ({
              value,
              label: (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  {label}
                  <span className={`tabular-nums ${count > 0 ? tone : "text-ink-3"}`}>{count}</span>
                </span>
              ),
            }))}
          />
        </div>
      </Card>

      {/* Needs attention — the morning-check intelligence surfaced in-page,
          with one-click fixes. Renders only when something needs a human. */}
      {(() => {
        const openReqs = (data || []).filter((r) => r.status === "open");
        const zombies = openReqs.filter((r) => (daysSince(r.updated_at) ?? 0) >= 25 && !r.submission_count);
        const zombieIds = new Set(zombies.map((r) => r.id));
        const staleRows = openReqs.filter((r) => (daysSince(r.updated_at) ?? 0) >= 7 && !zombieIds.has(r.id));
        const unassignedRows = openReqs.filter((r) => !r.assigned_to_user_id);
        const missingInfo = openReqs.filter((r) => !r.location || !r.priority);
        if (!zombies.length && !staleRows.length && !unassignedRows.length && !missingInfo.length) return null;
        // Chips lead with the TITLE (humans think in roles, not codes) — the
        // code lives in the tooltip. One aligned grid: label · chips · action.
        const chip = (r: JobDescription, hint?: string) => (
          <Tooltip key={r.id} title={`${r.code}${r.client_company_name ? ` · ${r.client_company_name}` : ""}`}>
            <button
              type="button"
              onClick={() => open(r.id)}
              className="inline-flex items-center gap-1.5 bg-surface border border-amber-200 dark:border-amber-800 rounded-full px-2.5 py-0.5 text-xs hover:border-amber-400 hover:shadow-sm transition-all max-w-[230px]"
            >
              <span className="truncate font-medium text-ink">{r.title}</span>
              {hint && <span className="text-ink-3 flex-none">{hint}</span>}
            </button>
          </Tooltip>
        );
        const lim = warnExpanded ? Infinity : 5;
        const total = zombies.length + staleRows.length + unassignedRows.length + missingInfo.length;
        const overflow = [zombies, staleRows, unassignedRows, missingInfo].some((a) => a.length > 5);
        return (
          <div className="border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-900/25 rounded-xl px-4 py-3 mb-3 text-sm">
            <div className="flex items-center mb-2.5">
              <span className="text-[13px] font-semibold text-amber-900 dark:text-amber-200">
                ⚠ Needs attention
                <span className="font-normal text-amber-700 dark:text-amber-400"> · {total} requirement{total === 1 ? "" : "s"}</span>
              </span>
              <span className="flex-1" />
              {overflow && (
                <button
                  type="button"
                  className="text-xs font-medium text-amber-800 dark:text-amber-200 hover:text-amber-950 dark:hover:text-amber-200 dark:hover:text-amber-200"
                  onClick={() => setWarnExpanded((v) => !v)}
                >
                  {warnExpanded ? "Show less" : "Show all"}
                </button>
              )}
            </div>
            <div className="grid grid-cols-[minmax(120px,150px)_minmax(0,1fr)_auto] gap-x-4 gap-y-2.5 items-start">
              {zombies.length > 0 && (
                <>
                  <div className="pt-0.5">
                    <div className="text-xs font-semibold text-red-700 dark:text-red-400">Auto-hold soon · {zombies.length}</div>
                    <div className="text-[11px] text-red-400">25d+, no profiles</div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {zombies.slice(0, lim).map((r) => chip(r, `${daysSince(r.updated_at)}d`))}
                  </div>
                  <div className="flex gap-1.5 justify-end whitespace-nowrap">
                    <Button size="small" loading={bulkBusy} onClick={() => confirmActive(zombies.map((r) => r.id))}>Still active</Button>
                    <Button size="small" loading={bulkBusy} onClick={() => bulkStatus(zombies.map((r) => r.id), "on_hold")}>Hold now</Button>
                  </div>
                </>
              )}
              {staleRows.length > 0 && (
                <>
                  <div className="text-xs font-semibold text-amber-800 dark:text-amber-200 pt-1.5">No activity 7d+ · {staleRows.length}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {staleRows.slice(0, lim).map((r) => chip(r, `${daysSince(r.updated_at)}d`))}
                  </div>
                  <div className="flex gap-1.5 justify-end whitespace-nowrap">
                    <Button size="small" loading={bulkBusy} onClick={() => confirmActive(staleRows.map((r) => r.id))}>Confirm all active</Button>
                    <Popconfirm
                      title={`Close all ${staleRows.length} requirements?`}
                      description="They move to Cancelled and leave the open list; any can be reopened from its drawer."
                      okText="Close all"
                      onConfirm={() => bulkStatus(staleRows.map((r) => r.id), "cancelled")}
                    >
                      <Button size="small" danger loading={bulkBusy}>Close all</Button>
                    </Popconfirm>
                  </div>
                </>
              )}
              {unassignedRows.length > 0 && (
                <>
                  <div className="text-xs font-semibold text-amber-800 dark:text-amber-200 pt-1.5">No recruiter · {unassignedRows.length}</div>
                  <div className="flex flex-wrap gap-1.5 items-center">
                    {unassignedRows.slice(0, lim).map((r) => chip(r))}
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">click to open &amp; assign</span>
                  </div>
                  <div />
                </>
              )}
              {missingInfo.length > 0 && (
                <>
                  <div className="text-xs font-semibold text-amber-800 dark:text-amber-200 pt-1.5">Missing info · {missingInfo.length}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {missingInfo.slice(0, lim).map((r) =>
                      chip(r, [!r.location && "location", !r.priority && "priority"].filter(Boolean).join(" · ")))}
                  </div>
                  <div />
                </>
              )}
            </div>
          </div>
        );
      })()}

      {selected.length > 0 && (() => {
        // Offer only the actions that apply to the current selection — and
        // act only on the rows they apply to. "Confirm active" on a
        // fresh-today requirement is a no-op, so it's disabled instead of
        // pretending to do something.
        const selRows = (data || []).filter((r) => selected.includes(r.id));
        const staleSel = selRows.filter((r) => r.status === "open" && (daysSince(r.updated_at) ?? 0) >= 7);
        const holdable = selRows.filter((r) => r.status === "open");
        const cancellable = selRows.filter((r) => r.status !== "cancelled");
        const count = (n: number) => (n > 0 && n < selRows.length ? ` (${n})` : "");
        return (
          <div className="sticky top-0 z-10 bg-indigo-50 dark:bg-indigo-900/25 border border-indigo-200 dark:border-indigo-800 rounded-lg p-2 mb-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{selected.length} selected</span>
            <Tooltip title={staleSel.length ? undefined : "Already fresh — nothing to confirm"}>
              <Button
                size="small" type="primary" loading={bulkBusy} disabled={!staleSel.length}
                onClick={() => confirmActive(staleSel.map((r) => r.id))}
              >
                Confirm active{count(staleSel.length)}
              </Button>
            </Tooltip>
            {/* Close is the real negative action; Hold is the least-used
                option and sits last (Satish, 2026-08-27). */}
            <Popconfirm
              title={`Close ${cancellable.length === 1 ? "this requirement" : `${cancellable.length} requirements`}?`}
              description="They move to Closed; any can be reopened from its drawer."
              okText="Close"
              onConfirm={() => bulkStatus(cancellable.map((r) => r.id), "cancelled")}
              disabled={!cancellable.length}
            >
              <Tooltip title={cancellable.length ? undefined : "Already closed"}>
                <Button size="small" danger loading={bulkBusy} disabled={!cancellable.length}>
                  Close requirement{count(cancellable.length)}
                </Button>
              </Tooltip>
            </Popconfirm>
            <Tooltip title={holdable.length ? undefined : "Only open requirements can go on hold"}>
              <Button
                size="small" loading={bulkBusy} disabled={!holdable.length}
                onClick={() => bulkStatus(holdable.map((r) => r.id), "on_hold")}
              >
                Hold{count(holdable.length)}
              </Button>
            </Tooltip>
            <div className="flex-1" />
            <Button size="small" type="text" onClick={() => setSelected([])}>Clear</Button>
          </div>
        );
      })()}
      <Card>
        <Table<JobDescription>
          rowKey="id" loading={isLoading} size="small"
          // Wide content (all-status rows) scrolls inside the table, never
          // the page — removing the Open filter used to overflow rightwards.
          scroll={{ x: 1000 }}
          pagination={{ pageSize: 50, showSizeChanger: true, hideOnSinglePage: true, showTotal: (t, r) => `${r[0]}–${r[1]} of ${t}` }}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys as string[]),
          }}
          dataSource={displayRows}
          // Expand a row for the facts and actions you'd otherwise open the
          // drawer for — floating to vendors especially (Satish, 2026-08-28).
          expandable={{
            expandedRowKeys: expandedRows,
            onExpandedRowsChange: (keys) => setExpandedRows(keys as string[]),
            expandRowByClick: false,
            expandedRowRender: (r) => <RequirementQuickView jd={r} onOpen={() => open(r.id)} />,
          }}
          locale={{ emptyText: <Empty description="No JDs match — adjust the filters or create one." /> }}
          onRow={(r) => {
            const stale = r.status === "open" ? (daysSince(r.updated_at) ?? 0) : 0;
            return {
              onClick: (e) => {
                // The expander column and anything interactive inside the
                // expanded panel must not also open the drawer.
                const el = e.target as HTMLElement;
                if (el.closest(".ant-table-row-expand-icon, .jd-quickview")) return;
                open(r.id);
              },
              style: { cursor: "pointer" },
              // Aging open requirements tint quietly — standups see staleness
              // without switching filters.
              className: stale >= 14 ? "bg-red-50/40 dark:bg-red-900/25" : stale >= 7 ? "bg-amber-50/40 dark:bg-amber-900/25" : undefined,
            };
          }}
          columns={[
            {
              // The CONTENT is capped (max-width + truncate), not the column —
              // capping the column via fixed layout squeezed the width-less
              // Client/Owners columns into slivers. Auto layout sizes the
              // column to this bounded content, so nothing else moves.
              title: "Requirement", dataIndex: "title",
              sorter: (a, b) => a.title.localeCompare(b.title),
              render: (t: string, r) => (
                <div className="max-w-[260px] min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Tooltip title={t}>
                      <span className="font-medium text-ink truncate">{t}</span>
                    </Tooltip>
                    {/* Status appears only when it isn't the default "open" —
                        a column of 22 OPEN chips said nothing. */}
                    {r.status !== "open" && <StatusChip status={r.status} domain="jd" className="flex-none" />}
                  </div>
                  <div className="text-[11px] text-ink-3 font-mono truncate">
                    {r.code}
                    {(r.years_of_experience_min != null || r.years_of_experience_max != null) && (
                      <span className="font-sans"> · {[r.years_of_experience_min, r.years_of_experience_max].filter((v) => v != null).join("–")} yrs</span>
                    )}
                    {r.rate_or_salary && <span className="font-sans"> · {r.rate_or_salary}</span>}
                    {(r.comment_count ?? 0) > 0 && (
                      <span className="ml-2 font-sans text-indigo-500">💬 {r.comment_count}</span>
                    )}
                  </div>
                </div>
              ),
            },
            {
              title: "Client", dataIndex: "client_company_name",
              sorter: (a, b) => (a.client_company_name || "").localeCompare(b.client_company_name || ""),
              render: (n) => n || <span className="text-ink-3">—</span>,
            },
            {
              title: "Progress", width: 130,
              // Most open seats first when sorted — the natural standup order.
              sorter: (a, b) => ((a.positions ?? 1) - (a.placed_count ?? 0)) - ((b.positions ?? 1) - (b.placed_count ?? 0)),
              render: (_, r) => {
                const dueDays = r.due_date ? daysSince(r.due_date) : null; // negative = future
                const overdue = r.status === "open" && dueDays != null && dueDays > 0;
                const dueSoon = r.status === "open" && dueDays != null && dueDays >= -3 && dueDays <= 0;
                return (
                  <div>
                    <PositionsCell jd={r} />
                    <div className={`text-[11px] ${r.submission_count ? "text-ink-2" : "text-ink-3"}`}>
                      {r.submission_count ? `${r.submission_count} profile${r.submission_count === 1 ? "" : "s"}` : "no profiles"}
                      {overdue && (
                        <Tooltip title={`Due ${dayjs(r.due_date).format("MMM D")}`}>
                          <span className="ml-1 text-red-600 dark:text-red-400 font-medium">overdue</span>
                        </Tooltip>
                      )}
                      {!overdue && dueSoon && (
                        <Tooltip title={`Due ${dayjs(r.due_date).format("MMM D")}`}>
                          <span className="ml-1 text-amber-600 dark:text-amber-400 font-medium">due soon</span>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                );
              },
            },
            {
              title: "Priority", dataIndex: "priority", width: 100,
              sorter: (a, b) => (PRIORITY_RANK[a.priority || ""] ?? 9) - (PRIORITY_RANK[b.priority || ""] ?? 9),
              render: (p) => p ? <Tag color={PRIORITY_COLORS[p] || "default"}>{p}</Tag> : <span className="text-ink-3">—</span>,
            },
            {
              title: "Owners",
              render: (_, r) => (
                <div className="min-w-0 text-[13px]">
                  <div className="truncate">
                    {r.assigned_to_user_name || <span className="text-amber-600 dark:text-amber-400">Unassigned</span>}
                    {(r.co_recruiters?.length ?? 0) > 0 && (
                      <Tooltip title={(r.co_recruiters || []).map((c) => c.name).join(", ")}>
                        <span className="ml-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">+{r.co_recruiters!.length}</span>
                      </Tooltip>
                    )}
                  </div>
                  {r.handler_user_name && (
                    <Tooltip title={`Account manager: ${r.handler_user_name}`}>
                      <span className="text-[11px] text-ink-3">
                        AM · {r.handler_user_name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                      </span>
                    </Tooltip>
                  )}
                </div>
              ),
            },
            {
              title: "Location", dataIndex: "location", width: 120,
              render: (l, r) => l || (r.status === "open"
                ? <Tooltip title="No location set — open the requirement to add it"><span className="text-amber-500 text-xs">add</span></Tooltip>
                : <span className="text-ink-3">—</span>),
            },
            {
              title: "Open for", dataIndex: "created_at", width: 90,
              sorter: (a, b) => (a.created_at || "").localeCompare(b.created_at || ""),
              render: (c: string, r) => {
                const d = daysSince(c) ?? 0;
                const long = r.status === "open" && d >= 30;
                return (
                  <Tooltip title={`Created ${dayjs(c).format("MMM D, YYYY")}${r.due_date ? ` · due ${dayjs(r.due_date).format("MMM D")}` : ""}`}>
                    <span className={`tabular-nums text-[13px] ${long ? "text-amber-600 dark:text-amber-400 font-medium" : "text-ink-2"}`}>{ageLabel(c)}</span>
                  </Tooltip>
                );
              },
            },
            {
              title: "Updated", dataIndex: "updated_at", width: 176,
              sorter: (a, b) => (a.updated_at || "").localeCompare(b.updated_at || ""),
              // Default = most recently WORKED first (Satish, 2026-08-27).
              // Since profile attaches/selections now bump updated_at
              // (AUT-17), today's activity — new JD, touch, or profile —
              // always rises to the top. The analyser picker matches.
              defaultSortOrder: "descend" as const,
              render: (u: string, r) => {
                const d = daysSince(u);
                const stale = r.status === "open" && d != null && d >= 7;
                return (
                  <div className="text-[12px]">
                    {/* State reads as a label, action reads as a question.
                        The old "✓ active" was a bump-freshness BUTTON shown
                        only on stale rows — everyone read it as a status, so
                        the least active rows looked like the only active
                        ones. Fresh open rows now carry a green dot instead
                        of silence. */}
                    {!stale ? (
                      <span className="text-ink-2">
                        {r.status === "open" && d != null && (
                          <span
                            className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 align-middle"
                            title="Actively worked — updated in the last 7 days"
                          />
                        )}
                        {d == null ? "—" : d === 0 ? "today" : d === 1 ? "yesterday" : `${d}d ago`}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 flex-wrap">
                        <span className={`font-medium ${d! >= 14 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>
                          stale · {d}d
                        </span>
                        <Tooltip title="Still being worked? One click bumps freshness without editing.">
                          <Button
                            size="small"
                            className="!h-5 !px-1.5 !text-[11px]"
                            loading={bulkBusy}
                            onClick={(e) => { e.stopPropagation(); confirmActive([r.id]); }}
                          >
                            Still active?
                          </Button>
                        </Tooltip>
                      </span>
                    )}
                    {r.created_by_user_name && (
                      <div className="text-[11px] text-ink-3 truncate">by {r.created_by_user_name}</div>
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      </Card>

      <Drawer
        open={creating} onClose={() => setCreating(false)} width={720}
        title="New requirement" destroyOnHidden
      >
        <JdForm
          onSaved={(jd) => { setCreating(false); refetch(); open(jd.id); message.success(`Created ${jd.code}`); }}
          onCancel={() => setCreating(false)}
        />
      </Drawer>

      <JdDrawer id={drawerId} onClose={close} onChanged={refetch} />
    </div>
  );
}

/** One form for both creating and editing a requirement, rendered inside a
 *  drawer. Create: fast path + collapsible details, account manager defaults
 *  to the current user, recruiters are a multi-select (first pick = primary,
 *  the rest become co-recruiters; "Assign all" shortcut included). Edit: all
 *  fields prefilled inline — recruiters stay in the drawer's Recruiter card,
 *  which assigns + notifies live. */
function JdForm({ jd, onSaved, onCancel }: {
  jd?: JobDescription; onSaved: (jd: JobDescription) => void; onCancel: () => void;
}) {
  const isEdit = !!jd;
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [newClient, setNewClient] = useState(false);
  const [more, setMore] = useState(isEdit);
  const [clientForm] = Form.useForm();

  const { data: me } = useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<{ id: string }>("/auth/me"),
    staleTime: 5 * 60_000,
  });
  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });
  // Names only, from an endpoint every employee may call: recruiters hold no
  // `companies` grant at all (Satish, 2026-09-16 — no Sales section for HR),
  // yet they pick the client on every requirement.
  const { data: companies } = useQuery({
    queryKey: ["companies-clients"], queryFn: () =>
      api.get<{ id: string; name: string }[]>("/companies/options?company_type=client"),
  });
  const { can } = usePermissions();
  const canCreateClient = can("companies", "create");

  const recruiterOptions = useMemo(() => peopleOptions(users), [users]);
  // Managers/Admins, with the current user pinned first so "you are the
  // account manager by default" always resolves to a visible option.
  const amOptions = useMemo(() => {
    const opts = peopleOptions(users, { role: "manager" });
    const meRow = me && (users || []).find((u) => u.id === me.id);
    if (!meRow) return opts;
    return [
      { value: meRow.id, label: `${meRow.name} (you)`, email: meRow.email },
      ...opts.filter((o) => o.value !== meRow.id),
    ];
  }, [users, me]);

  // New requirement → the person feeding it owns the client relationship.
  useEffect(() => {
    if (!isEdit && me?.id && !form.getFieldValue("handler_user_id")) {
      form.setFieldValue("handler_user_id", me.id);
    }
  }, [isEdit, me, form]);

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Partial<JobDescription> & { title: string } = {
        title: v.title,
        description: v.description,
        client_company_id: v.client_company_id,
        department: v.department,
        location: normLocation(v.location),
        seniority: v.seniority,
        employment_type: v.employment_type,
        rate_or_salary: v.rate_or_salary,
        priority: v.priority,
        required_skills: v.required_skills || [],
        nice_to_have_skills: v.nice_to_have_skills || [],
        years_of_experience_min: v.years_of_experience_min,
        years_of_experience_max: v.years_of_experience_max,
        // On create the Account manager field is hidden — it defaults to the
        // person feeding the requirement.
        handler_user_id: isEdit ? v.handler_user_id : (v.handler_user_id ?? me?.id),
        positions: v.positions ?? 1,
      };
      if (jd) {
        await jdApi.update(jd.id, {
          ...body,
          due_date: v.due_date ? (v.due_date as dayjs.Dayjs).format("YYYY-MM-DD") : null,
        });
        message.success("Updated");
        onSaved(jd);
      } else {
        if (v.due_date) body.due_date = (v.due_date as dayjs.Dayjs).format("YYYY-MM-DD");
        const rids: string[] = v.recruiter_ids || [];
        if (rids.length) body.assigned_to_user_id = rids[0];
        const created = await jdApi.create(body);
        if (rids.length > 1) {
          try { await jdApi.setRecruiters(created.id, rids.slice(1)); }
          catch { message.warning("Created, but co-recruiters didn't attach — add them from the requirement."); }
        }
        form.resetFields();
        onSaved(created);
      }
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string; detail?: { detail?: string } };
      if (!err.errorFields) message.error(err.detail?.detail || err.message || "Failed");
    } finally { setSubmitting(false); }
  }

  async function createClient() {
    try {
      const v = await clientForm.validateFields();
      const row = await api.post<Company>("/companies", {
        company_type: "client",
        name: v.name,
        primary_email: v.primary_email || undefined,
        primary_phone: v.primary_phone || undefined,
      });
      await qc.invalidateQueries({ queryKey: ["companies-clients"] });
      form.setFieldValue("client_company_id", row.id);
      setNewClient(false);
      clientForm.resetFields();
      message.success(`Added client ${row.name}`);
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    }
  }

  return (
    <>
      <Form
        form={form} layout="vertical" className="[&_.ant-form-item]:mb-3 [&_.ant-input-number]:!w-full"
        initialValues={jd ? {
          title: jd.title, description: jd.description,
          client_company_id: jd.client_company_id, department: jd.department,
          location: jd.location, seniority: jd.seniority, employment_type: jd.employment_type,
          rate_or_salary: jd.rate_or_salary, priority: jd.priority,
          positions: jd.positions ?? 1,
          required_skills: jd.required_skills, nice_to_have_skills: jd.nice_to_have_skills,
          years_of_experience_min: jd.years_of_experience_min,
          years_of_experience_max: jd.years_of_experience_max,
          handler_user_id: jd.handler_user_id,
          due_date: jd.due_date ? dayjs(jd.due_date) : undefined,
        } : { positions: 1 }}
      >
        {/* The fast path: what a BAM needs to feed a requirement in a minute. */}
        {/* Hard cap keeps titles scannable in every list, chip and picker —
            role + a qualifier, not the whole JD ("SAP CPI (2yrs relv ) with
            Pi/PO (2yrs relv )" was the cautionary tale). */}
        <Form.Item name="title" label="Title" rules={[{ required: true }]}>
          <Input placeholder="Senior Backend Engineer" maxLength={100} showCount />
        </Form.Item>
        <div className="grid grid-cols-4 gap-x-3">
          <Form.Item name="client_company_id" label="Client" className="col-span-2">
            <Select allowClear showSearch optionFilterProp="label"
              options={(companies || []).map((c) => ({ value: c.id, label: c.name }))}
              popupRender={(menu) => (
                <>
                  {menu}
                  {canCreateClient && (
                    <div className="border-t mt-1 pt-1">
                      <Button type="link" size="small" onClick={() => setNewClient(true)}>+ Add client</Button>
                    </div>
                  )}
                </>
              )}
            />
          </Form.Item>
          <Form.Item name="location" label="Location" className="col-span-2">
            <Select
              mode="tags"
              maxCount={1}
              options={LOCATION_OPTIONS}
              placeholder="Noida / Pune / Remote…"
              allowClear
            />
          </Form.Item>
          <Form.Item name="priority" label="Priority" initialValue="medium">
            <Select allowClear options={[
              { value: "high", label: "High" },
              { value: "medium", label: "Medium" },
              { value: "low", label: "Low" },
            ]} />
          </Form.Item>
          <Form.Item
            name="positions" label="Positions"
            rules={[{ required: true, message: "How many openings?" }]}
            tooltip="Number of openings on this requirement — drives the filled / total count."
          >
            <InputNumber min={1} max={999} />
          </Form.Item>
          <Form.Item name="years_of_experience_min" label="YOE min"><InputNumber min={0} placeholder="4" /></Form.Item>
          <Form.Item name="years_of_experience_max" label="YOE max"><InputNumber min={0} placeholder="6" /></Form.Item>
          <Form.Item name="rate_or_salary" label="Rate / salary" className="col-span-1 min-w-0">
            <Input placeholder="$120/hr or ₹40 LPA" />
          </Form.Item>
          {/* Structured, unlike the free-text rate above — this is what vendor
              margin is measured against, and it is never sent to a vendor. */}
          <Form.Item
            name="budget_monthly"
            label={<span>Monthly budget <span className="text-ink-3 font-normal">· internal</span></span>}
            className="col-span-1 min-w-0"
            tooltip="Your ceiling per month. Margin on each vendor share is this minus the rate you show them. Vendors never see it."
          >
            <InputNumber
              min={0} step={5000} className="!w-full" placeholder="100000"
              formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "")}
              parser={(v) => Number((v || "").replace(/,/g, "")) as 0}
            />
          </Form.Item>
          {!isEdit && (
            <Form.Item
              name="recruiter_ids" label="Recruiters" className="col-span-3"
              extra="First pick becomes the primary recruiter; the rest join as co-recruiters."
            >
              <Select
                mode="multiple" allowClear showSearch filterOption={personFilter} optionRender={renderPerson}
                placeholder="Pick one or more recruiters"
                options={recruiterOptions} notFoundContent={NO_RECRUITERS}
                popupRender={(menu) => (
                  <>
                    {menu}
                    {recruiterOptions.length > 1 && (
                      <div className="border-t mt-1 pt-1">
                        <Button
                          type="link" size="small"
                          onClick={() => form.setFieldValue("recruiter_ids", recruiterOptions.map((o) => o.value))}
                        >
                          Assign all recruiters ({recruiterOptions.length})
                        </Button>
                      </div>
                    )}
                  </>
                )}
              />
            </Form.Item>
          )}
          {isEdit && (
            <Form.Item name="handler_user_id" label="Account manager" className="col-span-2 col-start-3 -mt-0">
              <Select allowClear showSearch filterOption={personFilter} optionRender={renderPerson}
                placeholder="Who owns the client relationship" options={amOptions} notFoundContent={NO_MANAGERS} />
            </Form.Item>
          )}
        </div>
        <Form.Item name="description" label={isEdit ? "Description" : "Description — paste the client JD"}>
          <Input.TextArea rows={9} placeholder="Paste the JD as received — formatting is preserved." />
        </Form.Item>

        {!isEdit && (
          <button
            type="button"
            onClick={() => setMore((m) => !m)}
            className="text-sm text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-400 dark:hover:text-indigo-400 mb-3"
          >
            {more ? "▾ Hide details" : "▸ More details (seniority, skills, dates…)"}
          </button>
        )}

        {more && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Form.Item name="department" label="Department"><Input placeholder="Engineering" /></Form.Item>
              <Form.Item name="seniority" label="Seniority">
                <Select allowClear options={["junior", "mid", "senior", "lead", "principal"].map((s) => ({ value: s, label: s }))} />
              </Form.Item>
              <Form.Item name="employment_type" label="Type">
                <Select allowClear options={[
                  { value: "full_time", label: "Full-time" },
                  { value: "contract", label: "Contract" },
                  { value: "c2h", label: "Contract-to-hire" },
                  { value: "part_time", label: "Part-time" },
                ]} />
              </Form.Item>
              <Form.Item name="due_date" label="Due date"><DatePicker className="w-full" /></Form.Item>
            </div>
            <Form.Item name="required_skills" label="Required skills">
              <Select mode="tags" tokenSeparators={[","]} placeholder="Add and press Enter" />
            </Form.Item>
            <Form.Item name="nice_to_have_skills" label="Nice-to-have skills">
              <Select mode="tags" tokenSeparators={[","]} />
            </Form.Item>
          </>
        )}
      </Form>

      <div className="flex items-center gap-2 pt-3 border-t border-line">
        <Button type="primary" loading={submitting} onClick={submit}>
          {isEdit ? "Save changes" : "Create requirement"}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
        <span className="flex-1" />
        {!isEdit && <span className="text-xs text-ink-3">Account manager defaults to you</span>}
      </div>

      <Modal open={newClient} title="Add client" onCancel={() => setNewClient(false)} onOk={createClient} okText="Add & select" destroyOnHidden>
        <Form form={clientForm} layout="vertical">
          <Form.Item name="name" label="Company name" rules={[{ required: true }]}><Input /></Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="primary_email" label="Email"><Input /></Form.Item>
            <Form.Item name="primary_phone" label="Phone"><Input /></Form.Item>
          </div>
          <p className="text-xs text-ink-3">Add full client details later from Clients.</p>
        </Form>
      </Modal>
    </>
  );
}

function JdDrawer({ id, onClose, onChanged }: {
  id: string | null; onClose: () => void; onChanged: () => void;
}) {
  const open = !!id;
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const [editing, setEditing] = useState(false);

  const { data: jd } = useQuery({
    queryKey: ["jd", id],
    queryFn: () => jdApi.get(id!),
    enabled: open,
  });
  const { data: subs } = useQuery({
    queryKey: ["jd-subs", id],
    queryFn: () => jdApi.listSubmissions(id!),
    enabled: open,
  });
  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000, enabled: open,
  });

  function refresh() {
    qc.invalidateQueries({ queryKey: ["jd", id] });
    qc.invalidateQueries({ queryKey: ["jd-subs", id] });
    onChanged();
  }

  async function assign(userId: string) {
    if (!jd) return;
    try {
      await jdApi.assign(jd.id, userId);
      message.success("Assigned + notified");
      refresh();
    } catch (e) { message.error((e as Error).message); }
  }

  const STATUS_DONE: Record<string, string> = {
    open: "Reopened", on_hold: "Put on hold", filled: "Marked filled", cancelled: "Cancelled",
  };
  async function setStatusFn(s: "open" | "on_hold" | "filled" | "cancelled") {
    if (!jd) return;
    try {
      await jdApi.update(jd.id, { status: s });
      message.success(STATUS_DONE[s] || "Updated");
      refresh();
    }
    catch (e) { message.error((e as Error).message); }
  }

  return (
    <Drawer
      open={open} onClose={onClose} width={760} destroyOnHidden
      title={jd ? (
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-base font-semibold truncate">{jd.title}</span>
            <StatusChip status={jd.status} domain="jd" />
          </div>
          <div className="text-[11px] font-mono font-normal text-ink-3 mt-0.5 truncate">
            {jd.code}
            {jd.created_by_user_name ? ` · added ${dayjs(jd.created_at).format("MMM D")} by ${jd.created_by_user_name}` : ""}
          </div>
        </div>
      ) : "Requirement"}
      extra={jd && !editing ? (
        <Space size={8}>
          <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(true)}>Edit</Button>
          {jd.status !== "filled" && (
            <Button
              size="small" type="primary" icon={<CheckOutlined />}
              onClick={() => modal.confirm({
                title: "Mark this requirement filled?",
                content: "Positions usually fill by marking profiles client-selected — use this when the requirement closed outside the app.",
                okText: "Mark filled",
                onOk: () => setStatusFn("filled"),
              })}
            >
              Mark filled
            </Button>
          )}
          {/* Close is the real negative action; Hold is least-used and sits
              last (Satish, 2026-08-27). Close gets one beat of confirm. */}
          <Dropdown
            menu={{
              items: [
                ...(jd.status !== "open" ? [{ key: "open", label: "Reopen" }] : []),
                ...(jd.status !== "cancelled" ? [{ key: "cancelled", label: <span className="text-red-600 dark:text-red-400">Close requirement</span> }] : []),
                ...(jd.status === "open" ? [{ key: "on_hold", label: "Put on hold" }] : []),
              ],
              onClick: ({ key }) => {
                if (key === "cancelled") {
                  modal.confirm({
                    title: "Close this requirement?",
                    content: "It moves to Closed and leaves the open list — you can reopen it anytime.",
                    okText: "Close requirement",
                    okButtonProps: { danger: true },
                    onOk: () => setStatusFn("cancelled"),
                  });
                  return;
                }
                setStatusFn(key as "open" | "on_hold");
              },
            }}
          >
            <Button size="small">More <DownOutlined className="!text-[10px]" /></Button>
          </Dropdown>
        </Space>
      ) : undefined}
    >
      {!jd ? (
        // Shaped like the drawer: facts grid, people row, profiles, vendors.
        <div className="space-y-4">
          <SkeletonRows rows={2} cols={4} />
          <SkeletonRows rows={3} cols={3} />
          <SkeletonRows rows={4} cols={2} />
        </div>
      ) : editing ? (
        <JdForm jd={jd} onSaved={() => { setEditing(false); refresh(); }} onCancel={() => setEditing(false)} />
      ) : (
        <div className="space-y-4">
          {/* Facts grid — scannable, replaces the tag soup. Empty optional
              fields simply don't render; the core four always do. */}
          <div className="rounded-xl border border-line bg-surface-2/70 p-3 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2.5">
            <Fact label="Client" value={jd.client_company_name} />
            <Fact label="Location" value={jd.location} />
            <Fact label="Priority" value={jd.priority ? (
              <span className={jd.priority === "high" ? "text-red-600 dark:text-red-400 font-medium" : jd.priority === "medium" ? "text-amber-600 dark:text-amber-400 font-medium" : undefined}>
                {jd.priority}
              </span>
            ) : null} />
            <Fact label="Filled" value={<PositionsCell jd={jd} />} />
            {jd.due_date && <Fact label="Due" value={dayjs(jd.due_date).format("MMM D, YYYY")} />}
            {jd.rate_or_salary && <Fact label="Rate" value={jd.rate_or_salary} />}
            {jd.seniority && <Fact label="Seniority" value={jd.seniority} />}
            {jd.employment_type && <Fact label="Type" value={jd.employment_type.replace("_", " ")} />}
            {jd.department && <Fact label="Department" value={jd.department} />}
            {jd.published_at && <Fact label="Published" value={dayjs(jd.published_at).format("MMM D")} />}
            {(jd.required_skills.length > 0 || jd.nice_to_have_skills.length > 0) && (
              <div className="col-span-2 sm:col-span-4 pt-2 border-t border-line/70 flex flex-wrap gap-1">
                {jd.required_skills.map((s) => <Tag key={s} color="blue" className="!mr-0">{s}</Tag>)}
                {jd.nice_to_have_skills.map((s) => <Tag key={s} className="!mr-0 !text-ink-2">{s}</Tag>)}
              </div>
            )}
          </div>

          {/* Fixed plan — set when this requirement is a training kit: Call
              Practice plays exactly this persona and draws each call's scenes
              from the pool here instead of planning from the description. */}
          {jd.interview_plan?.topics?.length ? (
            <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/60 dark:bg-teal-900/15 px-3 py-2 text-[13px] flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-ink">
                {jd.interview_plan.kind === "practice" ? "Fixed practice call" : "Fixed interview plan"}
              </span>
              <span className="text-ink-2">
                {jd.interview_plan.kind === "practice"
                  ? `${jd.interview_plan.topics.length} scenes in the pool · ${jd.interview_plan.order === "sequential" ? "raised in order" : "fresh order each call"} · each call takes as many as its time allows`
                  : `${jd.interview_plan.topics.reduce((n, t) => n + 1 + (t.question_bank?.length || 0), 0)} questions in ${jd.interview_plan.topics.length} sections`}
                {jd.interview_plan.language ? ` · ${jd.interview_plan.language}` : ""}
              </span>
              <span className="text-ink-3">— the persona raises exactly these; each call draws a fresh set</span>
            </div>
          ) : null}

          {/* Careers page — the public door for this requirement. One switch;
              when on, the link is right here to paste into LinkedIn / WhatsApp.
              Only OPEN requirements are listed, so a filled one drops off
              /apply by itself. */}
          <div className={`rounded-xl border px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] ${jd.apply_enabled ? "border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-900/15" : "border-line bg-surface"}`}>
            <GlobalOutlined className={jd.apply_enabled ? "text-emerald-600 dark:text-emerald-400" : "text-ink-3"} />
            <span className="font-medium text-ink">Careers page</span>
            <Switch
              size="small" checked={!!jd.apply_enabled}
              disabled={jd.status !== "open" && !jd.apply_enabled}
              onChange={async (on) => {
                try {
                  await jdApi.update(jd.id, { apply_enabled: on });
                  message.success(on ? "Live on /apply — candidates can apply now" : "Taken off the careers page");
                  refresh();
                } catch (e) { message.error((e as Error).message); }
              }}
            />
            {jd.apply_enabled ? (
              <>
                <span className="text-ink-2">Accepting applications{jd.apply_opened_at ? ` since ${dayjs(jd.apply_opened_at).format("MMM D")}` : ""}</span>
                <span className="text-ink-3">·</span>
                {/* The client's name is stripped from the title automatically;
                    this pins exactly what candidates see when the recruiter
                    wants something else ("Senior AI Engineer (Remote)"). */}
                <span className="text-ink-2">Shown as</span>
                <Input
                  size="small" className="!w-[220px]" placeholder={publicTitle(jd)}
                  defaultValue={(jd.custom_fields?.public_title as string) || ""}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v === ((jd.custom_fields?.public_title as string) || "")) return;
                    try {
                      await jdApi.update(jd.id, { custom_fields: { public_title: v || null } } as Partial<JobDescription>);
                      message.success(v ? "Public title set" : "Public title reset");
                      refresh();
                    } catch (err) { message.error((err as Error).message); }
                  }}
                  onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
                />
                <span className="text-ink-3">·</span>
                <span className="text-ink-2">{jd.applicant_count || 0} applied online</span>
                <span className="flex-1" />
                <Tooltip title="Copy the public link">
                  <Button
                    size="small" type="text" icon={<CopyOutlined />}
                    onClick={() => {
                      const url = `${window.location.origin}/apply/job?id=${jd.id}`;
                      navigator.clipboard?.writeText(url).then(() => message.success("Link copied")).catch(() => message.info(url));
                    }}
                  >
                    Copy link
                  </Button>
                </Tooltip>
                <a href={`/apply/job?id=${jd.id}`} target="_blank" rel="noreferrer" className="text-[12.5px] inline-flex items-center gap-1">
                  <LinkOutlined className="!text-[11px]" /> Open
                </a>
              </>
            ) : (
              <span className="text-ink-3">{jd.status === "open" ? "Off — switch on to list it publicly at /apply" : "Only open requirements can be listed"}</span>
            )}
          </div>

          {/* People — one row, not a card. The selects are live controls. */}
          <div className="rounded-xl border border-line bg-surface px-3 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
            <span className="text-ink-2">Recruiter</span>
            <Select
              size="small" variant="borderless" placeholder="Assign…"
              value={jd.assigned_to_user_id || undefined}
              popupMatchSelectWidth={280}
              className="min-w-[110px] [&_.ant-select-selection-item]:font-medium"
              showSearch filterOption={personFilter} optionRender={renderPerson}
              onChange={(v) => v && assign(v)}
              options={peopleOptions(users)} notFoundContent={NO_RECRUITERS}
            />
            {jd.assigned_at && jd.assigned_to_user_id && (
              <span className="text-[11px] text-ink-3">since {dayjs(jd.assigned_at).format("MMM D")}</span>
            )}
            <span className="text-ink-3">|</span>
            <span className="text-ink-2">Co-recruiters</span>
            <Select
              mode="multiple" size="small" variant="borderless"
              placeholder="+ Add" className="min-w-[120px] flex-1"
              maxTagCount="responsive"
              popupMatchSelectWidth={280}
              showSearch filterOption={personFilter} optionRender={renderPerson}
              value={(jd.co_recruiters || []).map((c) => c.user_id)}
              onChange={async (ids) => {
                try { await jdApi.setRecruiters(jd.id, ids as string[]); refresh(); }
                catch (e) { message.error((e as Error).message); }
              }}
              options={peopleOptions(users, { exclude: jd.assigned_to_user_id })}
              notFoundContent={NO_RECRUITERS}
            />
            {jd.handler_user_name && (
              <><span className="text-ink-3">|</span><span className="text-ink-2">AM</span><span className="font-medium">{jd.handler_user_name}</span></>
            )}
          </div>

          <SubmissionsBlock jdId={jd.id} subs={subs || []} onChanged={refresh} />

          {/* Sourcing outward: who this requirement went to, and what they
              said. Sits under Profiles because the profiles are the point. */}
          <VendorShareBlock jd={jd} />

          {jd.description && (
            <div className="rounded-xl border border-line bg-surface">
              <div className="px-3 py-2.5 border-b border-line text-sm font-semibold text-ink">Description</div>
              <div
                className="px-3 py-3 whitespace-pre-wrap text-sm"
                dangerouslySetInnerHTML={{ __html: mdLite(jd.description) }}
              />
            </div>
          )}

          {/* Interviews + Discussion removed from the drawer — the team doesn't
              use them on requirements (Satish, 2026-08-27). Interviews still
              live under Candidates → Interviews; JdInterviews/CommentThread
              stay importable if this comes back. */}

        </div>
      )}
    </Drawer>
  );
}

function SubmissionsBlock({
  jdId, subs, onChanged,
}: { jdId: string; subs: JDSubmission[]; onChanged: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const router = useRouter();
  // offers already prepared for this requirement, latest per candidate — the row shows where the offer stands
  const { data: jdOffers } = useQuery({ queryKey: ["offers", "jd", jdId], queryFn: () => offersApi.list({ jd_id: jdId }) });
  const offerByCand = useMemo(() => { const m = new Map<string, Offer>(); for (const o of jdOffers || []) if (!m.has(o.candidate_id) || ["draft", "generated", "accepted"].includes(o.status)) m.set(o.candidate_id, o); return m; }, [jdOffers]);
  const [adding, setAdding] = useState(false);
  const [fromBench, setFromBench] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Duplicate warning: shown after a check finds matches, cleared when the
  // recruiter decides. `pending` holds the profile they were adding.
  const [dupes, setDupes] = useState<DuplicateMatch[] | null>(null);
  const [dupeBusy, setDupeBusy] = useState(false);
  // Inline contact editing — recruiters fix a typo'd email/phone right on the
  // profile row instead of hunting down the candidate record.
  const [editId, setEditId] = useState<string | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [profName, setProfName] = useState("");
  const [profEmail, setProfEmail] = useState("");
  const [profPhone, setProfPhone] = useState("");
  const [profResume, setProfResume] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [addBusy, setAddBusy] = useState(false);

  function resetAdd() {
    setAdding(false); setProfName(""); setProfEmail(""); setProfPhone(""); setProfResume(null);
  }

  /** Check before creating anything: a duplicate shouldn't leave a stray
   *  candidate row behind for someone to clean up. Detection never blocks —
   *  a check that errors must not stop a recruiter from working. */
  async function submit() {
    const name = profName.trim();
    if (!name) { message.warning("Give the profile a name"); return; }
    setAddBusy(true);
    try {
      const found = await jdApi.checkDuplicates(jdId, {
        name,
        email: profEmail.trim() || undefined,
        phone: profPhone.trim() || undefined,
      }).catch(() => [] as DuplicateMatch[]);
      if (found.length > 0) { setDupes(found); setAddBusy(false); return; }
    } catch { /* detection is advisory — never block the add */ }
    await createProfile();
  }

  async function createProfile() {
    const name = profName.trim();
    setAddBusy(true);
    setDupes(null);
    try {
      // The candidate row is silent plumbing — a recruiter attaches a
      // screened profile (name + contact + resume), nothing more.
      // Candidates/Bench stay out of the JD flow (Satish, 2026-08-27).
      const row = await api.post<Candidate>("/candidates", {
        full_name: name,
        primary_email: profEmail.trim() || undefined,
        primary_phone: profPhone.trim() || undefined,
      });
      if (profResume) {
        try { await uploadCandidateResume(row.id, profResume); }
        catch { message.warning("Profile added, but the resume upload failed"); }
      }
      await jdApi.createSubmission(jdId, { candidate_id: row.id });
      message.success("Profile added — In process");
      resetAdd();
      onChanged();
    } catch (e) { message.error((e as Error).message); }
    finally { setAddBusy(false); }
  }

  /** "Use the existing profile" — attach the person already in the system
   *  rather than creating a second row for them. */
  async function useExisting(candidateId: string) {
    setDupeBusy(true);
    try {
      await jdApi.createSubmission(jdId, { candidate_id: candidateId });
      message.success("Existing profile attached");
      setDupes(null); resetAdd(); onChanged();
    } catch (e) { message.error((e as Error).message); }
    finally { setDupeBusy(false); }
  }

  function startEdit(r: JDSubmission) {
    setExpandedId(r.id);
    setEditId(r.id);
    setEditEmail(r.candidate_email || "");
    setEditPhone(r.candidate_phone || "");
  }

  async function saveEdit(r: JDSubmission) {
    setEditBusy(true);
    try {
      await api.patch(`/candidates/${r.candidate_id}`, {
        primary_email: editEmail.trim() || null,
        primary_phone: editPhone.trim() || null,
      });
      message.success("Contact updated");
      setEditId(null);
      onChanged();
    } catch (e) { message.error((e as Error).message); }
    finally { setEditBusy(false); }
  }

  const SUB_DONE: Record<string, string> = {
    selected: "Marked client selected", submitted: "Back in process",
    withdrawn: "Removed from this requirement", rejected: "Marked rejected",
  };
  async function setStatus(id: string, status: JDSubmission["status"]) {
    try {
      await jdApi.updateSubmission(id, { status });
      // The identical action on the Pipeline page announces itself; silence
      // here made Undo and Restore look like they did nothing.
      message.success(SUB_DONE[status] || "Updated");
      onChanged();
    } catch (e) { message.error((e as Error).message); }
  }

  const benchFit = useQuery({
    queryKey: ["bench-matches", jdId],
    queryFn: () => api.get<{ count: number; matches: { name: string }[] }>(`/resources/bench-matches?jd_id=${jdId}`),
    staleTime: 5 * 60_000,
  });

  async function downloadResume(runId: string) {
    try {
      const r = await resumeApi.downloadRun(runId);
      window.open(r.url, "_blank");
    } catch (e) { message.error((e as Error).message); }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm font-semibold text-ink">Profiles</span>
        <span className="text-xs text-ink-2 tabular-nums">
          {subs.filter((x) => x.status === "submitted" || x.status === "interviewing" || x.status === "offered").length} in process
          {" · "}
          {subs.filter((x) => x.status === "placed").length} client-selected
        </span>
        <a href={`/admin/resources/interviews?jd=${jdId}`} className="text-[12px]">interviews ›</a>
        <span className="flex-1" />
        {!adding && (
          <>
            <Button size="small" icon={<UserAddOutlined />} onClick={() => setAdding(true)}>Add profile</Button>
            {/* Door two of the shared submit modal: BD working this JD adds a
                bench-ready resource without visiting the roster. */}
            <Tooltip title={benchFit.data?.matches?.length
              ? benchFit.data.matches.slice(0, 6).map((m) => m.name).join(" · ")
              : undefined}>
              <Button size="small" onClick={() => setFromBench(true)}>
                From bench{benchFit.data?.count ? ` (${benchFit.data.count} fit)` : ""}
              </Button>
            </Tooltip>
          </>
        )}
        <SubmitResourceModal
          jdId={jdId}
          open={fromBench}
          onClose={() => setFromBench(false)}
          onDone={() => { setFromBench(false); onChanged(); }}
        />
      </div>
      {dupes && dupes.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/25 p-3">
          <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {dupes.some((d) => d.tier === "strong")
              ? "This person may already be here"
              : "Someone with this name is already here"}
          </div>
          <div className="text-xs text-amber-800 dark:text-amber-200 mt-0.5">
            Adding them again is allowed — check first so the client doesn&apos;t get the same profile twice.
          </div>
          <div className="mt-2 space-y-1.5">
            {dupes.map((d) => (
              <div key={d.candidate_id} className="rounded-lg border border-amber-200 dark:border-amber-800 bg-surface px-3 py-2 text-sm">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{d.candidate_name || "Unnamed profile"}</span>
                  <span className={`rounded-full border px-1.5 text-[10px] font-medium ${
                    d.tier === "strong"
                      ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/25 text-amber-800 dark:text-amber-200"
                      : "border-line bg-surface-2 text-ink-2"
                  }`}>
                    {d.detail}
                  </span>
                  {d.vendor_company_name && (
                    <span className="rounded-full border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-900/25 px-1.5 text-[10px] font-medium text-violet-700 dark:text-violet-400">
                      {d.vendor_company_name}
                    </span>
                  )}
                </div>
                {/* First submission wins — so say who got here first. */}
                <div className="text-xs text-ink-2 mt-0.5">
                  {d.on_this_jd
                    ? `Already on this requirement${d.submitted_by_name ? ` · added by ${d.submitted_by_name}` : ""}${
                        d.submitted_at ? ` · ${dayjs(d.submitted_at).format("MMM D")}` : ""}`
                    : "On another requirement / in the talent pool"}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {!d.on_this_jd && (
                    <Button size="small" type="primary" loading={dupeBusy} onClick={() => useExisting(d.candidate_id)}>
                      Use this profile
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button size="small" loading={addBusy} onClick={createProfile}>Add anyway</Button>
            <Button size="small" type="text" onClick={() => setDupes(null)}>Back</Button>
          </div>
        </div>
      )}

      {adding && (
        <Card size="small">
          <Form layout="vertical" className="[&_.ant-form-item]:mb-3">
            {/* Upload-first (Satish, 2026-08-27): the resume leads, and the
                backend text extractor prefills name/email/phone — recruiters
                confirm instead of typing. Prefill only fills empty fields. */}
            <Form.Item label="Resume" className="!mb-2">
              <Upload
                maxCount={1}
                showUploadList={!!profResume}
                fileList={profResume ? [{ uid: "1", name: profResume.name } as any] : []}
                beforeUpload={(file) => {
                  const f = file as unknown as File;
                  setProfResume(f);
                  // The filename usually IS the name — instant prefill…
                  const auto = f.name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/^Naukri[_-]/i, "")
                    .replace(/\s*\(\d+\)\s*$/, "").replace(/[_]+/g, " ").trim();
                  setProfName((cur) => (cur.trim() ? cur : auto));
                  // …then the parsed resume upgrades it and fills contact.
                  void (async () => {
                    setParsing(true);
                    try {
                      const up = await uploadTempFile(f);
                      const p = await resumeApi.parseContact({ cv_s3_key: up.s3_key, cv_filename: up.filename });
                      if (p.name) setProfName((cur) => (!cur.trim() || cur === auto ? p.name! : cur));
                      if (p.email) setProfEmail((cur) => (cur.trim() ? cur : p.email!));
                      if (p.phone) setProfPhone((cur) => (cur.trim() ? cur : p.phone!));
                    } catch { /* prefill is best-effort — the form still works */ }
                    finally { setParsing(false); }
                  })();
                  return false;
                }}
                onRemove={() => setProfResume(null)}
                accept=".pdf,.doc,.docx"
              >
                <Button icon={<UploadOutlined />} loading={parsing}>
                  {profResume ? "Replace resume" : "Attach resume (PDF/DOCX)"}
                </Button>
              </Upload>
              {parsing && <div className="text-xs text-ink-3 mt-1">Reading the resume — prefilling fields…</div>}
            </Form.Item>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-3">
              <Form.Item label="Profile name" required className="md:col-span-2">
                <Input
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  placeholder="Candidate name (as on the resume)"
                />
              </Form.Item>
              <Form.Item label="Email">
                <Input
                  type="email"
                  value={profEmail}
                  onChange={(e) => setProfEmail(e.target.value)}
                  placeholder="name@example.com"
                />
              </Form.Item>
              <Form.Item label="Phone">
                <Input
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  placeholder="+91 …"
                />
              </Form.Item>
            </div>
            <div className="flex gap-2">
              <Button type="primary" loading={addBusy} icon={<SendOutlined />} onClick={submit}>Add — In process</Button>
              <Button onClick={resetAdd}>Cancel</Button>
            </div>
          </Form>
        </Card>
      )}

      {/* Screenings run against this requirement. Renders nothing when there
          are none, so this is invisible to teams that don't use the screener. */}
      <ScreeningsBlock jdId={jdId} />

      {subs.length === 0 ? (
        <EmptyState
          title="No profiles yet"
          description="Fastest path: analyse a resume with this requirement linked — the profile attaches here automatically with its match score and the generated CV."
          primaryAction={{
            label: "Analyse a resume →",
            onClick: () => router.push(`/admin/resume-analyzer?jd=${jdId}`),
          }}
          secondaryAction={{ label: "Add manually", onClick: () => setAdding(true) }}
        />
      ) : (() => {
        // Two states only (Satish's call, 2026-08-27): everything before the
        // client's decision reads "In process"; "Client selected" fills a
        // position. The actor is in the name because plain "Selected" was
        // read as "choose this row" and produced false fills.
        // The richer statuses still exist underneath (interview sync, reopen
        // automation) — this collapse is presentation, nothing is migrated.
        const inProcess = subs.filter((s) => s.status === "submitted" || s.status === "interviewing" || s.status === "offered");
        const selected = subs.filter((s) => s.status === "placed");
        const removed = subs.filter((s) => s.status === "rejected" || s.status === "withdrawn");
        const Det = ({ label, v }: { label: string; v?: React.ReactNode | null }) => (
          <div className="min-w-0 truncate"><span className="text-ink-3">{label} · </span>{v ?? <span className="text-ink-3">—</span>}</div>
        );
        // Clicking a row expands it in place — the profile is a line on this
        // requirement, not a detour into the whole candidate record.
        const Row = ({ r, state }: { r: JDSubmission; state: "in" | "sel" | "out" }) => {
          const expanded = expandedId === r.id;
          return (
          <div className={`border-b border-line last:border-0 ${state === "out" ? "opacity-50" : ""}`}>
          <div
            className="flex items-center gap-3 py-2.5 px-1 cursor-pointer hover:bg-surface-2 rounded-md"
            onClick={() => setExpandedId(expanded ? null : r.id)}
            title={expanded ? "Hide details" : "Show details"}
          >
            <Avatar name={r.candidate_name} size={30} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-medium text-sm truncate">{r.candidate_name}</span>
                {r.vendor_company_name ? (
                  <Tooltip title={`Sourced via ${r.vendor_company_name}`}>
                    {/* A fixed label, not the vendor's name: the row only needs
                        to answer "ours or a vendor's?" at a glance, and a fixed
                        width can never push the layout around. Which vendor is
                        in the tooltip and the expanded Source line. */}
                    <span className="flex-none inline-flex items-center gap-1 rounded-full border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-900/25 px-1.5 text-[10px] font-medium text-violet-700 dark:text-violet-400">
                      <ShopOutlined className="!text-[9px]" />
                      Vendor
                    </span>
                  </Tooltip>
                ) : r.source === "public_apply" ? (
                  <Tooltip title="Applied on the careers page">
                    <span className="flex-none inline-flex items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/25 px-1.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                      <GlobalOutlined className="!text-[9px]" />
                      Applied
                    </span>
                  </Tooltip>
                ) : (
                  <span className="flex-none rounded-full border border-line bg-surface-2 px-1.5 text-[10px] font-medium text-ink-2">Own</span>
                )}
                {r.candidate_yoe != null && <span className="text-xs text-ink-3 flex-none">{r.candidate_yoe}y</span>}
                {(r.candidate_tech_stack || []).slice(0, 3).map((t) => <Tag key={t} className="!mr-0">{t}</Tag>)}
              </div>
              <div className="text-xs text-ink-3 truncate">
                {[r.candidate_email, r.candidate_phone, dayjs(r.submitted_at).format("MMM D"), state === "out" ? r.status : null]
                  .filter(Boolean).join(" · ")}
              </div>
            </div>
            {/* The generated (analyser) resume when a run is linked; the
                uploaded resume as the fallback for manual profiles. */}
            {r.resume_run_id ? (
              <Tooltip title="Generated resume (analyser output)">
                <Button type="link" size="small" className="!px-1" onClick={(e) => { e.stopPropagation(); downloadResume(r.resume_run_id!); }}>
                  {r.resume_run_score_pct != null ? `${r.resume_run_score_pct}%` : "CV"}
                </Button>
              </Tooltip>
            ) : r.candidate_resume_document_id ? (
              <Tooltip title="Uploaded resume">
                <Button type="link" size="small" className="!px-1" onClick={(e) => { e.stopPropagation(); void downloadDocument(r.candidate_resume_document_id!); }}>
                  CV
                </Button>
              </Tooltip>
            ) : null}
            {/* Screened on this requirement: one quiet chip, and only once a
                verdict exists. Advisory — it never changes the row's status. */}
            {r.screening_id && r.screening_score != null && (
              <Tooltip title={`AI screening ${r.screening_score.toFixed(1)}/10${r.screening_recommendation ? ` · ${r.screening_recommendation}` : ""} — advisory, open the report`}>
                <Button
                  type="link"
                  size="small"
                  className="!px-1 !text-[11px]"
                  onClick={(e) => { e.stopPropagation(); router.push(`/admin/screener/view?id=${r.screening_id}`); }}
                >
                  AI {r.screening_score.toFixed(1)}
                </Button>
              </Tooltip>
            )}
            {state === "in" && (
              <>
                {/* Filling a position deserves one beat of friction — this
                    click changes the filled count and emails the owners. */}
                <Popconfirm
                  title="Did the client confirm this candidate?"
                  description="This fills a position on the requirement."
                  okText="Yes — client selected"
                  cancelText="Not yet"
                  onConfirm={() => setStatus(r.id, "placed")}
                >
                  <Button size="small" onClick={(e) => e.stopPropagation()}>Mark client selected</Button>
                </Popconfirm>
                {/* Edit outranks Remove (Satish, 2026-08-27): fixing contact
                    details is routine; removal lives in the expanded panel. */}
                <Button size="small" type="text" className="!text-ink-3" onClick={(e) => { e.stopPropagation(); startEdit(r); }}>Edit</Button>
              </>
            )}
            {offerByCand.get(r.candidate_id) && state !== "sel" && (() => { const o = offerByCand.get(r.candidate_id)!; const t = STATUS_TONE[o.status]; return (
              <Tooltip title={`${o.ref_no || "draft"} · ${o.summary}`}><Tag color={t.color} className="!mr-0 cursor-pointer" onClick={(e) => { e.stopPropagation(); router.push(`/admin/offers?id=${o.id}`); }}>Offer · {t.label}</Tag></Tooltip>); })()}
            {state === "sel" && (
              <>
                <Tag color="green" className="!mr-0">Client ✓</Tag>
                {/* Client said yes → the next step is the offer letter (2026-09-16).
                    Deep link prefills the candidate and this requirement on the Offers page. */}
                {offerByCand.get(r.candidate_id) ? (() => { const o = offerByCand.get(r.candidate_id)!; const t = STATUS_TONE[o.status]; return (
                  <Tooltip title={`${o.ref_no || "draft"} · ${o.summary}`}><Button size="small" onClick={(e) => { e.stopPropagation(); router.push(`/admin/offers?id=${o.id}`); }}>Offer · {t.label}</Button></Tooltip>); })() : (
                <Tooltip title="Prepare the offer letter for this candidate">
                  <Button size="small" type="primary" ghost onClick={(e) => { e.stopPropagation(); router.push(`/admin/offers?candidate=${r.candidate_id}&jd=${jdId}`); }}>Prepare offer</Button>
                </Tooltip>)}
                <Tooltip title="Marked by mistake? Moves the profile back to In process.">
                  <Button size="small" type="text" className="!text-ink-3" onClick={(e) => { e.stopPropagation(); setStatus(r.id, "submitted"); }}>Undo</Button>
                </Tooltip>
              </>
            )}
            {state === "out" && (
              <Button size="small" type="text" onClick={(e) => { e.stopPropagation(); setStatus(r.id, "submitted"); }}>Restore</Button>
            )}
            <RightOutlined className={`!text-[10px] text-ink-3 transition-transform shrink-0 ${expanded ? "rotate-90" : ""}`} />
          </div>
          {expanded && (
            <div className="mb-2.5 ml-11 mr-1 rounded-lg border border-line bg-surface-2/70 px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-[12.5px]">
              {editId === r.id ? (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-ink-3 flex-none">Email ·</span>
                    <Input size="small" type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="name@example.com" />
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-ink-3 flex-none">Phone ·</span>
                    <Input size="small" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="+91 …" />
                  </div>
                </>
              ) : (
                <>
                  <Det label="Email" v={r.candidate_email} />
                  <Det label="Phone" v={r.candidate_phone} />
              <Det label="Source" v={r.source === "public_apply" ? "Careers page" : r.vendor_company_name ? `Vendor · ${r.vendor_company_name}` : "Own bench"} />
                </>
              )}
              <Det label="Experience" v={r.candidate_yoe != null ? `${r.candidate_yoe} years` : null} />
              <Det label="Added" v={`${dayjs(r.submitted_at).format("MMM D, YYYY")}${r.decided_at ? ` · decided ${dayjs(r.decided_at).format("MMM D")}` : ""}`} />
              <Det label="Match score" v={r.resume_run_score_pct != null ? `${r.resume_run_score_pct}%` : null} />
              {r.application && (
                <>
                  {r.application.notice_period && <Det label="Notice" v={NOTICE_LABEL[r.application.notice_period] || r.application.notice_period} />}
                  {r.application.expected_ctc && <Det label="Expected CTC" v={r.application.expected_ctc} />}
                  {r.application.current_ctc && <Det label="Current CTC" v={r.application.current_ctc} />}
                  {(r.application.current_title || r.application.current_company) && (
                    <Det label="Currently" v={[r.application.current_title, r.application.current_company].filter(Boolean).join(" · ")} />
                  )}
                  {(r.application.linkedin_url || r.application.portfolio_url) && (
                    <div className="sm:col-span-2 flex flex-wrap gap-3">
                      {r.application.linkedin_url && <a href={r.application.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1"><LinkOutlined className="!text-[11px]" /> LinkedIn</a>}
                      {r.application.portfolio_url && <a href={r.application.portfolio_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1"><LinkOutlined className="!text-[11px]" /> Portfolio</a>}
                    </div>
                  )}
                  {r.application.cover_note && (
                    <div className="sm:col-span-2 rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 whitespace-pre-wrap">
                      <span className="text-ink-3">In their words · </span>{r.application.cover_note}
                    </div>
                  )}
                </>
              )}
              {(r.candidate_tech_stack || []).length > 0 && (
                <div className="sm:col-span-2"><span className="text-ink-3">Skills · </span>{(r.candidate_tech_stack || []).join(", ")}</div>
              )}
              {r.notes && <div className="sm:col-span-2"><span className="text-ink-3">Notes · </span>{r.notes}</div>}
              <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                {editId === r.id ? (
                  <>
                    <Button size="small" type="primary" loading={editBusy} onClick={() => saveEdit(r)}>Save</Button>
                    <Button size="small" onClick={() => setEditId(null)}>Cancel</Button>
                  </>
                ) : (
                  <Button size="small" type="text" className="!px-1 !text-indigo-600 dark:!text-indigo-400" icon={<EditOutlined />} onClick={() => startEdit(r)}>Edit contact</Button>
                )}
                <span className="flex-1" />
                {state === "in" && editId !== r.id && (
                  <Popconfirm
                    title="Remove this profile from the requirement?"
                    description="Their history stays; you can restore them from the Removed list below."
                    okText="Remove"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => setStatus(r.id, "withdrawn")}
                  >
                    <Button size="small" type="text" danger className="!px-1 !text-red-400 hover:!text-red-500">Remove from requirement</Button>
                  </Popconfirm>
                )}
              </div>
            </div>
          )}
          </div>
        );};
        return (
          <>
            {selected.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400 mb-1">
                  Client selected · {selected.length}
                </div>
                {selected.map((r) => <Row key={r.id} r={r} state="sel" />)}
              </div>
            )}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-2 mb-1">
                In process · {inProcess.length}
              </div>
              {inProcess.length
                ? inProcess.map((r) => <Row key={r.id} r={r} state="in" />)
                : <div className="text-xs text-ink-3 py-2">No profiles in process.</div>}
            </div>
            {removed.length > 0 && (
              <details>
                <summary className="text-xs text-ink-3 cursor-pointer select-none">Removed · {removed.length}</summary>
                {removed.map((r) => <Row key={r.id} r={r} state="out" />)}
              </details>
            )}
          </>
        );
      })()}
    </div>
  );
}

export function JdsView() {
  return (
    <Suspense fallback={<div className="p-6"><SkeletonRows rows={12} cols={5} /></div>}>
      <JdsPageInner />
    </Suspense>
  );
}

/** Row expander: the facts and actions a recruiter opens the drawer for.
 *  Floating to vendors is the headline — it was three clicks and a drawer. */
function RequirementQuickView({ jd, onOpen }: { jd: JobDescription; onOpen: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [floating, setFloating] = useState(false);
  const [busy, setBusy] = useState(false);

  const { data: shares } = useQuery({
    queryKey: ["jd-vendor-shares", jd.id],
    queryFn: () => jdApi.listVendorShares(jd.id),
  });
  const sent = shares?.rows?.length || 0;
  const replied = (shares?.rows || []).filter((s) => s.status === "responded").length;

  async function touch() {
    setBusy(true);
    try {
      await jdApi.touch(jd.id);
      message.success("Marked active");
      qc.invalidateQueries({ queryKey: ["jds"] });
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }


  // Facts the ROW does not already show — the client column sits one line
  // above this panel, so repeating it here was pure duplication. And an
  // empty fact renders NOTHING: a strip of "—" dashes was dead space
  // pretending to be information.
  const facts: { label: string; value: React.ReactNode }[] = [];
  if (jd.years_of_experience_min || jd.years_of_experience_max) {
    facts.push({
      label: "Experience",
      value: `${jd.years_of_experience_min ?? "?"}–${jd.years_of_experience_max ?? "?"} yrs`,
    });
  }
  if (jd.seniority) facts.push({ label: "Seniority", value: jd.seniority });
  if (jd.employment_type) {
    facts.push({ label: "Type", value: String(jd.employment_type).replace(/_/g, " ") });
  }
  if ((jd.positions ?? 1) > 1) facts.push({ label: "Positions", value: jd.positions });
  if (jd.rate_or_salary) facts.push({ label: "Rate / salary", value: jd.rate_or_salary });
  if (jd.budget_monthly != null) {
    facts.push({
      label: "Budget (internal)",
      value: `${jd.budget_currency === "USD" ? "$" : "₹"}${jd.budget_monthly.toLocaleString()}/mo`,
    });
  }
  if (jd.due_date) facts.push({ label: "Due", value: dayjs(jd.due_date).format("MMM D, YYYY") });
  if (sent) {
    facts.push({
      label: "Floated to vendors",
      value: (
        // Not a dead end: opening the requirement lands on the Vendors block
        // that holds the per-share detail.
        <button
          type="button"
          onClick={onOpen}
          className="text-[13px] text-indigo-600 dark:text-indigo-400 hover:underline text-left"
          aria-label={`Open the requirement to read ${sent} vendor share${sent === 1 ? "" : "s"}`}
        >
          {sent} sent{replied ? ` · ${replied} replied` : ""}
        </button>
      ),
    });
  }

  const excerpt = (jd.description || "").trim();
  const skills = jd.required_skills || [];

  return (
    // A visible child of its row, not a stray strip between rows.
    <div className="jd-quickview rounded-lg border-l-2 border-indigo-200 dark:border-indigo-800 bg-surface-2/70 px-4 py-3 my-0.5">
      {/* Two zones: the description reads at a book measure on the left, the
          facts stack in a rail on the right — everything used to pile down
          the left edge and leave two-thirds of a wide row empty. */}
      <div className="md:grid md:grid-cols-[minmax(0,1fr)_280px] md:gap-8">
        <div className="min-w-0">
          {excerpt ? (
            // The one thing the row can never show: what the role actually
            // is. The rail buys room, so four lines instead of two.
            <p className="text-[13px] text-ink-2 leading-relaxed !mt-0 !mb-2.5 line-clamp-4 max-w-[85ch]">
              {excerpt}
            </p>
          ) : (
            <p className="text-[13px] text-ink-3 !mt-0 !mb-3">
              No description on this requirement yet — open it to add one.
            </p>
          )}

          {skills.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1 items-center">
              {skills.slice(0, 10).map((s) => <Tag key={s} className="!mr-0">{s}</Tag>)}
              {skills.length > 10 && (
                <span className="text-xs text-ink-3">+{skills.length - 10} more</span>
              )}
            </div>
          )}
        </div>

        {facts.length > 0 && (
          <div className="mb-3 md:mb-0 md:border-l md:border-gray-200 md:pl-6 grid grid-cols-2 md:grid-cols-1 gap-x-8 gap-y-2.5 content-start">
            {facts.map((f) => <Fact key={f.label} label={f.label} value={f.value} />)}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-1">
        <Button size="small" type="primary" icon={<SendOutlined />} onClick={() => setFloating(true)}>
          Float to vendors
        </Button>
        <Button size="small" onClick={onOpen}>Open requirement</Button>
        <Button size="small" onClick={() => window.open(`/admin/resume-analyzer?jd=${jd.id}`, "_blank")}>
          Analyse a resume
        </Button>
        {jd.status === "open" && (
          <Tooltip title="Bumps freshness without editing anything — the standup gesture.">
            <Button size="small" loading={busy} onClick={touch}>Still active</Button>
          </Tooltip>
        )}
      </div>

      <ComposeModal
        open={floating}
        jd={jd}
        budget={jd.budget_monthly ?? null}
        budgetCurrency={jd.budget_currency ?? null}
        onClose={() => setFloating(false)}
        onSent={(n) => {
          message.success(`Sent to ${n} vendor${n === 1 ? "" : "s"}`);
          qc.invalidateQueries({ queryKey: ["jd-vendor-shares", jd.id] });
          qc.invalidateQueries({ queryKey: ["jds"] });
          setFloating(false);
        }}
      />
    </div>
  );
}
