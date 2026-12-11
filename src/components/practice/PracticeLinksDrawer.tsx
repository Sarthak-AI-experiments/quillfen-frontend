"use client";

/**
 * Share a practice link — the no-email way in.
 *
 * One link per requirement (and language/voice/length), circulated on
 * WhatsApp or a notice board. Whoever opens it enters name + phone and lands
 * in the lobby; every join shows up in the Call Practice list like any other
 * call. Links can be switched off, dated and capped from here.
 */
import { useState } from "react";
import { App, Button, Drawer, Input, InputNumber, Popconfirm, Segmented, Select, Switch, Tooltip } from "antd";
import { CopyOutlined, LinkOutlined, PlusOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/datetime";

interface JDRow { id: string; code: string; title: string;
                  interview_plan?: { kind?: string; duration_min?: number | null; topics?: unknown[] } | null }

export interface PracticeLink {
  id: string; slug: string; url: string; jd_id: string; jd_title: string | null; label: string | null;
  language: string | null; voice: string | null; max_duration_min: number | null;
  enabled: boolean; expires_at: string | null; max_uses: number | null; uses: number; open: boolean;
  created_by_name: string | null; created_at: string;
}

function L({ children }: { children: React.ReactNode }) {
  return <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">{children}</div>;
}
const HELP = "text-[12px] text-ink-3 mt-1.5 leading-snug";

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function PracticeLinksDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [jdId, setJdId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [language, setLanguage] = useState<"Hindi" | "Hinglish" | "English">("Hindi");
  const [voice, setVoice] = useState<string>("auto");
  const [duration, setDuration] = useState<number>(15);
  const [expiresDays, setExpiresDays] = useState<number | null>(30);
  const [maxUses, setMaxUses] = useState<number | null>(null);

  const { data: links, isLoading } = useQuery({
    queryKey: ["practice-links"],
    queryFn: () => api.get<PracticeLink[]>("/practice-links"),
    enabled: open,
  });
  const { data: jds } = useQuery({
    queryKey: ["jds", "open-for-practice"],
    queryFn: () => api.post<JDRow[]>("/jds/search", { status: ["open"], limit: 200 }),
    enabled: open,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["practice-links"] });

  function pickJd(id: string | null) {
    setJdId(id);
    const j = (jds || []).find((x) => x.id === id);
    const d = j?.interview_plan?.kind === "practice" ? j.interview_plan.duration_min : null;
    if (d) setDuration(Math.max(5, Math.min(45, d)));
  }

  const create = useMutation({
    mutationFn: () => api.post<PracticeLink>("/practice-links", {
      jd_id: jdId, label: label.trim() || null, language,
      voice: voice === "auto" ? null : voice, max_duration_min: duration,
      expires_days: expiresDays || null, max_uses: maxUses || null,
    }),
    onSuccess: async (link) => {
      invalidate();
      setCreating(false); setLabel(""); setMaxUses(null);
      const ok = await copy(link.url);
      message.success(ok ? "Link created and copied — paste it wherever your callers are." : "Link created.");
    },
    onError: (e) => message.error(e instanceof ApiError ? e.message : "Could not create the link"),
  });

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api.patch<PracticeLink>(`/practice-links/${id}`, { enabled }),
    onSuccess: (l) => { invalidate(); message.success(l.enabled ? "Link switched on" : "Link switched off — anyone opening it now sees a closed notice"); },
    onError: (e) => message.error(e instanceof ApiError ? e.message : "Could not update the link"),
  });

  return (
    <Drawer open={open} onClose={onClose} width={560} destroyOnHidden title="Share a practice link"
            extra={!creating && <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New link</Button>}>
      <div className="flex flex-col gap-5">
        <div className={HELP + " !mt-0"}>
          One link for a whole batch — send it on WhatsApp or put it on a notice board. Whoever opens it types their name,
          phone and organisation and goes straight into the check-in room. Each call then appears in this list under their name,
          with the report and verdict as usual. No email is sent.
        </div>

        {creating && (
          <div className="rounded-xl border border-line bg-surface-2 p-4 flex flex-col gap-4">
            <div>
              <L>The brief</L>
              <Select showSearch optionFilterProp="label" className="!w-full" placeholder="Pick the requirement that holds the pitch"
                      value={jdId} onChange={pickJd}
                      options={(jds || []).map((j) => ({ value: j.id, label: `${j.title} · ${j.code}` }))} />
            </div>
            <div>
              <L>Label <span className="font-normal text-ink-3">· optional</span></L>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Batch 2 · Mumbai volunteers" maxLength={120} />
              <div className={HELP}>Only you see this — it tells links for the same round apart.</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <L>Language</L>
                <Select value={language} onChange={(v) => { setLanguage(v); setVoice("auto"); }} className="!w-full"
                        options={[{ value: "Hindi", label: "Hindi · हिन्दी" }, { value: "Hinglish", label: "Hinglish · Hindi with English terms" },
                                  { value: "English", label: "English" }]} />
              </div>
              <div>
                <L>Voice of the person called</L>
                <Select value={voice} onChange={setVoice} className="!w-full"
                        options={[
                          { value: "auto", label: language === "English" ? "Auto · Matthew" : "Auto · Arjun (Hindi)" },
                          { value: "arjun", label: "Arjun · Indian, masculine" }, { value: "kiara", label: "Kiara · Indian, feminine" },
                          { value: "matthew", label: "Matthew · US, masculine" }, { value: "tiffany", label: "Tiffany · US, feminine" },
                        ]} />
              </div>
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-3 items-end">
              <div>
                <L>Length</L>
                <Segmented value={[10, 15, 20].includes(duration) ? duration : "custom"}
                           onChange={(v) => { if (v !== "custom") setDuration(v as number); }}
                           options={[{ label: "10", value: 10 }, { label: "15", value: 15 }, { label: "20", value: 20 }]} />
              </div>
              <InputNumber min={5} max={45} value={duration} onChange={(v) => setDuration(v || 15)} addonAfter="min" className="!w-full" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <L>Link works for</L>
                <InputNumber min={1} max={365} value={expiresDays} onChange={(v) => setExpiresDays(v ?? null)} addonAfter="days" className="!w-full" placeholder="No expiry" />
              </div>
              <div>
                <L>Max calls <span className="font-normal text-ink-3">· optional</span></L>
                <InputNumber min={1} max={10000} value={maxUses} onChange={(v) => setMaxUses(v ?? null)} className="!w-full" placeholder="Unlimited" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="primary" icon={<LinkOutlined />} loading={create.isPending} disabled={!jdId} onClick={() => create.mutate()}>
                Create &amp; copy link
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {isLoading && <div className={HELP}>Loading links…</div>}
          {!isLoading && !(links || []).length && !creating && (
            <div className="rounded-xl border border-dashed border-line p-6 text-center text-[13px] text-ink-3">
              No links yet. Create one and send it to your callers.
            </div>
          )}
          {(links || []).map((l) => (
            <div key={l.id} className={`rounded-xl border border-line p-3.5 flex flex-col gap-2 ${l.open ? "" : "opacity-70"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-ink truncate">{l.jd_title || "Requirement"}</div>
                  <div className="text-[12px] text-ink-3 truncate">
                    {l.label ? `${l.label} · ` : ""}{l.language || "Hindi"}{l.max_duration_min ? ` · ${l.max_duration_min} min` : ""}
                    {" · "}{l.uses} {l.uses === 1 ? "call" : "calls"}{l.max_uses ? ` of ${l.max_uses}` : ""}
                    {l.expires_at ? ` · until ${new Date(l.expires_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
                    {" · "}{timeAgo(l.created_at)}{l.created_by_name ? ` by ${l.created_by_name}` : ""}
                  </div>
                </div>
                <Tooltip title={l.enabled ? "Switch off — the link stops working" : "Switch on"}>
                  <Popconfirm title={l.enabled ? "Switch this link off?" : "Switch this link on?"}
                              description={l.enabled ? "Anyone who opens it will see a closed notice. Calls already made are kept." : undefined}
                              onConfirm={() => toggle.mutate({ id: l.id, enabled: !l.enabled })} okText={l.enabled ? "Switch off" : "Switch on"}>
                    <Switch size="small" checked={l.enabled} loading={toggle.isPending} />
                  </Popconfirm>
                </Tooltip>
              </div>
              <div className="flex items-center gap-2">
                <Input readOnly value={l.url} size="small" className="font-mono !text-[12px]" onFocus={(e) => e.target.select()} />
                <Button size="small" icon={<CopyOutlined />} onClick={async () => message.success((await copy(l.url)) ? "Link copied" : "Select the link and copy it")}>
                  Copy
                </Button>
              </div>
              {!l.open && <div className="text-[12px] text-amber-700 dark:text-amber-300">{!l.enabled ? "Switched off." : l.max_uses && l.uses >= l.max_uses ? "Reached its call limit." : "Expired."}</div>}
            </div>
          ))}
        </div>
      </div>
    </Drawer>
  );
}
