"use client";

/** People → Organization → Org Chart — the company tree, drawn from live
 *  reporting lines (users.manager_id). The chart is deliberately READ-ONLY:
 *  every card is a door to the person's profile, which is the single place
 *  manager / department / designation are edited. Secondary managers show as
 *  a "⤷ also under" line (clicking jumps to that manager) — cross-links are
 *  not drawn as edges because crossing lines make a 30+ person chart
 *  unreadable. Default fold: leadership row visible, branches summarised. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Popover, Segmented, Tooltip } from "antd";
import { useQuery } from "@tanstack/react-query";

import { peopleApi, type PersonListItem } from "@/lib/people";
import { orgApi } from "@/lib/org";
import { useDrawer } from "@/store/drawer";
import { Avatar } from "@/components/ui";

interface Node {
  p: PersonListItem;
  kids: Node[];
  total: number; // all reports, transitive
}

function buildForest(rows: PersonListItem[]): { roots: Node[]; unplaced: PersonListItem[] } {
  const byId = new Map(rows.map((p) => [p.id, { p, kids: [], total: 0 } as Node]));
  const roots: Node[] = [];
  const unplaced: PersonListItem[] = [];
  for (const n of byId.values()) {
    const mgr = n.p.manager_id ? byId.get(n.p.manager_id) : undefined;
    if (mgr && mgr !== n) mgr.kids.push(n);
  }
  const count = (n: Node): number => (n.total = n.kids.reduce((s, k) => s + 1 + count(k), 0));
  for (const n of byId.values()) {
    if (n.p.manager_id && byId.has(n.p.manager_id) && byId.get(n.p.manager_id) !== n) continue;
    count(n);
    // A rootless person with reports anchors a tree; without reports they sit
    // in the amber tray until someone sets their manager.
    if (n.kids.length) roots.push(n);
    else unplaced.push(n.p);
  }
  // One number decides the order: total reportees, with dotted lines counted
  // as reportees (Satish, 2026-09-02). Sarthak's 13 outranks Yash's 5 + 4
  // dotted; Ravi's 3 dotted still place him ahead of pure ICs.
  const dotted = new Map<string, number>();
  for (const r of rows) {
    if (r.secondary_manager_id && r.secondary_manager_id !== r.manager_id) {
      dotted.set(r.secondary_manager_id, (dotted.get(r.secondary_manager_id) || 0) + 1);
    }
  }
  const reportees = (n: Node) => n.total + (dotted.get(n.p.id) || 0);
  roots.sort((a, b) => reportees(b) - reportees(a));
  const sortKids = (n: Node) => {
    n.kids.sort((a, b) => reportees(b) - reportees(a) || a.p.name.localeCompare(b.p.name));
    n.kids.forEach(sortKids);
  };
  roots.forEach(sortKids);
  return { roots, unplaced };
}

/** ids of nodes folded by default: everything below the leadership row. */
function defaultFolded(roots: Node[]): Set<string> {
  const s = new Set<string>();
  for (const r of roots) for (const lead of r.kids) {
    const mark = (n: Node) => { if (n.kids.length) s.add(n.p.id); n.kids.forEach(mark); };
    mark(lead);
  }
  return s;
}

