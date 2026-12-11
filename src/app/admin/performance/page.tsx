"use client";

/** Performance reviews — migrated from the retired navy RM surface (Ops →
 *  Performance) into the standard shell. Weekly pulse / monthly formal
 *  reviews per consultant: scores, KRA progress, trends, strengths & focus
 *  areas, and a log-review drawer. */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App, Button, Card, Drawer, Form, Input, InputNumber, Progress, Segmented, Select, Slider, Table, Tag,
} from "antd";
import dayjs from "dayjs";
import { ProgressBar, Avatar, PageHeader, PAGE_SHELL } from "@/components/ui";
import { useRequirePermission } from "@/lib/permissions";
import { peopleApi } from "@/lib/people";
import { perfApi, type PerfReview, DEFAULT_KRAS } from "@/lib/performance";

const fmt = (d?: string | null) => (d ? dayjs(d).format("D MMM YYYY") : "—");
const scoreClr = (s: number) => (s >= 4.5 ? "#059669" : s >= 4 ? "#4f46e5" : "#d97706");
const trendClr = (d: number) => (d > 0 ? "#059669" : d < 0 ? "#dc2626" : "#9ca3af");
const trendStr = (d: number) => (d > 0 ? "+" : "") + d.toFixed(1);
const kraAvg = (r?: PerfReview | null) =>
  (r?.kras?.length ? Math.round(r.kras.reduce((a, k) => a + (k.value || 0), 0) / r.kras.length) : 0);
const barTone = (pct: number) => (pct >= 75 ? "complete" as const : pct >= 55 ? "progress" as const : pct >= 35 ? "attention" as const : "critical" as const);

type Period = "monthly" | "weekly";
type Kind = "active" | "onboarding";

