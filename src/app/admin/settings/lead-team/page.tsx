"use client";

/**
 * Lead Settings — who has a tab on the living sheet, and the highlighter colours.
 * Explicit list, seeded once from the Business Development department:
 * explicit beats derived the moment a department label drifts.
 */
import { useState } from "react";
import { App, Button, ColorPicker, Input, Modal, Popconfirm, Select, Skeleton, Tabs } from "antd";
import EmailsTab from "./_emails";
import { DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface TeamResp {
  members: { id: string; name: string; email: string }[];
  candidates: { id: string; name: string }[];
}

const MEANINGS: [string, string][] = [
  ["yellow", "Warm — showed interest"],
  ["green", "Worked — batch done"],
  ["blue", "Priority — chase this week"],
];
// Mirrors _DEFAULT_HIGHLIGHTS on the API — the shipped scheme reset returns to.
const DEFAULT_COLORS: Record<string, string> = {
  yellow: "#fef9c3", green: "#dcfce7", blue: "#dbeafe",
};

interface OutreachTemplate { id: string; name: string; subject: string | null; body: string }

/** The outreach template editor — replaces the old Templates page. Rows are
 *  created approved and edited in place: no families, versions, or approval
 *  gates for a three-person team. */
function TemplatesSection() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<OutreachTemplate> | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: templates } = useQuery({
    queryKey: ["bd-outreach-templates"],
    queryFn: () => api.get<OutreachTemplate[]>("/bd-leads/outreach-templates"),
  });

  async function save() {
    if (!editing?.name || !editing?.subject || !editing?.body) {
      message.warning("Name, subject and body are all needed");
      return;
    }
    setBusy(true);
    try {
      if (editing.id) await api.put(`/bd-leads/outreach-templates/${editing.id}`, editing);
      else await api.post("/bd-leads/outreach-templates", editing);
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["bd-outreach-templates"] });
      message.success("Saved");
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    await api.delete(`/bd-leads/outreach-templates/${id}`);
    qc.invalidateQueries({ queryKey: ["bd-outreach-templates"] });
  }

  return (
    <section className="md:col-span-2 xl:col-span-1">
      <h2 className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-2">
        Outreach templates — what the Email button offers
      </h2>
      <div className="rounded-xl border border-line/70 bg-surface divide-y divide-line">
        {(templates || []).map((t) => (
          <div key={t.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-ink">{t.name}</div>
              <div className="text-xs text-ink-3 truncate">{t.subject}</div>
            </div>
            <Button size="small" type="text" icon={<EditOutlined />} onClick={() => setEditing(t)} />
            <Popconfirm title="Delete this template?" onConfirm={() => remove(t.id)}>
              <Button size="small" type="text" icon={<DeleteOutlined />} />
            </Popconfirm>
          </div>
        ))}
        {(templates || []).length === 0 && (
          <div className="px-4 py-6 text-sm text-ink-3 text-center">
            No templates yet — the Email button needs at least one.
          </div>
        )}
      </div>
      <Button size="small" className="mt-3" icon={<PlusOutlined />} onClick={() => setEditing({})}>
        New template
      </Button>

      <Modal
        open={!!editing}
        title={editing?.id ? "Edit template" : "New template"}
        okText="Save" confirmLoading={busy}
        onOk={save} onCancel={() => setEditing(null)}
      >
        {editing && (
          <div className="space-y-3">
            <Input placeholder="Name (shown in the picker)" value={editing.name || ""}
              onChange={(e) => setEditing((t) => ({ ...t, name: e.target.value }))} />
            <Input placeholder="Subject" value={editing.subject || ""}
              onChange={(e) => setEditing((t) => ({ ...t, subject: e.target.value }))} />
            <Input.TextArea rows={8} placeholder="Body" value={editing.body || ""}
              onChange={(e) => setEditing((t) => ({ ...t, body: e.target.value }))} />
            <div className="text-[11px] text-ink-3">
              Merge fields: {"{{first_name}} {{name}} {{company}} {{designation}} {{location}}"} — filled per lead at send time.
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

export default function LeadSettingsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [adding, setAdding] = useState<string | null>(null);

  const { data: team, isLoading } = useQuery({
    queryKey: ["bd-team"],
    queryFn: () => api.get<TeamResp>("/bd-leads/team"),
  });
  const { data: settings } = useQuery({
    queryKey: ["bd-settings"],
    queryFn: () => api.get<{ highlight_colors: Record<string, string> }>("/bd-leads/settings"),
  });

  async function add() {
    if (!adding) return;
    await api.post(`/bd-leads/team/${adding}`);
    setAdding(null);
    qc.invalidateQueries({ queryKey: ["bd-team"] });
    qc.invalidateQueries({ queryKey: ["bd-leads"] });
    message.success("Added");
  }
  async function remove(id: string) {
    await api.delete(`/bd-leads/team/${id}`);
    qc.invalidateQueries({ queryKey: ["bd-team"] });
    qc.invalidateQueries({ queryKey: ["bd-leads"] });
    message.success("Removed — their leads stay visible under Everyone");
  }
  async function setColor(key: string, hex: string) {
    const next = { ...(settings?.highlight_colors || {}), [key]: hex };
    await api.put("/bd-leads/settings", { highlight_colors: next });
    qc.invalidateQueries({ queryKey: ["bd-settings"] });
  }
  const colorsChanged = !!settings && MEANINGS.some(
    ([key]) =>
      (settings?.highlight_colors?.[key] || "").toLowerCase() !== DEFAULT_COLORS[key],
  );
  async function resetColors() {
    await api.put("/bd-leads/settings", { highlight_colors: DEFAULT_COLORS });
    qc.invalidateQueries({ queryKey: ["bd-settings"] });
    message.success("Back to the default scheme — existing rows re-tinted");
  }

  if (isLoading || !team) return <div className="p-6"><Skeleton active paragraph={{ rows: 8 }} /></div>;

  const teamTab = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        <section>
          <h2 className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-2">
            Members — each gets a tab on the sheet
          </h2>
          <div className="rounded-xl border border-line/70 bg-surface divide-y divide-line">
            {team.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-ink">{m.name}</div>
                  <div className="text-xs text-ink-3 truncate">{m.email}</div>
                </div>
                <Popconfirm title="Remove from the lead team?"
                  description="Their leads stay visible — only the tab goes."
                  onConfirm={() => remove(m.id)}>
                  <Button size="small" type="text" icon={<DeleteOutlined />} />
                </Popconfirm>
              </div>
            ))}
            {team.members.length === 0 && (
              <div className="px-4 py-6 text-sm text-ink-3 text-center">No members yet.</div>
            )}
          </div>
          <div className="flex gap-2 mt-3">
            <Select
              className="flex-1" size="small" showSearch optionFilterProp="label"
              placeholder="Add a person…" value={adding} onChange={setAdding}
              options={team.candidates.map((c) => ({ value: c.id, label: c.name }))}
            />
            <Button size="small" type="primary" icon={<PlusOutlined />} disabled={!adding} onClick={add}>
              Add
            </Button>
          </div>
        </section>

        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h2 className="text-[11px] uppercase tracking-wider font-semibold text-ink-2">
              Highlighter colours — one scheme the whole team knows
            </h2>
            {colorsChanged && (
              <Popconfirm
                title="Reset to the default scheme?"
                description="Every meaning returns to its shipped colour — existing rows re-tint."
                onConfirm={resetColors}
              >
                <button className="text-[11px] text-ink-3 hover:text-ink-2 underline decoration-dotted underline-offset-2">
                  Reset all
                </button>
              </Popconfirm>
            )}
          </div>
          <div className="rounded-xl border border-line/70 bg-surface divide-y divide-line">
            {MEANINGS.map(([key, label]) => (
              <div key={key} className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-sm text-ink flex-1">{label}</span>
                {!!settings && (settings.highlight_colors?.[key] || "").toLowerCase() !== DEFAULT_COLORS[key] && (
                  <button
                    className="text-[11px] text-ink-3 hover:text-ink-2 underline decoration-dotted underline-offset-2"
                    onClick={() => void setColor(key, DEFAULT_COLORS[key])}
                  >
                    Reset
                  </button>
                )}
                <ColorPicker
                  size="small"
                  disabledAlpha
                  value={settings?.highlight_colors?.[key]}
                  presets={[{ label: "Sheet-friendly", colors: [
                    "#fef9c3", "#fde68a", "#dcfce7", "#bbf7d0", "#dbeafe",
                    "#bfdbfe", "#fce7f3", "#fbcfe8", "#ede9fe", "#e2e8f0",
                  ] }]}
                  onChangeComplete={(c) => void setColor(key, c.toHexString())}
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-3 mt-2">
            Rows store the meaning, not the colour — changing a colour re-tints every existing row.
          </p>
        </section>

    </div>
  );

  // Templates moved into the Emails tab (P1, 2026-09-03).
  void TemplatesSection;

  return (
    <div className="p-4 md:p-6 max-w-[1400px] mx-auto">
      <Tabs
        defaultActiveKey={typeof window !== "undefined" && window.location.hash === "#emails" ? "emails" : "team"}
        items={[
          { key: "team", label: "Team & colours", children: teamTab },
          { key: "emails", label: "Emails", children: <EmailsTab /> },
        ]}
      />
    </div>
  );
}
