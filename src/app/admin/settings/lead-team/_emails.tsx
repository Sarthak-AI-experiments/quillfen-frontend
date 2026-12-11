"use client";

/**
 * Lead Settings → Emails. Everything the outreach mail is made of, in the
 * order it is assembled: who it is from, the footer under every signature,
 * whether each BD's signature is complete, and the templates by stage.
 * Managers only (leads · edit at scope all) — the same gate as the API.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Alert, App, Button, Drawer, Input, InputNumber, Popconfirm, Radio, Select, Switch, Table, Tag, Tooltip,
} from "antd";
import { DeleteOutlined, EditOutlined, LockOutlined, PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface OutreachSettings {
  sender_policy: "own" | "shared";
  cc_bd: boolean;
  daily_cap: number;
  resend_days: number;
  default_followup_days: number;
  footer: { tagline: string; website: string; linkedin: string; badges: string[] };
}
export interface OutreachTemplate {
  id: string; family_id: string; name: string; subject: string | null; body: string;
  stage: "cold" | "followup" | "warm" | "dormant"; requires_opener: boolean;
}
interface TeamResp {
  members: { id: string; name: string; email: string; designation?: string | null; phone?: string | null; linkedin_url?: string | null; signature_complete?: boolean }[];
}

export const STAGE_LABEL: Record<OutreachTemplate["stage"], string> = {
  cold: "Cold · first touch", followup: "Follow-up", warm: "Warm · after contact", dormant: "Dormant · 60+ days quiet",
};
export const STAGE_TONE: Record<OutreachTemplate["stage"], string> = {
  cold: "geekblue", followup: "gold", warm: "green", dormant: "default",
};
const STAGE_ORDER: OutreachTemplate["stage"][] = ["cold", "followup", "warm", "dormant"];
const MERGE_FIELDS = ["first_name", "name", "company", "designation", "location", "opener", "sender_first_name", "sender_name", "sender_title", "sender_phone"];

function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line">
      <h3 className="m-0 text-[13px] font-semibold text-ink">{children}</h3>
      {right}
    </div>
  );
}
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-t border-line first:border-t-0 first:pt-0">
      <div className="min-w-0">
        <div className="text-sm text-ink">{label}</div>
        {hint && <div className="text-xs text-ink-2">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function EmailsTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { data: settings } = useQuery({
    queryKey: ["bd-settings"],
    queryFn: () => api.get<{ highlight_colors: Record<string, string>; outreach: OutreachSettings }>("/bd-leads/settings"),
  });
  const { data: team } = useQuery({ queryKey: ["bd-team"], queryFn: () => api.get<TeamResp>("/bd-leads/team") });
  const { data: templates } = useQuery({
    queryKey: ["bd-outreach-templates"],
    queryFn: () => api.get<OutreachTemplate[]>("/bd-leads/outreach-templates"),
  });
  const o = settings?.outreach;

  // Footer text fields save on blur; switches and numbers save on change.
  const [footer, setFooter] = useState<OutreachSettings["footer"] | null>(null);
  useEffect(() => { if (o && !footer) setFooter(o.footer); }, [o, footer]);

  async function put(patch: Partial<OutreachSettings>) {
    if (!o) return;
    await api.put("/bd-leads/settings", { outreach: { ...o, ...patch, footer: { ...(footer || o.footer), ...(patch.footer || {}) } } });
    qc.invalidateQueries({ queryKey: ["bd-settings"] });
  }

  const [editing, setEditing] = useState<Partial<OutreachTemplate> | null>(null);
  const [busy, setBusy] = useState(false);
  async function saveTemplate() {
    if (!editing?.name || !editing?.subject || !editing?.body) { message.warning("Name, subject and body are all needed"); return; }
    setBusy(true);
    try {
      const payload = { name: editing.name, subject: editing.subject, body: editing.body, stage: editing.stage || "cold", requires_opener: !!editing.requires_opener || editing.body.includes("{{opener}}") };
      if (editing.id) await api.put(`/bd-leads/outreach-templates/${editing.id}`, payload);
      else await api.post("/bd-leads/outreach-templates", payload);
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["bd-outreach-templates"] });
      message.success("Saved");
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function removeTemplate(id: string) {
    await api.delete(`/bd-leads/outreach-templates/${id}`);
    qc.invalidateQueries({ queryKey: ["bd-outreach-templates"] });
  }

  // Live preview in the editor: the API renders against a sample lead as the
  // editor's own signature, so what you see is the real assembly.
  const [previewKey, setPreviewKey] = useState(0);
  useEffect(() => { const t = setTimeout(() => setPreviewKey((k) => k + 1), 450); return () => clearTimeout(t); }, [editing?.subject, editing?.body]);
  const { data: sample } = useQuery({
    queryKey: ["bd-outreach-sample", previewKey],
    queryFn: () => api.post<{ items: { subject: string; html: string }[] }>("/bd-leads/outreach/preview", {
      lead_ids: [], sample: true, subject: editing?.subject || "", body: editing?.body || "",
    }),
    enabled: !!editing && !!(editing.subject || editing.body),
  });

  const missing = useMemo(() => (team?.members || []).filter((m) => !m.signature_complete), [team]);
  const sorted = useMemo(() => [...(templates || [])].sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || a.name.localeCompare(b.name)), [templates]);

  if (!o) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,380px)_1fr] gap-4 items-start">
      {/* ── left: sending, footer, signatures ── */}
      <div className="grid gap-4">
        <section className="rounded-lg border border-line bg-surface">
          <SectionTitle right={<Tag color="green" className="!m-0">Sender verified</Tag>}>Sending</SectionTitle>
          <div className="p-4">
            <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-2">Sender</div>
            <Radio.Group
              className="flex flex-col gap-2" value={o.sender_policy}
              onChange={(e) => void put({ sender_policy: e.target.value })}
            >
              <Radio value="own" className="!items-start rounded-md border border-line px-3 py-2 w-full">
                <div className="text-sm text-ink">Each BD&rsquo;s own address</div>
                <div className="text-xs text-ink-2">From and Reply-To are the BD. Prospects see a person; replies land with them.</div>
              </Radio>
              <Radio value="shared" className="!items-start rounded-md border border-line px-3 py-2 w-full">
                <div className="text-sm text-ink">Shared mailbox · one@example.com</div>
                <div className="text-xs text-ink-2">BD&rsquo;s name as display name, replies to bd@.</div>
              </Radio>
            </Radio.Group>
            <div className="mt-3">
              <Row label="Copy bd@example.com" hint="Every send is CC&rsquo;d so the team inbox holds the thread.">
                <Switch size="small" checked={o.cc_bd} onChange={(v) => void put({ cc_bd: v })} />
              </Row>
              <Row label="Unsubscribe line" hint="Always on. Removed leads go to the suppression list automatically.">
                <Tooltip title="Not switchable — cheap insurance for a B2B list."><span><Switch size="small" checked disabled /> <LockOutlined className="text-ink-3 ml-1" /></span></Tooltip>
              </Row>
            </div>
            <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mt-4 mb-1">Guardrails</div>
            <Row label="Daily cap per BD" hint="Sends beyond this wait for tomorrow.">
              <InputNumber size="small" min={1} max={500} value={o.daily_cap} onChange={(v) => v && void put({ daily_cap: Number(v) })} />
            </Row>
            <Row label="Same template, same lead" hint="Blocked inside this window.">
              <InputNumber size="small" min={0} max={90} value={o.resend_days} addonAfter="days" onChange={(v) => v !== null && void put({ resend_days: Number(v) })} />
            </Row>
            <Row label="Default follow-up" hint="Working days. Scheduling lands with the next release.">
              <InputNumber size="small" min={1} max={30} value={o.default_followup_days} addonAfter="wd" onChange={(v) => v && void put({ default_followup_days: Number(v) })} />
            </Row>
          </div>
        </section>

        <section className="rounded-lg border border-line bg-surface">
          <SectionTitle right={<span className="text-xs text-ink-2">under every signature</span>}>Company footer</SectionTitle>
          <div className="p-4 space-y-3">
            <div>
              <div className="text-xs text-ink-2 mb-1">Tagline</div>
              <Input value={footer?.tagline ?? ""} onChange={(e) => setFooter((f) => ({ ...(f || o.footer), tagline: e.target.value }))} onBlur={() => void put({})} />
            </div>
            <div>
              <div className="text-xs text-ink-2 mb-1">Website</div>
              <Input value={footer?.website ?? ""} onChange={(e) => setFooter((f) => ({ ...(f || o.footer), website: e.target.value }))} onBlur={() => void put({})} />
            </div>
            <div>
              <div className="text-xs text-ink-2 mb-1">Company LinkedIn</div>
              <Input value={footer?.linkedin ?? ""} onChange={(e) => setFooter((f) => ({ ...(f || o.footer), linkedin: e.target.value }))} onBlur={() => void put({})} />
            </div>
            <div>
              <div className="text-xs text-ink-2 mb-1">Badges</div>
              <Select
                mode="tags" className="w-full" value={footer?.badges ?? []} tokenSeparators={[","]}
                onChange={(v) => { setFooter((f) => ({ ...(f || o.footer), badges: v })); void put({ footer: { ...(footer || o.footer), badges: v } }); }}
                options={["CMMI Level 5", "ISO 27001", "ISO 9001"].map((b) => ({ value: b, label: b }))}
              />
            </div>
            <div className="text-xs text-ink-3">Logo is the app lockup. The capability deck attachment lands with the next release.</div>
          </div>
        </section>

        <section className="rounded-lg border border-line bg-surface">
          <SectionTitle right={missing.length ? <Tag color="gold" className="!m-0">{missing.length} missing</Tag> : <Tag color="green" className="!m-0">all complete</Tag>}>Signatures</SectionTitle>
          <div className="p-4">
            <div className="text-xs text-ink-2 mb-2">Name and designation come from People. Phone and LinkedIn each BD fills once — Compose asks the first time.</div>
            <div className="divide-y divide-line">
              {(team?.members || []).map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <div className="text-sm text-ink">{m.name}</div>
                    <div className="text-xs text-ink-2 truncate">{[m.designation, m.phone, m.linkedin_url ? "LinkedIn ✓" : null].filter(Boolean).join(" · ") || "no details yet"}</div>
                  </div>
                  {m.signature_complete ? <Tag color="green" className="!m-0">complete</Tag> : <Tag color="gold" className="!m-0">{[!m.phone && "phone", !m.linkedin_url && "LinkedIn"].filter(Boolean).join(" + ")} missing</Tag>}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* ── right: templates ── */}
      <section className="rounded-lg border border-line bg-surface">
        <SectionTitle right={<Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setEditing({ stage: "cold" })}>New template</Button>}>
          Templates <span className="text-ink-2 font-normal">· {sorted.length} by stage</span>
        </SectionTitle>
        <Table<OutreachTemplate>
          size="small" rowKey="id" pagination={false} dataSource={sorted}
          columns={[
            { title: "Stage", dataIndex: "stage", width: 150, render: (s: OutreachTemplate["stage"]) => <Tag color={STAGE_TONE[s]} className="!m-0">{STAGE_LABEL[s].split(" · ")[0]}</Tag> },
            { title: "Name", dataIndex: "name", render: (v: string, t) => <div><div className="font-medium text-ink">{v}</div><div className="text-xs text-ink-2 truncate max-w-[360px]">{t.subject}</div></div> },
            { title: "Slot", dataIndex: "requires_opener", width: 150, render: (v: boolean) => v ? <Tag color="gold" className="!m-0 font-mono text-[11px]">opener · required</Tag> : <span className="text-ink-3">—</span> },
            { title: "", width: 84, align: "right", render: (_v, t) => (
              <span className="inline-flex gap-1">
                <Button size="small" type="text" icon={<EditOutlined />} onClick={() => setEditing(t)} />
                <Popconfirm title="Delete this template?" onConfirm={() => void removeTemplate(t.id)}>
                  <Button size="small" type="text" icon={<DeleteOutlined />} />
                </Popconfirm>
              </span>
            ) },
          ]}
        />
        <div className="px-4 py-3 text-xs text-ink-3 border-t border-line">
          A body containing <code className="font-mono">{"{{opener}}"}</code> needs a personal line per recipient in Compose — it is what makes the note personal rather than a merge. Signature and footer are added automatically.
        </div>
      </section>

      <Drawer
        open={!!editing} width={880} onClose={() => setEditing(null)}
        title={editing?.id ? `Edit template · ${editing.name}` : "New template"}
        extra={<Button type="primary" loading={busy} onClick={saveTemplate}>Save</Button>}
      >
        {editing && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-3">
              <div>
                <div className="text-xs text-ink-2 mb-1">Stage</div>
                <Select className="w-full" value={editing.stage || "cold"} onChange={(v) => setEditing((t) => ({ ...t, stage: v }))}
                  options={STAGE_ORDER.map((s) => ({ value: s, label: <span><Tag color={STAGE_TONE[s]}>{STAGE_LABEL[s].split(" · ")[0]}</Tag>{STAGE_LABEL[s].split(" · ")[1] || ""}</span> }))} />
              </div>
              <div>
                <div className="text-xs text-ink-2 mb-1">Name (shown in the picker)</div>
                <Input value={editing.name || ""} onChange={(e) => setEditing((t) => ({ ...t, name: e.target.value }))} />
              </div>
              <div>
                <div className="text-xs text-ink-2 mb-1">Subject</div>
                <Input value={editing.subject || ""} onChange={(e) => setEditing((t) => ({ ...t, subject: e.target.value }))} />
              </div>
              <div>
                <div className="text-xs text-ink-2 mb-1">Body</div>
                <Input.TextArea rows={12} value={editing.body || ""} onChange={(e) => setEditing((t) => ({ ...t, body: e.target.value }))} />
                <div className="flex flex-wrap gap-1 mt-2">
                  {MERGE_FIELDS.map((f) => (
                    <button key={f} type="button"
                      className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${f === "opener" ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-300" : "border-dashed border-line text-ink-2 hover:text-ink"}`}
                      onClick={() => setEditing((t) => ({ ...t, body: `${t?.body || ""}{{${f}}}` }))}
                    >{`{{${f}}}`}</button>
                  ))}
                </div>
              </div>
              <Row label="Needs a personal opener" hint="Compose requires one line per recipient before Send.">
                <Switch size="small" checked={!!editing.requires_opener || (editing.body || "").includes("{{opener}}")} onChange={(v) => setEditing((t) => ({ ...t, requires_opener: v }))} />
              </Row>
              {editing.requires_opener && !(editing.body || "").includes("{{opener}}") && (
                <Alert type="warning" showIcon message="The body has no {{opener}} slot yet — add it where the personal line should go." />
              )}
            </div>
            <div>
              <div className="text-xs text-ink-2 mb-1">Preview · sample lead, as you</div>
              {sample?.items?.[0] ? (
                <div className="rounded-md border border-line overflow-hidden bg-white">
                  <div className="px-3 py-2 text-xs border-b border-line text-neutral-700 bg-neutral-50"><b>{sample.items[0].subject}</b></div>
                  <iframe title="preview" sandbox="" srcDoc={sample.items[0].html} className="w-full h-[560px] border-0 bg-white" />
                </div>
              ) : <div className="text-sm text-ink-3 py-8 text-center rounded-md border border-dashed border-line">Type a subject and body to see it assembled.</div>}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
