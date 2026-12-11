"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Button, Modal, Form, Input, Select, Switch, App, Tag, Popconfirm, Collapse, Alert, Space,
} from "antd";
import { PlusOutlined, HolderOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CustomFieldDefinition, CustomFieldDefinitionList, CustomFieldType } from "@/lib/types";

const ALL_TYPES: CustomFieldType[] = [
  "text", "long_text", "number", "currency",
  "date", "datetime",
  "single_select", "multi_select", "checkbox",
  "url", "email", "phone", "user_ref",
];
const TYPES_WITH_OPTIONS = new Set(["single_select", "multi_select"]);

interface Props {
  title: string;
  basePath: string; // e.g. "/lead-custom-fields"
  queryKey: string;
}

export function CustomFieldsAdmin({ title, basePath, queryKey }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CustomFieldDefinition | null>(null);

  const { data } = useQuery({
    queryKey: [queryKey],
    queryFn: () => api.get<CustomFieldDefinitionList>(basePath),
  });

  function refetch() { qc.invalidateQueries({ queryKey: [queryKey] }); }

  async function archive(id: string) {
    try { await api.post(`${basePath}/${id}/archive`); message.success("Archived"); refetch(); }
    catch (e: any) { message.error(e?.message || "Failed"); }
  }
  async function unarchive(id: string) {
    try { await api.post(`${basePath}/${id}/unarchive`); message.success("Unarchived"); refetch(); }
    catch (e: any) { message.error(e?.message || "Failed"); }
  }

  async function reorder(activeIds: string[]) {
    // Include archived ids at the end so the server sees the full ordering.
    const allIds = [...activeIds, ...archivedIds];
    try {
      await api.post(`${basePath}/reorder`, { ids: allIds });
      refetch();
    } catch (e: any) {
      message.error(e?.message || "Reorder failed");
    }
  }

  const defs = data?.definitions || [];
  const active = useMemo(
    () => [...defs.filter((d) => !d.archived)].sort((a, b) => a.order - b.order),
    [defs],
  );
  const archived = useMemo(
    () => [...defs.filter((d) => d.archived)].sort((a, b) => a.order - b.order),
    [defs],
  );
  const archivedIds = archived.map((d) => d.id);

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <div className="text-sm text-ink-2">
            {data ? `${data.active_count} of ${data.max_active} active` : ""}
          </div>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setCreating(true)}
          disabled={data ? data.active_count >= data.max_active : false}
        >
          Add field
        </Button>
      </div>

      {data && data.active_count >= data.max_active && (
        <Alert
          type="info"
          showIcon
          className="mb-4"
          message={`At the ${data.max_active}-field active limit. Archive a field to add a new one.`}
        />
      )}

      <ReorderableList
        defs={active}
        onReorder={reorder}
        onEdit={(d) => setEditing(d)}
        onArchive={archive}
      />

      {archived.length > 0 && (
        <Collapse
          className="mt-6"
          items={[{
            key: "archived",
            label: <span className="text-sm text-ink-2">Archived ({archived.length})</span>,
            children: (
              <div className="space-y-2">
                {archived.map((d) => (
                  <div key={d.id} className="flex items-center gap-3 p-2 border rounded">
                    <span className="font-medium text-ink-2">{d.label}</span>
                    <Tag>{d.type}</Tag>
                    <code className="text-xs text-ink-3">{d.key}</code>
                    <div className="flex-1" />
                    <Button size="small" onClick={() => unarchive(d.id)}>Unarchive</Button>
                  </div>
                ))}
              </div>
            ),
          }]}
        />
      )}

      <CreateModal
        open={creating}
        basePath={basePath}
        onClose={() => { setCreating(false); refetch(); }}
      />
      <EditModal
        def={editing}
        basePath={basePath}
        onClose={() => { setEditing(null); refetch(); }}
      />
    </div>
  );
}

// ── Reorderable list with HTML5 drag and drop ─────────────────────────────

