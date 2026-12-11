"use client";

/** The Notification Studio's panels.
 *
 *  Each is its own page under settings/notifications/* (header pills), but
 *  they stay in one module: they share TemplateEditor, Field and the same
 *  admin API client, and splitting them into five files would duplicate more
 *  than it separates.
 */

/**
 * Notifications & Email — the Notification Studio.
 *
 * Tab 1 (everyone):  My notifications — per-user in-app + email (instant/digest/off).
 * Tabs 2–5 (admin):  Org matrix (channels, recipients, timing per kind),
 *                    Email templates (edit / preview / test-send / reset),
 *                    Email log (the outbox, with retry),
 *                    Suppressions (bounce/complaint list).
 *
 * Default-first: everything works untouched; every customization shows a
 * "Customized" tag and offers reset-to-default.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  Alert, App, Button, Descriptions, Drawer, Input, InputNumber, Popconfirm,
  Select, Switch, Table, Tag, Timeline, Tooltip,
  Segmented,
  Skeleton,
} from "antd";
import { LockOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  notificationsAdminApi, type KindRow, type OutboxRow, type SuppressionRow,
  type TemplateFields, type TemplatePayload,
} from "@/lib/notificationsAdmin";
import { StatusChip, SkeletonRows } from "@/components/ui";
import { timeAgo, formatDateTime } from "@/lib/datetime";

interface Me { id: string; profile_name?: string | null }

interface PrefValue { in_app: boolean; email: boolean; email_mode?: string }
interface CatalogueEntry { kind: string; group: string; label: string }
interface PrefsResponse { catalogue: CatalogueEntry[]; prefs: Record<string, PrefValue> }


export function MyPrefs() {
  const { message } = App.useApp();
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["notification-prefs"],
    queryFn: () => api.get<PrefsResponse>("/notifications/preferences"),
  });
  const [local, setLocal] = useState<Record<string, PrefValue>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => { if (data?.prefs) setLocal(data.prefs); }, [data?.prefs]);

  function schedule(next: Record<string, PrefValue>) {
    setSaved("saving");
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        await api.patch("/notifications/preferences", { prefs: next });
        setSaved("saved");
        refetch();
        setTimeout(() => setSaved("idle"), 1500);
      } catch (e) {
        message.error((e as Error).message || "Failed to save");
        // Resync from the server so the switches show what is actually
        // saved, rather than staying flipped over a write that never landed.
        setSaved("error");
        refetch();
      }
    }, 500);
  }

  function patch(kind: string, changes: Partial<PrefValue>) {
    setLocal((prev) => {
      const cur = prev[kind] || { in_app: true, email: true, email_mode: "instant" };
      const next = { ...prev, [kind]: { ...cur, ...changes } };
      schedule(next);
      return next;
    });
  }

  const [q, setQ] = useState("");
  const grouped = useMemo(() => {
    const groups: { name: string; entries: CatalogueEntry[] }[] = [];
    const idx = new Map<string, number>();
    const needle = q.trim().toLowerCase();
    for (const c of data?.catalogue || []) {
      if (needle && !c.label.toLowerCase().includes(needle)) continue;
      if (!idx.has(c.group)) { idx.set(c.group, groups.length); groups.push({ name: c.group, entries: [] }); }
      groups[idx.get(c.group)!].entries.push(c);
    }
    // Timesheets first — the pilot module leads.
    groups.sort((a, b) => (a.name === "Timesheets" ? -1 : b.name === "Timesheets" ? 1 : 0));
    return groups;
  }, [data?.catalogue, q]);

  if (isLoading || !data) return <SkeletonRows rows={8} cols={3} />;

  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <Input.Search
          allowClear
          size="small"
          placeholder="Find an event…"
          onChange={(e) => setQ(e.target.value)}
          style={{ width: 220 }}
        />
        <div className="flex-1" />
        <span className="text-[11px] text-ink-3">
          {saved === "idle" ? "Auto-saves"
            : saved === "saving" ? "Saving…"
            : saved === "error" ? <span className="text-red-500">Couldn&apos;t save — showing what&apos;s stored</span>
            : "Saved ✓"}
        </span>
      </div>
      {/* Two columns via CSS multi-column so a group is never split across
          them — each section stays whole and the page reads down, then over. */}
      <div className="lg:[column-count:2] lg:[column-gap:1.25rem]">
        {grouped.map((g) => (
          <section key={g.name} className="mb-5 break-inside-avoid [-webkit-column-break-inside:avoid]">
            <div className="flex items-baseline gap-3 mb-2 px-1">
              <h2 className="text-[11px] uppercase tracking-wider font-semibold text-ink-2">{g.name}</h2>
              <span className="flex-1" />
              <span className="text-[10px] uppercase tracking-wider text-ink-3">In-app</span>
              <Tooltip title="Instant = one email per event · Digest = bundled into one morning email (8:30 IST) · Off = in-app only">
                <span className="text-[10px] uppercase tracking-wider text-ink-3 underline decoration-dotted cursor-help w-[186px] text-center">
                  Email
                </span>
              </Tooltip>
            </div>
            <div className="rounded-xl border border-line/70 bg-surface divide-y divide-line">
              {g.entries.map((e) => {
                const v = local[e.kind] || { in_app: true, email: true, email_mode: "instant" };
                return (
                  <div key={e.kind} className="grid grid-cols-[1fr_44px_auto] gap-2 items-center px-3 py-2">
                    <div className="text-sm text-ink">{e.label}</div>
                    <div className="flex justify-center">
                      <Switch size="small" checked={v.in_app} onChange={(c) => patch(e.kind, { in_app: c })} />
                    </div>
                    {/* Three fixed choices: a Segmented shows the current one
                        at a glance and costs one click, not open-then-pick —
                        and the column becomes scannable. */}
                    <Segmented
                      size="small"
                      value={v.email_mode || (v.email ? "instant" : "off")}
                      options={[
                        { label: "Instant", value: "instant" },
                        { label: "Digest", value: "digest" },
                        { label: "Off", value: "off" },
                      ]}
                      onChange={(mode) => patch(e.kind, { email_mode: mode as string, email: mode !== "off" })}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <p className="text-xs text-ink-3 mt-4">
        Daily digest bundles a kind's emails into one message each morning (8:30 IST).
      </p>
    </div>
  );
}

// ─── Tab 2: org-level matrix ────────────────────────────────────────────────

const PARTY_LABELS: Record<string, string> = {
  employee: "Employee", approver: "Approver", line_manager: "Line manager",
  secondary_manager: "Secondary manager", resource_managers: "Resource managers",
  managers: "Managers", hr: "HR",
  recruiter: "Recruiter", co_recruiters: "Co-recruiters",
  account_manager: "Account manager", recruiters: "All recruiters",
  actor: "Person who ran it", admins: "Admins", creator: "Created by",
};

/** Section headings: "jds" and "dept_wall" are internal module keys, not
 *  something to show a person. */
const MODULE_LABELS: Record<string, string> = {
  timesheets: "Timesheets", leaves: "Leave", jds: "Requirements",
  leads: "Leads", tasks: "Tasks", meetings: "Meetings", lms: "Learning",
  onboarding: "Onboarding", bench: "Bench", dept_wall: "Team space",
  discussions: "Discussions", resume_analyzer: "Resume analyser",
  candidates: "Candidates", mocks: "Mock interviews", tickets: "Tickets",
  reports: "Reports", system: "System", users: "Accounts",
};

export function OrgMatrix() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["notif-admin-settings"],
    queryFn: () => notificationsAdminApi.listSettings(),
  });

  async function save(kind: string, body: Record<string, unknown>) {
    try {
      await notificationsAdminApi.putSettings(kind, body);
      qc.invalidateQueries({ queryKey: ["notif-admin-settings"] });
    } catch (e) {
      message.error((e as Error).message);
    }
  }
  async function reset(kind: string) {
    await notificationsAdminApi.resetSettings(kind);
    qc.invalidateQueries({ queryKey: ["notif-admin-settings"] });
    message.success("Reset to defaults");
  }

  const [q, setQ] = useState("");
  const grouped = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const kinds = (data?.kinds || []).filter(
      (k) => !needle || k.label.toLowerCase().includes(needle) || k.kind.includes(needle),
    );
    const mods: { name: string; rows: KindRow[] }[] = [];
    const idx = new Map<string, number>();
    for (const k of kinds) {
      if (!idx.has(k.module)) { idx.set(k.module, mods.length); mods.push({ name: k.module, rows: [] }); }
      mods[idx.get(k.module)!].rows.push(k);
    }
    mods.sort((a, b) => (a.name === "timesheets" ? -1 : b.name === "timesheets" ? 1 : a.name.localeCompare(b.name)));
    return mods;
  }, [data?.kinds, q]);

  if (isLoading || !data) return <SkeletonRows rows={10} cols={3} />;

  return (
    <div className="space-y-6">
      {/* The matrix has the most rows of the five pages and was the only one
          without a way to find anything. */}
      <Input.Search
        allowClear size="small" placeholder="Find an event…"
        onChange={(e) => setQ(e.target.value)} style={{ width: 240 }}
      />
      {grouped.length === 0 && (
        <div className="text-sm text-ink-3">No events match.</div>
      )}
      {grouped.map((mod) => (
        <section key={mod.name}>
          <h2 className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-2 px-1">
            {MODULE_LABELS[mod.name] || mod.name.replace(/_/g, " ")}
          </h2>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
            {mod.rows.map((k) => {
              const legalParties = Array.from(new Set([...k.default_parties, ...k.optional_parties]));
              return (
                /* A card per event, two per row. The previous full-width row
                   stranded the switches at the far edge — metres from the
                   label they belonged to. */
                <div key={k.kind} className="rounded-xl border border-line/70 bg-surface px-3.5 py-3 space-y-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-medium text-ink">{k.label}</span>
                      {/* Only the exceptions get a tag — "Default" was on
                          nearly every row and told you nothing. */}
                      {k.customized && (
                        <Tooltip title="Edited from the shipped default">
                          <Tag color="gold" className="!mr-0">Customized</Tag>
                        </Tooltip>
                      )}
                      {k.editable === false && (
                        <Tooltip title="This email's copy is fixed — you can preview it, but not edit it here">
                          <LockOutlined className="!text-[11px] text-ink-3" />
                        </Tooltip>
                      )}
                      {k.customized && (
                        <Popconfirm title="Reset this kind to defaults?" onConfirm={() => reset(k.kind)}>
                          <Button size="small" type="link" className="!px-0 !h-auto">Reset</Button>
                        </Popconfirm>
                      )}
                    </div>
                    {k.description && <div className="text-xs text-ink-2 mt-0.5">{k.description}</div>}
                  </div>

                  {/* Switches inline, beside their own labels — close to the
                      event they belong to instead of at the page edge. */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <Switch size="small" checked={k.effective.enabled} onChange={(c) => save(k.kind, { enabled: c })} />
                      <Tooltip title="Turn this event off entirely — no in-app, no email">
                        <span className="text-[11px] text-ink-2 underline decoration-dotted">On</span>
                      </Tooltip>
                    </label>
                    <label className={`flex items-center gap-1.5 cursor-pointer ${k.effective.enabled ? "" : "opacity-40 pointer-events-none"}`}>
                      <Switch size="small" checked={k.effective.in_app} onChange={(c) => save(k.kind, { in_app_enabled: c })} />
                      <span className="text-[11px] text-ink-2">In-app</span>
                    </label>
                    <label className={`flex items-center gap-1.5 cursor-pointer ${k.effective.enabled ? "" : "opacity-40 pointer-events-none"}`}>
                      <Switch size="small" checked={k.effective.email} onChange={(c) => save(k.kind, { email_enabled: c })} />
                      <span className="text-[11px] text-ink-2">Email</span>
                    </label>
                  </div>

                  <div className="min-w-0 space-y-2">
                  {legalParties.length > 0 && (
                    <div className={`flex flex-wrap items-center gap-1 ${k.effective.enabled ? "" : "opacity-40 pointer-events-none"}`}>
                      <span className="text-[11px] text-ink-3 mr-1">Recipients:</span>
                      {legalParties.map((p) => {
                        const on = k.effective.parties.includes(p);
                        return (
                          <Tooltip key={p} title={on ? "Receiving — click to remove" : "Not receiving — click to add"}>
                            <Tag.CheckableTag
                              checked={on}
                              className={on
                                ? ""
                                : "!border !border-dashed !border-line !text-ink-2 hover:!text-indigo-600 hover:!border-indigo-300"}
                              onChange={(checked) => {
                                const next = checked
                                  ? [...k.effective.parties, p]
                                  : k.effective.parties.filter((x) => x !== p);
                                save(k.kind, { parties: next });
                              }}
                            >
                              {PARTY_LABELS[p] || p}
                            </Tag.CheckableTag>
                          </Tooltip>
                        );
                      })}
                    </div>
                  )}
                  {k.curated && (k.effective.batch_minutes > 0 || k.effective.escalate_after_hours != null) && (
                    <div className={`flex flex-wrap items-center gap-4 text-[12px] text-ink-2 ${k.effective.enabled ? "" : "opacity-40 pointer-events-none"}`}>
                      {k.effective.batch_minutes > 0 && (
                        <span>
                          <Tooltip title="Similar emails within this window are bundled into one message">
                            <span className="underline decoration-dotted cursor-help">Batch window</span>
                          </Tooltip>{" "}
                          <InputNumber
                            size="small" min={0} max={120} value={k.effective.batch_minutes}
                            onChange={(v) => v != null && save(k.kind, { batch_minutes: v })}
                            style={{ width: 64 }}
                          /> min
                        </span>
                      )}
                      {k.effective.escalate_after_hours != null && (
                        <span>
                          <Tooltip title="If still unactioned after this many hours, the approver is re-nudged on the cadence below">
                            <span className="underline decoration-dotted cursor-help">Escalate after</span>
                          </Tooltip>{" "}
                          <InputNumber
                            size="small" min={1} max={168} value={k.effective.escalate_after_hours}
                            onChange={(v) => v != null && save(k.kind, { escalate_after_hours: v })}
                            style={{ width: 64 }}
                          /> h, re-nudge every{" "}
                          <InputNumber
                            size="small" min={1} max={168} value={k.effective.renudge_hours ?? 24}
                            onChange={(v) => v != null && save(k.kind, { renudge_hours: v })}
                            style={{ width: 64 }}
                          /> h
                        </span>
                      )}
                    </div>
                  )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

// ─── Tab 3: email templates ─────────────────────────────────────────────────

/** Twelve modules is too many tabs, so related ones share a category. The
 *  order runs busiest-first — Requirements and Timesheets are most of the
 *  traffic — and "Everything else" catches modules with one or two kinds
 *  rather than giving each its own near-empty tab. */
const TEMPLATE_CATEGORIES: { key: string; label: string; modules: string[] }[] = [
  { key: "all", label: "All", modules: [] },
  { key: "hiring", label: "Hiring", modules: ["jds", "candidates", "resume_analyzer", "mocks"] },
  { key: "time", label: "Time & leave", modules: ["timesheets", "leaves"] },
  { key: "sales", label: "Sales", modules: ["leads"] },
  { key: "people", label: "People", modules: ["onboarding", "users", "bench", "dept_wall"] },
  { key: "work", label: "Work", modules: ["tasks", "meetings", "discussions", "lms"] },
  { key: "system", label: "System", modules: ["reports", "system", "tickets"] },
];

export function TemplatesTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["notif-admin-settings"],
    queryFn: () => notificationsAdminApi.listSettings(),
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [view, setView] = useState<"list" | "gallery">("list");
  const [galleryDark, setGalleryDark] = useState(false);

  // The wall renders every email server-side in one call (~0.5 MB) — fetched
  // only when the gallery is opened, then cached for the session.
  const { data: gallery, isLoading: galleryLoading } = useQuery({
    queryKey: ["notif-templates-gallery"],
    queryFn: () => notificationsAdminApi.templatesGallery(),
    enabled: view === "gallery",
    staleTime: 5 * 60_000,
  });

  const curated = useMemo(
    () => (data?.kinds || []).filter((k) => k.curated),
    [data?.kinds],
  );

  // Counts sit on the tabs, so an empty category is obvious before you click.
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of TEMPLATE_CATEGORIES) {
      m.set(c.key, c.key === "all"
        ? curated.length
        : curated.filter((k) => c.modules.includes(k.module)).length);
    }
    return m;
  }, [curated]);

  const visible = useMemo(() => {
    const cdef = TEMPLATE_CATEGORIES.find((c) => c.key === cat);
    const needle = q.trim().toLowerCase();
    return curated.filter((k) => {
      if (cdef && cdef.key !== "all" && !cdef.modules.includes(k.module)) return false;
      if (onlyCustom && !k.customized) return false;
      if (needle && !(`${k.label} ${k.description ?? ""}`.toLowerCase().includes(needle))) return false;
      return true;
    });
  }, [curated, cat, q, onlyCustom]);

  if (isLoading || !data) return <SkeletonRows rows={8} cols={3} />;

  return (
    <div>
      {/* A filter, not tabs — nothing switches panels, the grid below just
          re-filters. Segmented is the house idiom and joins the row of
          filters instead of floating above them as a fake tab bar. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Segmented
          size="small"
          value={cat}
          onChange={(v) => setCat(v as string)}
          options={TEMPLATE_CATEGORIES.filter((c) => (counts.get(c.key) ?? 0) > 0).map((c) => ({
            value: c.key,
            label: (
              <span className="inline-flex items-center gap-1.5">
                {c.label}
                <span className="text-[11px] text-ink-3 tabular-nums">{counts.get(c.key)}</span>
              </span>
            ),
          }))}
        />
        <Input.Search
          allowClear size="small" placeholder="Find a template…"
          onChange={(e) => setQ(e.target.value)} style={{ width: 240 }}
        />
        <Tag.CheckableTag
          checked={onlyCustom}
          onChange={setOnlyCustom}
          className={`!m-0 !px-2.5 !py-0.5 border ${onlyCustom ? "" : "!border-dashed !border-line !text-ink-2"}`}
        >
          Customized only
        </Tag.CheckableTag>
        <Segmented
          size="small"
          value={view}
          onChange={(v) => setView(v as "list" | "gallery")}
          options={[{ label: "List", value: "list" }, { label: "Gallery", value: "gallery" }]}
        />
        {view === "gallery" && (
          <Segmented
            size="small"
            value={galleryDark ? "dark" : "light"}
            onChange={(v) => setGalleryDark(v === "dark")}
            options={[{ label: "Light", value: "light" }, { label: "Dark", value: "dark" }]}
          />
        )}
        <span className="flex-1" />
        <span className="text-[11px] text-ink-3 tabular-nums">
          {visible.length} of {curated.length}
        </span>
      </div>
      {view === "gallery" ? (
        galleryLoading || !gallery ? (
          <Skeleton active paragraph={{ rows: 8 }} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4">
            {visible.map((k) => {
              const card = gallery.find((g) => g.kind === k.kind);
              if (!card) return null;
              return (
                <div key={k.kind} className="rounded-xl border border-line/70 bg-surface overflow-hidden">
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-line">
                    <span className="text-sm font-medium text-ink truncate">{k.label}</span>
                    {card.audience !== "internal" && <Tag className="!mr-0 !text-[10px]">{card.audience}</Tag>}
                    <TemplateStatusTag customized={k.customized} />
                    <span className="flex-1" />
                    <Button size="small" onClick={() => setEditing(k.kind)}>Edit</Button>
                  </div>
                  {card.error ? (
                    <div className="p-4 text-xs text-red-600 dark:text-red-400">Failed to render: {card.error}</div>
                  ) : (
                    <>
                      <div className="px-3 py-1.5 text-xs text-ink-2 truncate border-b border-line">
                        {card.subject}
                      </div>
                      <iframe
                        title={k.label}
                        sandbox=""
                        srcDoc={galleryDark
                          ? card.html!.replaceAll("@media (prefers-color-scheme: dark)", "@media all")
                          : card.html}
                        className="w-full bg-surface"
                        style={{ height: 420, border: 0 }}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-ink-2">
          No templates match.
        </div>
      ) : (
      /* A grid, not multi-column: divide-y borders break badly at a column
         seam, and each row is self-contained anyway. */
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        {visible.map((k) => (
          <div
            key={k.kind}
            onClick={() => setEditing(k.kind)}
            className="flex items-center gap-3 px-4 py-3 rounded-xl border border-line/70 bg-surface cursor-pointer hover:border-line hover:bg-surface-2 transition-colors"
          >
            <div className="flex-1 min-w-0">
              <span className="text-sm font-medium text-ink">{k.label}</span>
              <div className="text-xs text-ink-2">{k.description}</div>
            </div>
            <TemplateStatusTag customized={k.customized} />
            <Button size="small" onClick={() => setEditing(k.kind)}>Edit</Button>
          </div>
        ))}
      </div>
      )}
      <TemplateEditor kind={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function TemplateStatusTag({ customized }: { customized: boolean }) {
  // No query: the list payload already says whether a kind is customized —
  // fetching all ~66 templates on mount just to decide a tag was an N+1.
  // Only the exception is worth marking. "Default" on 60 of 66 rows is noise
  // that makes the handful of edited ones harder to spot.
  if (!customized) return null;
  return (
    <Tooltip title="Edited from the shipped default">
      <Tag color="gold" className="!mr-0">Customized</Tag>
    </Tooltip>
  );
}

function TemplateEditor({ kind, onClose }: { kind: string | null; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const open = !!kind;
  const { data } = useQuery({
    queryKey: ["notif-template", kind],
    queryFn: () => notificationsAdminApi.getTemplate(kind!),
    enabled: open,
  });
  const [fields, setFields] = useState<TemplateFields>({});
  const [preview, setPreview] = useState<{ subject: string; html: string; audience?: string } | null>(null);
  const [previewDark, setPreviewDark] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setFields({
        subject_tmpl: data.effective.subject_tmpl, heading_tmpl: data.effective.heading_tmpl,
        lead_tmpl: data.effective.lead_tmpl, note_label: data.effective.note_label,
        cta_label: data.effective.cta_label,
      });
      setPreview(null);
    }
  }, [data]);

  // Live preview — renders on open and re-renders as you type (debounced).
  // A broken placeholder mid-keystroke keeps the last good render.
  useEffect(() => {
    if (!open || !data) return;
    const t = window.setTimeout(async () => {
      try {
        const p = await notificationsAdminApi.previewTemplate(kind!, fields);
        setPreview(p);
      } catch { /* keep the last good preview while typing */ }
    }, 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data, kind, JSON.stringify(fields)]);

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    try { await fn(); } catch (e) { message.error((e as Error).message); } finally { setBusy(null); }
  }

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["notif-template", kind] });
    qc.invalidateQueries({ queryKey: ["notif-template-versions", kind] });
  };

  // Previous wordings, so an edit that made things worse is recoverable.
  const { data: versions } = useQuery({
    queryKey: ["notif-template-versions", kind],
    queryFn: () => notificationsAdminApi.templateVersions(kind!),
    enabled: open && !!kind && data?.editable !== false,
  });

  return (
    <Drawer open={open} onClose={onClose} width={860} title={data ? `Email template — ${data.label}` : "Email template"}>
      {!data ? <SkeletonRows rows={6} cols={2} /> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            {/* Read-only kinds still preview — you can see exactly what goes
                out, you just can't reword it here. */}
            {data.editable === false && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 px-3 py-2.5">
                <div className="text-sm font-medium text-amber-900 dark:text-amber-200">This email isn&apos;t editable here</div>
                <div className="text-xs text-amber-800 dark:text-amber-200 mt-0.5">
                  {data.not_editable_reason || "Its copy lives in code."} The preview on the right is
                  exactly what recipients receive.
                </div>
              </div>
            )}
            <Field label="Subject">
              <Input value={fields.subject_tmpl || ""} onChange={(e) => setFields((f) => ({ ...f, subject_tmpl: e.target.value }))} disabled={data.editable === false} />
            </Field>
            <Field label="Heading">
              <Input value={fields.heading_tmpl || ""} onChange={(e) => setFields((f) => ({ ...f, heading_tmpl: e.target.value }))} disabled={data.editable === false} />
            </Field>
            <Field label="Lead paragraph">
              <Input.TextArea rows={3} value={fields.lead_tmpl || ""} onChange={(e) => setFields((f) => ({ ...f, lead_tmpl: e.target.value }))} disabled={data.editable === false} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Note label">
                <Input value={fields.note_label || ""} onChange={(e) => setFields((f) => ({ ...f, note_label: e.target.value }))} disabled={data.editable === false} />
              </Field>
              <Field label="Button label">
                <Input value={fields.cta_label || ""} onChange={(e) => setFields((f) => ({ ...f, cta_label: e.target.value }))} disabled={data.editable === false} />
              </Field>
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-wider text-ink-3 mb-1">Placeholders — click to copy</div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(data.placeholders).map(([name, desc]) => (
                  <Tooltip
                    key={name}
                    title={
                      <>
                        {desc}
                        {data.placeholder_samples?.[name] && (
                          <div className="mt-1 opacity-80">
                            Renders as: {data.placeholder_samples[name]}
                          </div>
                        )}
                      </>
                    }
                  >
                    <Tag
                      className="cursor-pointer"
                      onClick={() => {
                        navigator.clipboard?.writeText(`{{ ${name} }}`);
                        message.success(`{{ ${name} }} copied`);
                      }}
                    >
                      {`{{ ${name} }}`}
                    </Tag>
                  </Tooltip>
                ))}
              </div>
            </div>

            <div className={`flex flex-wrap gap-2 pt-2 ${data.editable === false ? "hidden" : ""}`}>
              <Button
                type="primary"
                loading={busy === "save"}
                onClick={() => run("save", async () => {
                  const res = await notificationsAdminApi.putTemplate(kind!, fields);
                  refresh();
                  const gone = res?.dropped_placeholders ?? [];
                  if (gone.length) {
                    // Saved, but say so loudly: a missing value renders as
                    // blank, so nothing else would ever complain.
                    message.warning({
                      content: `Saved — but ${gone.map((g) => `{{ ${g} }}`).join(", ")} `
                        + `${gone.length === 1 ? "is" : "are"} no longer in the copy.`,
                      duration: 6,
                    });
                  } else {
                    message.success("Template saved");
                  }
                })}
              >
                Save
              </Button>
              <Button
                loading={busy === "test"}
                onClick={() => run("test", async () => {
                  const r = await notificationsAdminApi.testSendTemplate(kind!, fields);
                  // The server says whether it actually queued — a 200 with
                  // queued:false ("your address is suppressed") used to toast
                  // green and leave the admin waiting for mail that will
                  // never come.
                  if (r.queued) {
                    message.success(`Test queued to ${r.to} — arrives within a minute`);
                  } else {
                    message.warning(r.note || `Not sent — ${r.to} can't receive test mail right now`, 6);
                  }
                })}
              >
                Send test to me
              </Button>
              <div className="flex-1" />
              <Popconfirm
                title="Reset to the default template?"
                onConfirm={() => run("reset", async () => {
                  await notificationsAdminApi.resetTemplate(kind!);
                  refresh();
                  message.success("Reset to default");
                })}
              >
                <Button danger type="text" loading={busy === "reset"}>Reset to default</Button>
              </Popconfirm>
            </div>

            {(versions?.length ?? 0) > 0 && (
              <div className="pt-3 border-t border-line">
                <div className="text-[11px] uppercase tracking-wider text-ink-3 mb-1.5">
                  Previous versions
                </div>
                <div className="max-h-56 overflow-auto pt-1">
                  <Timeline
                    items={versions!.map((v) => ({
                      key: v.id,
                      color: "gray",
                      children: (
                        <div className="text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-ink-2">
                              {dayjs(v.created_at).format("MMM D, HH:mm")}
                              {v.replaced_by_name ? ` · replaced by ${v.replaced_by_name}` : ""}
                            </span>
                            <span className="flex-1" />
                            <Popconfirm
                              title="Restore this version?"
                              description="The current text is kept in history, so you can undo this too."
                              onConfirm={() => run("restore", async () => {
                                await notificationsAdminApi.restoreTemplateVersion(kind!, v.id);
                                refresh();
                                message.success("Version restored");
                              })}
                            >
                              <Button size="small" type="link" className="!px-0">Restore</Button>
                            </Popconfirm>
                          </div>
                          {v.heading_tmpl && <div className="text-ink mt-0.5 truncate">{v.heading_tmpl}</div>}
                          {v.lead_tmpl && <div className="text-ink-3 truncate">{v.lead_tmpl}</div>}
                        </div>
                      ),
                    }))}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="lg:sticky lg:top-0">
            <div className="flex items-center gap-2 mb-1">
              <div className="text-[11px] uppercase tracking-wider text-ink-3">
                Live preview — sample data, updates as you type
              </div>
              {/* Who this email is written for — the footer and greeting the
                  admin sees here are the ones that audience actually gets. */}
              {preview?.audience && preview.audience !== "internal" && (
                <Tag className="!mr-0 !text-[10px]">{preview.audience}</Tag>
              )}
              <span className="flex-1" />
              <Segmented
                size="small"
                value={previewDark ? "dark" : "light"}
                onChange={(v) => setPreviewDark(v === "dark")}
                options={[{ label: "Light", value: "light" }, { label: "Dark", value: "dark" }]}
              />
            </div>
            {preview ? (
              <>
                <div className="text-sm mb-2">
                  <span className="text-ink-3">Subject:</span> <b>{preview.subject}</b>
                </div>
                <iframe
                  title="Email preview"
                  sandbox=""
                  srcDoc={previewDark
                    /* The email's dark styles sit behind prefers-color-scheme,
                       which an iframe inherits from the OS — forcing the media
                       query on is the only way to preview the other theme. */
                    ? preview.html.replaceAll("@media (prefers-color-scheme: dark)", "@media all")
                    : preview.html}
                  className="w-full border border-line rounded-lg bg-surface"
                  style={{ height: 520 }}
                />
              </>
            ) : (
              <div className="border border-dashed border-line rounded-lg bg-surface-2/50 flex items-center justify-center" style={{ height: 520 }}>
                <div className="p-6"><SkeletonRows rows={8} cols={1} /></div>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-ink-3 mb-1">{label}</div>
      {children}
    </div>
  );
}

// ─── Tab 4: email log ───────────────────────────────────────────────────────

const OUTBOX_STATUSES = ["pending", "sent", "failed", "skipped", "suppressed"];
const OUTBOX_STATUS_LABEL: Record<string, string> = {
  pending: "Pending", sent: "Sent", failed: "Failed",
  skipped: "Skipped (setting/allowlist)", suppressed: "Suppressed (unsubscribed/bounced)",
};
const STATUS_TONE: Record<string, "success" | "info" | "danger" | "neutral" | "warning"> = {
  sent: "success", pending: "info", failed: "danger", skipped: "neutral", suppressed: "warning",
};

export function OutboxTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [status, setStatus] = useState<string | undefined>();
  const [kindF, setKindF] = useState<string | undefined>();
  const [recipient, setRecipient] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const { data: settings } = useQuery({
    queryKey: ["notif-admin-settings"],
    queryFn: () => notificationsAdminApi.listSettings(),
  });
  const { data, isLoading } = useQuery({
    queryKey: ["notif-outbox", status, kindF, recipient, page],
    queryFn: () => notificationsAdminApi.listOutbox({
      status, kind: kindF, recipient, limit: 25, offset: (page - 1) * 25,
    }),
  });
  const { data: detail } = useQuery({
    queryKey: ["notif-outbox-row", openId],
    queryFn: () => notificationsAdminApi.getOutboxRow(openId!),
    enabled: !!openId,
  });
  // Human labels for kind slugs (registry labels; slug stays as tooltip).
  const kindLabels = useMemo(
    () => new Map((settings?.kinds || []).map((k) => [k.kind, k.label])),
    [settings?.kinds],
  );

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3">
        <Select allowClear placeholder="Status" value={status} style={{ width: 140 }}
          options={OUTBOX_STATUSES.map((s) => ({ value: s, label: OUTBOX_STATUS_LABEL[s] || s }))}
          onChange={(v) => { setStatus(v); setPage(1); }} />
        <Select allowClear showSearch placeholder="Kind" value={kindF} style={{ width: 240 }}
          optionFilterProp="label"
          options={(settings?.kinds || []).map((k) => ({ value: k.kind, label: k.label }))}
          onChange={(v) => { setKindF(v); setPage(1); }} />
        <Input.Search placeholder="Recipient…" allowClear style={{ width: 220 }}
          onSearch={(v) => { setRecipient(v); setPage(1); }} />
      </div>
      <Table<OutboxRow>
        rowKey="id"
        size="small"
        loading={isLoading}
        dataSource={data?.rows || []}
        locale={{ emptyText: "No emails match — every send attempt the system makes is recorded here." }}
        pagination={{ current: page, pageSize: 25, total: data?.total || 0, onChange: setPage, showSizeChanger: false }}
        onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: "pointer" } })}
        columns={[
          {
            title: "When", dataIndex: "created_at", width: 110,
            render: (d: string) => <Tooltip title={formatDateTime(d)}><span>{timeAgo(d)}</span></Tooltip>,
          },
          {
            title: "Kind", dataIndex: "kind", width: 200, ellipsis: true,
            render: (kind: string) => (
              <Tooltip title={kind}>
                <span>{kindLabels.get(kind) || kind.replace(/_/g, " ")}</span>
              </Tooltip>
            ),
          },
          { title: "Recipient", dataIndex: "recipient", width: 220, ellipsis: true },
          { title: "Subject", dataIndex: "subject", ellipsis: true },
          {
            title: "Status", dataIndex: "status", width: 190,
            render: (s: string, r) => (
              <div>
                <StatusChip status={s} tone={STATUS_TONE[s] || "neutral"} />
                {r.is_digest && <Tag className="!ml-1">digest</Tag>}
                {/* The whole point of this page is "why didn't it go out" —
                    the reason was fetched and then only shown one drawer-click
                    at a time. Undelivered rows now answer in the list. */}
                {s !== "sent" && s !== "pending" && r.last_error && (
                  <Tooltip title={r.last_error}>
                    <div className="text-[11px] text-ink-2 truncate max-w-[170px]">
                      {r.last_error}
                    </div>
                  </Tooltip>
                )}
              </div>
            ),
          },
        ]}
      />
      <Drawer open={!!openId} onClose={() => setOpenId(null)} width={720} title={detail?.subject || "Email"}>
        {detail && (
          <div className="space-y-3">
            <Descriptions
              size="small"
              column={1}
              items={[
                { key: "to", label: "To", children: detail.recipient },
                {
                  key: "kind", label: "Kind",
                  children: (
                    <>
                      {kindLabels.get(detail.kind) || detail.kind.replace(/_/g, " ")}{" "}
                      <StatusChip status={detail.status} tone={STATUS_TONE[detail.status] || "neutral"} />
                    </>
                  ),
                },
                { key: "created", label: "Created", children: formatDateTime(detail.created_at) },
                ...(detail.sent_at
                  ? [{ key: "sent", label: "Sent", children: formatDateTime(detail.sent_at) }]
                  : []),
                ...(detail.last_error
                  ? [{
                      key: "err", label: "Error",
                      children: (
                        <span className="text-red-600 dark:text-red-400">
                          {detail.last_error} (attempt {detail.attempts})
                        </span>
                      ),
                    }]
                  : []),
                ...(detail.ses_message_id
                  ? [{
                      key: "ses", label: "SES id",
                      children: <span className="text-ink-3 text-xs">{detail.ses_message_id}</span>,
                    }]
                  : []),
              ]}
            />
            {["failed", "skipped"].includes(detail.status) && (
              <Button
                type="primary"
                loading={retrying}
                onClick={async () => {
                  if (retrying) return;
                  setRetrying(true);
                  try {
                    await notificationsAdminApi.retryOutboxRow(detail.id);
                    message.success("Re-queued — the drain retries within a minute");
                    qc.invalidateQueries({ queryKey: ["notif-outbox"] });
                    qc.invalidateQueries({ queryKey: ["notif-outbox-row", detail.id] });
                  } catch (e) {
                    message.error((e as Error).message);
                  } finally {
                    setRetrying(false);
                  }
                }}
              >
                Retry send
              </Button>
            )}
            {detail.status === "suppressed" && (
              // Retrying a suppressed address just re-suppresses it — the fix
              // lives on the Suppressions page, so send the admin there.
              <Alert
                type="warning"
                showIcon
                message="This address is on the suppression list"
                description={
                  <>
                    A retry would be suppressed again. Remove the address on the{" "}
                    <a href="/admin/settings/notifications/suppressions">Suppressions page</a>{" "}
                    first, then retry from here.
                  </>
                }
              />
            )}
            <iframe
              title="Sent email"
              sandbox=""
              srcDoc={detail.html_body}
              className="w-full border border-line rounded-lg bg-surface"
              style={{ height: 460 }}
            />
          </div>
        )}
      </Drawer>
    </div>
  );
}

