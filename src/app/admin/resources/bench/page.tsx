"use client";

/** The Bench Sheet — the Google Sheet, replaced (approved 2026-08-31).
 *  Only bench people; every person field edits in place like a spreadsheet
 *  cell: click or Tab in, Enter commits and moves down, Tab moves right,
 *  Esc cancels. Each commit autosaves that one cell. The blank bottom row
 *  creates a person straight onto the Bench, and pasting multi-row TSV from
 *  the old sheet into it imports in one gesture. */
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, DatePicker, Dropdown, Input, Modal, Select, Tag, Tooltip } from "antd";
import dayjs from "dayjs";

import { api } from "@/lib/api";
import { useRequirePermission, Can, usePermissions } from "@/lib/permissions";
import {
  resourcesApi, type PersonCreate, type PersonPatch, type ResourceRow,
} from "@/lib/resources";
import { SaveIndicator } from "@/components/SaveIndicator";
import type { SaveStatus } from "@/hooks/useDebouncedSave";
import { SkeletonRows } from "@/components/ui";

type ColKey = "name" | "expertise" | "tech_stack" | "years_of_experience" | "location" | "notes";

const COLS: { key: ColKey; label: string; width: string; numeric?: boolean; readonly?: boolean; placeholder?: string }[] = [
  // A resource's identity is not a cell to fat-finger — rename via the roster
  // profile if it's genuinely wrong. The blank add-row still takes a name.
  // Name and Track share one cell: skills/remarks make rows two lines tall
  // anyway, so the name column spends that height instead of wasting it.
  { key: "name", label: "Name / Track", width: "w-[200px]", readonly: true },
  { key: "expertise", label: "", width: "hidden", placeholder: "Python & AI/ML" },
  { key: "tech_stack", label: "Skills", width: "w-[30%] min-w-[240px]", placeholder: "comma, separated" },
  { key: "years_of_experience", label: "Exp", width: "w-[56px]", numeric: true },
  { key: "location", label: "Location", width: "w-[140px]" },
  // Remark last, widest: the working-memory column absorbs leftover space,
  // shows two lines at most, and hands the full text to a tooltip.
  { key: "notes", label: "Remark", width: "min-w-[260px]" },
];

function caretToEnd(e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) {
  const n = e.target.value.length;
  e.target.setSelectionRange(n, n);
}

function cellValue(r: ResourceRow, key: ColKey): string {
  if (key === "name") return r.name;
  if (key === "tech_stack") return r.tech_stack || "";
  if (key === "years_of_experience") return r.years_of_experience != null ? String(r.years_of_experience) : "";
  return (r[key] as string | null) || "";
}

function toPatch(key: ColKey, raw: string): PersonPatch {
  const v = raw.trim();
  if (key === "name") return { full_name: v };
  if (key === "tech_stack") return { tech_stack: v.split(",").map((t) => t.trim()).filter(Boolean) };
  if (key === "years_of_experience") return { years_of_experience: v === "" ? null : Number(v) };
  return { [key]: v || null } as PersonPatch;
}