function ReorderableList({
  defs, onReorder, onEdit, onArchive,
}: {
  defs: CustomFieldDefinition[];
  onReorder: (ids: string[]) => void;
  onEdit: (def: CustomFieldDefinition) => void;
  onArchive: (id: string) => void;
}) {
  // Local copy so reorder feels instant; effect re-syncs from server data.
  const [items, setItems] = useState(defs);
  useEffect(() => { setItems(defs); }, [defs]);

  const dragId = useRef<string | null>(null);
  const overId = useRef<string | null>(null);

  function onDragStart(id: string) { dragId.current = id; }
  function onDragOver(id: string, e: React.DragEvent) {
    e.preventDefault();
    overId.current = id;
  }
  function onDrop() {
    const from = dragId.current;
    const to = overId.current;
    dragId.current = null;
    overId.current = null;
    if (!from || !to || from === to) return;
    const next = [...items];
    const fromIdx = next.findIndex((x) => x.id === from);
    const toIdx = next.findIndex((x) => x.id === to);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setItems(next);
    onReorder(next.map((x) => x.id));
  }

  if (items.length === 0) {
    return (
      <div className="border-2 border-dashed rounded p-10 text-center text-ink-3">
        No custom fields yet. Click "Add field" to create one.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {items.map((def) => (
        <div
          key={def.id}
          draggable
          onDragStart={() => onDragStart(def.id)}
          onDragOver={(e) => onDragOver(def.id, e)}
          onDrop={onDrop}
          className="flex items-center gap-3 p-3 border rounded bg-surface hover:bg-surface-2 cursor-grab active:cursor-grabbing"
        >
          <HolderOutlined className="text-ink-3" aria-label="Drag handle" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium">{def.label}</span>
              <Tag>{def.type}</Tag>
              {def.required && <Tag color="orange">required</Tag>}
              <code className="text-xs text-ink-3">{def.key}</code>
            </div>
            {def.options && def.options.length > 0 && (
              <div className="text-xs text-ink-2 mt-1 truncate">
                Options: {def.options.join(", ")}
              </div>
            )}
          </div>
          <Space>
            <Button size="small" onClick={() => onEdit(def)}>Edit</Button>
            <Popconfirm title="Archive this field?" onConfirm={() => onArchive(def.id)}>
              <Button size="small" danger>Archive</Button>
            </Popconfirm>
          </Space>
        </div>
      ))}
    </div>
  );
}

// ── Create ────────────────────────────────────────────────────────────────

function CreateModal({
  open, basePath, onClose,
}: { open: boolean; basePath: string; onClose: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [type, setType] = useState<CustomFieldType>("text");
  const [keyEdited, setKeyEdited] = useState(false);

  // Auto-derive snake_case key from label until the user manually edits the key.
  function onLabelChange(label: string) {
    if (keyEdited) return;
    const k = label.toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40);
    form.setFieldsValue({ key: k });
  }

  async function onOk() {
    try {
      const v = await form.validateFields();
      await api.post(basePath, {
        key: v.key,
        label: v.label,
        type: v.type,
        required: !!v.required,
        options: TYPES_WITH_OPTIONS.has(v.type)
          ? splitOptions(v.options)
          : undefined,
      });
      message.success("Created");
      form.resetFields();
      setType("text");
      setKeyEdited(false);
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || "Create failed");
    }
  }

  return (
    <Modal open={open} title="Add custom field" onCancel={() => { form.resetFields(); setKeyEdited(false); onClose(); }} onOk={onOk} okText="Create" destroyOnClose>
      <Form form={form} layout="vertical" initialValues={{ type: "text", required: false }}>
        <Form.Item name="label" label="Label" rules={[{ required: true }]}>
          <Input onChange={(e) => onLabelChange(e.target.value)} placeholder="e.g. Company Size" />
        </Form.Item>
        <Form.Item
          name="key"
          label={<span>Key <span className="text-ink-3 text-xs ml-1">(immutable, snake_case)</span></span>}
          rules={[
            { required: true },
            { pattern: /^[a-z][a-z0-9_]{0,39}$/, message: "snake_case, starts with letter, ≤40 chars" },
          ]}
          extra="Auto-derived from label. Edit to override."
        >
          <Input
            placeholder="e.g. company_size"
            onChange={() => setKeyEdited(true)}
          />
        </Form.Item>
        <Form.Item name="type" label="Type" rules={[{ required: true }]}>
          <Select options={ALL_TYPES.map((t) => ({ value: t, label: t }))} onChange={(v) => setType(v)} />
        </Form.Item>
        {TYPES_WITH_OPTIONS.has(type) && (
          <Form.Item
            name="options"
            label="Options"
            rules={[{ required: true }]}
            extra="One per line."
          >
            <Input.TextArea rows={4} placeholder={"Small\nMedium\nLarge"} />
          </Form.Item>
        )}
        <Form.Item name="required" label="Required" valuePropName="checked"><Switch /></Form.Item>
      </Form>
    </Modal>
  );
}

