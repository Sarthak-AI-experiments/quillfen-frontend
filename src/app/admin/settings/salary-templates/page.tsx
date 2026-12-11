"use client";

/**
 * Settings → Salary templates. The Zoho-Payroll-style configuration behind
 * offer letters (Satish 2026-09-16): a components master (how each line is
 * computed), per-entity templates that compose them, and the entity rows
 * themselves (letterhead facts and defaults). A live "try a CTC" panel shows
 * the annexure a template produces before anyone issues a letter.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Checkbox, Drawer, Input, InputNumber, Modal, Select, Switch, Table, Tabs, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { DeleteOutlined, PlusOutlined, ArrowUpOutlined, ArrowDownOutlined } from "@ant-design/icons";
import { PAGE_SHELL } from "@/components/ui";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import {
  offersApi, inr, CALC_LABEL, KIND_LABEL,
  type LegalEntity, type SalaryComponent, type SalaryTemplate, type TemplateRow, type ComponentCalc, type ComponentKind, type Annexure,
} from "@/lib/offers";

const CALCS = Object.keys(CALC_LABEL) as ComponentCalc[];
const KINDS = Object.keys(KIND_LABEL) as ComponentKind[];

export default function SalaryTemplatesPage() {
  const { loading, allowed } = useRequirePermission("offers", "view");
  const { can } = usePermissions();
  const canEdit = can("settings", "edit", "all");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [tab, setTab] = useState("templates");

  const { data: entities } = useQuery({ queryKey: ["legal-entities"], queryFn: () => offersApi.entities(), enabled: allowed });
  const { data: components, isLoading: loadingComponents } = useQuery({ queryKey: ["salary-components", true], queryFn: () => offersApi.components(true), enabled: allowed });
  const { data: templates, isLoading: loadingTemplates } = useQuery({ queryKey: ["salary-templates"], queryFn: () => offersApi.templates(undefined, true), enabled: allowed });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["salary-templates"] }); qc.invalidateQueries({ queryKey: ["salary-components"] }); qc.invalidateQueries({ queryKey: ["legal-entities"] }); };

  if (loading || !allowed) return null;

  return (
    <div className={PAGE_SHELL}>
      <Tabs activeKey={tab} onChange={setTab} tabBarExtraContent={!canEdit ? <span className="text-[12.5px] text-ink-3">Read-only</span> : undefined} items={[
        { key: "templates", label: "Templates", children: <TemplatesTab loading={loadingTemplates} entities={entities || []} components={components || []} templates={templates || []} canEdit={canEdit} onChanged={refresh} /> },
        { key: "components", label: `Components (${(components || []).filter((c) => c.active).length})`, children: <ComponentsTab loading={loadingComponents} components={components || []} canEdit={canEdit} onChanged={refresh} /> },
        { key: "entities", label: "Legal entities", children: <EntitiesTab entities={entities || []} canEdit={canEdit} onChanged={refresh} /> },
      ]} />
      <span className="hidden">{message ? "" : ""}</span>
    </div>
  );
}

/* ── templates ─────────────────────────────────────────────────────────── */
function TemplatesTab({ entities, components, templates, canEdit, onChanged, loading }: {
  entities: LegalEntity[]; components: SalaryComponent[]; templates: SalaryTemplate[]; canEdit: boolean; onChanged: () => void; loading?: boolean;
}) {
  const { message } = App.useApp();
  const [editing, setEditing] = useState<SalaryTemplate | "new" | null>(null);
  const byEntity = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const cols: ColumnsType<SalaryTemplate> = [
    { title: "Entity", dataIndex: "entity_id", render: (v: string) => byEntity.get(v)?.short_name || "—" },
    { title: "Template", dataIndex: "name", render: (v: string, r) => <span className="font-medium text-ink">{v}{r.is_default && <span className="text-ink-3 font-normal"> · default</span>}{!r.active && <span className="text-ink-3 font-normal"> · inactive</span>}</span> },
    { title: "Version", dataIndex: "version", width: 80, align: "right" },
    { title: "Lines", key: "lines", render: (_v, r) => <span className="text-ink-2 text-[12.5px]">{r.rows.map((x) => x.name).join(" · ")}</span> },
    { title: "", key: "act", width: 90, render: (_v, r) => <Button size="small" onClick={() => setEditing(r)}>{canEdit ? "Edit" : "View"}</Button> },
  ];
  return (
    <div className="space-y-3">
      {canEdit && <div className="flex justify-end"><Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing("new")}>New template</Button></div>}
      <div className="bg-surface border border-line rounded-xl overflow-hidden">
        <Table<SalaryTemplate> size="small" rowKey="id" columns={cols} dataSource={templates} pagination={false} loading={loading} />
      </div>
      {editing && (
        <TemplateEditor tpl={editing === "new" ? null : editing} entities={entities} components={components.filter((c) => c.active)} canEdit={canEdit}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); message.success("Template saved"); }} />
      )}
    </div>
  );
}