export function OrgChart() {
  const openDrawer = useDrawer((s) => s.openDrawer);
  const [lens, setLens] = useState<"tree" | "dept">("tree");
  const [q, setQ] = useState("");
  const [folded, setFolded] = useState<Set<string> | null>(null); // null = not initialised
  // The amber chips are a to-do list, not decoration: one click dims
  // everything except the offending cards.
  const [flag, setFlag] = useState<null | "no department" | "no designation">(null);
  // Wide rows: scale the tree to the viewport instead of making people hunt
  // for a scrollbar nobody told them about.
  const [fit, setFit] = useState(false);
  const [scale, setScale] = useState(1);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const treeRef = useRef<HTMLUListElement>(null);

  const { data } = useQuery({
    queryKey: ["org-chart-people"],
    queryFn: () => peopleApi.list({ stage: "onboarding,active,offboarding", limit: 500 }),
  });
  const depts = useQuery({ queryKey: ["org-depts"], queryFn: orgApi.departments });

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const byId = useMemo(() => new Map(rows.map((p) => [p.id, p])), [rows]);
  const { roots, unplaced } = useMemo(() => buildForest(rows), [rows]);
  const fold = folded ?? defaultFolded(roots);

  // Incoming dotted lines: manager id → the people whose SECONDARY manager
  // they are. A secondary equal to the primary is redundant data, not a line.
  const dottedIn = useMemo(() => {
    const m = new Map<string, PersonListItem[]>();
    for (const p of rows) {
      if (p.secondary_manager_id && p.secondary_manager_id !== p.manager_id) {
        if (!m.has(p.secondary_manager_id)) m.set(p.secondary_manager_id, []);
        m.get(p.secondary_manager_id)!.push(p);
      }
    }
    for (const list of m.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return m;
  }, [rows]);

  // Hover-drawn dashed edges — the only lines we ever draw for dual reporting.
  // Computed on demand for the hovered card, only to ends currently rendered
  // (a folded end simply draws nothing; the pill and jump-line still work).
  const canvasRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<{ x1: number; y1: number; x2: number; y2: number }[]>([]);
  const [edgeArea, setEdgeArea] = useState({ w: 0, h: 0 });
  function showEdges(p: PersonListItem) {
    const cont = canvasRef.current;
    if (!cont) return;
    const targets: string[] = [];
    if (p.secondary_manager_id && p.secondary_manager_id !== p.manager_id) targets.push(p.secondary_manager_id);
    for (const r of dottedIn.get(p.id) || []) targets.push(r.id);
    if (!targets.length) { setEdges([]); return; }
    const from = document.getElementById(`org-node-${p.id}`);
    if (!from) return;
    const cRect = cont.getBoundingClientRect();
    const rel = (r: DOMRect) => ({
      x: r.left + r.width / 2 - cRect.left + cont.scrollLeft,
      y: r.top + r.height / 2 - cRect.top + cont.scrollTop,
    });
    const f = rel(from.getBoundingClientRect());
    const next: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const id of targets) {
      const el = document.getElementById(`org-node-${id}`);
      if (!el) continue;
      const t = rel(el.getBoundingClientRect());
      next.push({ x1: f.x, y1: f.y, x2: t.x, y2: t.y });
    }
    setEdgeArea({ w: cont.scrollWidth, h: cont.scrollHeight });
    setEdges(next);
  }

  const query = q.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!query) return null;
    return new Set(rows.filter((p) => p.name.toLowerCase().includes(query)).map((p) => p.id));
  }, [rows, query]);

  // A branch stays visible while searching if it contains a hit.
  const branchHasHit = useMemo(() => {
    const memo = new Map<string, boolean>();
    if (!hits) return memo;
    const walk = (n: Node): boolean => {
      const own = hits.has(n.p.id);
      const kids = n.kids.map(walk).some(Boolean);
      memo.set(n.p.id, own || kids);
      return own || kids;
    };
    roots.forEach(walk);
    return memo;
  }, [roots, hits]);

  function toggle(id: string) {
    const next = new Set(fold);
    if (next.has(id)) next.delete(id); else next.add(id);
    setFolded(next);
    // Expanding a branch used to fling its siblings off-screen; keep the
    // node you touched where your eyes are.
    setTimeout(() => document.getElementById(`org-node-${id}`)
      ?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 60);
  }
  function centreRoot() {
    const cont = canvasRef.current;
    if (cont) cont.scrollLeft = Math.max(0, (cont.scrollWidth - cont.clientWidth) / 2);
  }
  function measure() {
    const cont = canvasRef.current;
    if (!cont) return;
    setOverflow({
      left: cont.scrollLeft > 4,
      right: cont.scrollLeft + cont.clientWidth < cont.scrollWidth - 4,
    });
  }
  // Root centred on first draw; fit-to-width recomputed whenever the tree's
  // shape changes. zoom (not transform) so scroll geometry stays honest.
  useLayoutEffect(() => {
    const cont = canvasRef.current, tree = treeRef.current;
    if (!cont || !tree) return;
    if (fit) {
      const natural = tree.getBoundingClientRect().width / (scale || 1);
      const next = Math.min(1, (cont.clientWidth - 48) / natural);
      if (Math.abs(next - scale) > 0.01) setScale(next);
    } else if (scale !== 1) {
      setScale(1);
    }
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, roots, folded, lens, scale]);
  useEffect(() => { if (lens === "tree") setTimeout(() => { centreRoot(); measure(); }, 30); }, [lens, roots.length]);
  function expandAll() { setFolded(new Set()); }
  function collapseToLeads() { setFolded(defaultFolded(roots)); }

  function jumpTo(id: string) {
    setQ("");
    // open every ancestor so the target is on screen, then flash it
    const next = new Set(fold);
    const openPath = (n: Node, trail: string[]): boolean => {
      if (n.p.id === id) { trail.forEach((t) => next.delete(t)); return true; }
      return n.kids.some((k) => openPath(k, [...trail, n.p.id]));
    };
    roots.forEach((r) => openPath(r, []));
    setFolded(next);
    setTimeout(() => {
      const el = document.getElementById(`org-node-${id}`);
      el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      el?.classList.add("org-flash");
      setTimeout(() => el?.classList.remove("org-flash"), 2400);
    }, 60);
  }

  const stats: [string, number, boolean][] = [
    ["people", rows.length, false],
    ["onboarding", rows.filter((p) => p.lifecycle_stage === "onboarding").length, false],
    ["dual reporting", rows.filter((p) => p.secondary_manager_id && p.secondary_manager_id !== p.manager_id).length, false],
    ["no manager", unplaced.length, true],
    ["no department", rows.filter((p) => !p.department).length, true],
    ["no designation", rows.filter((p) => !p.designation).length, true],
  ];

  function NodeCard({ n }: { n: Node }) {
    const p = n.p;
    const sec = p.secondary_manager_id ? byId.get(p.secondary_manager_id) : undefined;
    const secDup = !!p.secondary_manager_id && p.secondary_manager_id === p.manager_id;
    const offends = flag === "no department" ? !p.department : flag === "no designation" ? !p.designation : false;
    const dimmed = hits ? !hits.has(p.id) && !branchHasHit.get(p.id) : flag ? !offends : false;
    const hit = hits?.has(p.id);
    return (
      <li>
        <div
          id={`org-node-${p.id}`}
          onClick={() => openDrawer("person", p.id)}
          onMouseEnter={() => showEdges(p)}
          onMouseLeave={() => setEdges([])}
          title={`Open ${p.name}'s profile`}
          className={
            "org-card group relative cursor-pointer rounded-[10px] border bg-surface px-3.5 py-2 text-center shadow-sm min-w-[148px] max-w-[190px] " +
            (hit ? "border-indigo-500 ring-[3px] ring-indigo-500/10 " : "border-line hover:border-indigo-200 dark:hover:border-indigo-800 ") +
            (dimmed ? "opacity-30 " : "")
          }
        >
          <button
            type="button"
            title="Open profile in a new tab"
            onClick={(e) => { e.stopPropagation(); window.open(`/admin/people?drawer=person:${p.id}`, "_blank"); }}
            className="absolute top-1 right-1 rounded-md px-1 py-0.5 text-[11px] leading-none text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-indigo-50 dark:hover:bg-indigo-900/25 hover:text-indigo-600 dark:hover:text-indigo-400"
          >↗</button>
          <div className="flex items-center justify-center gap-1.5">
            <Avatar name={p.name} email={p.email} size={20} />
            <span className="text-[13px] font-semibold leading-tight">{p.name}</span>
          </div>
          <div className={"mt-0.5 text-[11.5px] leading-snug " + (p.designation ? "text-ink-2" : "italic text-amber-700 dark:text-amber-400")}>
            {p.designation || "designation not set"}
          </div>
          <div className={"mt-0.5 text-[10.5px] uppercase tracking-wide " + (p.department ? "text-ink-3" : "text-amber-700 dark:text-amber-400")}>
            {p.department || "no department"}
          </div>
          {p.lifecycle_stage !== "active" && (
            <span className="mt-1 inline-block rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 px-1.5 text-[10px] text-amber-700 dark:text-amber-400">
              {p.lifecycle_stage}
            </span>
          )}
          {sec && (
            <div
              onClick={(e) => { e.stopPropagation(); if (!secDup) jumpTo(sec.id); }}
              title={secDup ? "Secondary manager equals the primary — clear it on the profile" : `Secondary manager — jump to ${sec.name}`}
              className={"mt-1 border-t border-dashed border-line pt-1 text-[10.5px] " + (secDup ? "text-amber-700 dark:text-amber-400" : "text-ink-3")}
            >
              ⤷ also under{" "}
              <b className={"font-medium underline decoration-dotted underline-offset-2 " + (secDup ? "" : "text-ink-2 hover:text-indigo-600 dark:hover:text-indigo-400")}>
                {sec.name}
              </b>
              {secDup && " — same as primary"}
            </div>
          )}
        </div>
        {(n.kids.length > 0 || (dottedIn.get(p.id)?.length ?? 0) > 0) && (
          <div className="relative z-[1] -mt-px flex gap-1">
            {n.kids.length > 0 && (
              <button
                type="button"
                onClick={() => toggle(p.id)}
                className="rounded-full border border-line bg-surface px-2 py-px text-[10.5px] text-ink-3 hover:border-indigo-200 dark:hover:border-indigo-800 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                {/* One label, both states — only the chevron moves. Two
                    different numbers on click read like a bug. */}
                {fold.has(p.id) && !hits ? "▸" : "▾"} {n.kids.length} direct{n.total > n.kids.length ? ` · ${n.total} total` : ""}
              </button>
            )}
            {(dottedIn.get(p.id)?.length ?? 0) > 0 && (
              <Popover
                trigger="click"
                title={<span className="text-[12px]">Dotted-line reports</span>}
                content={
                  <div className="space-y-0.5">
                    {(dottedIn.get(p.id) || []).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => jumpTo(d.id)}
                        className="block w-full text-left text-[12.5px] hover:text-indigo-600 dark:hover:text-indigo-400"
                      >
                        {d.name}
                        {d.designation && <span className="text-ink-3"> — {d.designation}</span>}
                      </button>
                    ))}
                  </div>
                }
              >
                <button
                  type="button"
                  onClick={(e) => e.stopPropagation()}
                  title="People whose secondary manager this is"
                  className="rounded-full border border-dashed border-line bg-surface px-2 py-px text-[10.5px] text-ink-3 hover:border-indigo-300 dark:hover:border-indigo-700 hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  ⤷ {dottedIn.get(p.id)!.length} dotted
                </button>
              </Popover>
            )}
          </div>
        )}
        {n.kids.length > 0 && (!fold.has(p.id) || hits) && (
          <ul>{n.kids.map((k) => (hits && !branchHasHit.get(k.p.id) && !hits.has(k.p.id) ? null : <NodeCard key={k.p.id} n={k} />))}</ul>
        )}
      </li>
    );
  }

  const deptGroups = useMemo(() => {
    const g = new Map<string, PersonListItem[]>();
    for (const p of rows) {
      const key = p.department || "Unassigned";
      if (!g.has(key)) g.set(key, []);
      g.get(key)!.push(p);
    }
    for (const list of g.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return g;
  }, [rows]);

  return (
    <div>
      <style>{`
        .org-tree, .org-tree ul { list-style:none; margin:0; padding:0; display:flex; justify-content:center; }
        .org-tree { width:max-content; min-width:100%; margin:0 auto; }
        .org-tree ul { padding-top:22px; position:relative; }
        .org-tree ul::before { content:''; position:absolute; top:0; left:50%; height:22px; border-left:1px solid rgb(var(--color-border)); }
        .org-tree li { position:relative; display:flex; flex-direction:column; align-items:center; padding:22px 7px 0; }
        .org-tree > li { padding-top:0; }
        .org-tree li::before, .org-tree li::after { content:''; position:absolute; top:0; right:50%; width:50%; height:22px; border-top:1px solid rgb(var(--color-border)); }
        .org-tree li::after { right:auto; left:50%; border-left:1px solid rgb(var(--color-border)); }
        .org-tree li:only-child::before, .org-tree li:only-child::after { display:none; }
        .org-tree > li::before, .org-tree > li::after { display:none; }
        .org-tree li:first-child::before { border:0 none; }
        .org-tree li:last-child::after { border:0 none; }
        .org-tree li:last-child::before { border-right:1px solid rgb(var(--color-border)); border-radius:0 8px 0 0; }
        .org-tree li:first-child::after { border-radius:8px 0 0 0; }
        .org-flash { border-color:#4f46e5 !important; box-shadow:0 0 0 3px rgba(79,70,229,.15) !important; }
      `}</style>

      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <Input
          allowClear
          placeholder="Find a person…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onPressEnter={() => { const first = rows.find((p) => hits?.has(p.id)); if (first) jumpTo(first.id); }}
          className="!w-[240px]"
          size="small"
        />
        <Segmented
          size="small"
          value={lens}
          onChange={(v) => setLens(v as "tree" | "dept")}
          options={[
            { label: "Reporting line", value: "tree" },
            { label: "By department", value: "dept" },
          ]}
        />
        {lens === "tree" && (
          <>
            <Button size="small" onClick={() => { collapseToLeads(); setTimeout(centreRoot, 30); }}>Collapse to leads</Button>
            <Button size="small" onClick={() => { expandAll(); setTimeout(centreRoot, 30); }}>Expand all</Button>
            <Button size="small" type={fit ? "primary" : "default"} onClick={() => setFit((v) => !v)}>
              {fit ? "Actual size" : "Fit to width"}
            </Button>
          </>
        )}
        <Tooltip title="Click a card to open the profile — manager, department and designation are edited there. Hover a card to see its dotted lines.">
          <span className="cursor-help text-[13px] text-ink-3">ⓘ</span>
        </Tooltip>
        <div className="flex-1" />
        <div className="flex flex-wrap gap-1.5">
          {stats.filter(([, n]) => n > 0).map(([label, n, warn]) => {
            const filterable = warn && (label === "no department" || label === "no designation");
            const active = flag === label;
            return (
              <button
                key={label}
                type="button"
                disabled={!filterable}
                title={filterable ? (active ? "Show everyone" : `Highlight the ${n} with ${label}`) : undefined}
                onClick={() => {
                  if (!filterable) return;
                  const next = active ? null : (label as "no department" | "no designation");
                  setFlag(next);
                  if (next) setFolded(new Set());   // offenders may sit in collapsed branches
                }}
                className={
                  "rounded-full border px-2.5 py-0.5 text-[12px] " +
                  (warn
                    ? (active ? "border-amber-500 bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 font-semibold" : "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400") +
                      (filterable ? " cursor-pointer hover:border-amber-400" : "")
                    : "border-line bg-surface text-ink-2 cursor-default")
                }
              >
                {n} {label}{active ? " ×" : ""}
              </button>
            );
          })}
        </div>
      </div>

      {lens === "tree" ? (
        <>
          <div className="relative">
            {overflow.left && <div className="pointer-events-none absolute inset-y-0 left-0 z-[2] w-10 rounded-l-xl bg-gradient-to-r from-white to-transparent" />}
            {overflow.right && <div className="pointer-events-none absolute inset-y-0 right-0 z-[2] w-10 rounded-r-xl bg-gradient-to-l from-white to-transparent" />}
          <div ref={canvasRef} onScroll={measure} className="relative overflow-x-auto rounded-xl border border-line/70 bg-surface px-5 pb-9 pt-5">
            {edges.length > 0 && (
              <svg
                className="pointer-events-none absolute left-0 top-0"
                width={edgeArea.w}
                height={edgeArea.h}
                aria-hidden
              >
                {edges.map((e, i) => (
                  <path
                    key={i}
                    d={`M ${e.x1} ${e.y1} C ${e.x1} ${Math.min(e.y1, e.y2) - 46}, ${e.x2} ${Math.min(e.y1, e.y2) - 46}, ${e.x2} ${e.y2}`}
                    fill="none"
                    stroke="#a5b4fc"
                    strokeWidth="1.5"
                    strokeDasharray="5 4"
                  />
                ))}
              </svg>
            )}
            {roots.length === 0 ? (
              <div className="py-10 text-center text-sm text-ink-3">
                Nobody has a reporting line yet — set managers on profiles and the tree draws itself.
              </div>
            ) : (
              <ul ref={treeRef} className="org-tree" style={scale < 1 ? { zoom: scale } : undefined}>
                {roots.map((r) => <NodeCard key={r.p.id} n={r} />)}
              </ul>
            )}
          </div>
          </div>
          {unplaced.length > 0 && (
            <div className="mt-3 rounded-[10px] border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 px-3.5 py-2.5 text-[13px] text-amber-700 dark:text-amber-400">
              <b className="font-semibold">Not on the tree — {unplaced.length}:</b>{" "}
              {unplaced.map((p) => p.name).join(" · ")}
              <span className="opacity-75"> — set a manager on their profile and they join the chart.</span>
            </div>
          )}
        </>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {[...(depts.data || []).map((d) => d.name), "Unassigned"]
            .filter((name) => deptGroups.has(name))
            .map((name) => {
              const members = deptGroups.get(name)!;
              const dept = (depts.data || []).find((d) => d.name === name);
              const headName = dept?.head_user_id ? byId.get(dept.head_user_id)?.name : undefined;
              return (
                <div key={name} className="overflow-hidden rounded-xl border border-line/70 bg-surface">
                  <div className="border-b border-line px-3.5 py-2.5">
                    <div className="text-[13px] font-semibold">{name} · {members.length}</div>
                    {name === "Unassigned" ? (
                      <div className="text-[11.5px] text-amber-700 dark:text-amber-400">no department set — assign on their profile</div>
                    ) : (
                      <div className={"text-[11.5px] " + (headName ? "text-ink-3" : "text-amber-700 dark:text-amber-400")}>
                        {headName ? `head — ${headName}` : "head — not set"}
                      </div>
                    )}
                  </div>
                  {members.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => openDrawer("person", p.id)}
                      className="flex cursor-pointer justify-between gap-2 border-b border-line px-3.5 py-1.5 text-[12.5px] last:border-b-0 hover:bg-surface-2"
                    >
                      <span>
                        {p.name}
                        {p.lifecycle_stage !== "active" && (
                          <span className="ml-1.5 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 px-1.5 text-[10px] text-amber-700 dark:text-amber-400">
                            {p.lifecycle_stage}
                          </span>
                        )}
                      </span>
                      <span className={"text-right " + (p.designation ? "text-ink-3" : "italic text-amber-700 dark:text-amber-400")}>
                        {p.designation || "designation not set"}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
