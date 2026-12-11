"use client";

import { Modal, Select } from "antd";
import { api } from "@/lib/api";
import type { UserRow } from "@/lib/types";
import type { FilterContext } from "./EntityGrid";

/** Open an assignee-picker; returns the selected user_id or null. */
export function pickAssignee(users: UserRow[]): Promise<string | null> {
  return new Promise((resolve) => {
    let value: string | undefined;
    Modal.confirm({
      title: "Reassign to…",
      icon: null,
      content: (
        <Select
          showSearch
          autoFocus
          placeholder="Pick a user"
          style={{ width: "100%" }}
          options={users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
          onChange={(v) => { value = v; }}
          optionFilterProp="label"
        />
      ),
      okText: "Reassign",
      onOk: () => resolve(value || null),
      onCancel: () => resolve(null),
    });
  });
}

export function pickFromOptions(title: string, options: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let value: string | undefined;
    Modal.confirm({
      title,
      icon: null,
      content: (
        <Select
          autoFocus
          style={{ width: "100%" }}
          options={options.map((o) => ({ value: o, label: o }))}
          onChange={(v) => { value = v; }}
        />
      ),
      okText: "Apply",
      onOk: () => resolve(value || null),
      onCancel: () => resolve(null),
    });
  });
}

/**
 * Bulk-update via the entity's `/bulk-update` endpoint.
 * - With ids: per-row patch.
 * - With filterContext: filter+patch (server resolves to ids).
 *
 * `extraBody` lets companies pass `{company_type: "vendor"}` etc.
 */
export async function bulkPatch(
  bulkPath: string,
  ids: string[],
  patch: Record<string, unknown>,
  filterContext: FilterContext | null = null,
  extraBody: Record<string, unknown> = {},
): Promise<void> {
  if (filterContext) {
    await api.post(bulkPath, {
      ...extraBody,
      filter_model: filterContext.filterModel,
      quick_search: filterContext.quickSearch || undefined,
      patch,
    });
    return;
  }
  await api.post(bulkPath, {
    items: ids.map((id) => ({ id, patch })),
  });
}

/** POST <entity>/bulk-delete with ids or a filter spec. */
export async function bulkDelete(
  bulkDeletePath: string,
  ids: string[],
  filterContext: FilterContext | null = null,
  extraBody: Record<string, unknown> = {},
): Promise<{ deleted: number }> {
  const body = filterContext
    ? {
        ...extraBody,
        filter_model: filterContext.filterModel,
        quick_search: filterContext.quickSearch || undefined,
      }
    : { ids };
  return api.post<{ deleted: number }>(bulkDeletePath, body);
}

/** Confirm-delete modal wrapper. */
export function confirmDelete(count: number, label: string): Promise<boolean> {
  return new Promise((resolve) => {
    Modal.confirm({
      title: `Delete ${count} ${label}?`,
      content: "This soft-deletes the row. Activity log is preserved.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}