function TemplateEditor({ tpl, entities, components, canEdit, onClose, onSaved }: {
  tpl: SalaryTemplate | null; entities: LegalEntity[]; components: SalaryComponent[]; canEdit: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [entityId, setEntityId] = useState(tpl?.entity_id || entities[0]?.id || "");
  const [name, setName] = useState(tpl?.name || "Standard");
  const [isDefault, setIsDefault] = useState(tpl?.is_default ?? false);
  const [notes, setNotes] = useState(tpl?.notes || "");
  const [rows, setRows] = useState<TemplateRow[]>(tpl?.rows.map((r) => ({ component_id: r.component_id, calc_override: r.calc_override, value_override: r.value_override, sort: r.sort })) || []);
  const [ctc, setCtc] = useState(1050000);
  const [epf, setEpf] = useState(true);
  const [preview, setPreview] = useState<Annexure | null>(null);
  const [busy, setBusy] = useState(false);
  const compById = useMemo(() => new Map(components.map((c) => [c.id, c])), [components]);
  const unused = components.filter((c) => !rows.some((r) => r.component_id === c.id));

  // live sample: the server computes the unsaved rows, so the annexure updates as lines are arranged
  useEffect(() => {
    if (!rows.length || ctc < 100000) { setPreview(null); return; }
    const t = setTimeout(() => { offersApi.computeDraft(rows, ctc, epf).then(setPreview).catch(() => setPreview(null)); }, 300);
    return () => clearTimeout(t);
  }, [rows, ctc, epf]);

  const move = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= rows.length) return;
    const next = [...rows]; [next[i], next[j]] = [next[j], next[i]];
    setRows(next.map((r, k) => ({ ...r, sort: (k + 1) * 10 })));
  };
  const save = async () => {
    if (!entityId || !name.trim() || !rows.length) { message.warning("Pick an entity, a name and at least one component"); return; }
    setBusy(true);
    try {
      if (tpl) await offersApi.patchTemplate(tpl.id, { name: name.trim(), is_default: isDefault, notes: notes || null, rows });
      else await offersApi.createTemplate({ entity_id: entityId, name: name.trim(), is_default: isDefault, notes: notes || null, rows });
      onSaved();
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Drawer open width="min(920px, 92vw)" onClose={onClose} title={tpl ? `${tpl.name} · v${tpl.version}` : "New salary template"} destroyOnHidden
      footer={<div className="flex justify-end gap-2"><Button onClick={onClose}>Close</Button>{canEdit && <Button type="primary" loading={busy} onClick={save}>{tpl ? "Save (new version)" : "Create"}</Button>}</div>}>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-3 mb-4">
        <div><div className="text-[12.5px] text-ink-2 mb-1">Entity</div><Select className="!w-full" value={entityId} onChange={setEntityId} disabled={!!tpl || !canEdit} options={entities.map((e) => ({ value: e.id, label: e.legal_name }))} /></div>
        <div><div className="text-[12.5px] text-ink-2 mb-1">Template name</div><Input value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} /></div>
        <div className="self-end pb-1"><Checkbox checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} disabled={!canEdit}>Default for this entity</Checkbox></div>
      </div>
      <Input.TextArea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes for HR (optional)" className="!mb-4" disabled={!canEdit} />

      <div className="grid grid-cols-[1fr_320px] gap-5">
        <div>
          <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">Lines, in the order they print</div>
          <div className="border border-line rounded-lg divide-y divide-line">
            {rows.map((r, i) => {
              const c = compById.get(r.component_id); const calc = (r.calc_override || c?.calc) as ComponentCalc | undefined;
              const needsValue = calc && !["balance", "pf_employer", "pf_employee"].includes(calc);
              return (
                <div key={r.component_id} className="grid grid-cols-[1fr_180px_110px_auto] gap-2 items-center px-3 py-2 text-[13px]">
                  <div className="min-w-0"><div className="font-medium text-ink truncate">{c?.name || "?"}</div><div className="text-[11px] text-ink-3">{c ? KIND_LABEL[c.kind] : ""}{c && !c.part_of_ctc ? " · outside CTC" : ""}{c?.variable ? " · variable" : ""}</div></div>
                  <Select size="small" value={calc} disabled={!canEdit} onChange={(v) => setRows(rows.map((x, k) => k === i ? { ...x, calc_override: v === c?.calc ? null : v } : x))}
                    options={CALCS.map((k) => ({ value: k, label: CALC_LABEL[k] }))} />
                  {needsValue ? (
                    <InputNumber size="small" className="!w-full" disabled={!canEdit} value={r.value_override ?? c?.value ?? undefined}
                      addonAfter={calc === "fixed_annual" ? "₹" : "%"} onChange={(v) => setRows(rows.map((x, k) => k === i ? { ...x, value_override: v === c?.value ? null : v } : x))} />
                  ) : <span className="text-[11.5px] text-ink-3">{calc === "balance" ? "computed" : "statutory"}</span>}
                  <div className="flex gap-0.5">
                    <Button size="small" type="text" icon={<ArrowUpOutlined />} disabled={!canEdit || i === 0} onClick={() => move(i, -1)} />
                    <Button size="small" type="text" icon={<ArrowDownOutlined />} disabled={!canEdit || i === rows.length - 1} onClick={() => move(i, 1)} />
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={!canEdit} onClick={() => setRows(rows.filter((_, k) => k !== i))} />
                  </div>
                </div>
              );
            })}
            {!rows.length && <div className="px-3 py-4 text-[12.5px] text-ink-3">No lines yet — add components below.</div>}
          </div>
          {canEdit && unused.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {unused.map((c) => <Button key={c.id} size="small" icon={<PlusOutlined />} onClick={() => setRows([...rows, { component_id: c.id, calc_override: null, value_override: null, sort: (rows.length + 1) * 10 }])}>{c.name}</Button>)}
            </div>
          )}
          <div className="text-[11.5px] text-ink-3 mt-2">Exactly one line must be the balance (usually Special Allowance) so the table always sums to the CTC. Components marked "outside CTC" print under the table as deductions.</div>
        </div>
        <div>
          <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">Try a CTC</div>
          <div className="flex gap-2 mb-2"><InputNumber className="!flex-1" value={ctc} min={100000} step={50000} onChange={(v) => setCtc(v || 0)} addonBefore="₹" /><Tooltip title="Employer PF on or off"><Switch checked={epf} onChange={setEpf} checkedChildren="EPF" unCheckedChildren="no EPF" /></Tooltip></div>
          {!rows.length && <div className="text-[12px] text-ink-3">Add lines on the left — the annexure for this sample CTC appears here as you go.</div>}
          {preview && (
            <>
              <table className="w-full text-[12.5px] border border-line rounded-md overflow-hidden">
                <thead><tr className="bg-surface-2 text-[11px] uppercase tracking-wider text-ink-3"><th className="px-2 py-1 text-left font-medium">Component</th><th className="px-2 py-1 text-right font-medium">Monthly</th><th className="px-2 py-1 text-right font-medium">Annual</th></tr></thead>
                <tbody>
                  {preview.lines.map((l) => <tr key={l.code} className={`border-t border-line ${l.kind === "deduction" ? "text-ink-3" : "text-ink"}`}><td className="px-2 py-1">{l.name}</td><td className="px-2 py-1 text-right tabular-nums">{inr(l.monthly)}</td><td className="px-2 py-1 text-right tabular-nums">{inr(l.annual)}</td></tr>)}
                  <tr className="bg-surface-2 font-semibold border-t border-line"><td className="px-2 py-1">Total CTC</td><td className="px-2 py-1 text-right tabular-nums">{inr(preview.ctc_monthly)}</td><td className="px-2 py-1 text-right tabular-nums">{inr(preview.ctc_annual)}</td></tr>
                </tbody>
              </table>
              <div className="text-[11.5px] text-ink-3 mt-2">
                {preview.deductions.length ? `${preview.deductions.map((d) => `${d.name} ${inr(d.monthly)}/mo`).join(", ")} deducted from pay (own share, within Basic) · ` : ""}
                take-home ≈ <span className="text-ink">{inr(preview.net_monthly_estimate)}</span>/month before tax
              </div>
            </>
          )}
          {preview?.warnings.map((w) => <div key={w} className="text-[12px] text-amber-600 dark:text-amber-400 mt-2">{w}</div>)}
        </div>
      </div>
    </Drawer>
  );
}