export default function PerformancePage() {
  useRequirePermission("bench", "view", "team");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>("monthly");
  const [kind, setKind] = useState<Kind>("active");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [form] = Form.useForm();
  const [kraVals, setKraVals] = useState<Record<string, number>>(
    Object.fromEntries(DEFAULT_KRAS.map((k) => [k, 70])),
  );

  const { data: peopleData } = useQuery({
    queryKey: ["perf-people"],
    queryFn: () => peopleApi.list({ stage: "active,onboarding", limit: 500 }),
  });
  const { data: reviews = [], isLoading: loadingReviews } = useQuery({
    queryKey: ["perf-reviews", period],
    queryFn: () => perfApi.list(period),
  });
  const people = useMemo(() => peopleData?.rows ?? [], [peopleData]);

  const cycle = period === "monthly" ? dayjs().format("MMM YYYY") : `Wk ${dayjs().startOf("week").format("DD MMM")}`;

  const byUser = useMemo(() => {
    const m = new Map<string, PerfReview[]>();
    reviews.forEach((r) => { const a = m.get(r.user_id) || []; a.push(r); m.set(r.user_id, a); });
    m.forEach((a) => a.sort((x, y) => dayjs(x.created_at).valueOf() - dayjs(y.created_at).valueOf()));
    return m;
  }, [reviews]);

  const stat = (uid: string) => {
    const a = byUser.get(uid) || [];
    const latest = a[a.length - 1];
    const prev = a[a.length - 2];
    return {
      list: a, latest,
      score: latest?.score ?? 0,
      trend: latest && prev ? +(latest.score - prev.score).toFixed(1) : 0,
      kra: kraAvg(latest),
      reviewed: a.some((r) => r.cycle === cycle),
    };
  };

  const roster = useMemo(() => {
    let list = people.filter((p) => p.lifecycle_stage === kind);
    if (q.trim()) {
      const ql = q.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(ql) || (p.designation || "").toLowerCase().includes(ql));
    }
    return list;
  }, [people, kind, q]);

  const scored = roster.map((p) => ({ p, ...stat(p.id) }));
  const reviewedCount = scored.filter((s) => s.reviewed).length;
  const withScore = scored.filter((s) => s.score > 0);
  const avg = withScore.length ? (withScore.reduce((a, s) => a + s.score, 0) / withScore.length).toFixed(1) : "0.0";
  const attention = scored.filter((s) => s.score > 0 && (s.score < 3.8 || s.trend < 0)).length;
  const tops = withScore.filter((s) => s.score >= 4.5).length;
  const solid = withScore.filter((s) => s.score >= 4 && s.score < 4.5).length;
  const watch = withScore.filter((s) => s.score < 4).length;

  function openLog(uid?: string) {
    const p = uid ? people.find((x) => x.id === uid) : roster[0];
    const ex = p ? stat(p.id).list.find((r) => r.cycle === cycle) : undefined;
    form.setFieldsValue({
      user_id: p?.id, score: ex?.score ?? 4, goals_met: ex?.goals_met ?? 2, goals_total: ex?.goals_total ?? 3,
      note: ex?.note || "", strengths: (ex?.strengths || []).join(", "), focus: (ex?.focus_areas || []).join(", "),
    });
    setKraVals(ex?.kras?.length
      ? Object.fromEntries(ex.kras.map((k) => [k.key, k.value]))
      : Object.fromEntries(DEFAULT_KRAS.map((k) => [k, 70])));
    setLogOpen(true);
  }

  async function saveLog() {
    const v = await form.validateFields();
    try {
      await perfApi.upsert({
        user_id: v.user_id, cycle, period, score: v.score, goals_met: v.goals_met, goals_total: v.goals_total, note: v.note,
        kras: Object.entries(kraVals).map(([key, value]) => ({ key, value })),
        strengths: (v.strengths || "").split(",").map((s: string) => s.trim()).filter(Boolean),
        focus_areas: (v.focus || "").split(",").map((s: string) => s.trim()).filter(Boolean),
      });
      message.success("Review saved");
      qc.invalidateQueries({ queryKey: ["perf-reviews"] });
      setLogOpen(false);
    } catch (e) { message.error((e as Error)?.message || "Could not save review"); }
  }

  const logDrawer = (
    <Drawer
      open={logOpen} onClose={() => setLogOpen(false)} width={520} destroyOnHidden
      title="Log performance review"
      extra={<span className="text-xs text-ink-3">{cycle} · {period === "monthly" ? "formal review" : "weekly pulse"}</span>}
      footer={
        <div className="flex gap-2 justify-end">
          <Button onClick={() => setLogOpen(false)}>Cancel</Button>
          <Button type="primary" onClick={saveLog}>Save review</Button>
        </div>
      }
    >
      <Form form={form} layout="vertical">
        <Form.Item name="user_id" label="Consultant" rules={[{ required: true, message: "Pick a consultant" }]}>
          <Select
            showSearch optionFilterProp="label" placeholder="Search name…"
            options={people.map((u) => ({ value: u.id, label: u.name }))}
          />
        </Form.Item>
        <Form.Item name="score" label="Overall rating (1–5)" rules={[{ required: true }]}>
          <Slider min={1} max={5} step={0.1} marks={{ 1: "1", 3: "3", 5: "5" }} />
        </Form.Item>
        <div className="flex gap-3">
          <Form.Item name="goals_met" label="Goals met" className="flex-1"><InputNumber min={0} max={10} className="w-full" /></Form.Item>
          <Form.Item name="goals_total" label="of total" className="flex-1"><InputNumber min={0} max={10} className="w-full" /></Form.Item>
        </div>
        <div className="mb-3">
          <div className="text-xs uppercase font-semibold text-ink-2 mb-2">KRA progress</div>
          {DEFAULT_KRAS.map((k) => (
            <div key={k} className="mb-1.5">
              <div className="flex justify-between text-[12.5px]"><span>{k}</span><span className="text-ink-3">{kraVals[k]}%</span></div>
              <Slider value={kraVals[k]} onChange={(val) => setKraVals((s) => ({ ...s, [k]: val }))} />
            </div>
          ))}
        </div>
        <Form.Item name="note" label="Review notes"><Input.TextArea rows={3} placeholder="Delivery, goals, growth and next steps" /></Form.Item>
        <Form.Item name="strengths" label="Strengths (comma separated)"><Input placeholder="Ownership, Technical depth" /></Form.Item>
        <Form.Item name="focus" label="Focus areas (comma separated)"><Input placeholder="Estimation accuracy, Documentation" /></Form.Item>
      </Form>
    </Drawer>
  );

  // -------- detail view --------
  const detail = selected ? people.find((x) => x.id === selected) : null;
  if (selected && detail) {
    const s = stat(detail.id);
    const last6 = s.list.slice(-6);
    const latest = s.latest;
    return (
      <div>
        <PageHeader title="Performance" subtitle={`${detail.name} · ${cycle}`} />
        <div className={PAGE_SHELL + " space-y-4"}>
          <Button type="text" className="!px-1 !text-indigo-600 dark:!text-indigo-400" onClick={() => setSelected(null)}>← All consultants</Button>
          <Card size="small">
            <div className="flex items-center gap-4 flex-wrap">
              <Avatar name={detail.name} size={56} />
              <div className="flex-1 min-w-0">
                <div className="text-lg font-semibold">{detail.name}</div>
                <div className="text-sm text-ink-2">{detail.designation || "—"} · {detail.department || "—"}</div>
                <div className="mt-2 flex items-center gap-4 flex-wrap">
                  <span className="text-xl font-bold" style={{ color: scoreClr(s.score) }}>★ {s.score.toFixed(1)}</span>
                  <span className="font-semibold" style={{ color: trendClr(s.trend) }}>{trendStr(s.trend)} vs last</span>
                  <Tag color={s.reviewed ? "green" : "gold"}>{s.reviewed ? `${cycle} reviewed` : `${cycle} due`}</Tag>
                </div>
              </div>
              <Button type="primary" onClick={() => openLog(detail.id)}>+ Log review</Button>
            </div>
          </Card>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card size="small" title="Score trend">
              {last6.length ? (
                <div className="flex items-end gap-3 h-32 pt-2">
                  {last6.map((r) => (
                    <div key={r.id} className="flex flex-col items-center gap-1 flex-1 min-w-0">
                      <div className="w-6 rounded-t" style={{ height: `${(r.score / 5) * 84}px`, background: scoreClr(r.score) }} />
                      <div className="text-xs font-semibold tabular-nums">{r.score}</div>
                      <div className="text-[10px] text-ink-3 truncate max-w-full">{r.cycle.split(" ")[0]}</div>
                    </div>
                  ))}
                </div>
              ) : <div className="text-sm text-ink-3 py-6 text-center">No reviews yet.</div>}
            </Card>
            <Card size="small" title={`KRAs · ${cycle}`}>
              {latest?.kras?.length ? latest.kras.map((k) => (
                <div key={k.key} className="mb-2.5">
                  <div className="flex justify-between text-[12.5px] mb-1"><span className="font-medium">{k.key}</span><span className="text-ink-3">{k.value}%</span></div>
                  <ProgressBar pct={k.value} size="sm" tone={barTone(k.value)} ariaLabel="KRA" />
                </div>
              )) : <div className="text-sm text-ink-3 py-6 text-center">No KRA data yet.</div>}
            </Card>
          </div>
          <Card size="small" title="Strengths & focus areas">
            <div className="mb-2">
              <div className="text-xs uppercase font-semibold text-ink-3 mb-1.5">Strengths</div>
              {latest?.strengths?.length
                ? latest.strengths.map((x) => <Tag key={x} color="green">{x}</Tag>)
                : <span className="text-xs text-ink-3">—</span>}
            </div>
            <div>
              <div className="text-xs uppercase font-semibold text-ink-3 mb-1.5">Focus areas</div>
              {latest?.focus_areas?.length
                ? latest.focus_areas.map((x) => <Tag key={x} color="gold">{x}</Tag>)
                : <span className="text-xs text-ink-3">—</span>}
            </div>
          </Card>
          <Card size="small" title="Review history">
            {s.list.length ? [...s.list].reverse().map((r) => (
              <div key={r.id} className="py-3 border-b border-line last:border-0">
                <div className="flex justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-semibold">{r.cycle} review</div>
                    <div className="text-xs text-ink-3">{fmt(r.created_at)} · {r.reviewer_name || "—"}</div>
                  </div>
                  <div className="text-right">
                    <b style={{ color: scoreClr(r.score) }}>★ {r.score}</b>
                    <div className="text-xs text-ink-3 mt-0.5">{r.goals_met}/{r.goals_total} goals</div>
                  </div>
                </div>
                {r.note && <div className="text-sm text-ink-2 mt-1.5 whitespace-pre-wrap">{r.note}</div>}
              </div>
            )) : <div className="text-sm text-ink-3 py-6 text-center">No reviews logged yet.</div>}
          </Card>
        </div>
        {logDrawer}
      </div>
    );
  }

  // -------- list view --------
  const distribution = [
    ["Top · 4.5+", tops, "#059669"],
    ["Solid · 4–4.5", solid, "#4f46e5"],
    ["Watch · <4", watch, "#d97706"],
  ] as const;

  return (
    <div>
      <PageHeader
        title="Performance"
        subtitle={`${roster.length} ${kind === "active" ? "deployed" : "onboarding"} consultants · ${period === "monthly" ? "monthly formal review" : "weekly pulse"} · ${cycle}`}
        actions={
          <Segmented
            value={period}
            onChange={(v) => setPeriod(v as Period)}
            options={[{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]}
          />
        }
      />
      <div className={PAGE_SHELL + " space-y-4"}>
        <div className="flex flex-wrap items-center gap-2">
          {([["active", "Deployed"], ["onboarding", "Trainee"]] as const).map(([key, label]) => (
            <button
              key={key} type="button" onClick={() => setKind(key)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                kind === key ? "border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/25" : "border-line text-ink-2 bg-surface hover:border-line"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card size="small"><div className="text-2xl font-semibold tabular-nums">{roster.length}</div><div className="text-xs text-ink-2 mt-1">{kind === "active" ? "Deployed" : "Trainee"} in cycle</div></Card>
          <Card size="small"><div className="text-2xl font-semibold tabular-nums">{avg}<span className="text-sm text-ink-3">/5</span></div><div className="text-xs text-ink-2 mt-1">Avg. {period === "monthly" ? "review" : "pulse"} score</div></Card>
          <Card size="small">
            <div className="text-2xl font-semibold tabular-nums">{reviewedCount}<span className="text-sm text-ink-3">/{roster.length}</span></div>
            <div className="text-xs text-ink-2 mt-1">Reviews done · {cycle}</div>
            <div className={`text-xs mt-0.5 ${reviewedCount < roster.length ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>{roster.length - reviewedCount} due</div>
          </Card>
          <Card size="small">
            <div className={`text-2xl font-semibold tabular-nums ${attention ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>{attention}</div>
            <div className="text-xs text-ink-2 mt-1">Needs attention</div>
            <div className="text-xs text-ink-3 mt-0.5">score &lt; 3.8 or dropping</div>
          </Card>
        </div>

        <Card size="small" title="Ratings distribution">
          <div className="flex gap-2">
            {distribution.map(([lbl, n, clr]) => (
              <div
                key={lbl}
                className="rounded-lg text-white text-center px-2.5 py-1.5 min-w-[46px]"
                style={{ flex: Math.max(n, 0.15), background: clr }}
              >
                <div className="font-bold text-[15px] tabular-nums">{n}</div>
                <div className="text-[10.5px] font-medium opacity-90">{lbl}</div>
              </div>
            ))}
          </div>
        </Card>

        <div className="flex items-center gap-2">
          <Input.Search
            placeholder="Search consultant…" allowClear className="max-w-[280px]"
            value={q} onChange={(e) => setQ(e.target.value)}
          />
          <div className="flex-1" />
          <Button type="primary" onClick={() => openLog()}>+ Log review</Button>
        </div>

        <Card size="small" styles={{ body: { padding: 0 } }}>
          <Table
            rowKey={(r) => r.p.id}
            loading={loadingReviews}
            dataSource={scored}
            pagination={{ pageSize: 50, showSizeChanger: true, hideOnSinglePage: true, showTotal: (t, r) => `${r[0]}–${r[1]} of ${t}` }}
            size="small"
            onRow={(r) => ({ onClick: () => setSelected(r.p.id), style: { cursor: "pointer" } })}
            locale={{ emptyText: `No ${kind === "active" ? "deployed" : "trainee"} consultants match.` }}
            columns={[
              {
                title: "Consultant", key: "who",
                render: (_, { p }) => (
                  <div className="flex items-center gap-2.5">
                    <Avatar name={p.name} size={32} />
                    <div><div className="text-[13px] font-medium">{p.name}</div><div className="text-xs text-ink-3">{p.designation || "—"}</div></div>
                  </div>
                ),
              },
              { title: "Department", key: "dept", render: (_, { p }) => p.department || "—" },
              {
                title: "KRA progress", key: "kra", width: 170,
                render: (_, { kra }) => (
                  <div className="flex items-center gap-2">
                    <ProgressBar pct={kra} size="sm" width={80} tone={barTone(kra)} ariaLabel="KRA" />
                    <span className="text-xs tabular-nums">{kra}%</span>
                  </div>
                ),
              },
              {
                title: "Score", key: "score", width: 90,
                sorter: (a, b) => a.score - b.score,
                render: (_, { score }) => <b style={{ color: scoreClr(score) }}>★ {score.toFixed(1)}</b>,
              },
              {
                title: "Trend", key: "trend", width: 80,
                render: (_, { trend }) => <b style={{ color: trendClr(trend) }}>{trendStr(trend)}</b>,
              },
              {
                title: period === "monthly" ? "Review" : "Status", key: "status", width: 110,
                render: (_, { reviewed }) => period === "monthly"
                  ? (reviewed ? <Tag color="green">Reviewed</Tag> : <Tag color="gold">Due</Tag>)
                  : <Tag color="blue">Pulse</Tag>,
              },
            ]}
          />
        </Card>
      </div>
      {logDrawer}
    </div>
  );
}