// ─── Tab 5: suppressions ───────────────────────────────────────────────────

export function SuppressionsTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["notif-suppressions"],
    queryFn: () => notificationsAdminApi.listSuppressions(),
  });
  const [email, setEmail] = useState("");
  const [detail, setDetail] = useState("");

  const refresh = () => qc.invalidateQueries({ queryKey: ["notif-suppressions"] });

  return (
    <div className="max-w-4xl">
      <p className="text-sm text-ink-2 mb-3">
        Addresses here are never emailed. Bounces and complaints land automatically;
        you can add someone manually or remove an entry once the address is fixed.
      </p>
      <div className="flex flex-wrap gap-2 mb-4">
        <Input placeholder="email@example.com" value={email} onChange={(e) => setEmail(e.target.value)} style={{ width: 240 }} />
        <Input placeholder="Reason (optional)" value={detail} onChange={(e) => setDetail(e.target.value)} style={{ width: 260 }} />
        <Button
          type="primary"
          disabled={!email.includes("@")}
          onClick={async () => {
            try {
              await notificationsAdminApi.addSuppression({ email, detail: detail || undefined });
              setEmail(""); setDetail("");
              refresh();
              message.success("Suppressed");
            } catch (e) {
              message.error((e as Error).message);
            }
          }}
        >
          Add
        </Button>
      </div>
      <Table<SuppressionRow>
        rowKey="id"
        size="small"
        loading={isLoading}
        dataSource={data || []}
        locale={{ emptyText: "Nothing suppressed — bounces and complaints land here automatically. An empty list is a good sign." }}
        pagination={false}
        columns={[
          { title: "Email", dataIndex: "email" },
          { title: "Reason", dataIndex: "reason", width: 110, render: (r: string) => <Tag color={r === "complaint" ? "red" : r === "bounce" ? "orange" : "default"}>{r}</Tag> },
          {
            title: "Detail", dataIndex: "detail", ellipsis: true,
            // The SES diagnostic IS the "why" — truncating it with no way to
            // read the rest defeated the column.
            render: (d: string) => (d ? <Tooltip title={d}><span>{d}</span></Tooltip> : <span className="text-ink-3">—</span>),
          },
          { title: "Since", dataIndex: "created_at", width: 110, render: (d: string) => <Tooltip title={formatDateTime(d)}><span>{timeAgo(d)}</span></Tooltip> },
          {
            title: "", width: 90,
            render: (_, r) => (
              <Popconfirm
                title={`Allow emailing ${r.email} again?`}
                description={
                  r.reason === "manual"
                    ? "They were added by hand — removing just re-enables mail."
                    : "This address bounced or complained. Mailing it again can hurt sender reputation — remove only once the address is known to be fixed."
                }
                onConfirm={async () => {
                  try {
                    await notificationsAdminApi.removeSuppression(r.id);
                    message.success(`${r.email} can be emailed again`);
                    refresh();
                  } catch (e) {
                    message.error((e as Error).message);
                  }
                }}
              >
                <Button size="small" type="link" danger>Remove</Button>
              </Popconfirm>
            ),
          },
        ]}
      />
    </div>
  );
}