/* ── components master ─────────────────────────────────────────────────── */
function ComponentsTab({ components, canEdit, onChanged, loading }: { components: SalaryComponent[]; canEdit: boolean; onChanged: () => void; loading?: boolean }) {
  const { message } = App.useApp();
  const [editing, setEditing] = useState<Partial<SalaryComponent> | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing.id) await offersApi.patchComponent(editing.id, editing);
      else await offersApi.createComponent({ ...editing, code: (editing.code || editing.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") });
      setEditing(null); onChanged(); message.success("Component saved");
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const cols: ColumnsType<SalaryComponent> = [
    { title: "Component", dataIndex: "name", render: (v: string, r) => <div><div className="font-medium text-ink">{v}{!r.active && <span className="text-ink-3 font-normal"> · inactive</span>}</div><div className="text-[11px] text-ink-3 font-mono">{r.code}</div></div> },
    { title: "Type", dataIndex: "kind", render: (v: ComponentKind) => KIND_LABEL[v] },
    { title: "Calculation", key: "calc", render: (_v, r) => <span>{CALC_LABEL[r.calc]}{r.value != null && !["balance", "pf_employer", "pf_employee"].includes(r.calc) ? <b className="ml-1 tabular-nums">{r.calc === "fixed_annual" ? inr(r.value) : `${r.value}%`}</b> : null}{r.calc === "pct_of" && r.ref_code ? <span className="text-ink-3"> of {r.ref_code}</span> : null}</span> },
    { title: "In CTC", dataIndex: "part_of_ctc", width: 80, render: (v: boolean) => v ? "yes" : <span className="text-ink-3">no</span> },
    { title: "Variable", dataIndex: "variable", width: 90, render: (v: boolean) => v ? "yes" : <span className="text-ink-3">—</span> },
    { title: "", key: "act", width: 80, render: (_v, r) => canEdit ? <Button size="small" onClick={() => setEditing({ ...r })}>Edit</Button> : null },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        {canEdit && <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing({ name: "", kind: "earning", calc: "fixed_annual", value: 0, part_of_ctc: true, variable: false, show_when_zero: false, active: true, sort: 100 })}>New component</Button>}
      </div>
      <div className="bg-surface border border-line rounded-xl overflow-hidden"><Table<SalaryComponent> size="small" rowKey="id" columns={cols} loading={loading} dataSource={components} pagination={false} /></div>
      <Modal open={!!editing} onCancel={() => setEditing(null)} onOk={save} okButtonProps={{ loading: busy }} okText="Save" title={editing?.id ? `Edit ${editing.name}` : "New component"} destroyOnHidden>
        {editing && (
          <div className="space-y-3 pt-2">
            <div><div className="text-[12.5px] text-ink-2 mb-1">Name as printed</div><Input value={editing.name || ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Medical Allowance" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-[12.5px] text-ink-2 mb-1">Type</div><Select className="!w-full" value={editing.kind} onChange={(v) => setEditing({ ...editing, kind: v })} options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} /></div>
              <div><div className="text-[12.5px] text-ink-2 mb-1">Calculation</div><Select className="!w-full" value={editing.calc} onChange={(v) => setEditing({ ...editing, calc: v })} options={CALCS.map((k) => ({ value: k, label: CALC_LABEL[k] }))} /></div>
            </div>
            {editing.calc && !["balance", "pf_employer", "pf_employee"].includes(editing.calc) && (
              <div className="grid grid-cols-2 gap-3">
                <div><div className="text-[12.5px] text-ink-2 mb-1">{editing.calc === "fixed_annual" ? "Amount per year" : "Percentage"}</div><InputNumber className="!w-full" value={editing.value ?? undefined} onChange={(v) => setEditing({ ...editing, value: v })} addonAfter={editing.calc === "fixed_annual" ? "₹" : "%"} /></div>
                {editing.calc === "pct_of" && <div><div className="text-[12.5px] text-ink-2 mb-1">Of component (code)</div><Select className="!w-full" value={editing.ref_code || undefined} onChange={(v) => setEditing({ ...editing, ref_code: v })} options={components.filter((c) => c.id !== editing.id).map((c) => ({ value: c.code, label: c.name }))} /></div>}
              </div>
            )}
            <div className="flex flex-wrap gap-4 text-[13px]">
              <Checkbox checked={!!editing.part_of_ctc} onChange={(e) => setEditing({ ...editing, part_of_ctc: e.target.checked })}>Counts inside CTC</Checkbox>
              <Checkbox checked={!!editing.variable} onChange={(e) => setEditing({ ...editing, variable: e.target.checked })}>Variable / performance-linked</Checkbox>
              <Checkbox checked={!!editing.show_when_zero} onChange={(e) => setEditing({ ...editing, show_when_zero: e.target.checked })}>Print even when zero</Checkbox>
              {editing.id && <Checkbox checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })}>Active</Checkbox>}
            </div>
            <Input.TextArea rows={2} value={editing.description || ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="Note for HR (optional)" />
            {editing.variable && (
              <div className="space-y-2 rounded-lg border border-line bg-surface-2/40 p-3">
                <div className="text-[12.5px] font-medium text-ink">How the letter describes this component</div>
                <div className="grid grid-cols-[180px_1fr] gap-2 items-start">
                  <div><div className="text-[11.5px] text-ink-3 mb-1">Paid</div>
                    <Select className="!w-full" value={editing.default_cadence || "annually"} onChange={(v) => setEditing({ ...editing, default_cadence: v })}
                      options={[{ value: "monthly", label: "monthly" }, { value: "quarterly", label: "quarterly" }, { value: "half_yearly", label: "half-yearly" }, { value: "annually", label: "annually" }, { value: "on_completion", label: "on contract completion" }]} /></div>
                  <div><div className="text-[11.5px] text-ink-3 mb-1">Sentence in the offer and appointment letter</div>
                    <Input.TextArea rows={3} value={editing.letter_text || ""} onChange={(e) => setEditing({ ...editing, letter_text: e.target.value })}
                      placeholder="The variable pay includes a {name} of up to {amount} per year, paid {cadence}, subject to …" />
                    <div className="text-[11px] text-ink-3 mt-1">Placeholders: <span className="font-mono">{"{name} {amount} {cadence} {months}"}</span>. Using <span className="font-mono">{"{months}"}</span> adds a 15/18-month picker on the offer (retention period). Leave empty for the generic performance-linked sentence.</div></div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

/* ── entities ───────────────────────────────────────────────────────────── */
function EntitiesTab({ entities, canEdit, onChanged }: { entities: LegalEntity[]; canEdit: boolean; onChanged: () => void }) {
  const { message } = App.useApp();
  const [editing, setEditing] = useState<LegalEntity | null>(null);
  const [busy, setBusy] = useState(false);
  const F = ({ k, label, wide, type }: { k: keyof LegalEntity; label: string; wide?: boolean; type?: "number" }) => (
    <div className={wide ? "col-span-2" : ""}>
      <div className="text-[12px] text-ink-2 mb-1">{label}</div>
      {type === "number"
        ? <InputNumber className="!w-full" value={editing ? (editing[k] as number) : undefined} onChange={(v) => editing && setEditing({ ...editing, [k]: v ?? 0 })} disabled={!canEdit} />
        : <Input value={editing ? ((editing[k] as string) ?? "") : ""} onChange={(e) => editing && setEditing({ ...editing, [k]: e.target.value })} disabled={!canEdit} />}
    </div>
  );
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const { id, code, logo_asset, sort, ...body } = editing; void code; void logo_asset; void sort;
      await offersApi.patchEntity(id, body); setEditing(null); onChanged(); message.success("Entity saved");
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {entities.map((e) => (
          <div key={e.id} className="bg-surface border border-line rounded-xl p-4">
            <div className="flex items-start justify-between gap-3">
              <div><div className="font-semibold text-ink">{e.legal_name}</div><div className="text-[12px] text-ink-3 font-mono">{e.code} · CIN {e.cin || "—"} · PAN {e.pan || "—"}</div></div>
              <div className="flex items-center gap-3"><span className={`text-[12px] ${e.offers_enabled ? "text-emerald-600 dark:text-emerald-400" : "text-ink-3"}`}>{e.offers_enabled ? "Offers on" : "Offers off"}</span>{canEdit && <Button size="small" onClick={() => setEditing(e)}>Edit</Button>}</div>
            </div>
            <div className="text-[12.5px] text-ink-2 mt-2 leading-relaxed">
              <div>Registered: {e.registered_address || "—"}</div>
              <div>{e.office_label || "Office"}: {e.office_address || "—"}</div>
              <div>Work locations: {(e.work_locations || []).length ? e.work_locations.map((w) => w.label).join(" · ") : "—"} · client site and remote always available</div>
              <div className="mt-1">Signs: {e.signatory_name}, {e.signatory_title} · HR {e.hr_email}</div>
              <div>Defaults: probation {e.default_probation_months} mo · notice {e.default_notice_probation_days}/{e.default_notice_days} d · validity {e.default_validity_days} d · clawback {e.default_clawback_months} mo · {e.epf_registered ? "EPF registered" : "no EPF"}</div>
            </div>
          </div>
        ))}
      </div>
      <Modal open={!!editing} onCancel={() => setEditing(null)} onOk={save} okButtonProps={{ loading: busy, disabled: !canEdit }} okText="Save" width={760} title={editing?.legal_name} destroyOnHidden>
        {editing && (
          <div className="grid grid-cols-2 gap-3 pt-2">
            <F k="legal_name" label="Legal name" /><F k="short_name" label="Short name" />
            <F k="cin" label="CIN" /><F k="pan" label="PAN" /><F k="tan" label="TAN" /><F k="gstin" label="GSTIN" />
            <F k="registered_address" label="Registered office" wide />
            <F k="office_label" label="Footer office label" /><F k="office_address" label="Footer office address" />
            <F k="city" label="Default place of posting" /><F k="state" label="State" />
            <F k="signatory_name" label="Signatory" /><F k="signatory_title" label="Signatory title" />
            <F k="hr_email" label="HR email" /><F k="website" label="Website" />
            <F k="default_probation_months" label="Probation (months)" type="number" /><F k="default_validity_days" label="Offer validity (days)" type="number" />
            <F k="default_notice_probation_days" label="Notice in probation (days)" type="number" /><F k="default_notice_days" label="Notice after confirmation (days)" type="number" />
            <F k="default_clawback_months" label="Joining-bonus clawback (months)" type="number" /><F k="governing_city" label="Governing city" />
            <div className="col-span-2 flex gap-5 text-[13px]">
              <Checkbox checked={editing.epf_registered} onChange={(e) => setEditing({ ...editing, epf_registered: e.target.checked })} disabled={!canEdit}>EPF registered</Checkbox>
              <Checkbox checked={editing.offers_enabled} onChange={(e) => setEditing({ ...editing, offers_enabled: e.target.checked })} disabled={!canEdit}>Offers enabled for this entity</Checkbox>
            </div>
            <div className="col-span-2"><div className="text-[12px] text-ink-2 mb-1">Work locations — one per line as <span className="font-mono">Label | Full address</span>; printed in the letter body as the place of work</div>
              <Input.TextArea rows={3} value={(editing.work_locations || []).map((w) => `${w.label} | ${w.address || ""}`).join("\n")}
                onChange={(e) => setEditing({ ...editing, work_locations: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean).map((line) => { const [label, ...rest] = line.split("|"); return { label: label.trim(), address: rest.join("|").trim() || null, kind: "office" as const }; }) })} disabled={!canEdit} /></div>
            <div className="col-span-2"><div className="text-[12px] text-ink-2 mb-1">Annexure C — documents to submit (one per line)</div>
              <Input.TextArea rows={5} value={(editing.documents_checklist || []).join("\n")} onChange={(e) => setEditing({ ...editing, documents_checklist: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} disabled={!canEdit} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
