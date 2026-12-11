"use client";

/**
 * Excel-like weekly timesheet for the current user.
 *
 * - Project rows are auto-selected from active project memberships.
 * - Edits autosave (debounced); there is no manual Save button.
 * - The viewed week lives in the URL (?week=YYYY-MM-DD) so it is deep-linkable.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  App, Button, Card, DatePicker, Dropdown, Input, InputNumber, Modal, Modal as AntModal, Progress, Segmented, Select, Spin, Timeline, Tooltip,
} from "antd";
import {
  LeftOutlined, RightOutlined, PlusOutlined, SendOutlined, DeleteOutlined,
  HistoryOutlined, LockFilled, CopyOutlined, ThunderboltOutlined, WarningOutlined,
  InfoCircleOutlined, MessageOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { EXPECTED_WEEK_HOURS, projectApi, timesheetApi } from "@/lib/timesheets";
import { leaveApi } from "@/lib/leave";
import { ATTENDANCE_CUTOVER_ISO } from "@/lib/attendance";
import { ApplyLeaveModal } from "@/components/leave/ApplyLeaveModal";
import { useRequirePermission } from "@/lib/permissions";
import type { Project, Timesheet, TimesheetStep } from "@/lib/types";
import { ProgressBar, StatusChip, SkeletonRows, KPITile } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { SaveIndicator } from "@/components/SaveIndicator";
import { MonthSummary } from "@/components/timesheets/MonthSummary";
import { useDebouncedSave, type SaveStatus } from "@/hooks/useDebouncedSave";
import { timeAgo } from "@/lib/datetime";
import { STEP_LABELS, STEP_TONE, renderDiff, workingDaysLate } from "./_history";
import { startTour } from "@/lib/tours";
import { timesheetsEmployeeTour } from "@/lib/tours/timesheets-employee";

/** One glyph vocabulary for "did I write an update?" — ✓ done, — day off,
 *  ○ pending working day, · weekend. Week grid and rail share it; Today's
 *  chips show hours instead and Month's calendar adds its own amber dot for
 *  hours-without-update (it carries a legend for that). */
const dayGlyph = (noted: boolean, off: boolean, weekend: boolean) =>
  noted ? "✓" : off ? "—" : weekend ? "·" : "○";
const dayGlyphTone = (noted: boolean, off: boolean) =>
  noted ? "text-emerald-600 dark:text-emerald-400 font-bold" : off ? "text-sky-400" : "text-ink-3";
const dayGlyphTitle = (noted: boolean, off: boolean, weekend: boolean) =>
  noted ? "Updated" : off ? "Holiday / leave" : weekend ? "" : "No update yet";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const OVER_DAY_HOURS = 16;

function mondayOf(d: dayjs.Dayjs): dayjs.Dayjs {
  const dow = d.day(); // 0=Sun ... 6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return d.add(offset, "day").startOf("day");
}

type Cell = { hours: number; note: string | null; savedNote?: string | null; savedAt?: string | null; hoursDefaulted?: boolean; day_type?: "full" | "half" | null };
type Grid = Record<string /* projectId */, Record<string /* date */, Cell>>;

// A day defaults to FULL the moment its first note lands (2026-08-31: the
// team doesn't bill hours — a day is Full or Half; the server derives 8/4).
// Future days never prefill — nothing to confirm about a day that hasn't
// happened.
const wordCount = (t: string | null | undefined) =>
  (t || "").trim().split(/\s+/).filter(Boolean).length;
/** A day log is a real update, not a token: at least this many words. */
const MIN_LOG_WORDS = 10;

const prefillsState = (ds: string) => ds <= dayjs().format("YYYY-MM-DD");

/** What the server holds for a week — compared to tell a real background
 *  change from the echo of our own save. */
const entriesSig = (entries: Timesheet["entries"]) =>
  JSON.stringify(
    entries
      .map((e) => [e.project_id, e.date, e.hours, e.day_type || null, e.note?.trim() || null])
      .sort((x, y) => String(x).localeCompare(String(y))),
  );
type SavePayload = {
  period_start: string;
  entries: Array<{ project_id: string; date: string; hours: number; day_type?: string | null; note?: string | null; custom_fields?: Record<string, unknown> }>;
};

function buildEntries(grid: Grid, rowIds: string[], days: dayjs.Dayjs[]): SavePayload["entries"] {
  const entries: SavePayload["entries"] = [];
  for (const pid of rowIds) {
    for (const d of days) {
      const ds = d.format("YYYY-MM-DD");
      const cell = grid[pid]?.[ds];
      if (!cell) continue;
      const typed = cell.note?.trim() || null;
      const saved = cell.savedNote?.trim() || null;
      // The note is the act (2026-08-30); under MIN_LOG_WORDS it's a draft,
      // not a record (2026-08-31). While a draft is short (or blanked without
      // the removal confirm), the last SAVED note keeps the entry alive —
      // nothing is deleted by half-typed edits. Removal happens only through
      // the confirm, which clears savedNote too, omitting the entry so the
      // server deletes it.
      const note = typed && wordCount(typed) >= MIN_LOG_WORDS ? typed : saved;
      if (!note) continue;
      entries.push({
        project_id: pid, date: ds, hours: cell.hours || 0, note,
        // Day state — the server derives the hours (8 full / 4 half).
        ...(cell.day_type ? { day_type: cell.day_type } : {}),
      });
    }
  }
  return entries;
}

export default function TimesheetPage() {
  return (
    <Suspense
      // Matches loading.tsx — a centred spinner here downgraded the route
      // skeleton mid-load and jumped the layout.
      fallback={<div className="p-6"><SkeletonRows rows={10} cols={6} /></div>}
    >
      <TimesheetInner />
    </Suspense>
  );
}

