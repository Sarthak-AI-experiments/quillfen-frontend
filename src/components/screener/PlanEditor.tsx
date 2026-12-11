"use client";

/**
 * The whole interview plan, editable until the candidate joins: settings
 * (slot, question count, time cap, coding round) and every topic with its
 * FULL question bank — opener, escalation and the extra bank questions the
 * interviewer chooses from live. Used by the drawer and the report page.
 */
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  App, Button, Collapse, DatePicker, Input, InputNumber, Popconfirm, Popover, Switch, Tag, Tooltip,
} from "antd";
import { CloseOutlined, PlusOutlined, ReloadOutlined, SendOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { api } from "@/lib/api";

export interface PlanTopic {
  key: string; label: string; opening_question: string;
  source?: string | null; why?: string | null;
  harder_followup?: string | null; question_bank?: string[]; covers?: string[];
}
export interface PlanSession {
  id: string; status: string; jd_id?: string | null;
  scheduled_at: string | null; max_questions: number | null; max_duration_min: number | null;
  blueprint: {
    /** Copied from the requirement's fixed plan — asked verbatim, in order. */
    fixed?: boolean; kind?: string; language?: string; order?: string;
    topics: PlanTopic[];
    coding_challenges?: { prompt: string; languages: string[]; kind?: string; difficulty?: string }[];
    coding_enabled?: boolean;
    jd_requirements?: { key: string; requirement: string; importance: string }[];
  } | null;
}

export function PlanEditor({ sess, onSaved }: { sess: PlanSession; onSaved?: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const bp = sess.blueprint!;
  const isDraft = sess.status === "draft";

  const [topics, setTopics] = useState<PlanTopic[]>(
    bp.topics.map((t) => ({ ...t, question_bank: [...(t.question_bank || [])] })));
  const [when, setWhen] = useState<dayjs.Dayjs | null>(sess.scheduled_at ? dayjs(sess.scheduled_at) : null);
  const [questions, setQuestions] = useState<number>(sess.max_questions || 10);
  const [duration, setDuration] = useState<number>(sess.max_duration_min || 45);
  const [coding, setCoding] = useState<boolean>(!!bp.coding_enabled);
  const [busy, setBusy] = useState<"save" | "send" | "regen" | null>(null);
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  const [regenOpen, setRegenOpen] = useState(false);
  const [steer, setSteer] = useState("");
  const [challenges, setChallenges] = useState(bp.coding_challenges || []);
  const [jdReqs, setJdReqs] = useState(bp.jd_requirements || []);
  const isFixed = !!bp.fixed;

  /** Rebuild the AI plan with the current engine; my own topics survive. */
  const regenerate = async () => {
    if (busy) return;
    setBusy("regen"); setRegenOpen(false);
    try {
      const fresh = await api.post<PlanSession>(`/screenings/${sess.id}/regenerate`,
        { steer: steer.trim() || null, keep_mine: true });
      const nb = fresh.blueprint!;
      setTopics(nb.topics.map((t) => ({ ...t, question_bank: [...(t.question_bank || [])] })));
      setChallenges(nb.coding_challenges || []);
      setJdReqs(nb.jd_requirements || []);
      setOpenKeys([]);
      setSteer("");
      message.success(`New plan — ${nb.topics.length} topics, ${nb.topics.reduce((n, t) => n + 1 + (t.harder_followup ? 1 : 0) + (t.question_bank?.length || 0), 0)} questions in the bank`);
      qc.invalidateQueries({ queryKey: ["screening", sess.id] });
      onSaved?.();
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(null); }
  };

  const exercises = challenges.length;
  const bankTotal = useMemo(
    () => topics.reduce((n, t) => n + 1 + (t.harder_followup ? 1 : 0) + (t.question_bank?.length || 0), 0),
    [topics]);
  const reqByKey = useMemo(
    () => new Map(jdReqs.map((r) => [r.key, r])), [jdReqs]);

  const upd = (i: number, patch: Partial<PlanTopic>) =>
    setTopics((ts) => ts.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const updBank = (i: number, k: number, v: string) =>
    upd(i, { question_bank: (topics[i].question_bank || []).map((q, m) => (m === k ? v : q)) });

  const save = async (thenSend: boolean) => {
    if (busy) return;
    if (topics.some((t) => !t.opening_question.trim())) {
      message.warning("Every topic needs an opening question"); return;
    }
    setBusy(thenSend ? "send" : "save");
    try {
      await api.patch(`/screenings/${sess.id}/details`, {
        scheduled_at: when ? when.toDate().toISOString() : null,
        clear_schedule: !when,
        max_questions: questions,
        max_duration_min: duration,
        coding_enabled: coding,
      });
      await api.patch(`/screenings/${sess.id}/blueprint`, {
        topics: topics.map((t) => ({
          ...t,
          question_bank: (t.question_bank || []).map((q) => q.trim()).filter(Boolean),
        })),
      });
      if (thenSend) {
        await api.post(`/screenings/${sess.id}/send`, {});
        message.success("Plan approved — invite sent");
      } else {
        message.success(isDraft ? "Plan saved" : "Plan saved — the candidate gets it when they join");
      }
      qc.invalidateQueries({ queryKey: ["screening", sess.id] });
      qc.invalidateQueries({ queryKey: ["screenings"] });
      qc.invalidateQueries({ queryKey: ["screening-stats"] });
      onSaved?.();
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(null); }
  };

  return (
    <div>
      {/* settings — everything the invite form set */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-4 mb-4 border-b border-line">
        <div className="col-span-2">
          <div className="text-[12px] font-medium text-ink-2 mb-1">Schedule</div>
          <DatePicker showTime={{ format: "HH:mm" }} format="MMM D, YYYY HH:mm" value={when}
                      onChange={setWhen} className="!w-full" placeholder="Any time within 7 days"
                      disabledDate={(d) => d.isBefore(dayjs(), "day")} />
        </div>
        <div>
          <div className="text-[12px] font-medium text-ink-2 mb-1">Length · min</div>
          <InputNumber min={10} max={90} className="!w-full" value={duration}
                       onChange={(v) => { const d = v || 30; setDuration(d); setQuestions(Math.max(3, Math.min(30, Math.round(d / 3)))); }} />
          <div className="text-[11px] text-ink-3 mt-0.5 truncate">hard stop — the clock ends it</div>
        </div>
        <div>
          <div className="text-[12px] font-medium text-ink-2 mb-1">Questions · target</div>
          <InputNumber min={3} max={30} className="!w-full" value={questions} onChange={(v) => setQuestions(v || 10)} />
          <div className="text-[11px] text-ink-3 mt-0.5 truncate">sizes the bank only — not a limit</div>
        </div>
        <div className="col-span-2 sm:col-span-4 flex items-center gap-3">
          <Switch size="small" checked={coding} onChange={setCoding} disabled={exercises === 0} />
          <span className="text-[13px] text-ink">
            Coding round
            <span className="text-ink-3">
              {exercises === 0 ? " — no exercises were generated for this role"
                : ` — ${exercises} sandboxed exercises after the conversation (~15–25 min)`}
            </span>
          </span>
        </div>
      </div>

      {/* topics + bank */}
      {isFixed && (
        <div className="text-[12.5px] text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-900/25 rounded-lg px-3 py-2 mb-3">
          <b>Fixed plan</b> from the requirement — the whole pool{sess.blueprint?.order === "sequential" ? ", in the order it was written" : " in a fresh order"}; the call raises scenes in this order for as long as its time allows, and the coach grades only the ones it reached. Edits here change this call only.{sess.blueprint?.order === "sequential" ? "" : " Regenerate reshuffles."}
        </div>
      )}
      {!isFixed && bankTotal <= topics.length && (
        <div className="text-[12.5px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/25 rounded-lg px-3 py-2 mb-3">
          This plan has one question per topic — it was created before the question bank existed.
          <b> Regenerate</b> to get a full bank (3–4× the questions asked) and the JD-fit scoring.
        </div>
      )}
      <div className="flex items-baseline justify-between mb-2">
        <div className="text-[13px] font-semibold text-ink">
          Question bank
          <span className="font-normal text-ink-3 ml-2">
            {bankTotal} questions across {topics.length} topics · the interviewer keeps asking until the {duration}-min clock ends, steering by the candidate&apos;s strengths
          </span>
        </div>
        <div className="flex items-center gap-3">
          <Popover
            open={regenOpen} onOpenChange={setRegenOpen} trigger="click" placement="bottomRight"
            content={
              <div className="w-[300px] space-y-2">
                <div className="text-[12.5px] text-ink-2">
                  Rebuilds the AI topics and their full question bank from the JD{sess.blueprint ? "" : ""} and resume.
                  Your own topics stay; the coding switch and schedule are untouched.
                </div>
                <Input.TextArea value={steer} onChange={(e) => setSteer(e.target.value)} autoSize={{ minRows: 2, maxRows: 4 }}
                                placeholder="Steer it (optional) — e.g. “go deeper on system design, less on process”" maxLength={600} />
                <div className="flex justify-end gap-2">
                  <Button size="small" onClick={() => setRegenOpen(false)}>Cancel</Button>
                  <Button size="small" type="primary" icon={<ReloadOutlined />} onClick={regenerate}>Regenerate</Button>
                </div>
              </div>
            }>
            <Button size="small" icon={<ReloadOutlined />} loading={busy === "regen"}>Regenerate</Button>
          </Popover>
          <Button size="small" type="link" className="!px-0"
                  onClick={() => setOpenKeys(openKeys.length ? [] : topics.map((t) => t.key))}>
            {openKeys.length ? "Collapse all" : "Expand all"}
          </Button>
        </div>
      </div>
      <Collapse
        size="small" activeKey={openKeys} onChange={(k) => setOpenKeys(k as string[])}
        className="!bg-surface"
        items={topics.map((t, i) => ({
          key: t.key,
          label: (
            <span className="flex items-center gap-2 min-w-0">
              <Tag color={t.source === "recruiter" ? "purple" : "default"} className="!mr-0 !text-[11px]">
                {t.source === "recruiter" ? "yours" : "AI"}
              </Tag>
              <span className="text-[13px] font-medium text-ink truncate">{t.label || "Untitled topic"}</span>
              <span className="text-[12px] text-ink-3 whitespace-nowrap">
                {1 + (t.harder_followup ? 1 : 0) + (t.question_bank?.length || 0)} q
              </span>
              {(t.covers || []).slice(0, 2).map((k) => reqByKey.get(k) && (
                <Tooltip key={k} title={reqByKey.get(k)!.requirement}>
                  <Tag className="!mr-0 !text-[10px] !py-0 hidden sm:inline-flex">{reqByKey.get(k)!.importance}</Tag>
                </Tooltip>
              ))}
            </span>
          ),
          extra: (
            <Popconfirm title="Remove this topic and its questions?" okText="Remove" okButtonProps={{ danger: true }}
                        onConfirm={() => setTopics((ts) => ts.filter((_, j) => j !== i))}
                        disabled={topics.length <= 1}>
              <Button size="small" type="text" danger icon={<CloseOutlined />} disabled={topics.length <= 1}
                      onClick={(e) => e.stopPropagation()} />
            </Popconfirm>
          ),
          children: (
            <div className="space-y-2.5">
              <div>
                <div className="text-[11px] font-semibold text-ink-3 uppercase tracking-wide mb-1">Topic</div>
                <Input value={t.label} onChange={(e) => upd(i, { label: e.target.value })} />
                {t.why && <div className="text-[12px] text-ink-3 mt-1">{t.why}</div>}
              </div>
              <div>
                <div className="text-[11px] font-semibold text-ink-3 uppercase tracking-wide mb-1">Opening question</div>
                <Input.TextArea value={t.opening_question} autoSize={{ minRows: 1, maxRows: 4 }}
                                onChange={(e) => upd(i, { opening_question: e.target.value })} />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-ink-3 uppercase tracking-wide mb-1">If the answer is strong, escalate to</div>
                <Input.TextArea value={t.harder_followup || ""} autoSize={{ minRows: 1, maxRows: 4 }}
                                placeholder="Optional harder follow-up"
                                onChange={(e) => upd(i, { harder_followup: e.target.value })} />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-ink-3 uppercase tracking-wide mb-1">
                  Bank · {t.question_bank?.length || 0} more the interviewer can pick from
                </div>
                <div className="space-y-1.5">
                  {(t.question_bank || []).map((q, k) => (
                    <div key={k} className="flex gap-1.5 items-start">
                      <span className="text-[11px] text-ink-3 tabular-nums mt-2 w-4 text-right">{k + 1}</span>
                      <Input.TextArea value={q} autoSize={{ minRows: 1, maxRows: 3 }}
                                      onChange={(e) => updBank(i, k, e.target.value)} />
                      <Button size="small" type="text" icon={<CloseOutlined />} className="!mt-0.5"
                              onClick={() => upd(i, { question_bank: (t.question_bank || []).filter((_, m) => m !== k) })} />
                    </div>
                  ))}
                </div>
                <Button size="small" type="dashed" icon={<PlusOutlined />} className="!mt-2"
                        onClick={() => upd(i, { question_bank: [...(t.question_bank || []), ""] })}>
                  Add a question
                </Button>
              </div>
            </div>
          ),
        }))}
      />
      <Button size="small" type="dashed" className="!mt-3" icon={<PlusOutlined />}
              onClick={() => {
                const key = `recruiter-${Date.now()}`;
                setTopics((ts) => [...ts, { key, label: "My topic", opening_question: "", source: "recruiter", why: null, question_bank: [] }]);
                setOpenKeys((k) => [...k, key]);
              }}>
        Add my topic
      </Button>

      {coding && exercises > 0 && (
        <div className="mt-4">
          <div className="text-[13px] font-semibold text-ink mb-1.5">Coding round · {exercises} exercises (AI-chosen blend)</div>
          {challenges.map((c, i) => (
            <div key={i} className="text-[12px] text-ink-2 mb-1">
              <Tag className="!text-[11px]">{c.kind} · {c.difficulty}</Tag>{c.prompt.slice(0, 110)}…
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 justify-end items-center mt-4">
        {!isDraft && <span className="text-[12px] text-ink-3 mr-auto">Changes reach the candidate when they join.</span>}
        <Button loading={busy === "save"} onClick={() => save(false)}>Save plan</Button>
        {isDraft && (
          <Button type="primary" icon={<SendOutlined />} loading={busy === "send"} onClick={() => save(true)}>
            Approve &amp; send invite
          </Button>
        )}
      </div>
    </div>
  );
}
