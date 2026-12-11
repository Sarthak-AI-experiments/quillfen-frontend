"use client";

import { useState } from "react";
import type { ColDef } from "ag-grid-community";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { EntityGrid, type BulkAction } from "@/components/grid/EntityGrid";
import { TaskDrawer, TASK_NEW } from "@/components/drawer/TaskDrawer";
import { formatDateTime } from "@/lib/datetime";
import { StatusPillRenderer, PriorityPillRenderer, makeAssigneeRenderer } from "@/components/grid/cellRenderers";
import {
  pickAssignee, pickFromOptions, bulkPatch, bulkDelete, confirmDelete,
} from "@/components/grid/bulkActions";
import type { CustomFieldDefinitionList, Task, UserRow } from "@/lib/types";

const STATUS = ["todo", "in_progress", "blocked", "done", "cancelled"];
const PRIORITY = ["low", "normal", "high", "urgent"];

function buildCore(usersById: Map<string, string>): ColDef<Task>[] {
  return [
    { field: "title", headerName: "Title", pinned: "left", editable: true,
      filter: "agTextColumnFilter", sortable: true, width: 280 },
    { field: "status", headerName: "Status", editable: true,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: STATUS },
      cellRenderer: StatusPillRenderer,
      filter: "agSetColumnFilter", filterParams: { values: STATUS },
      sortable: true, width: 140 },
    { field: "priority", headerName: "Priority", editable: true,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: PRIORITY },
      cellRenderer: PriorityPillRenderer,
      filter: "agSetColumnFilter", filterParams: { values: PRIORITY },
      sortable: true, width: 120 },
    { field: "due_at", headerName: "Due",
      filter: "agDateColumnFilter", sortable: true, width: 170,
      valueFormatter: (p: any) => p.value ? formatDateTime(p.value) : "" },
    { field: "assignee_id", headerName: "Assignee",
      filter: "agTextColumnFilter", sortable: true, width: 200,
      cellRenderer: makeAssigneeRenderer(usersById) },
    { field: "entity_type", headerName: "Linked",
      filter: "agSetColumnFilter", filterParams: { values: ["lead", "company", "candidate"] },
      sortable: true, width: 110 },
    { field: "created_at", headerName: "Created",
      filter: "agDateColumnFilter", sortable: true, width: 170,
      valueFormatter: (p: any) => p.value ? formatDateTime(p.value) : "" },
  ];
}

export default function TasksPage() {
  useRequirePermission("tasks", "view");
  const { can } = usePermissions();
  const { data: defsData, refetch } = useQuery({
    queryKey: ["task-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/task-custom-fields"),
  });
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
  });
  const defs = defsData?.definitions || [];
  const usersById = new Map((users || []).map((u) => [u.id, u.name]));
  const [openId, setOpenId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const allBulkActions: BulkAction<Task>[] = [
    {
      key: "assign", label: "Reassign",
      run: async (ids, _rows, ctx) => {
        const userId = await pickAssignee(users || []);
        if (!userId) return;
        await bulkPatch("/tasks/bulk-update", ids, { assignee_id: userId }, ctx);
      },
    },
    {
      key: "status", label: "Change status",
      run: async (ids, _rows, ctx) => {
        const status = await pickFromOptions("Set status to…", STATUS);
        if (!status) return;
        await bulkPatch("/tasks/bulk-update", ids, { status }, ctx);
      },
    },
    {
      key: "priority", label: "Change priority",
      run: async (ids, _rows, ctx) => {
        const priority = await pickFromOptions("Set priority to…", PRIORITY);
        if (!priority) return;
        await bulkPatch("/tasks/bulk-update", ids, { priority }, ctx);
      },
    },
    {
      key: "delete", label: "Delete", danger: true,
      run: async (ids, _rows, ctx) => {
        const count = ctx ? ctx.totalRows : ids.length;
        if (!(await confirmDelete(count, "tasks"))) return;
        await bulkDelete("/tasks/bulk-delete", ids, ctx);
      },
    },
  ];

  // Hide actions the user can't perform — BE will reject anyway, but UX is cleaner.
  const bulkActions = allBulkActions.filter((a) =>
    a.key === "delete" ? can("tasks", "delete") : can("tasks", "edit"),
  );

  return (
    <>
      <EntityGrid<Task>
        key={reloadKey}
        config={{
          title: "Tasks",
          entityType: "task",
          defs,
          coreColumns: buildCore(usersById),
          listEndpoint: "/tasks/list",
          patchPath: (id) => `/tasks/${id}`,
          bulkUpdatePath: "/tasks/bulk-update",
          onCreateClick: () => setOpenId(TASK_NEW),
          onRowDoubleClick: (r) => setOpenId(r.id),
          searchPlaceholder: "Search title, description",
          bulkActions,
        }}
      />
      <TaskDrawer
        taskId={openId}
        defs={defs}
        onClose={() => { setOpenId(null); refetch(); }}
        onCreated={() => setReloadKey((k) => k + 1)}
      />
    </>
  );
}
