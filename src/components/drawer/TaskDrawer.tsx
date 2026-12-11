"use client";

import { useCallback, useEffect, useState, useMemo } from "react";
import {
  Drawer, Form, Input, Select, App, Tabs, DatePicker, Checkbox,
  InputNumber, Alert, Button, Space, Segmented, Tag,
} from "antd";
import {
  CheckCircleFilled, UserOutlined, ReloadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useEntityLookup } from "@/hooks/useEntityLookup";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { SaveIndicator } from "@/components/SaveIndicator";
import { EntityLink } from "@/components/EntityLink";
import { CommentThread } from "@/components/CommentThread";
import type { CustomFieldDefinition, Me, Task, UserRow } from "@/lib/types";
import { ActivityTab } from "./ActivityTab";
import { Loading } from "@/components/ui";

const STATUS_OPTIONS = [
  { value: "todo",        label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "blocked",     label: "Blocked" },
  { value: "done",        label: "Done" },
  { value: "cancelled",   label: "Cancelled" },
];

const PRIORITY_OPTIONS = [
  { value: "low",    label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high",   label: "High" },
  { value: "urgent", label: "Urgent" },
];

interface Props {
  taskId: string | null;
  defs: CustomFieldDefinition[];
  onClose: () => void;
  onCreated?: (row: Task) => void;
}

export const TASK_NEW = "__new__";

export function TaskDrawer({ taskId, defs, onClose, onCreated }: Props) {
  const { message } = App.useApp();
  const isNew = taskId === TASK_NEW;
  const [task, setTask] = useState<Task | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const { data: me } = useQuery({
    queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me"),
  });

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
  });

  // "Me" pinned to top of the assignee picker.
  const assigneeOptions = useMemo(() => {
    const all = (users || []).map((u) => ({
      value: u.id,
      label: u.id === me?.id ? `Me (${u.name})` : `${u.name} (${u.email})`,
    }));
    if (!me) return all;
    const meIdx = all.findIndex((o) => o.value === me.id);
    if (meIdx > 0) {
      const [meOpt] = all.splice(meIdx, 1);
      all.unshift(meOpt);
    }
    return all;
  }, [users, me]);

  useEffect(() => {
    if (!taskId) { setTask(null); return; }
    if (isNew) {
      setTask(null);
      form.resetFields();
      form.setFieldsValue({
        status: "todo",
        priority: "normal",
        assignee_id: me?.id ?? null,  // B: default self-assign
      });
      return;
    }
    setLoading(true);
    api.get<Task>(`/tasks/${taskId}`)
      .then((t) => { setTask(t); form.setFieldsValue(toFormValues(t, defs)); })
      .catch(() => message.error("Failed to load"))
      .finally(() => setLoading(false));
  }, [taskId, isNew, defs, form, message, me?.id]);

  const doSave = useCallback(async (payload: Record<string, unknown>) => {
    if (!taskId || isNew) return;
    await api.patch(`/tasks/${taskId}`, payload);
  }, [taskId, isNew]);

  const { status, error, lastSavedAt, schedule, flush } =
    useDebouncedSave<Record<string, unknown>>(doSave);

  function onValuesChange() {
    if (isNew) return;
    form.validateFields(["title"])
      .then(() => {
        const values = form.getFieldsValue(true);
        schedule(fromFormValues(values, defs));
      })
      .catch(() => {});
  }

  function handleClose() { if (!isNew) void flush(); onClose(); }

  async function handleCreate() {
    try {
      const values = await form.validateFields();
      setCreating(true);
      const payload = fromFormValues(values, defs);
      const row = await api.post<Task>("/tasks", payload);
      message.success("Created");
      onCreated?.(row);
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Create failed");
    } finally {
      setCreating(false);
    }
  }

  // C: one-click toggle complete. Flush any pending debounced save first.
  async function toggleComplete() {
    if (!task || isNew) return;
    const goingDone = task.status !== "done";
    const nextStatus = goingDone ? "done" : "todo";
    try {
      await flush();
      const updated = await api.patch<Task>(`/tasks/${task.id}`, { status: nextStatus });
      setTask(updated);
      form.setFieldValue("status", nextStatus);
      message.success(goingDone ? "Task completed 🎉" : "Reopened");
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed");
    }
  }

  const active = defs.filter((d) => !d.archived).sort((a, b) => a.order - b.order);
  const lookup = useEntityLookup(
    task && task.entity_type && task.entity_id
      ? [{ entity_type: task.entity_type, entity_id: task.entity_id }]
      : [],
  );
  const linked = task ? lookup.resolve(task.entity_type, task.entity_id) : null;
  const isDone = task?.status === "done";

  return (
    <Drawer
      open={!!taskId}
      onClose={handleClose}
      title={
        <div className="flex items-center gap-3">
          <span>{isNew ? "New Task" : (task?.title || "Task")}</span>
          {!isNew && <SaveIndicator status={status} error={error} lastSavedAt={lastSavedAt} />}
        </div>
      }
      width={560}
      destroyOnClose
      extra={isNew ? (
        <Space>
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" loading={creating} onClick={handleCreate}>Create</Button>
        </Space>
      ) : undefined}
    >
      {loading && !task ? <Loading /> : (
        <>
          {/* C: prominent complete/reopen button — edit mode only */}
          {!isNew && task && (
            <div className="mb-4">
              <Button
                size="large"
                type={isDone ? "default" : "primary"}
                icon={isDone ? <ReloadOutlined /> : <CheckCircleFilled />}
                onClick={toggleComplete}
                block
                style={isDone ? {} : { background: "#10b981", borderColor: "#10b981" }}
              >
                {isDone ? "Reopen task" : "Mark complete"}
              </Button>
            </div>
          )}

          <Tabs items={[
            {
              key: "details",
              label: "Details",
              children: (
                <Form form={form} layout="vertical" onValuesChange={onValuesChange}>
                  {task?.entity_type && task?.entity_id && (
                    linked?.deleted ? (
                      <Alert
                        type="warning"
                        showIcon
                        className="mb-3"
                        message={`Linked ${task.entity_type} was deleted`}
                      />
                    ) : (
                      <div className="mb-3">
                        <EntityLink
                          entityType={task.entity_type}
                          entityId={task.entity_id}
                          label={`${task.entity_type}: ${linked?.name || task.entity_id.slice(0, 8)}`}
                          color="blue"
                        />
                      </div>
                    )
                  )}

                  {/* A: Title first, then who+when, then priority, then description */}
                  <Form.Item name="title" label="Title" rules={[{ required: true }]}>
                    <Input placeholder="What needs doing?" autoFocus={isNew} />
                  </Form.Item>

                  <Form.Item name="assignee_id" label="Assignee">
                    <Select
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      placeholder="Unassigned"
                      options={assigneeOptions}
                    />
                  </Form.Item>
                  {/* B: 'Assign to me' shortcut chip — only shows if not already self */}
                  {me && (
                    <AssignToMeChip
                      me={me}
                      currentValue={form.getFieldValue("assignee_id")}
                      onClick={() => {
                        form.setFieldValue("assignee_id", me.id);
                        onValuesChange();
                      }}
                    />
                  )}

                  <Form.Item name="due_at" label="Due">
                    <DueDateField />
                  </Form.Item>

                  {/* D: Status as a pill picker, hidden on create (always 'todo') */}
                  {!isNew && (
                    <Form.Item name="status" label="Status">
                      <Segmented
                        options={STATUS_OPTIONS}
                        block
                      />
                    </Form.Item>
                  )}

                  <Form.Item name="priority" label="Priority">
                    <Segmented options={PRIORITY_OPTIONS} block />
                  </Form.Item>

                  <Form.Item name="description" label="Description">
                    <Input.TextArea rows={3} placeholder="Optional details" />
                  </Form.Item>

                  {active.map((def) => <FieldFor key={def.id} def={def} />)}
                </Form>
              ),
            },
            {
              key: "comments",
              label: "Comments",
              disabled: isNew,
              children: taskId && !isNew ? <CommentThread entityType="task" entityId={taskId} /> : null,
            },
            {
              key: "activity",
              label: "Activity",
              disabled: isNew,
              children: taskId && !isNew ? <ActivityTab entityType="task" entityId={taskId} users={users || []} /> : null,
            },
          ]} />
        </>
      )}
    </Drawer>
  );
}

