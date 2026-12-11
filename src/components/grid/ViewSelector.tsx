"use client";

import { useState } from "react";
import { Select, Button, Modal, Input, App, Popconfirm, Space } from "antd";
import { SaveOutlined, DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { SavedView } from "@/lib/types";

interface Props {
  entityType: string;
  currentConfig: () => Record<string, unknown>;
  applyConfig: (config: Record<string, unknown>) => void;
}

export function ViewSelector({ entityType, currentConfig, applyConfig }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [savingAs, setSavingAs] = useState(false);

  const { data: views } = useQuery({
    queryKey: ["saved-views", entityType],
    queryFn: () => api.get<SavedView[]>(`/saved-views?entity_type=${entityType}`),
  });

  const active = views?.find((v) => v.id === activeId) || null;

  function refetch() {
    qc.invalidateQueries({ queryKey: ["saved-views", entityType] });
  }

  function onSelect(id: string) {
    setActiveId(id);
    const v = views?.find((x) => x.id === id);
    if (v) applyConfig(v.config);
  }

  async function saveCurrent() {
    if (!active) { setSavingAs(true); return; }
    try {
      await api.patch(`/saved-views/${active.id}`, { config: currentConfig() });
      message.success("View updated");
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  async function deleteView() {
    if (!active) return;
    try {
      await api.delete(`/saved-views/${active.id}`);
      message.success("Deleted");
      setActiveId(null);
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <Space>
      <Select
        placeholder="Select a view"
        value={activeId}
        style={{ width: 200 }}
        allowClear
        onChange={(v) => v ? onSelect(v) : setActiveId(null)}
        options={(views || []).map((v) => ({
          value: v.id,
          label: v.is_shared ? `${v.name} (shared)` : v.name,
        }))}
      />
      <Button icon={<SaveOutlined />} onClick={saveCurrent} disabled={!active}>
        Save
      </Button>
      <Button icon={<PlusOutlined />} onClick={() => setSavingAs(true)}>
        Save as
      </Button>
      {active && (
        <Popconfirm title="Delete this view?" onConfirm={deleteView}>
          <Button icon={<DeleteOutlined />} danger />
        </Popconfirm>
      )}
      <SaveAsModal
        open={savingAs}
        entityType={entityType}
        config={currentConfig}
        onClose={(newId) => {
          setSavingAs(false);
          if (newId) { setActiveId(newId); refetch(); }
        }}
      />
    </Space>
  );
}

function SaveAsModal({
  open, entityType, config, onClose,
}: {
  open: boolean;
  entityType: string;
  config: () => Record<string, unknown>;
  onClose: (newId?: string) => void;
}) {
  const { message } = App.useApp();
  const [name, setName] = useState("");

  async function onOk() {
    if (!name.trim()) return;
    try {
      const v = await api.post<SavedView>("/saved-views", {
        entity_type: entityType,
        name: name.trim(),
        config: config(),
      });
      message.success("Saved");
      setName("");
      onClose(v.id);
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed");
    }
  }

  return (
    <Modal
      open={open}
      title="Save view as"
      onCancel={() => { setName(""); onClose(); }}
      onOk={onOk}
      destroyOnClose
    >
      <Input
        placeholder="View name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus
      />
    </Modal>
  );
}