// ── Edit (with options-removal warning) ───────────────────────────────────

function EditModal({
  def, basePath, onClose,
}: {
  def: CustomFieldDefinition | null;
  basePath: string;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [usage, setUsage] = useState<{ option: string; count: number }[]>([]);

  useEffect(() => {
    if (!def) {
      form.resetFields();
      setUsage([]);
      return;
    }
    form.setFieldsValue({
      label: def.label,
      required: def.required,
      options: (def.options || []).join("\n"),
    });
    if (TYPES_WITH_OPTIONS.has(def.type)) {
      api.get<{ option: string; count: number }[]>(`${basePath}/${def.id}/option-usage`)
        .then(setUsage)
        .catch(() => setUsage([]));
    }
  }, [def, basePath, form]);

  async function onOk() {
    if (!def) return;
    try {
      const v = await form.validateFields();
      const patch: Record<string, unknown> = { label: v.label, required: !!v.required };
      if (TYPES_WITH_OPTIONS.has(def.type)) {
        const next = splitOptions(v.options);
        const removed = (def.options || []).filter((o) => !next.includes(o));
        const removedInUse = removed.filter((o) =>
          (usage.find((u) => u.option === o)?.count || 0) > 0,
        );
        if (removedInUse.length > 0) {
          const lines = removedInUse.map((o) => {
            const c = usage.find((u) => u.option === o)?.count || 0;
            return `• ${o} (used by ${c} row${c === 1 ? "" : "s"})`;
          }).join("\n");
          const ok = await new Promise<boolean>((resolve) => {
            Modal.confirm({
              title: "Remove options that are in use?",
              content: (
                <div>
                  <p>The following options are currently used by existing rows:</p>
                  <pre className="text-xs bg-surface-2 p-2 rounded">{lines}</pre>
                  <p>Removing them won't delete the data, but those rows will hold values that aren't valid options anymore.</p>
                </div>
              ),
              okText: "Remove anyway",
              okButtonProps: { danger: true },
              onOk: () => resolve(true),
              onCancel: () => resolve(false),
            });
          });
          if (!ok) return;
        }
        patch.options = next;
      }
      await api.patch(`${basePath}/${def.id}`, patch);
      message.success("Saved");
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || "Save failed");
    }
  }

  const usageMap = new Map(usage.map((u) => [u.option, u.count]));

  return (
    <Modal
      open={!!def}
      title={def ? `Edit: ${def.label}` : ""}
      onCancel={() => { form.resetFields(); onClose(); }}
      onOk={onOk}
      destroyOnClose
    >
      {def && (
        <Form form={form} layout="vertical">
          <Form.Item label="Key (immutable)"><Input value={def.key} disabled /></Form.Item>
          <Form.Item label="Type (immutable)"><Input value={def.type} disabled /></Form.Item>
          <Form.Item name="label" label="Label" rules={[{ required: true }]}><Input /></Form.Item>
          {TYPES_WITH_OPTIONS.has(def.type) && (
            <>
              <Form.Item name="options" label="Options" rules={[{ required: true }]} extra="One per line.">
                <Input.TextArea rows={4} />
              </Form.Item>
              {usage.length > 0 && (
                <Alert
                  type="info"
                  className="mb-3"
                  showIcon
                  message="Option usage"
                  description={
                    <div className="text-xs space-y-1">
                      {Array.from(usageMap.entries()).map(([opt, n]) => (
                        <div key={opt}>
                          <code>{opt}</code> — used by {n} row{n === 1 ? "" : "s"}
                        </div>
                      ))}
                    </div>
                  }
                />
              )}
            </>
          )}
          <Form.Item name="required" label="Required" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      )}
    </Modal>
  );
}

function splitOptions(raw: string): string[] {
  return (raw || "").split("\n").map((s) => s.trim()).filter(Boolean);
}
