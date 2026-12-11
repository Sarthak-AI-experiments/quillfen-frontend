"use client";

import { useState } from "react";
import { List, Button, Modal, Form, Input, Select, DatePicker, App, Tag, Popconfirm, Checkbox } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { EmptyState } from "@/components/EmptyState";
import type { ListResponse, Task, UserRow } from "@/lib/types";

const STATUS = ["todo", "in_progress", "blocked", "done", "cancelled"];
const PRIORITY = ["low", "normal", "high", "urgent"];

interface Props {
  entityType: "lead" | "company" | "candidate";
  entityId: string;
  onOpenTask?: (taskId: string) => void;
}

export function TasksTab({ entityType, entityId, onOpenTask }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
  });

  const { data } = useQuery({
    queryKey: ["tasks-tab", entityType, entityId, showDone],
    queryFn: () => api.post<ListResponse<Task>>("/tasks/list", {
      start_row: 0, end_row: 200,
      entity_type: entityType, entity_id: entityId,
      only_open: !showDone,
    }),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["tasks-tab", entityType, entityId] }); }

  async function toggle(t: Task) {
    try {
      const next = t.status === "done" ? "todo" : "done";
      await api.patch(`/tasks/${t.id}`, { status: next });
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  async function remove(t: Task) {
    try { await api.delete(`/tasks/${t.id}`); refetch(); }
    catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>Add task</Button>
        <Checkbox checked={showDone} onChange={(e) => setShowDone(e.target.checked)}>Show completed</Checkbox>
      </div>
      <List
        dataSource={data?.rows || []}
        locale={{
          emptyText: (
            <EmptyState
              size="compact"
              title={showDone ? "No tasks yet" : "No open tasks"}
              description={showDone ? "Create the first task for this record." : "Toggle 'Show completed' to see finished ones."}
              primaryAction={{ label: "Add task", onClick: () => setCreating(true) }}
            />
          ),
        }}
        renderItem={(t) => (
          <List.Item
            actions={[
              <Button key="open" size="small" onClick={() => onOpenTask?.(t.id)}>Open</Button>,
              <Popconfirm key="del" title="Delete?" onConfirm={() => remove(t)}>
                <Button size="small" danger>Delete</Button>
              </Popconfirm>,
            ]}
          >
            <List.Item.Meta
              avatar={<Checkbox checked={t.status === "done"} onChange={() => toggle(t)} />}
              title={<span className={t.status === "done" ? "line-through text-ink-3" : ""}>{t.title}</span>}
              description={
                <div className="flex gap-2 items-center text-xs">
                  <Tag>{t.status}</Tag>
                  <Tag color={priorityColor(t.priority)}>{t.priority}</Tag>
                  {t.due_at && <span className="text-ink-2">due {new Date(t.due_at).toLocaleDateString()}</span>}
                  {t.assignee_id && (
                    <span className="text-ink-2">
                      → {users?.find((u) => u.id === t.assignee_id)?.name || t.assignee_id.slice(0, 8)}
                    </span>
                  )}
                </div>
              }
            />
          </List.Item>
        )}
      />
      <CreateTaskModal
        open={creating}
        entityType={entityType}
        entityId={entityId}
        users={users || []}
        onClose={() => { setCreating(false); refetch(); }}
      />
    </div>
  );
}

function priorityColor(p: string): string {
  if (p === "urgent") return "red";
  if (p === "high") return "orange";
  if (p === "low") return "default";
  return "blue";
}

function CreateTaskModal({
  open, entityType, entityId, users, onClose,
}: {
  open: boolean;
  entityType: "lead" | "company" | "candidate";
  entityId: string;
  users: UserRow[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  async function onOk() {
    try {
      const v = await form.validateFields();
      await api.post("/tasks", {
        title: v.title,
        description: v.description || null,
        status: v.status,
        priority: v.priority,
        due_at: v.due_at ? (v.due_at as dayjs.Dayjs).toISOString() : null,
        assignee_id: v.assignee_id || null,
        entity_type: entityType,
        entity_id: entityId,
      });
      message.success("Created");
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Failed");
    }
  }

  return (
    <Modal open={open} title="New task" onCancel={onClose} onOk={onOk} destroyOnClose>
      <Form form={form} layout="vertical" initialValues={{ status: "todo", priority: "normal" }}>
        <Form.Item name="title" label="Title" rules={[{ required: true }]}><Input autoFocus /></Form.Item>
        <Form.Item name="description" label="Description"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="status" label="Status">
          <Select options={STATUS.map((s) => ({ value: s, label: s }))} />
        </Form.Item>
        <Form.Item name="priority" label="Priority">
          <Select options={PRIORITY.map((p) => ({ value: p, label: p }))} />
        </Form.Item>
        <Form.Item name="due_at" label="Due"><DatePicker showTime className="w-full" /></Form.Item>
        <Form.Item name="assignee_id" label="Assignee">
          <Select
            allowClear showSearch optionFilterProp="label"
            options={users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