function TimesheetInner() {
  useRequirePermission("timesheets", "view");
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() || "/admin/timesheets";
  const searchParams = useSearchParams();

  const dateParam = searchParams.get("date");
  const periodStart = useMemo(() => {
    const d = dateParam ? dayjs(dateParam) : null;
    if (d && d.isValid()) return mondayOf(d);
    const p = searchParams.get("week");
    const parsed = p ? dayjs(p) : null;
    return parsed && parsed.isValid() ? mondayOf(parsed) : mondayOf(dayjs());
  }, [searchParams, dateParam]);
  const periodStartStr = periodStart.format("YYYY-MM-DD");

  // View rule: "default to now, preserve explicit intent."
  // Landing always opens Today at today's date (filling is the daily job);
  // deep links (?date / ?week) are explicit intent and win.
  type TsView = "today" | "week" | "month";
  const [applyLeaveFor, setApplyLeaveFor] = useState<dayjs.Dayjs | null>(null);
  const [view, setView] = useState<TsView>(() => {
    if (dateParam) return "today";
    if (searchParams.get("week")) return "week";
    return "today";
  });
  function switchView(v: TsView) {
    setView(v);
  }
  const [selDate, setSelDate] = useState<dayjs.Dayjs>(() => {
    const d = dateParam ? dayjs(dateParam) : dayjs();
    return (d.isValid() ? d : dayjs()).startOf("day");
  });

  // Stale-while-revalidate: show the cached week instantly, silently refetch
  // on every visit/tab-return. The hydration guard below makes sure a
  // background refetch never clobbers unsaved typing.
  const { data: ts, isLoading } = useQuery({
    queryKey: ["my-timesheet", periodStartStr],
    queryFn: () => timesheetApi.myWeek(periodStartStr),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const { data: projects, isLoading: projectsLoading } = useQuery({
    queryKey: ["my-projects"],
    queryFn: () => projectApi.list({ member_user_id: "me", status: "active" }),
    staleTime: 5 * 60_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const { data: leaveOverlap } = useQuery({
    queryKey: ["leave-overlap", periodStartStr],
    queryFn: () => timesheetApi.leaveOverlap(periodStartStr),
    staleTime: 5 * 60_000,
  });

  // Recent weeks for the status strip (viewed week -3 … +1).
  const stripWeeks = useMemo(
    () => Array.from({ length: 5 }, (_, i) => periodStart.add((i - 3) * 7, "day")),
    [periodStart],
  );
  const { data: recentWeeks } = useQuery({
    queryKey: ["my-weeks", stripWeeks[0].format("YYYY-MM-DD")],
    queryFn: () => timesheetApi.list({
      user_id: "me",
      period_start: stripWeeks[0].format("YYYY-MM-DD"),
      period_end: stripWeeks[4].add(6, "day").format("YYYY-MM-DD"),
      limit: 20,
    }),
    retry: false,
    staleTime: 60_000,
    refetchOnMount: "always",
  });
  const weekByStart = useMemo(() => {
    const m = new Map<string, Timesheet>();
    for (const t of recentWeeks || []) m.set(t.period_start, t);
    return m;
  }, [recentWeeks]);

  const projectById = useMemo(
    () => new Map((projects || []).map((p) => [p.id, p])),
    [projects],
  );

  const [grid, setGrid] = useState<Grid>({});
  const [extraRows, setExtraRows] = useState<string[]>([]);
  const [removedRows, setRemovedRows] = useState<Set<string>>(new Set());
  const hydratedKey = useRef("");
  const hydratedSig = useRef("");
  const pendingSchedule = useRef(false);
  const lastSaveFailed = useRef(false);

  // ── Autosave ────────────────────────────────────────────────────────────
  const doSave = useCallback(async (payload: SavePayload) => {
    try {
      const saved = await timesheetApi.save(payload);
      lastSaveFailed.current = false;
      // Our own save's echo is not a background change: mark it hydrated so
      // the effect below never rebuilds the grid from the server's TRIMMED
      // note — that dropped the newline just typed and threw the cursor back
      // to the previous line. Only the "saved" bookkeeping is patched in.
      if (hydratedKey.current === saved.period_start) {
        hydratedSig.current = entriesSig(saved.entries);
        setGrid((prev) => {
          const next = { ...prev };
          for (const e of saved.entries) {
            const cell = next[e.project_id]?.[e.date];
            if (!cell) continue;
            next[e.project_id] = { ...next[e.project_id], [e.date]: { ...cell, savedNote: e.note ?? null, savedAt: e.updated_at ?? null } };
          }
          return next;
        });
      }
      // Feed the response back into the cache without a refetch, so the grid
      // never flickers and in-progress typing is never clobbered.
      qc.setQueryData(["my-timesheet", payload.period_start], saved);
      // Patch the week strip in place — no list refetch per typing pause.
      qc.setQueriesData<Timesheet[]>({ queryKey: ["my-weeks"] }, (old) => {
        if (!old) return old;
        const i = old.findIndex((t) => t.period_start === saved.period_start);
        if (i === -1) return [...old, saved];
        const next = [...old];
        next[i] = saved;
        return next;
      });
    } catch (e) {
      lastSaveFailed.current = true;
      throw e;
    }
  }, [qc]);
  const { status: saveStatus, error: saveError, lastSavedAt, schedule, flush, discard } =
    useDebouncedSave<SavePayload>(doSave, { delayMs: 900 });

  // Hydrate grid from the server when the viewed timesheet actually changes
  // (week navigation / first load) — not on every cache update.
  useEffect(() => {
    if (!ts) return;
    // Key on the period, not ts.id — the backend may materialize a new id on
    // the first save, and rehydrating then would clobber in-progress typing.
    const sig = entriesSig(ts.entries);
    if (hydratedKey.current === periodStartStr) {
      // Same week already hydrated: only refresh from a background refetch
      // when the server data actually differs AND nothing is unsaved —
      // in-progress typing must never be clobbered.
      const clean = !pendingSchedule.current && (saveStatus === "idle" || saveStatus === "saved");
      if (!clean || sig === hydratedSig.current) return;
    }
    hydratedKey.current = periodStartStr;
    hydratedSig.current = sig;
    lastSaveFailed.current = false;
    const g: Grid = {};
    const entryPids = new Set<string>();
    for (const e of ts.entries) {
      entryPids.add(e.project_id);
      g[e.project_id] = g[e.project_id] || {};
      g[e.project_id][e.date] = { hours: e.hours, note: e.note ?? null, savedNote: e.note ?? null, savedAt: e.updated_at ?? null, day_type: (e.day_type as Cell["day_type"]) ?? null };
    }
    setGrid(g);
    setRemovedRows(new Set());
    setExtraRows(Array.from(entryPids));
  }, [ts, periodStartStr]);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => periodStart.add(i, "day")),
    [periodStart],
  );

  // Keep the selected day inside the viewed week (crossing weeks goes
  // through gotoDate, which navigates the week first).
  useEffect(() => {
    if (!mondayOf(selDate).isSame(periodStart, "day")) {
      const today = dayjs().startOf("day");
      setSelDate(mondayOf(today).isSame(periodStart, "day") ? today : periodStart);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodStartStr]);

  // Project rows: every active membership, auto-selected — plus any project
  // that already has entries this week (e.g. membership since removed).
  const rowIds = useMemo(() => {
    const member = (projects || []).map((p) => p.id).filter((id) => !removedRows.has(id));
    const extras = extraRows.filter((id) => !member.includes(id) && !removedRows.has(id));
    return [...member, ...extras];
  }, [projects, removedRows, extraRows]);

  const editable = !!ts && !ts.locked && (ts.status === "draft" || ts.status === "returned");
  const onLeaveSet = useMemo(() => new Set(leaveOverlap?.on_leave_dates || []), [leaveOverlap]);
  // My still-pending applications this week — so applying from the composer
  // visibly changes the day instead of leaving the user wondering.
  const { data: pendingLeaves } = useQuery({
    queryKey: ["my-pending-leaves", periodStartStr],
    queryFn: () => leaveApi.list({
      user_id: "me", status: ["pending"],
      start_date: periodStartStr,
      end_date: dayjs(periodStartStr).add(6, "day").format("YYYY-MM-DD"),
      limit: 20,
    }),
    staleTime: 30_000,
  });
  const pendingLeaveSet = useMemo(() => {
    const set = new Set<string>();
    for (const lr of pendingLeaves || []) {
      let d = dayjs(lr.start_date);
      const end = dayjs(lr.end_date);
      while (!d.isAfter(end, "day")) { set.add(d.format("YYYY-MM-DD")); d = d.add(1, "day"); }
    }
    return set;
  }, [pendingLeaves]);
  const onHolidaySet = useMemo(() => new Set(leaveOverlap?.holiday_dates || []), [leaveOverlap]);
  const holidayNames = leaveOverlap?.holiday_names || {};
  // Holidays and approved leave shrink the expected week — a festival week
  // must not nag anyone about being "short".
  const expectedWeek = useMemo(() => {
    let off = 0;
    for (let i = 0; i < 5; i++) {
      const ds = days[i]?.format("YYYY-MM-DD");
      if (ds && (onHolidaySet.has(ds) || onLeaveSet.has(ds))) off += 8;
    }
    return Math.max(0, EXPECTED_WEEK_HOURS - off);
  }, [days, onHolidaySet, onLeaveSet]);

  // Schedule an autosave after any user edit lands in state.
  useEffect(() => {
    if (!pendingSchedule.current) return;
    pendingSchedule.current = false;
    if (!editable) return;
    schedule({ period_start: periodStartStr, entries: buildEntries(grid, rowIds, days) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, rowIds]);

  // Warn before closing the tab while edits are still unsaved.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (saveStatus === "dirty" || saveStatus === "saving" || saveStatus === "error") e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [saveStatus]);

  function setCell(projectId: string, dateStr: string, patch: Partial<Cell>) {
    if (!editable) return;
    pendingSchedule.current = true;
    setGrid((prev) => {
      const next = { ...prev };
      next[projectId] = { ...(next[projectId] || {}) };
      next[projectId][dateStr] = { ...(next[projectId][dateStr] || { hours: 0, note: null }), ...patch };
      return next;
    });
  }

  function addProjectRow(pid: string) {
    setRemovedRows((prev) => {
      const next = new Set(prev);
      next.delete(pid);
      return next;
    });
    if (!(projects || []).some((p) => p.id === pid)) {
      setExtraRows((prev) => (prev.includes(pid) ? prev : [...prev, pid]));
    }
  }

  function rowHasContent(pid: string): boolean {
    return Object.values(grid[pid] || {}).some((c) => (c.hours || 0) > 0 || (c.note && c.note.trim()));
  }

  function gridHasContent(): boolean {
    return rowIds.some((pid) => rowHasContent(pid));
  }

  function removeProjectRow(pid: string) {
    if (!editable) return;
    const doRemove = () => {
      pendingSchedule.current = true;
      setRemovedRows((prev) => new Set(prev).add(pid));
      setExtraRows((prev) => prev.filter((x) => x !== pid));
      setGrid((prev) => {
        const next = { ...prev };
        delete next[pid];
        return next;
      });
    };
    if (rowHasContent(pid)) {
      modal.confirm({
        title: "Remove this row?",
        content: `${projectById.get(pid)?.name || "This project"} has hours logged this week — removing the row clears them.`,
        okText: "Remove & clear",
        okType: "danger",
        onOk: doRemove,
      });
    } else {
      doRemove();
    }
  }

  function totalForDay(d: string): number {
    let t = 0;
    for (const pid of rowIds) t += grid[pid]?.[d]?.hours || 0;
    return t;
  }
  const weekDayState = (ds: string): Cell["day_type"] =>
    (rowIds.map((pid) => grid[pid]?.[ds]?.day_type).find(Boolean) as Cell["day_type"]) || null;
  const setWeekDayState = (ds: string, v: "full" | "half") => {
    for (const pid of rowIds) {
      if (grid[pid]?.[ds]?.note?.trim()) setCell(pid, ds, { day_type: v });
    }
  };
  function totalForProject(pid: string): number {
    return days.reduce((sum, d) => sum + (grid[pid]?.[d.format("YYYY-MM-DD")]?.hours || 0), 0);
  }
  // Day credits (2026-08-31): full 1.0 / half 0.5 per noted day; typed legacy
  // hours convert at /8 so old weeks keep a truthful bar.
  function weekDayCredits(): number {
    let credits = 0;
    for (const d of days) {
      const ds = d.format("YYYY-MM-DD");
      const state = rowIds.map((pid) => grid[pid]?.[ds]?.day_type).find(Boolean);
      if (state) credits += state === "half" ? 0.5 : 1;
      else {
        const h = totalForDay(ds);
        if (h > 0) credits += Math.min(1, h / 8);
      }
    }
    return credits;
  }

  function weekTotal(): number {
    return days.reduce((s, d) => s + totalForDay(d.format("YYYY-MM-DD")), 0);
  }

  // ── Week navigation (autosaves first — never discards silently) ─────────
  function goToWeek(m: dayjs.Dayjs) {
    router.replace(`/admin/timesheets?week=${m.format("YYYY-MM-DD")}`);
  }

  function gotoDate(d: dayjs.Dayjs) {
    const day = d.startOf("day");
    setSelDate(day);
    const m = mondayOf(day);
    if (!m.isSame(periodStart, "day")) void changeWeek(day);
  }

  // "Same as yesterday": copy yesterday's hours (never notes — the note is
  // today's update) into the selected day, fetching last week when needed.
  async function sameAsYesterday() {
    const y = selDate.subtract(1, "day");
    const yds = y.format("YYYY-MM-DD");
    const ds = selDate.format("YYYY-MM-DD");
    let source: Record<string, number> = {};
    let yState: "full" | "half" | null = null;
    if (mondayOf(y).isSame(periodStart, "day")) {
      for (const pid of rowIds) {
        const h = grid[pid]?.[yds]?.hours || 0;
        if (h > 0) source[pid] = h;
      }
    } else {
      try {
        const prev = await qc.fetchQuery({
          queryKey: ["my-timesheet", mondayOf(y).format("YYYY-MM-DD")],
          queryFn: () => timesheetApi.myWeek(mondayOf(y).format("YYYY-MM-DD")),
          staleTime: 60_000,
        });
        for (const e of prev?.entries || []) {
          if (e.date === yds && e.hours > 0) {
            source[e.project_id] = (source[e.project_id] || 0) + e.hours;
            if (e.day_type) yState = e.day_type as "full" | "half";
          }
        }
      } catch { source = {}; }
    }
    const pids = Object.keys(source).filter((pid) => rowIds.includes(pid));
    if (!pids.length) {
      message.info("Nothing logged yesterday to copy.");
      return;
    }
    pendingSchedule.current = true;
    setGrid((prev) => {
      const next = { ...prev };
      for (const pid of pids) {
        next[pid] = { ...(next[pid] || {}) };
        next[pid][ds] = { ...(next[pid][ds] || { hours: 0, note: null }), hours: source[pid], day_type: yState || "full" };
      }
      return next;
    });
    message.success(`Copied yesterday — now write today's update.`);
  }
  async function changeWeek(target: dayjs.Dayjs) {
    const m = mondayOf(target);
    if (m.isSame(periodStart, "day")) return;
    await flush();
    if (lastSaveFailed.current) {
      modal.confirm({
        title: "Autosave failed",
        content: "Your latest edits could not be saved. Switch weeks anyway and lose them?",
        okText: "Discard & switch",
        okType: "danger",
        onOk: () => {
          discard();
          lastSaveFailed.current = false;
          goToWeek(m);
        },
      });
      return;
    }
    goToWeek(m);
  }

  // ── Quick fill ───────────────────────────────────────────────────────────
  async function copyLastWeek() {
    const prevStart = periodStart.subtract(7, "day").format("YYYY-MM-DD");
    let prev: Timesheet | undefined;
    try {
      prev = await qc.fetchQuery({
        queryKey: ["my-timesheet", prevStart],
        queryFn: () => timesheetApi.myWeek(prevStart),
        staleTime: 60_000,
      });
    } catch {
      prev = undefined;
    }
    // Only trust entries that actually belong to the requested week — a blind
    // +7d shift of anything else would truncate to [] and wipe this week.
    if (prev && prev.period_start !== prevStart) prev = undefined;
    if (!prev?.entries?.length) {
      message.info("Nothing was logged last week.");
      return;
    }
    const apply = () => {
      pendingSchedule.current = true;
      const g: Grid = {};
      const pids = new Set<string>();
      for (const e of prev!.entries) {
        const ds = dayjs(e.date).add(7, "day").format("YYYY-MM-DD");
        pids.add(e.project_id);
        g[e.project_id] = g[e.project_id] || {};
        g[e.project_id][ds] = { hours: e.hours, note: e.note ?? null, day_type: (e.day_type as Cell["day_type"]) ?? null };
      }
      setGrid(g);
      setRemovedRows(new Set());
      setExtraRows(Array.from(pids));
      message.success("Copied last week.");
    };
    if (gridHasContent()) {
      modal.confirm({
        title: "Replace this week's hours?",
        content: "Copying last week replaces everything currently entered for this week.",
        okText: "Replace",
        onOk: apply,
      });
    } else {
      apply();
    }
  }

  function fillWeekdays(pid: string) {
    // Compute from the current snapshot (not inside the updater) so the count
    // is readable synchronously and the updater stays side-effect free.
    const row = { ...(grid[pid] || {}) };
    let filled = 0;
    for (let i = 0; i < 5; i++) {
      const ds = days[i].format("YYYY-MM-DD");
      if (onLeaveSet.has(ds)) continue;
      const cell = row[ds];
      if (!cell || !(cell.hours > 0)) {
        row[ds] = { ...(cell || { hours: 0, note: null }), hours: 8 };
        filled++;
      }
    }
    if (!filled) {
      message.info("All weekdays already have hours.");
      return;
    }
    pendingSchedule.current = true;
    setGrid((prevGrid) => ({ ...prevGrid, [pid]: { ...(prevGrid[pid] || {}), ...row } }));
    message.success(`Filled ${filled} empty weekday${filled > 1 ? "s" : ""} with 8h.`);
  }

  // ── Days-based progress (notes are the act) — shared by the status row,
  // the week-complete banner, and the streak chip ──────────────────────────
  const workingWeekDays = days.slice(0, 5).filter((d) => {
    const s = d.format("YYYY-MM-DD");
    return !onHolidaySet.has(s) && !onLeaveSet.has(s);
  });
  const updatedWeekDays = workingWeekDays.filter((d) => {
    const s = d.format("YYYY-MM-DD");
    return rowIds.some((pid) => grid[pid]?.[s]?.note?.trim());
  });
  const weekComplete = workingWeekDays.length > 0 && updatedWeekDays.length >= workingWeekDays.length;
  const dayNoted = (s: string) => rowIds.some((pid) => grid[pid]?.[s]?.note?.trim());
  // Show "Same hours as yesterday" only when there is actually something to copy.
  const yesterdayHasHours = useMemo(() => {
    const y = selDate.subtract(1, "day");
    const yds = y.format("YYYY-MM-DD");
    if (mondayOf(y).isSame(periodStart, "day")) {
      return rowIds.some((pid) => (grid[pid]?.[yds]?.hours || 0) > 0);
    }
    for (const t of recentWeeks || []) {
      for (const e of t.entries) if (e.date === yds && e.hours > 0) return true;
    }
    return false;
  }, [selDate, periodStart, grid, rowIds, recentWeeks]);

  // Consecutive working days with an update, walking back from today
  // (an unwritten today doesn't break it — the evening isn't over).
  const streak = useMemo(() => {
    const noted = new Set<string>();
    for (const t of recentWeeks || []) {
      for (const e of t.entries) if (e.note && e.note.trim()) noted.add(e.date);
    }
    for (const pid of rowIds) {
      for (const [s, cell] of Object.entries(grid[pid] || {})) {
        if (cell.note && cell.note.trim()) noted.add(s);
      }
    }
    let s = 0;
    let d = dayjs().startOf("day");
    if (!noted.has(d.format("YYYY-MM-DD"))) d = d.subtract(1, "day");
    while (s < 60) {
      const dow = d.day();
      if (dow === 0 || dow === 6) { d = d.subtract(1, "day"); continue; }
      if (!noted.has(d.format("YYYY-MM-DD"))) break;
      s += 1;
      d = d.subtract(1, "day");
    }
    return s;
  }, [recentWeeks, grid, rowIds]);

  // First-time coaching: nobody has ever written a note in the loaded weeks.
  const neverNoted = useMemo(() => {
    for (const t of recentWeeks || []) {
      for (const e of t.entries) if (e.note && e.note.trim()) return false;
    }
    for (const pid of rowIds) {
      for (const cell of Object.values(grid[pid] || {})) {
        if (cell.note && cell.note.trim()) return false;
      }
    }
    return true;
  }, [recentWeeks, grid, rowIds]);
  const [exampleDismissed, setExampleDismissed] = useState(() => {
    try { return localStorage.getItem("ts-example-dismissed") === "1"; } catch { return true; }
  });
  function dismissExample() {
    setExampleDismissed(true);
    try { localStorage.setItem("ts-example-dismissed", "1"); } catch { /* ignore */ }
  }

  // ── Submit (guarded, with a summary) ─────────────────────────────────────
  function submitWeek() {
    if (!ts) return;
    // Notes are compulsory: every working day needs at least one update line.
    const noteless = days.slice(0, 5).filter((d) => {
      const ds = d.format("YYYY-MM-DD");
      if (onHolidaySet.has(ds) || onLeaveSet.has(ds)) return false;
      return !rowIds.some((pid) => grid[pid]?.[ds]?.note?.trim());
    });
    if (noteless.length > 0) {
      // Not a confirm — there is nothing to confirm, submitting is simply
      // not possible yet. One OK that takes you to the first gap; Today view
      // then chains through the rest with Cmd/Ctrl+Enter.
      modal.warning({
        title: noteless.length === 1
          ? `${noteless[0].format("dddd")} has no update yet`
          : `${noteless.length} days have no update yet`,
        content: (
          <div className="text-sm">
            Missing: <b>{noteless.map((d) => d.format("ddd D")).join(", ")}</b>.
            A line or two about what you worked on is required — hours are optional.
          </div>
        ),
        okText: noteless.length === 1 ? "Write it now" : "Start with the first",
        onOk: () => { switchView("today"); gotoDate(noteless[0]); },
      });
      return;
    }
    const totalDays = weekDayCredits();
    const expectedDays = Math.max(1, Math.round(expectedWeek / 8));
    // Working on an approved leave day is worth a look before it ships.
    const leaveConflicts = days.filter((d) => {
      const ds = d.format("YYYY-MM-DD");
      return onLeaveSet.has(ds) && rowIds.some((pid) => grid[pid]?.[ds]?.note?.trim());
    });
    modal.confirm({
      title: "Submit this week for approval?",
      icon: <SendOutlined className="!text-indigo-600 dark:!text-indigo-400" />,
      okText: "Submit",
      content: (
        <div className="space-y-2 text-sm">
          <div>Week total: <b>{totalDays % 1 ? totalDays.toFixed(1) : totalDays}</b> day{totalDays === 1 ? "" : "s"}</div>
          {totalDays > 0 && totalDays < expectedDays - 0.01 && (
            <div className="text-amber-600 dark:text-amber-400">
              <WarningOutlined /> Below the expected {expectedDays}-day
              {expectedDays !== 5 ? " (holiday/leave-adjusted)" : ""} week — your manager may return it
            </div>
          )}
          {leaveConflicts.length > 0 && (
            <div className="text-amber-600 dark:text-amber-400">
              <WarningOutlined /> Update written on approved leave: {leaveConflicts.map((d) => d.format("ddd")).join(", ")}
            </div>
          )}
          <div className="text-ink-2">After submitting, the week locks until your manager decides.</div>
        </div>
      ),
      onOk: async () => {
        await flush();
        if (lastSaveFailed.current) {
          message.error("Your latest edits failed to save — fix that before submitting.");
          throw new Error("save failed");
        }
        // The first save can materialize a new timesheet id — submit the latest.
        const latest = qc.getQueryData<Timesheet>(["my-timesheet", periodStartStr]) ?? ts;
        await timesheetApi.submit(latest.id);
        message.success("Submitted for approval");
        qc.invalidateQueries({ queryKey: ["my-timesheet", periodStartStr] });
        qc.invalidateQueries({ queryKey: ["my-weeks"] });
      },
    });
  }

  // Decision reason for the returned / rejected banner.
  const needsReason = ts?.status === "returned" || ts?.status === "rejected";
  const { data: decisionSteps } = useQuery({
    queryKey: ["my-ts-steps", ts?.id],
    queryFn: () => timesheetApi.steps(ts!.id),
    enabled: !!ts && needsReason,
  });
  const decisionNote = useMemo(() => {
    const steps = decisionSteps || [];
    const rev = [...steps].reverse();
    const relevant = rev.find((s) => s.note && /return|reject/i.test(s.step)) ?? rev.find((s) => s.note);
    return relevant ? { note: relevant.note!, at: relevant.created_at } : null;
  }, [decisionSteps]);

  const [historyLoading, setHistoryLoading] = useState(false);
  async function showHistory() {
    if (!ts) return;
    setHistoryLoading(true);
    let steps: TimesheetStep[] = [];
    let failed = false;
    try {
      steps = await timesheetApi.steps(ts.id);
    } catch {
      failed = true;
    } finally {
      setHistoryLoading(false);
    }
    modal.info({
      title: "History",
      width: 560,
      // A dead-end "try again" with only a Close button meant close-and-hunt.
      // On failure the single button IS the retry.
      okText: failed ? "Try again" : "Close",
      onOk: failed ? () => { void showHistory(); } : undefined,
      content: failed ? (
        <div className="text-sm text-red-600 dark:text-red-400">Could not load history.</div>
      ) : steps.length === 0 ? (
        <div className="text-sm text-ink-2">No history yet.</div>
      ) : (
        <div className="max-h-96 overflow-y-auto pt-2">
          <Timeline
            items={steps.map((s) => ({
              key: s.id,
              color: STEP_TONE[s.step] || "gray",
              children: (
                <div className="text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{STEP_LABELS[s.step] || s.step.replace(/_/g, " ")}</span>
                    <span className="text-ink-2 text-xs whitespace-nowrap">{timeAgo(s.created_at)}</span>
                  </div>
                  {s.note && <div className="text-ink mt-0.5">{s.note}</div>}
                  {s.diff && renderDiff(s.diff as Record<string, unknown>, projectById)}
                </div>
              ),
            }))}
          />
        </div>
      ),
    });
  }

  function onCellKeyDown(e: React.KeyboardEvent, rowIdx: number, colIdx: number) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const nextRow = e.shiftKey ? rowIdx - 1 : rowIdx + 1;
    const target = document.querySelector<HTMLInputElement>(`input[data-cell="${nextRow}-${colIdx}"]`);
    if (target) {
      target.focus();
      target.select();
    }
  }

  const availableProjects = (projects || []).filter((p) => !rowIds.includes(p.id));
  // Only claim "no projects" once the projects query has actually answered —
  // a slow or failed /projects fetch must not hide a grid that has entries.
  const noProjects = !isLoading && !projectsLoading && projects !== undefined
    && projects.length === 0 && rowIds.length === 0;
  const thisMonday = mondayOf(dayjs());

  return (
    <div>
      <div className="p-4 md:p-6 max-w-[1400px] mx-auto">
        {/* No page H1 (Satish, 2026-08-28): the header pill names the page.
            The view switcher and the week picker both answer "which period am
            I looking at", so they share one full-width row above the grid. */}
        <div className="mb-4 flex items-center gap-2 flex-wrap">
          <Segmented
            value={view}
            onChange={(v) => {
              switchView(v as TsView);
              // Tabs are a mode, not a period: clicking one snaps to "now" —
              // Today→today, Week→current week, Month→current month. Explicit
              // navigation (arrows, strip, month day clicks, deep links)
              // keeps its chosen period instead.
              gotoDate(dayjs());
            }}
            options={[
              { value: "today", label: "Today" },
              { value: "week", label: "Week" },
              { value: "month", label: "Month" },
            ]}
          />
          <Tooltip title="Show walkthrough">
            <button
              type="button"
              onClick={() => startTour(timesheetsEmployeeTour, { pathname, push: (h) => router.push(h) })}
              className="text-ink-3 hover:text-blue-500 transition-colors"
              aria-label="Show walkthrough"
            >
              <InfoCircleOutlined style={{ fontSize: 16 }} />
            </button>
          </Tooltip>
          <span className="flex-1" />
          {/* Phones navigate by day chips / the week strip; the week picker
              would crush the row there. */}
          <div data-tour="timesheets-week" className="hidden sm:flex items-center gap-1.5 rounded-lg border border-line bg-surface px-1.5 py-1">
            <Button size="small" type="text" aria-label="Previous week" icon={<LeftOutlined />} onClick={() => changeWeek(periodStart.subtract(7, "day"))} />
            <DatePicker
              picker="week"
              value={periodStart}
              allowClear={false}
              variant="borderless"
              suffixIcon={null}
              style={{ width: 178, textAlign: "center" }}
              format={() => `${periodStart.format("MMM D")} – ${periodStart.add(6, "day").format("MMM D, YYYY")}`}
              onChange={(d) => {
                // The picker's week rows run Sun–Sat (no locale configured), so
                // a Sunday click belongs to that row's Monday, not the prior week.
                if (d) changeWeek(d.day() === 0 ? d.add(1, "day") : d);
              }}
            />
            <Button size="small" type="text" aria-label="Next week" icon={<RightOutlined />} onClick={() => changeWeek(periodStart.add(7, "day"))} />
            <span className="w-px h-5 bg-surface-2 mx-1" />
            <Button size="small" type="text" onClick={() => changeWeek(dayjs())}>Today</Button>
          </div>
        </div>

        {/* Today view gets a right rail that starts at the very top */}
        <div className={view === "today" ? "lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start" : ""}>
        <div className="min-w-0">

        {/* Week strip: recent weeks with status, one click away */}
        {view === "week" && (
        <div className="flex flex-wrap items-stretch gap-2 mb-4">
          {stripWeeks.map((w) => {
            const ws = w.format("YYYY-MM-DD");
            const isCurrent = ws === periodStartStr;
            const t = isCurrent ? ts : weekByStart.get(ws);
            const isFuture = w.isAfter(thisMonday, "day");
            return (
              <button
                key={ws}
                type="button"
                onClick={() => changeWeek(w)}
                className={`flex flex-col items-start gap-0.5 rounded-lg border px-3 py-1.5 text-left bg-surface min-w-[108px] transition-colors ${
                  isCurrent ? "border-indigo-600 ring-1 ring-indigo-600" : "border-line hover:border-line"
                } ${isFuture && !t ? "opacity-60" : ""}`}
              >
                <span className="text-[13px] font-semibold text-ink">{w.format("MMM D")}</span>
                {t ? (
                  <StatusChip status={t.status} domain="timesheet" className="!px-1.5" />
                ) : (
                  <span className="text-[11px] text-ink-3">{isFuture ? "— upcoming" : "— not started"}</span>
                )}
                {t && <span className="text-[11px] text-ink-2">{t.total_hours.toFixed(1)}h</span>}
              </button>
            );
          })}
        </div>
        )}

        {/* Status + autosave row */}
        {ts && (
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <StatusChip status={ts.status} domain="timesheet" size="md" />
            {ts.locked && <StatusChip status="locked" domain="timesheet" icon={<LockFilled />} />}
            <span className="flex items-center gap-2 text-sm text-ink-2 flex-wrap">
              {/* Primary progress = days with an update (notes are the required act). */}
              <span className={`tabular-nums font-medium ${weekComplete ? "text-emerald-600 dark:text-emerald-400" : "text-ink"}`}>
                Updated {updatedWeekDays.length} of {workingWeekDays.length} days{weekComplete ? " ✓" : ""}
              </span>
              {streak >= 2 && (
                <Tooltip title="Consecutive working days with an update">
                  <span className="text-sm font-medium text-amber-600 dark:text-amber-400 cursor-default">🔥 {streak}-day streak</span>
                </Tooltip>
              )}
              {/* Days bar (2026-08-31): weekTotal() sums typed hours, which
                  state days no longer have — a full week read as empty. */}
              {view === "week" && weekDayCredits() > 0 && (
                <>
                  <ProgressBar
                    pct={Math.min(100, (weekDayCredits() / Math.max(1, Math.round(expectedWeek / 8))) * 100)}
                    width={96}
                    tone={weekDayCredits() >= Math.round(expectedWeek / 8) - 0.01 ? "complete" : "progress"}
                    ariaLabel="Days updated vs expected"
                  />
                  <span className="tabular-nums text-xs">
                    <b className="text-ink">{weekDayCredits() % 1 ? weekDayCredits().toFixed(1) : weekDayCredits()}</b> / {Math.max(1, Math.round(expectedWeek / 8))}d
                  </span>
                </>
              )}
            </span>
            <div className="flex-1" />
            {/* One indicator per view: Today shows it beside the note box
                (where the typing happens); Week/Month show it here. */}
            {view !== "today" && (
              <SaveIndicator status={saveStatus} error={saveError} lastSavedAt={lastSavedAt} />
            )}
          </div>
        )}

        {/* Old weeks lock automatically; say so instead of a silently dead grid. */}
        {ts?.locked && (ts.status === "draft" || ts.status === "returned") && (
          <Card size="small" className="mb-3 !bg-surface-2 !border-line">
            <div className="text-sm">
              <b>This week is locked</b>
              <div className="text-ink-2 mt-0.5">
                Weeks lock automatically once they're more than 2 weeks old. If this one still needs
                changes, ask your manager to unlock it — the unlock (and your edits) go on the record.
              </div>
            </div>
          </Card>
        )}

        {/* Returned / rejected reason, inline where the fix happens */}
        {ts?.status === "returned" && (
          <Card size="small" className="mb-3 !bg-amber-50 dark:!bg-amber-900/25 !border-amber-200 dark:!border-amber-800">
            <div className="text-sm">
              <b>Returned by your manager{decisionNote ? ` · ${timeAgo(decisionNote.at)}` : ""}</b>
              {decisionNote && <div className="italic text-ink mt-0.5">“{decisionNote.note}”</div>}
              <div className="text-ink-2 mt-0.5">Fix the entries below, then resubmit.</div>
            </div>
          </Card>
        )}
        {ts?.status === "rejected" && (
          <Card size="small" className="mb-3 !bg-red-50 dark:!bg-red-900/25 !border-red-200 dark:!border-red-800">
            <div className="text-sm">
              <b>This timesheet was rejected{decisionNote ? ` · ${timeAgo(decisionNote.at)}` : ""}</b>
              {decisionNote && <div className="italic text-ink mt-0.5">“{decisionNote.note}”</div>}
              <div className="text-ink-2 mt-0.5">It cannot be edited — ask your manager to reopen it if needed.</div>
            </div>
          </Card>
        )}

        {view === "month" ? (
          <MonthView
            initialMonth={periodStart}
            holidayNames={holidayNames}
            projectById={projectById}
            onPickDay={(d) => { switchView("today"); gotoDate(d); }}
          />
        ) : isLoading ? (
          <SkeletonRows rows={6} cols={8} />
        ) : noProjects ? (
          <EmptyState
            title="No active projects"
            description="You're not assigned to any active project yet. Ask your project lead or an admin to add you — your projects appear here automatically."
          />
        ) : (
          <>
            {/* Quick-fill toolbar (week view) */}
            {view === "week" && editable && (
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  type={gridHasContent() ? "default" : "primary"}
                  onClick={copyLastWeek}
                >
                  Copy last week&rsquo;s hours
                </Button>
                <Dropdown
                  menu={{
                    items: rowIds.map((pid) => ({
                      key: pid,
                      label: projectById.get(pid)?.name || pid.slice(0, 8),
                      onClick: () => fillWeekdays(pid),
                    })),
                  }}
                >
                  <Button size="small" icon={<ThunderboltOutlined />}>Fill 8h Mon–Fri</Button>
                </Dropdown>
                <span className="hidden md:inline text-xs text-ink-3 ml-1">Enter ↵ moves down a row · Shift+Enter moves up</span>
              </div>
            )}

            {/* Week complete → submit without hunting for the button */}
            {view === "today" && weekComplete && editable && ts && (ts.status === "draft" || ts.status === "returned") && (
              <div className="max-w-3xl mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/25 px-4 py-2.5">
                <span aria-hidden>🎉</span>
                <span className="text-sm font-medium text-emerald-800 dark:text-emerald-200">
                  All {workingWeekDays.length} days updated — this week is ready.
                </span>
                <div className="flex-1" />
                <Button type="primary" size="small" icon={<SendOutlined />} onClick={submitWeek}>
                  Submit week
                </Button>
              </div>
            )}

            {/* First update ever → show what a good one looks like */}
            {view === "today" && editable && neverNoted && !exampleDismissed && (
              <div className="max-w-3xl mb-4 rounded-xl border border-indigo-100 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-900/25 px-4 py-3 text-sm">
                <div className="flex items-start gap-2">
                  <span aria-hidden>💡</span>
                  <div className="flex-1">
                    <div className="font-medium text-ink mb-1">Your first update — write it like your daily Chat message:</div>
                    <div className="text-ink-2 text-[13px] leading-relaxed">
                      1. Completed screening calls for Initrode JD — 4 candidates shortlisted<br />
                      2. Fixed portal login bug and deployed<br />
                      3. Shared EOD tracker with the team
                    </div>
                  </div>
                  <Button size="small" type="text" onClick={dismissExample}>Got it</Button>
                </div>
              </div>
            )}

            {view === "today" && (
              <TodayView
                days={days}
                selDate={selDate}
                onPickDay={gotoDate}
                rowIds={rowIds}
                grid={grid}
                projectById={projectById}
                onLeaveSet={onLeaveSet}
                pendingLeaveSet={pendingLeaveSet}
                onHolidaySet={onHolidaySet}
                holidayNames={holidayNames}
                editable={!!editable}
                setCell={setCell}
                totalForDay={totalForDay}
                onSameAsYesterday={sameAsYesterday}
                showSameAsYesterday={yesterdayHasHours}
                saveStatus={saveStatus}
                saveError={saveError}
                lastSavedAt={lastSavedAt}
                onApplyLeave={(d) => setApplyLeaveFor(d)}
              />
            )}

            <ApplyLeaveModal
              open={!!applyLeaveFor}
              initialDate={applyLeaveFor || undefined}
              onClose={() => setApplyLeaveFor(null)}
              onApplied={() => {
                setApplyLeaveFor(null);
                message.success("Leave applied — pending approval");
                qc.invalidateQueries({ queryKey: ["my-requests"] });
                qc.invalidateQueries({ queryKey: ["my-pending-leaves", periodStartStr] });
              }}
            />

            {view === "week" && (
            <Card data-tour="timesheets-grid" styles={{ body: { padding: 0 } }}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 border-b">
                    <tr>
                      <th scope="col" className="text-left p-2 w-56 sticky left-0 bg-surface-2 z-[1]">Project</th>
                      {days.map((d, i) => {
                        const ds = d.format("YYYY-MM-DD");
                        const isWeekend = i >= 5;
                        const isToday = d.isSame(dayjs(), "day");
                        const onLeave = onLeaveSet.has(ds);
                        return (
                          <th
                            key={ds}
                            scope="col"
                            className={`p-2 text-center w-20 ${isWeekend ? "bg-surface-2" : ""} ${isToday ? "bg-indigo-50 dark:bg-indigo-900/25" : ""}`}
                          >
                            <div className={`text-[11px] uppercase ${isToday ? "text-indigo-600 dark:text-indigo-400 font-semibold" : "text-ink-2"}`}>
                              {DAY_LABELS[i]}
                            </div>
                            <div className={`font-semibold ${isToday ? "text-indigo-700 dark:text-indigo-400" : ""}`}>{d.format("D")}</div>
                            {isToday && <div className="text-[9px] mt-0.5 inline-block px-1.5 py-0.5 rounded-full bg-indigo-600 text-white font-semibold tracking-wide">TODAY</div>}
                            {onLeave && (
                              <div className="text-[9px] mt-0.5 inline-block px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-700 font-semibold tracking-wide">
                                ON LEAVE
                              </div>
                            )}
                            {onHolidaySet.has(ds) && (
                              <Tooltip title={holidayNames[ds] || "Holiday"}>
                                <div className="text-[9px] mt-0.5 inline-block px-1.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-900/25 text-sky-700 dark:text-sky-400 border border-sky-300 dark:border-sky-700 font-semibold tracking-wide">
                                  HOLIDAY
                                </div>
                              </Tooltip>
                            )}
                          </th>
                        );
                      })}
                      <th scope="col" className="p-2 text-center w-20">Total</th>
                      <th scope="col" className="w-10"><span className="sr-only">Remove row</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rowIds.length === 0 && (
                      <tr>
                        <td colSpan={10} className="p-6 text-center text-ink-3">
                          No project rows — add one below.
                        </td>
                      </tr>
                    )}
                    {rowIds.map((pid, rowIdx) => {
                      const proj = projectById.get(pid);
                      const projTotal = totalForProject(pid);
                      return (
                        <tr key={pid} className="border-b">
                          <td className="p-2 sticky left-0 bg-surface z-[1]">
                            <div className="flex items-center gap-2">
                              <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: proj?.color || "rgb(var(--color-text-faint))" }} />
                              <div className="min-w-0">
                                <div className="font-medium truncate">{proj?.name || pid.slice(0, 8)}</div>
                                <div className="text-[11px] text-ink-2">{proj?.code}{proj && !proj.billable ? " • non-billable" : ""}</div>
                              </div>
                            </div>
                          </td>
                          {days.map((d, colIdx) => {
                            const ds = d.format("YYYY-MM-DD");
                            const cell = grid[pid]?.[ds] || { hours: 0, note: null };
                            const isWeekend = colIdx >= 5;
                            const onLeave = onLeaveSet.has(ds);
                            const hasNote = !!(cell.note && cell.note.trim());
                            // Hours are not typed any more — the note is the
                            // record; Full/Half lives on the day row below.
                            const noteBtn = (
                              <NoteButton
                                note={cell.note}
                                editable={!!editable}
                                onSave={(note) => setCell(pid, ds, { note, ...(note?.trim() && prefillsState(ds) ? { day_type: (weekDayState(ds) || "full") } : {}) })}
                                context={`${proj?.name || "project"} · ${d.format("ddd, MMM D")}`}
                              />
                            );
                            return (
                              <td
                                key={ds}
                                className={`p-1 text-center group transition-colors hover:bg-indigo-50/40 dark:hover:bg-indigo-900/25 ${isWeekend ? "bg-surface-2" : ""} ${onLeave ? "bg-amber-50/60 dark:bg-amber-900/25" : ""} ${onHolidaySet.has(ds) ? "bg-sky-50/50 dark:bg-sky-900/25" : ""}`}
                              >
                                {onLeave ? (
                                  <Tooltip title="On approved leave — an update here is flagged at submit"><span>{noteBtn}</span></Tooltip>
                                ) : noteBtn}
                              </td>
                            );
                          })}
                          <td className="p-2 text-center font-semibold">{projTotal.toFixed(2)}</td>
                          <td className="p-1 text-center">
                            <Button
                              type="text" size="small" icon={<DeleteOutlined />}
                              aria-label={`Remove ${proj?.name || "project"} row`}
                              disabled={!editable}
                              onClick={() => removeProjectRow(pid)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-surface-2 border-t font-medium">
                    <tr>
                      <td className="p-2 text-right sticky left-0 bg-surface-2 z-[1]">Day</td>
                      {days.map((d) => {
                        const ds = d.format("YYYY-MM-DD");
                        const state = weekDayState(ds);
                        if (!dayNoted(ds)) return <td key={ds} className="p-2 text-center text-ink-3 font-normal">—</td>;
                        return (
                          <td key={ds} className="p-1 text-center">
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => setWeekDayState(ds, state === "half" ? "full" : "half")}
                              className={`text-[11px] font-semibold rounded-full px-2 py-0.5 border ${
                                state === "half"
                                  ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400"
                                  : "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400"
                              }`}
                              title="Click to toggle Full/Half day"
                            >
                              {state === "half" ? "Half" : "Full"}
                            </button>
                          </td>
                        );
                      })}
                      <td className="p-2 text-center text-xs text-ink-2 font-normal">
                        {days.some((d) => weekDayState(d.format("YYYY-MM-DD")) === "half")
                          ? `${days.filter((d) => weekDayState(d.format("YYYY-MM-DD")) === "half").length} half`
                          : ""}
                      </td>
                      <td></td>
                    </tr>
                    {/* Notes are compulsory at submit — make that visible in
                        the hours-centric view too. */}
                    <tr className="border-t border-line">
                      <td className="p-2 text-right sticky left-0 bg-surface-2 z-[1] text-xs text-ink-2 font-normal">Updates</td>
                      {days.map((d, i) => {
                        const s = d.format("YYYY-MM-DD");
                        const noted = dayNoted(s);
                        const off = onHolidaySet.has(s) || onLeaveSet.has(s);
                        return (
                          <td key={s} className="p-1 text-center">
                            <Tooltip title={dayGlyphTitle(noted, off, i >= 5)}>
                              <span className={dayGlyphTone(noted, off)}>
                                {dayGlyph(noted, off, i >= 5)}
                              </span>
                            </Tooltip>
                          </td>
                        );
                      })}
                      <td className="p-2 text-center text-xs text-ink-2 font-normal tabular-nums">
                        {updatedWeekDays.length}/{workingWeekDays.length}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
            )}

            {/* Add row + actions */}
            <div
              data-tour="timesheets-actions"
              className="flex flex-wrap items-center gap-3 mt-4 sticky bottom-0 z-10 -mx-4 px-4 py-3 bg-surface/95 backdrop-blur border-t border-line md:static md:mx-0 md:px-0 md:py-0 md:bg-transparent md:border-0"
            >
              {editable && availableProjects.length > 0 && (
                <div data-tour="timesheets-addrow">
                  <Select
                    showSearch optionFilterProp="label" placeholder="+ Add project row"
                    style={{ width: 280 }}
                    value={null}
                    onChange={(v) => v && addProjectRow(v)}
                    options={availableProjects.map((p) => ({
                      value: p.id, label: `${p.name} (${p.code})`,
                    }))}
                    suffixIcon={<PlusOutlined />}
                  />
                </div>
              )}
              <div className="flex-1" />
              {/* On desktop Today view these live under the This-week rail —
                  submitting is a week action, so it sits with the week. */}
              <div className={`flex items-center gap-3 ${view === "today" ? "lg:hidden" : ""}`}>
                {ts && (
                  <Button icon={<HistoryOutlined />} loading={historyLoading} onClick={showHistory}>
                    History
                  </Button>
                )}
                {editable && (
                  <Button type="primary" icon={<SendOutlined />} onClick={submitWeek}>
                    {ts?.status === "returned" ? "Resubmit week" : "Submit week"}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
        </div>{/* /left column */}

        {/* This-week rail — starts level with the view switcher, so the
            desktop right side is used from the very top. */}
        {view === "today" && !isLoading && !noProjects && (
          <div className="hidden lg:block space-y-4">
            <div className="rounded-xl border border-line bg-surface overflow-hidden">
              <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-ink">This week</span>
                  {ts && <StatusChip status={ts.status} domain="timesheet" className="!px-1.5" />}
                </span>
                <span className="text-xs text-ink-2 tabular-nums">
                  Updated {updatedWeekDays.length}/{workingWeekDays.length}
                </span>
              </div>
              <ProgressBar
                pct={workingWeekDays.length ? (updatedWeekDays.length / workingWeekDays.length) * 100 : 0}
                size="sm"
                tone={updatedWeekDays.length >= workingWeekDays.length ? "complete" : "progress"}
                ariaLabel="Days updated this week"
              />
              {days.map((day, i) => {
                const s = day.format("YYYY-MM-DD");
                const noted = dayNoted(s);
                const off = onHolidaySet.has(s) || onLeaveSet.has(s);
                const t = totalForDay(s);
                const isSel = day.isSame(selDate, "day");
                const isTod = day.isSame(dayjs(), "day");
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => gotoDate(day)}
                    className={`w-full flex items-center gap-2 px-4 py-2 text-left border-b border-line last:border-0 transition-colors ${
                      isSel ? "bg-indigo-50 dark:bg-indigo-900/25" : "hover:bg-surface-2"
                    } ${i >= 5 ? "opacity-60" : ""}`}
                  >
                    <span className={`text-sm ${isSel ? "font-semibold text-indigo-700 dark:text-indigo-400" : "text-ink"}`}>
                      {day.format("ddd, MMM D")}
                    </span>
                    {isTod && (
                      <span className="text-[10px] font-semibold text-indigo-500 bg-indigo-50 dark:bg-indigo-900/25 border border-indigo-100 dark:border-indigo-800 rounded px-1">
                        TODAY
                      </span>
                    )}
                    <span className="flex-1" />
                    {t > 0 && <span className="text-xs text-ink-3 tabular-nums">{parseFloat(t.toFixed(2))}h</span>}
                    <Tooltip title={dayGlyphTitle(noted, off, i >= 5)}>
                      <span className={`text-sm w-5 text-center ${dayGlyphTone(noted, off)}`}>
                        {dayGlyph(noted, off, i >= 5)}
                      </span>
                    </Tooltip>
                  </button>
                );
              })}
            </div>

            {/* Week actions belong to the week — right under its summary */}
            <div className="flex items-center gap-2">
              {ts && (
                <Button className="flex-1" icon={<HistoryOutlined />} loading={historyLoading} onClick={showHistory}>
                  History
                </Button>
              )}
              {editable && (
                <Button className="flex-1" type="primary" icon={<SendOutlined />} onClick={submitWeek}>
                  {ts?.status === "returned" ? "Resubmit week" : "Submit week"}
                </Button>
              )}
            </div>

            {(() => {
              // Yesterday's update (in-week only) — a writing aid, the way
              // people glanced at their previous Chat message.
              const y = selDate.subtract(1, "day");
              const yds = y.format("YYYY-MM-DD");
              if (!mondayOf(y).isSame(periodStart, "day")) return null;
              const notes = rowIds
                .map((pid) => ({
                  name: projectById.get(pid)?.name || "",
                  note: grid[pid]?.[yds]?.note?.trim() || "",
                  hours: grid[pid]?.[yds]?.hours || 0,
                }))
                .filter((r) => r.note);
              if (!notes.length) return null;
              return (
                <div className="rounded-xl border border-line bg-surface-2/70 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3 mb-2">
                    {y.isSame(dayjs().subtract(1, "day"), "day") ? "Yesterday" : y.format("dddd")}&rsquo;s update
                  </div>
                  <div className="space-y-2">
                    {notes.map((r, i) => (
                      <div key={i}>
                        <div className="text-xs font-medium text-ink-2">
                          {r.name}{r.hours > 0 ? ` · ${parseFloat(r.hours.toFixed(2))}h` : ""}
                        </div>
                        <div className="text-xs text-ink-2 whitespace-pre-line">{r.note}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
        </div>{/* /grid */}
      </div>
    </div>
  );
}

/** The daily-update composer — the app's default view, all screen sizes.
 *  Notes are the star (compulsory at submit); hours are optional. Shares
 *  all state with the week grid; autosave included. On desktop the composer
 *  gets a week rail (day list + progress + yesterday's update) so the wide
 *  canvas is actually used. */
function TodayView({
  days, selDate, onPickDay, rowIds, grid, projectById, onLeaveSet, pendingLeaveSet, onHolidaySet,
  holidayNames, editable, setCell, totalForDay, onSameAsYesterday, showSameAsYesterday,
  saveStatus, saveError, lastSavedAt, onApplyLeave,
}: {
  days: dayjs.Dayjs[];
  selDate: dayjs.Dayjs;
  onPickDay: (d: dayjs.Dayjs) => void;
  rowIds: string[];
  grid: Grid;
  projectById: Map<string, Project>;
  onLeaveSet: Set<string>;
  pendingLeaveSet: Set<string>;
  onHolidaySet: Set<string>;
  holidayNames: Record<string, string>;
  editable: boolean;
  setCell: (pid: string, ds: string, patch: Partial<Cell>) => void;
  totalForDay: (ds: string) => number;
  onSameAsYesterday: () => void;
  showSameAsYesterday: boolean;
  saveStatus: SaveStatus;
  saveError: string | null;
  lastSavedAt: number | null;
  onApplyLeave: (d: dayjs.Dayjs) => void;
}) {
  const { modal } = App.useApp();
  const ds = selDate.format("YYYY-MM-DD");
  const onLeave = onLeaveSet.has(ds);
  const isToday = selDate.isSame(dayjs(), "day");
  const isPastOrToday = !selDate.isAfter(dayjs(), "day");
  const dayHasNote = (s: string) => rowIds.some((pid) => grid[pid]?.[s]?.note?.trim());
  const dayOff = (s: string) => onHolidaySet.has(s) || onLeaveSet.has(s);
  const dayState = (s: string): Cell["day_type"] =>
    (rowIds.map((pid) => grid[pid]?.[s]?.day_type).find(Boolean) as Cell["day_type"]) || null;
  // The state is the DAY's — write it onto every noted entry of the date.
  const setDayState = (s: string, v: "full" | "half") => {
    for (const pid of rowIds) {
      if (grid[pid]?.[s]?.note?.trim()) setCell(pid, s, { day_type: v });
    }
  };

  return (
      <div className="max-w-3xl">
        {/* Day chips — phone/tablet only; the week rail covers desktop */}
        <div className="grid grid-cols-7 gap-1 mb-3 lg:hidden">
          {days.map((day, i) => {
            const s = day.format("YYYY-MM-DD");
            const noted = dayHasNote(s);
            const t = totalForDay(s);
            const isSel = day.isSame(selDate, "day");
            const isTod = day.isSame(dayjs(), "day");
            const off = dayOff(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() => onPickDay(day)}
                className={`rounded-lg py-1.5 text-center border transition-colors ${
                  isSel ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400" : "border-line bg-surface text-ink-2 hover:border-line"
                }`}
              >
                <div className="text-[9px] sm:text-[10px] uppercase tracking-tight">{DAY_LABELS[i]}</div>
                <div className={`text-sm font-semibold ${isTod && !isSel ? "text-indigo-600 dark:text-indigo-400" : ""}`}>{day.format("D")}</div>
                <div className={`text-[10px] tabular-nums ${
                  noted ? "text-emerald-600 dark:text-emerald-400 font-bold" : off ? "text-sky-500" : t > 0 ? "text-ink-3" : "text-ink-3"
                }`}>
                  {noted ? "✓" : off ? "—" : t > 0 ? "…" : "·"}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 mb-3">
          <Button size="small" aria-label="Previous day" icon={<LeftOutlined />} onClick={() => onPickDay(selDate.subtract(1, "day"))} />
          <div className="font-semibold text-ink text-base">
            {isToday ? "Today" : selDate.format("dddd")}
            <span className="text-ink-3 font-normal ml-2 text-sm">{selDate.format("MMM D")}</span>
          </div>
          <Button size="small" aria-label="Next day" icon={<RightOutlined />} onClick={() => onPickDay(selDate.add(1, "day"))} />
          {!isToday && (
            <Button size="small" type="text" onClick={() => onPickDay(dayjs())}>Jump to today</Button>
          )}
          <div className="flex-1" />
          {editable && showSameAsYesterday && (
            <Button size="small" icon={<CopyOutlined />} onClick={onSameAsYesterday}>Same as yesterday</Button>
          )}
          {editable && (
            <Button size="small" type="text" className="!text-ink-2" onClick={() => onApplyLeave(selDate)}>
              Apply leave
            </Button>
          )}
        </div>

        {onLeave && (
          <div className="mb-2 text-xs rounded-lg bg-amber-50 dark:bg-amber-900/25 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 px-3 py-1.5">
            On approved leave — no update expected today.
          </div>
        )}
        {!onLeave && pendingLeaveSet.has(ds) && (
          <div className="mb-2 text-xs rounded-lg bg-sky-50 dark:bg-sky-900/25 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-400 px-3 py-1.5">
            Leave applied for this day — pending approval. If it's approved, no update is expected.
          </div>
        )}
        {onHolidaySet.has(ds) && (
          <div className="mb-2 text-xs rounded-lg bg-sky-50 dark:bg-sky-900/25 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-400 px-3 py-1.5">
            {holidayNames[ds] || "Holiday"} — no update expected today.
          </div>
        )}

        <div className="space-y-3">
          {rowIds.map((pid, idx) => {
            const proj = projectById.get(pid);
            const cell = grid[pid]?.[ds] || { hours: 0, note: null };
            const hasNote = !!(cell.note && cell.note.trim());
            return (
              <div
                key={pid}
                className="rounded-xl border border-line bg-surface p-4 shadow-sm"
                style={{ borderLeft: `3px solid ${proj?.color || "rgb(var(--color-text-faint))"}` }}
              >
                {/* The note is the act — it leads. Hours follow, below.
                    The autosave chip sits right here so "did it save?" is
                    answered where the typing happens, not in the header. */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-sm font-semibold truncate">{proj?.name || pid.slice(0, 8)}</div>
                  {editable && idx === 0 && (
                    <SaveIndicator status={saveStatus} error={saveError} lastSavedAt={lastSavedAt} />
                  )}
                </div>
                <Input.TextArea
                  data-ts-note
                  autoSize={{ minRows: 5, maxRows: 14 }}
                  value={cell.note || ""}
                  disabled={!editable}
                  status={editable && !hasNote && isPastOrToday && !dayOff(ds) ? "warning" : undefined}
                  autoFocus={editable && isToday && idx === 0}
                  onBlur={() => {
                    // Blank over a saved log = removal, and removal warns first.
                    if (!cell.note?.trim() && cell.savedNote?.trim()) {
                      modal.confirm({
                        title: "Remove this day's update?",
                        content: "The log for this engagement will be deleted and the day will show as not filled.",
                        okText: "Remove",
                        okButtonProps: { danger: true },
                        onOk: () => setCell(pid, ds, { note: null, savedNote: null, hours: 0, day_type: null }),
                        onCancel: () => setCell(pid, ds, { note: cell.savedNote }),
                      });
                    }
                  }}
                  onKeyDown={(e) => {
                    // Cmd/Ctrl+Enter: next project's note, or the next day
                    // when this was the last one — the 20-second flow.
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      const areas = Array.from(document.querySelectorAll<HTMLTextAreaElement>("textarea[data-ts-note]"));
                      const i = areas.indexOf(e.currentTarget as HTMLTextAreaElement);
                      if (i >= 0 && i < areas.length - 1) areas[i + 1].focus();
                      else onPickDay(selDate.add(1, "day"));
                    }
                  }}
                  onChange={(e) => {
                    const note = e.target.value || null;
                    const patch: Partial<Cell> = { note };
                    if (prefillsState(ds) && note?.trim()) {
                      // The day state (Full/Half) lives on every entry of the
                      // date; the first note defaults the day to Full.
                      const existing = rowIds.map((p) => grid[p]?.[ds]?.day_type).find(Boolean);
                      patch.day_type = (existing as Cell["day_type"]) || "full";
                    }
                    setCell(pid, ds, patch);
                  }}
                  placeholder={"What did you work on? One line per item — like your daily update.\n1. …\n2. …"}
                  aria-label={`Work update for ${proj?.name || "project"} on ${selDate.format("ddd, MMM D")}`}
                />
                {editable && !!cell.note?.trim() && wordCount(cell.note) < MIN_LOG_WORDS && (
                  <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                    {MIN_LOG_WORDS - wordCount(cell.note)} more word{MIN_LOG_WORDS - wordCount(cell.note) === 1 ? "" : "s"} to save — a real update, not a token ({wordCount(cell.note)}/{MIN_LOG_WORDS})
                  </div>
                )}
                {/* Honest diary: a note saved well after the day says so. */}
                {hasNote && cell.savedAt && workingDaysLate(ds, cell.savedAt) >= 3 && (
                  <div className={`mt-1 text-[11px] ${workingDaysLate(ds, cell.savedAt) > 7 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>
                    written {workingDaysLate(ds, cell.savedAt)} working days after this day
                  </div>
                )}

              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between text-sm text-ink-2">
          <span className={dayHasNote(ds) ? "text-emerald-600 dark:text-emerald-400 font-medium" : ""}>
            {dayHasNote(ds) ? "✓ Updated" : "No update yet — the note is what counts"}
            {!dayHasNote(ds) && !dayOff(ds) && isPastOrToday && (
              <Button size="small" type="link" className="!px-1" onClick={() => onApplyLeave(selDate)}>
                Were you away? Apply for leave
              </Button>
            )}
          </span>
          {editable && <span className="hidden md:inline text-xs text-ink-3">⌘/Ctrl + Enter → next</span>}
          {/* A day is Full or Half — nobody bills hours (2026-08-31). */}
          {dayHasNote(ds) ? (
            <Segmented
              size="small"
              disabled={!editable}
              value={dayState(ds) || "full"}
              onChange={(v) => setDayState(ds, v as "full" | "half")}
              options={[
                { label: "Full day", value: "full" },
                { label: "Half day", value: "half" },
              ]}
            />
          ) : (
            <span className="text-xs text-ink-3">Full/Half unlocks with the first note</span>
          )}
        </div>
        {ds >= ATTENDANCE_CUTOVER_ISO && dayState(ds) === "half" && (
          <div className="mt-1 text-[12px] text-amber-600 dark:text-amber-400">
            Half day — counts as 0.5 PL at month-close (LOP when the balance is empty).
          </div>
        )}
      </div>

  );
}

/** Month at a glance: totals + update-ticks per day, weekly status chips.
 *  Read-mostly — clicking a day jumps to it in Today view. */
function MonthView({
  initialMonth, holidayNames, projectById, onPickDay,
}: {
  initialMonth: dayjs.Dayjs;
  holidayNames: Record<string, string>;
  projectById: Map<string, Project>;
  onPickDay: (d: dayjs.Dayjs) => void;
}) {
  const [month, setMonth] = useState(() => initialMonth.startOf("month"));
  const firstMonday = mondayOf(month);
  const lastMonday = mondayOf(month.endOf("month"));
  const weeks: dayjs.Dayjs[] = [];
  for (let w = firstMonday; !w.isAfter(lastMonday, "day"); w = w.add(7, "day")) weeks.push(w);

  const { data, isLoading: monthLoading } = useQuery({
    queryKey: ["my-month", month.format("YYYY-MM")],
    queryFn: () => timesheetApi.list({
      user_id: "me",
      period_start: firstMonday.format("YYYY-MM-DD"),
      period_end: lastMonday.add(6, "day").format("YYYY-MM-DD"),
      limit: 12,
    }),
    retry: false,
    staleTime: 60_000,
  });

  const dayMap = useMemo(() => {
    const m = new Map<string, { hours: number; noted: boolean }>();
    for (const t of data || []) {
      for (const e of t.entries) {
        const cur = m.get(e.date) || { hours: 0, noted: false };
        cur.hours += e.hours;
        cur.noted = cur.noted || !!(e.note && e.note.trim());
        m.set(e.date, cur);
      }
    }
    return m;
  }, [data]);
  const weekStatus = useMemo(
    () => new Map((data || []).map((t) => [t.period_start, t.status])),
    [data],
  );
  // Month summary (this calendar month only): fuels the side panel.
  const monthStats = useMemo(() => {
    let hours = 0;
    const updated = new Set<string>();
    const perProject = new Map<string, number>();
    for (const t of data || []) {
      for (const e of t.entries) {
        const d = dayjs(e.date);
        if (d.month() !== month.month() || d.year() !== month.year()) continue;
        hours += e.hours;
        if (e.note && e.note.trim()) updated.add(e.date);
        if (e.hours > 0) perProject.set(e.project_id, (perProject.get(e.project_id) || 0) + e.hours);
      }
    }
    return { hours, updatedDays: updated.size, perProject };
  }, [data, month]);

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6 lg:items-start">
      <div className="min-w-0">
      <div className="flex items-center gap-3 mb-3">
        <Button size="small" aria-label="Previous month" icon={<LeftOutlined />} onClick={() => setMonth((m) => m.subtract(1, "month"))} />
        <div className="font-semibold text-ink w-40">{month.format("MMMM YYYY")}</div>
        <Button size="small" aria-label="Next month" icon={<RightOutlined />} onClick={() => setMonth((m) => m.add(1, "month"))} />
        <div className="flex-1" />
        <Button size="small" type="text" onClick={() => setMonth(dayjs().startOf("month"))}>This month</Button>
        {/* Legend up top on wide screens — no scrolling past the calendar */}
        <span className="hidden md:inline text-xs text-ink-3 ml-3">
          <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓</span> update written ·{" "}
          <span className="text-amber-500">●</span> hours without an update · click a day to open it
        </span>
      </div>
      <div className="rounded-xl border border-line bg-surface overflow-x-auto">
        <div className="min-w-[560px]">
          <div className="grid grid-cols-[repeat(7,1fr)_84px] border-b border-line bg-surface-2">
            {[...DAY_LABELS, "Week"].map((l) => (
              <div key={l} className="px-2 py-1.5 text-[11px] uppercase tracking-wide text-ink-3 text-center">{l}</div>
            ))}
          </div>
          {weeks.map((w) => {
            const ws = w.format("YYYY-MM-DD");
            const status = weekStatus.get(ws);
            return (
              <div key={ws} className="grid grid-cols-[repeat(7,1fr)_84px] border-b border-line last:border-0">
                {Array.from({ length: 7 }, (_, i) => w.add(i, "day")).map((d, i) => {
                  const ds = d.format("YYYY-MM-DD");
                  const info = dayMap.get(ds);
                  const inMonth = d.month() === month.month();
                  const isToday = d.isSame(dayjs(), "day");
                  const holiday = holidayNames[ds];
                  return (
                    <button
                      key={ds}
                      type="button"
                      onClick={() => onPickDay(d)}
                      title={holiday || undefined}
                      className={`h-20 px-2 py-1.5 text-left align-top border-r border-line last:border-r-0 transition-colors hover:bg-indigo-50/50 dark:hover:bg-indigo-900/25 ${
                        holiday ? "bg-sky-50/60 dark:bg-sky-900/25" : i >= 5 ? "bg-surface-2/60" : ""
                      } ${!inMonth ? "opacity-40" : ""}`}
                    >
                      <div className={`text-xs font-semibold ${isToday ? "text-indigo-600 dark:text-indigo-400" : "text-ink"}`}>
                        {d.format("D")}
                        {info?.noted ? (
                          <span className="text-emerald-600 dark:text-emerald-400 ml-1">✓</span>
                        ) : info && info.hours > 0 && i < 5 && !holiday ? (
                          <span className="text-amber-500 ml-1" title="Hours logged — update missing">●</span>
                        ) : null}
                      </div>
                      {info && info.hours > 0 && (
                        <div className="text-[11px] text-ink-2 tabular-nums">{parseFloat(info.hours.toFixed(2))}h</div>
                      )}
                    </button>
                  );
                })}
                <div className="flex items-center justify-center px-1">
                  {status ? <StatusChip status={status} domain="timesheet" /> : <span className="text-[11px] text-ink-3">—</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-ink-3 mt-2 md:hidden">
        <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓</span> update written ·{" "}
        <span className="text-amber-500">●</span> hours without an update · click any day to open it
      </p>
      {/* AI summary of the whole month's entries. */}
      <MonthSummary month={month.format("YYYY-MM")} />
      </div>

      {/* Month summary panel (desktop) */}
      <div className="hidden lg:block">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="text-sm font-semibold text-ink mb-3">{month.format("MMMM")} at a glance</div>
          <div className="grid grid-cols-2 gap-3">
            <KPITile label="days updated" value={monthStats.updatedDays} loading={monthLoading} />
            <KPITile label="hours logged" value={parseFloat(monthStats.hours.toFixed(1))} loading={monthLoading} />
          </div>
          {monthStats.perProject.size > 0 && (
            <div className="mt-4 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">By project</div>
              {[...monthStats.perProject.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([pid, h]) => {
                  const proj = projectById.get(pid);
                  return (
                    <div key={pid} className="flex items-center gap-2 text-sm">
                      <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: proj?.color || "rgb(var(--color-text-faint))" }} />
                      <span className="flex-1 truncate text-ink">{proj?.name || pid.slice(0, 8)}</span>
                      <span className="text-ink-2 tabular-nums text-xs">{parseFloat(h.toFixed(1))}h</span>
                    </div>
                  );
                })}
            </div>
          )}
          {monthStats.updatedDays === 0 && monthStats.hours === 0 && (
            <p className="text-xs text-ink-3 mt-3 mb-0">
              Nothing logged this month yet — daily updates will fill this in.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function NoteButton({
  note, editable, onSave, context,
}: {
  note: string | null; editable: boolean;
  onSave: (note: string | null) => void; context: string;
}) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(note || "");
  useEffect(() => { setVal(note || ""); }, [note]);
  const hasNote = !!(note && note.trim());
  if (!editable && !hasNote) return <span className="h-[16px]" />;
  return (
    <>
      {hasNote ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Update: ${note}`}
          title={note || ""}
          className="max-w-[96px] truncate text-[11px] leading-5 text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/25 rounded-full px-2 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 focus:outline-none focus:ring-2 focus:ring-indigo-300 dark:focus:ring-indigo-700"
        >
          {note}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Add update for ${context}`}
          // The REQUIRED field on a daily-first surface — it must not be the
          // least visible thing in the cell next to the optional hours input.
          className="inline-flex items-center gap-1 text-[11px] leading-5 text-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/25 rounded-full px-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300 dark:focus:ring-indigo-700"
        >
          <MessageOutlined style={{ fontSize: 11 }} /> update
        </button>
      )}
      <Modal
        open={open}
        title={`Update — ${context}`}
        onCancel={() => { setVal(note || ""); setOpen(false); }}
        onOk={() => {
          const v = val.trim();
          if (!v && hasNote) {
            // Blank over a saved log = removal, and removal warns first.
            AntModal.confirm({
              title: "Remove this day's update?",
              content: "The log will be deleted and the day will show as not filled.",
              okText: "Remove",
              okButtonProps: { danger: true },
              onOk: () => { onSave(null); setOpen(false); },
            });
            return;
          }
          if (v && wordCount(v) < MIN_LOG_WORDS) {
            AntModal.warning({
              title: "A little more detail",
              content: `Day logs need at least ${MIN_LOG_WORDS} words — this one has ${wordCount(v)}.`,
            });
            return;
          }
          onSave(v || null); setOpen(false);
        }}
        okText="Save update"
        okButtonProps={{ disabled: !editable || (!val.trim() && !note) }}
        destroyOnHidden
      >
        <Input.TextArea
          rows={4} value={val} onChange={(e) => setVal(e.target.value)}
          disabled={!editable}
          autoFocus
          placeholder="What did you do? (A note with 0 hours is kept — useful for blocked days.)"
        />
      </Modal>
    </>
  );
}

// Diff renderer + step labels live in ./_history (shared with the team
// drawer and the My History page).