function AssignToMeChip({
  me, currentValue, onClick,
}: { me: Me; currentValue: string | null | undefined; onClick: () => void }) {
  if (currentValue === me.id) return null;
  return (
    <div className="-mt-3 mb-4">
      <Tag
        icon={<UserOutlined />}
        color="blue"
        className="cursor-pointer"
        onClick={onClick}
      >
        Assign to me
      </Tag>
    </div>
  );
}

// G: Due-date field with quick-pick chips. Used inside a Form.Item, so antd
// passes `value` / `onChange` automatically.
function DueDateField({
  value, onChange,
}: {
  value?: dayjs.Dayjs | null;
  onChange?: (v: dayjs.Dayjs | null) => void;
}) {
  function pick(d: dayjs.Dayjs | null) { onChange?.(d); }
  const today = dayjs().endOf("day");
  const tomorrow = dayjs().add(1, "day").endOf("day");
  const friday = dayjs().day(5).endOf("day"); // dayjs: Sunday=0..Saturday=6, Friday=5
  const adjustedFriday = friday.isBefore(dayjs()) ? friday.add(7, "day") : friday;
  const nextMon = dayjs().day(1).add(7, "day").endOf("day");

  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        <ChipBtn label="Today"     onClick={() => pick(today)} />
        <ChipBtn label="Tomorrow"  onClick={() => pick(tomorrow)} />
        <ChipBtn label="Friday"    onClick={() => pick(adjustedFriday)} />
        <ChipBtn label="Next week" onClick={() => pick(nextMon)} />
        {value && <ChipBtn label="Clear" tone="gray" onClick={() => pick(null)} />}
      </div>
      <DatePicker
        showTime
        value={value || null}
        onChange={(d) => pick(d)}
        className="w-full"
      />
    </div>
  );
}