export default function BenchSheetPage() {
  useRequirePermission("candidates", "view");
  const { message, modal } = App.useApp();
  const { can } = usePermissions();
  const editable = can("candidates", "edit");
  const qc = useQueryClient();

  const [editing, setEditing] = useState<{ row: number; col: number; h?: number } | null>(null);
  const [search, setSearch] = useState("");
  const [focus, setFocus] = useState<"all" | "interview" | "needs_mock" | "ready" | "aging">("all");
  const [trackFilter, setTrackFilter] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | undefined>();
  const [lastSavedAt, setLastSavedAt] = useState<number | undefined>();
  const [draft, setDraft] = useState<Partial<Record<ColKey, string>>>({});
  const [pasteRows, setPasteRows] = useState<PersonCreate[] | null>(null);
  const inputRef = useRef<any>(null);

  const query = useQuery({ queryKey: ["resources", false], queryFn: () => resourcesApi.roster(false) });

  // The sheet's population: stored Bench, not deployed. Mid-client-interview
  // stays — still bench inventory — with a badge. Longest-sitting first.
  // White is the default and the majority: mock-cleared and available needs no
  // color. Color marks only a deviation — being sold (blue) or not yet
  // sellable (amber).
  const inInterview = (r: ResourceRow) => r.state === "client_interview";
  const needsMock = (r: ResourceRow) => !r.last_mock || r.last_mock.status !== "qualified";
  const isAging = (r: ResourceRow) => (r.days_in_state ?? 0) >= 30;
  const isReady = (r: ResourceRow) => !inInterview(r) && !needsMock(r) && !isAging(r);
  // Track buckets come from the data itself — the text before the first
  // comma/dot of whatever the team typed — honest names over invented ones.
  const trackOf = (r: ResourceRow) => (r.expertise || "").split(/[,·]/)[0].trim() || "—";

  const rows = useMemo(() => {
    let out = (query.data || []).filter((r) => r.stored_state === "bench" && r.state !== "deployed");
    if (focus === "interview") out = out.filter(inInterview);
    if (focus === "needs_mock") out = out.filter((r) => !inInterview(r) && needsMock(r));
    if (focus === "ready") out = out.filter(isReady);
    if (focus === "aging") out = out.filter(isAging);
    if (trackFilter) out = out.filter((r) => trackOf(r) === trackFilter);
    const q = search.trim().toLowerCase();
    if (q) out = out.filter((r) =>
      [r.name, r.tech_stack, r.expertise, r.location, r.notes].some((f) => (f || "").toLowerCase().includes(q)));
    return [...out].sort((a, b) => (b.days_in_state ?? 0) - (a.days_in_state ?? 0));
  }, [query.data, search, focus, trackFilter]);

  const counts = useMemo(() => {
    const all = (query.data || []).filter((r) => r.stored_state === "bench" && r.state !== "deployed");
    return {
      total: all.length,
      interview: all.filter(inInterview).length,
      needsMock: all.filter((r) => !inInterview(r) && needsMock(r)).length,
      ready: all.filter(isReady).length,
      aging: all.filter(isAging).length,
      tracks: Object.entries(all.reduce<Record<string, number>>((acc, r) => {
        const t = trackOf(r);
        if (t !== "—") acc[t] = (acc[t] || 0) + 1;
        return acc;
      }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }, [query.data]);

  const save = useMutation({
    mutationFn: async ({ r, key, raw }: { r: ResourceRow; key: ColKey; raw: string }) => {
      await resourcesApi.patchPerson(r.candidate_id, toPatch(key, raw));
    },
    onMutate: async ({ r, key, raw }) => {
      setSaveStatus("saving");
      // Optimistic: the sheet must never feel slower than Excel.
      qc.setQueryData<ResourceRow[]>(["resources", false], (old) =>
        (old || []).map((row) => row.id === r.id ? {
          ...row,
          ...(key === "name" ? { name: raw.trim() } :
             key === "tech_stack" ? { tech_stack: raw.split(",").map((t) => t.trim()).filter(Boolean).join(", ") } :
             key === "years_of_experience" ? { years_of_experience: raw.trim() === "" ? null : Number(raw) } :
             { [key]: raw.trim() || null }),
        } : row));
    },
    onSuccess: () => { setSaveStatus("saved"); setSaveError(undefined); setLastSavedAt(Date.now()); },
    onError: (e) => {
      setSaveStatus("error"); setSaveError((e as Error).message);
      qc.invalidateQueries({ queryKey: ["resources"] });
    },
  });

  function commit(r: ResourceRow, key: ColKey, raw: string) {
    if (raw.trim() === cellValue(r, key).trim()) return;
    if (key === "name" && !raw.trim()) { message.error("A name is required"); return; }
    if (key === "years_of_experience" && raw.trim() !== "" && Number.isNaN(Number(raw))) {
      message.error("Experience is a number"); return;
    }
    save.mutate({ r, key, raw });
  }

  /** Enter moves down (into the blank row after the last), Tab right, Shift reverses. */
  function move(row: number, col: number, dRow: number, dCol: number) {
    let nr = row + dRow, nc = col + dCol;
    const wrap = () => {
      if (nc >= COLS.length) { nc = 0; nr += 1; }
      if (nc < 0) { nc = COLS.length - 1; nr -= 1; }
    };
    wrap();
    while (nr >= 0 && nr <= rows.length && COLS[nc]?.readonly) { nc += dCol || 1; wrap(); }
    if (nr < 0 || nr > rows.length) { setEditing(null); return; }
    setEditing({ row: nr, col: nc });
  }

  async function commitDraft() {
    const name = (draft.name || "").trim();
    if (!name) return; // nothing typed yet — the blank row stays blank
    try {
      await resourcesApi.createPerson({
        full_name: name,
        expertise: draft.expertise?.trim() || undefined,
        tech_stack: draft.tech_stack?.trim() || undefined,
        location: draft.location?.trim() || undefined,
        notes: draft.notes?.trim() || undefined,
        years_of_experience: draft.years_of_experience?.trim() ? Number(draft.years_of_experience) : undefined,
        state: "bench",
      });
      setDraft({});
      await qc.invalidateQueries({ queryKey: ["resources"] });
      message.success(`${name} is on the bench`);
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  /** Paste from the old sheet: rows of  name ⇥ track ⇥ skills ⇥ exp ⇥ location ⇥ remark. */
  function handlePaste(e: React.ClipboardEvent) {
    const text = e.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) return; // a normal single-cell paste
    e.preventDefault();
    const parsed: PersonCreate[] = text.split(/\r?\n/).map((line) => line.split("\t")).filter((c) => c[0]?.trim())
      .map((c) => ({
        full_name: c[0].trim(),
        expertise: c[1]?.trim() || undefined,
        tech_stack: c[2]?.trim() || undefined,
        years_of_experience: c[3]?.trim() && !Number.isNaN(Number(c[3].replace(/[^\d.]/g, "")))
          ? Number(c[3].replace(/[^\d.]/g, "")) : undefined,
        location: c[4]?.trim() || undefined,
        notes: c[5]?.trim() || undefined,
        state: "bench" as const,
      }));
    if (parsed.length === 0) { message.error("Nothing recognisable — expected name ⇥ track ⇥ skills…"); return; }
    setPasteRows(parsed);
  }

  function excludePrompt(r: ResourceRow) {
    let reason = "";
    modal.confirm({
      title: `Remove ${r.name} from the bench?`,
      content: (
        <div>
          <p className="text-[13px]">Archived with a reason — reversible from the roster, never a delete.</p>
          <Input.TextArea rows={2} placeholder="Why (quality bar, availability…)" onChange={(e) => { reason = e.target.value; }} />
        </div>
      ),
      okText: "Remove",
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!reason.trim()) { message.error("A reason is required"); return Promise.reject(new Error("reason")); }
        await resourcesApi.exclude(r.id, reason.trim());
        message.success("Removed");
        qc.invalidateQueries({ queryKey: ["resources"] });
      },
    });
  }

  function copyForWhatsApp() {
    const all = (query.data || []).filter((r) => r.stored_state === "bench" && r.state !== "deployed");
    const line = (r: ResourceRow) => {
      const bits = [r.expertise, r.years_of_experience != null ? `${r.years_of_experience}y` : null,
                    r.location].filter(Boolean).join(" — ");
      const mock = r.last_mock?.score != null ? ` — mock ${r.last_mock.score}/10` : "";
      return `• ${r.name}${bits ? ` — ${bits}` : ""}${mock}`;
    };
    const stamp = new Date().toLocaleDateString("en-IN", { weekday: "short", month: "short", day: "numeric" });
    const groups: [string, ResourceRow[]][] = [
      [`🟢 *Ready (${all.filter(isReady).length})*`, all.filter(isReady)],
      [`🔵 *In interview (${all.filter(inInterview).length})*`, all.filter(inInterview)],
      [`🟡 *Needs mock (${all.filter((r) => !inInterview(r) && needsMock(r) && !isAging(r)).length})*`,
        all.filter((r) => !inInterview(r) && needsMock(r) && !isAging(r))],
      [`🔴 *Aging 30d+ (${all.filter(isAging).length})*`,
        all.filter(isAging).map((r) => r)],
    ];
    const text = [`*Bench — ${stamp}* (${all.length} on bench)`, "",
      ...groups.filter(([, rs]) => rs.length)
        .map(([h, rs]) => [h, ...rs.map(line), ""].join("\n"))].join("\n");
    navigator.clipboard.writeText(text)
      .then(() => message.success("Bench snapshot copied — paste into WhatsApp"))
      .catch(() => message.error("Couldn't reach the clipboard"));
  }

  const [mockFor, setMockFor] = useState<ResourceRow | null>(null);
  const [mockDate, setMockDate] = useState<dayjs.Dayjs | null>(null);
  const [mockMode, setMockMode] = useState("Online");
  const [mockSkill, setMockSkill] = useState("");
  const [mockPanel, setMockPanel] = useState<string[]>([]);
  const [mockBusy, setMockBusy] = useState(false);

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<{ id: string; name: string }[]>("/users"),
    staleTime: 5 * 60_000,
    enabled: !!mockFor,
  });

  function openMock(r: ResourceRow) {
    setMockFor(r);
    setMockDate(null);
    setMockMode("Online");
    setMockSkill(r.expertise || "");
    setMockPanel([]);
  }

  async function scheduleMock() {
    if (!mockFor || !mockDate) { message.warning("Pick a date and time"); return; }
    setMockBusy(true);
    try {
      await api.post("/mock-interviews", {
        candidate_id: mockFor.candidate_id,
        mock_date: mockDate.toISOString(),
        mode: mockMode,
        domain_skill: mockSkill.trim() || null,
        panel_member_ids: mockPanel.length ? mockPanel : null,
      });
      message.success(`Mock scheduled for ${mockFor.name} — ${mockDate.format("ddd, MMM D · HH:mm")}`);
      setMockFor(null);
      qc.invalidateQueries({ queryKey: ["resources"] });
    } catch (e) { message.error((e as Error).message); }
    finally { setMockBusy(false); }
  }

  const cellBase = "px-2.5 py-1.5 border-b border-r border-line text-[13px] align-middle";
  const lockedCell = `${cellBase} bg-surface-2/80 text-ink-2`;

  function renderCell(r: ResourceRow, rowIdx: number, colIdx: number) {
    const col = COLS[colIdx];
    const isEditing = editable && !col.readonly && editing?.row === rowIdx && editing?.col === colIdx;
    if (isEditing) {
      // The editor wears the cell's own footprint: auto-sizing textarea, text
      // stays wrapped, the row keeps its height. Enter commits (Excel), never
      // a newline — except Shift+Enter in Remark, where prose wants one.
      if (col.numeric) {
        return (
          <Input
            ref={inputRef}
            autoFocus
            size="small"
            variant="borderless"
            className="!p-0 !text-[13px]"
            defaultValue={cellValue(r, col.key)}
            onFocus={caretToEnd}
            onBlur={(e) => { commit(r, col.key, e.target.value); setEditing(null); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { commit(r, col.key, (e.target as HTMLInputElement).value); move(rowIdx, colIdx, 1, 0); }
              else if (e.key === "Tab") { e.preventDefault(); commit(r, col.key, (e.target as HTMLInputElement).value); move(rowIdx, colIdx, 0, e.shiftKey ? -1 : 1); }
              else if (e.key === "Escape") setEditing(null);
            }}
          />
        );
      }
      return (
        <Input.TextArea
          ref={inputRef}
          autoFocus
          autoSize
          variant="borderless"
          className="!p-0 !text-[13px] !leading-[1.6] !resize-none"
          style={editing?.h ? { minHeight: editing.h } : undefined}
          defaultValue={cellValue(r, col.key)}
          onFocus={caretToEnd}
          onBlur={(e) => { commit(r, col.key, e.target.value); setEditing(null); }}
          onKeyDown={(e) => {
            const val = (e.target as HTMLTextAreaElement).value;
            if (e.key === "Enter") {
              if (e.shiftKey && col.key === "notes") return; // a real line break in Remark
              e.preventDefault();
              commit(r, col.key, val); move(rowIdx, colIdx, 1, 0);
            } else if (e.key === "Tab") {
              e.preventDefault();
              commit(r, col.key, val); move(rowIdx, colIdx, 0, e.shiftKey ? -1 : 1);
            } else if (e.key === "Escape") setEditing(null);
          }}
        />
      );
    }
    const v = cellValue(r, col.key);
    let shown: React.ReactNode = v ? <span className="whitespace-pre-wrap">{v}</span> : <span className="text-ink-3">—</span>;
    if (col.key === "years_of_experience") {
      shown = v ? <span className="tabular-nums">{v}y</span> : <span className="text-ink-3">—</span>;
    }
    if (col.key === "notes" && !v) {
      // An empty remark still says something: what kind of note this row is
      // waiting for. Quiet enough to ignore, clickable like any cell.
      // One line, always — a helper that wraps is a helper that doubles the
      // row height (it did).
      const hint = inInterview(r) ? "add interview context…"
        : isAging(r) ? "note the plan…"
        : needsMock(r) ? "note panel / timing…"
        : "note where to pitch…";
      shown = <span className="text-ink-3 italic whitespace-nowrap overflow-hidden text-ellipsis block">{hint}</span>;
    }
    if (col.key === "notes" && v) {
      shown = (
        <Tooltip title={<span className="whitespace-pre-wrap">{v}</span>}>
          <span className="line-clamp-2 whitespace-pre-wrap">{v}</span>
        </Tooltip>
      );
    }
    if (col.key === "tech_stack" && v) {
      const skills = v.split(",").map((s) => s.trim()).filter(Boolean);
      shown = (
        <Tooltip title={skills.join(" · ")}>
          <span className="whitespace-nowrap overflow-hidden text-ellipsis block">
            {skills.slice(0, 3).map((sk) => <Tag key={sk} className="!mr-1 !text-[11px]">{sk}</Tag>)}
            {skills.length > 3 && <span className="text-[11px] text-ink-3">+{skills.length - 3}</span>}
          </span>
        </Tooltip>
      );
    }
    if (col.key === "name") {
      const expIdx = COLS.findIndex((c) => c.key === "expertise");
      return (
        <div>
          <span className="font-medium text-ink">
            {v}
            {r.state === "client_interview" && (
              <Tag color="blue" className="!ml-1.5 !text-[10.5px]">in interview</Tag>
            )}
          </span>
          <div className="text-[12px] text-ink-2 leading-tight">
            {renderCell(r, rowIdx, expIdx)}
          </div>
        </div>
      );
    }
    return (
      <div
        className={`min-h-[22px] h-full ${editable && !col.readonly ? "cursor-text" : ""}`}
        tabIndex={editable && !col.readonly ? 0 : -1}
        onClick={(e) => editable && !col.readonly && setEditing({ row: rowIdx, col: colIdx, h: e.currentTarget.closest("td")?.clientHeight ? e.currentTarget.closest("td")!.clientHeight - 14 : undefined })}
        onFocus={(e) => editable && !col.readonly && setEditing({ row: rowIdx, col: colIdx, h: e.currentTarget.closest("td")?.clientHeight ? e.currentTarget.closest("td")!.clientHeight - 14 : undefined })}
      >
        {shown}
      </div>
    );
  }

  return (
    <div className="max-w-full mx-auto">
      <div className="sticky top-0 z-20 bg-surface-2/95 backdrop-blur border-b border-line px-4 md:px-6 pt-3 pb-2">
        {/* Line 1 — read-only truth: coloured numbers, plain words. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[13px] text-ink"><b className="tabular-nums">{counts.total}</b> on the bench</span>
          <span className="text-[13px] text-ink-2"><b className="tabular-nums text-emerald-600 dark:text-emerald-400">{counts.ready}</b> ready</span>
          <span className="text-[13px] text-ink-2"><b className="tabular-nums text-amber-600 dark:text-amber-400">{counts.needsMock}</b> need mock</span>
          <span className="text-[13px] text-ink-2"><b className="tabular-nums text-sky-600 dark:text-sky-400">{counts.interview}</b> in interview</span>
          <span className="text-[13px] text-ink-2"><b className={`tabular-nums ${counts.aging ? "text-red-600 dark:text-red-400" : ""}`}>{counts.aging}</b> aging 30d+</span>
          {/* Screenshots leave the app — they must carry their own date. */}
          <span className="text-[11px] text-ink-3 border border-line rounded-md px-2 py-0.5">
            as of {new Date().toLocaleDateString("en-IN", { weekday: "short", month: "short", day: "numeric" })}
          </span>
          <div className="flex-1" />
          <Input.Search
            placeholder="Anything on the sheet"
            className="max-w-[220px]"
            allowClear
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button size="small" onClick={copyForWhatsApp}>📋 Copy for WhatsApp</Button>
          <SaveIndicator status={saveStatus} error={saveError} lastSavedAt={lastSavedAt} />
        </div>

        {/* Line 2 — the filters: level legend + track buckets from the data. */}
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          {([
            ["ready", "Ready", counts.ready, "bg-emerald-400", "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"],
            ["needs_mock", "Needs mock", counts.needsMock, "bg-amber-400", "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-300"],
            ["interview", "In interview", counts.interview, "bg-sky-400", "border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-900/40 dark:text-sky-300"],
            ["aging", "Aging 30d+", counts.aging, "bg-red-400", "border-red-300 bg-red-50 text-red-700 dark:border-red-700 dark:bg-red-900/40 dark:text-red-300"],
          ] as [typeof focus, string, number, string, string][]).map(([key, label, n, dot, active]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFocus(focus === key ? "all" : key)}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 border border-dashed text-[12px] ${
                focus === key ? `border-solid font-semibold ${active}` : "border-line text-ink-2 hover:border-line"
              }`}
            >
              <span className={`inline-block w-2 h-2 rounded-full ${dot}`} />
              {label} <span className="tabular-nums text-[11px] opacity-70">{n}</span>
            </button>
          ))}
          {counts.tracks.length > 0 && <span className="text-ink-3 mx-0.5">·</span>}
          {counts.tracks.map(([t, n]) => (
            <button
              key={t}
              type="button"
              onClick={() => setTrackFilter(trackFilter === t ? null : t)}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 border border-dashed text-[12px] ${
                trackFilter === t ? "border-solid border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300 font-semibold" : "border-line text-ink-2 hover:border-line"
              }`}
            >
              {t} <span className="tabular-nums text-[11px] opacity-70">{n}</span>
            </button>
          ))}
          {(focus !== "all" || trackFilter) && (
            <button type="button" className="text-[12px] text-ink-3 underline px-1"
              onClick={() => { setFocus("all"); setTrackFilter(null); }}>
              clear · show all {counts.total}
            </button>
          )}
        </div>
      </div>

      <div className="p-4 md:p-6 pt-3">
        {query.isLoading ? (
          <SkeletonRows rows={8} cols={6} />
        ) : (
          <div className="rounded-xl border border-line bg-surface overflow-x-auto">
            <table className="w-full border-collapse min-w-[1080px]">
              <thead>
                <tr>
                  {COLS.filter((c) => c.width !== "hidden" && c.key !== "notes").map((c) => (
                    <th key={c.key} className={`${c.width} text-left text-[11px] uppercase tracking-wide text-ink-3 font-semibold px-2.5 py-2 border-b border-r border-line bg-surface-2`}>
                      {c.label}
                    </th>
                  ))}
                  <th className="w-[84px] text-left text-[11px] uppercase tracking-wide text-ink-3 font-semibold px-2.5 py-2 border-b border-r border-line bg-surface-2">On bench</th>
                  <th className="w-[120px] text-left text-[11px] uppercase tracking-wide text-ink-3 font-semibold px-2.5 py-2 border-b border-r border-line bg-surface-2">Last mock</th>
                  <th className="text-left text-[11px] uppercase tracking-wide text-ink-3 font-semibold px-2.5 py-2 border-b border-r border-line bg-surface-2">Remark</th>
                  <th className="w-[120px] text-right text-[11px] uppercase tracking-wide text-ink-3 font-semibold px-2.5 py-2 border-b border-line bg-surface-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const tone = isAging(r)
                    ? { row: "bg-red-50/60 dark:bg-red-900/25", stripe: "shadow-[inset_3px_0_0_0_#ef4444]" }
                    : inInterview(r)
                      ? { row: "bg-sky-50/50 dark:bg-sky-900/25", stripe: "shadow-[inset_3px_0_0_0_#38bdf8]" }
                      : needsMock(r)
                        ? { row: "bg-amber-50/50 dark:bg-amber-900/25", stripe: "shadow-[inset_3px_0_0_0_#f59e0b]" }
                        : { row: "bg-emerald-50/40 dark:bg-emerald-900/20", stripe: "shadow-[inset_3px_0_0_0_#34d399]" };
                  return (
                  <tr key={r.id} className={`${tone.row} hover:bg-surface-2/70`}>
                    {COLS.map((c, j) => (c.width === "hidden" || c.key === "notes") ? null : (
                      <td key={c.key} className={`${cellBase}${j === 0 ? ` ${tone.stripe}` : ""}`}>{renderCell(r, i, j)}</td>
                    ))}
                    <td className={lockedCell}>
                      <span className={`tabular-nums ${
                        (r.days_in_state ?? 0) > 45 ? "text-red-600 dark:text-red-400 font-semibold"
                        : (r.days_in_state ?? 0) > 30 ? "text-amber-600 dark:text-amber-400 font-medium" : ""
                      }`}>
                        {r.days_in_state != null ? `${r.days_in_state}d` : "—"}
                      </span>
                    </td>
                    <td className={lockedCell}>
                      {r.last_mock ? (
                        <span className="text-[12px]">
                          <span className={r.last_mock.status === "qualified" ? "text-emerald-600 dark:text-emerald-400" : ""}>
                            {r.last_mock.status.replace(/_/g, " ")}
                          </span>
                          {r.last_mock.score != null && <span className="tabular-nums"> · {r.last_mock.score}</span>}
                        </span>
                      ) : <span className="text-[12px] text-amber-600 dark:text-amber-400 font-medium">no mock yet</span>}
                    </td>
                    <td className={cellBase}>{renderCell(r, i, COLS.findIndex((c) => c.key === "notes"))}</td>
                    <td className={`${cellBase} !border-r-0 whitespace-nowrap text-right`}>
                      <Can module="candidates" action="edit">
                        {(needsMock(r) || isAging(r)) && !inInterview(r) && (
                          <Button
                            size="small"
                            className="!border-amber-300 !bg-amber-50 !text-amber-700 !font-medium dark:!border-amber-700 dark:!bg-amber-900/40 dark:!text-amber-300"
                            onClick={() => openMock(r)}
                          >
                            🎤 {isAging(r) && r.last_mock ? "Re-mock" : "Mock"}
                          </Button>
                        )}
                        <Dropdown
                          menu={{
                            items: [
                              { key: "mock", label: "Schedule mock…" },
                              { key: "remove", label: "Remove from bench…", danger: true },
                            ],
                            onClick: ({ key }) => {
                              if (key === "mock") openMock(r);
                              if (key === "remove") excludePrompt(r);
                            },
                          }}
                        >
                          <button type="button" className="text-ink-3 hover:text-ink-2 px-1.5 text-[15px]">⋯</button>
                        </Dropdown>
                      </Can>
                    </td>
                  </tr>
                  );
                })}
                {editable && (
                  <tr className="bg-emerald-50/30 dark:bg-emerald-900/15">
                    {/* The entry row wears the visible column order: name +
                        track share the first cell, remark sits last. */}
                    <td className={cellBase}>
                      <Input size="small" variant="borderless" className="!p-0 !text-[13px]"
                        placeholder="Type a name to add — or paste rows"
                        value={draft.name || ""}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        onPaste={handlePaste}
                        onKeyDown={(e) => { if (e.key === "Enter") commitDraft(); }} />
                      <Input size="small" variant="borderless" className="!p-0 !text-[12px]"
                        placeholder="Track (Python & AI/ML)"
                        value={draft.expertise || ""}
                        onChange={(e) => setDraft({ ...draft, expertise: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") commitDraft(); }} />
                    </td>
                    {(["tech_stack", "years_of_experience", "location"] as const).map((k) => (
                      <td key={k} className={cellBase}>
                        <Input size="small" variant="borderless" className="!p-0 !text-[13px]"
                          placeholder={COLS.find((c) => c.key === k)?.placeholder || ""}
                          value={draft[k] || ""}
                          onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                          onKeyDown={(e) => { if (e.key === "Enter") commitDraft(); }} />
                      </td>
                    ))}
                    <td className={lockedCell} colSpan={2} />
                    <td className={cellBase}>
                      <Input size="small" variant="borderless" className="!p-0 !text-[13px]"
                        placeholder="Remark"
                        value={draft.notes || ""}
                        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitDraft();
                          else if (e.key === "Tab") { e.preventDefault(); commitDraft(); }
                        }} />
                    </td>
                    <td className={`${cellBase} !border-r-0`}>
                      {(draft.name || "").trim() && (
                        <Button size="small" type="primary" onClick={() => commitDraft()}>Add</Button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <Modal
          open={!!mockFor}
          title={mockFor ? `Schedule mock — ${mockFor.name}` : ""}
          okText="Schedule"
          confirmLoading={mockBusy}
          onOk={scheduleMock}
          onCancel={() => setMockFor(null)}
        >
          {mockFor && (
            <div className="space-y-3">
              <DatePicker
                showTime={{ format: "HH:mm", minuteStep: 15 }}
                format="ddd, MMM D · HH:mm"
                className="w-full"
                value={mockDate}
                onChange={setMockDate}
                disabledDate={(d) => d.isBefore(dayjs().startOf("day"))}
              />
              <div className="flex gap-3">
                <Select
                  className="w-32"
                  value={mockMode}
                  onChange={setMockMode}
                  options={[{ value: "Online", label: "Online" }, { value: "Offline", label: "Offline" }]}
                />
                <Input
                  placeholder="Tech stack / domain"
                  value={mockSkill}
                  onChange={(e) => setMockSkill(e.target.value)}
                />
              </div>
              <Select
                mode="multiple"
                className="w-full"
                placeholder="Panel members (they get the invite email)"
                showSearch optionFilterProp="label"
                value={mockPanel}
                onChange={setMockPanel}
                options={(users || []).map((u: { id: string; name: string }) => ({ value: u.id, label: u.name }))}
              />
              <div className="text-[11px] text-ink-3">
                Trainee and panel are emailed; the mock lands on the Mock Interviews page. The row turns green once a qualifying score is logged.
              </div>
            </div>
          )}
        </Modal>

        <div className="text-[11.5px] text-ink-3 mt-2">
          Click a cell to edit — Enter commits and moves down, Tab moves right, Esc cancels. Every change saves itself.
        </div>
      </div>

      <Modal
        open={!!pasteRows}
        centered
        title={`Import ${pasteRows?.length || 0} people onto the bench`}
        okText="Import"
        onCancel={() => setPasteRows(null)}
        width={640}
        onOk={async () => {
          try {
            const res = await resourcesApi.createPeopleBulk(pasteRows!);
            setPasteRows(null); setDraft({});
            qc.invalidateQueries({ queryKey: ["resources"] });
            message.success(`${res.created} added to the bench`);
          } catch (e) {
            message.error((e as Error).message);
          }
        }}
      >
        <div className="max-h-[300px] overflow-auto border border-line rounded-lg">
          <table className="w-full text-[12.5px]">
            <tbody>
              {(pasteRows || []).map((p, i) => (
                <tr key={i} className="border-b border-line">
                  <td className="px-2 py-1 font-medium">{p.full_name}</td>
                  <td className="px-2 py-1 text-ink-2">{p.expertise || "—"}</td>
                  <td className="px-2 py-1 text-ink-2 truncate max-w-[220px]">{p.tech_stack || "—"}</td>
                  <td className="px-2 py-1 text-ink-2 tabular-nums">{p.years_of_experience ?? "—"}</td>
                  <td className="px-2 py-1 text-ink-2">{p.location || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-[12px] text-ink-3 mt-2">
          Columns read as: name ⇥ track ⇥ skills ⇥ experience ⇥ location ⇥ remark — straight from the old sheet.
        </div>
      </Modal>
    </div>
  );
}