function ChipBtn({
  label, onClick, tone = "blue",
}: { label: string; onClick: () => void; tone?: "blue" | "gray" }) {
  const cls = tone === "gray"
    ? "border-line text-ink-2 hover:bg-surface-2"
    : "border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/25";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-xs px-2.5 py-1 rounded-full border bg-surface transition-colors ${cls}`}
    >
      {label}
    </button>
  );
}

function FieldFor({ def }: { def: CustomFieldDefinition }) {
  const name = ["custom", def.id];
  const label = def.label;
  switch (def.type) {
    case "long_text": return <Form.Item name={name} label={label}><Input.TextArea rows={4} /></Form.Item>;
    case "number": case "currency":
      return <Form.Item name={name} label={label}><InputNumber className="w-full" /></Form.Item>;
    case "checkbox":
      return <Form.Item name={name} label={label} valuePropName="checked"><Checkbox /></Form.Item>;
    case "date":
      return <Form.Item name={name} label={label}><DatePicker className="w-full" /></Form.Item>;
    case "datetime":
      return <Form.Item name={name} label={label}><DatePicker showTime className="w-full" /></Form.Item>;
    case "single_select":
      return <Form.Item name={name} label={label}>
        <Select allowClear options={(def.options || []).map((o) => ({ value: o, label: o }))} />
      </Form.Item>;
    case "multi_select":
      return <Form.Item name={name} label={label}>
        <Select mode="multiple" options={(def.options || []).map((o) => ({ value: o, label: o }))} />
      </Form.Item>;
    default: return <Form.Item name={name} label={label}><Input /></Form.Item>;
  }
}

function toFormValues(t: Task, defs: CustomFieldDefinition[]): Record<string, unknown> {
  const v: Record<string, unknown> = {
    title: t.title, description: t.description,
    status: t.status, priority: t.priority,
    due_at: t.due_at ? dayjs(t.due_at) : null,
    assignee_id: t.assignee_id,
  };
  const cf = t.custom_fields || {};
  const custom: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = cf[def.id];
    if (raw == null) { custom[def.id] = undefined; continue; }
    if (def.type === "date" || def.type === "datetime") custom[def.id] = dayjs(raw as string);
    else custom[def.id] = raw;
  }
  v.custom = custom;
  return v;
}

function fromFormValues(values: any, defs: CustomFieldDefinition[]) {
  const { custom, due_at, ...core } = values;
  const cfPatch: Record<string, unknown> = {};
  for (const def of defs) {
    const v = custom?.[def.id];
    if (v === undefined) continue;
    if (def.type === "date") cfPatch[def.id] = v ? (v as dayjs.Dayjs).format("YYYY-MM-DD") : null;
    else if (def.type === "datetime") cfPatch[def.id] = v ? (v as dayjs.Dayjs).toISOString() : null;
    else cfPatch[def.id] = v;
  }
  return {
    ...core,
    due_at: due_at ? (due_at as dayjs.Dayjs).toISOString() : null,
    custom_fields: cfPatch,
  };
}
