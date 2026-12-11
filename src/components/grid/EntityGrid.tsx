"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { colorSchemeDark, themeQuartz } from "ag-grid-community";
import { useTheme } from "@/components/ThemeProvider";
import { AgGridReact } from "ag-grid-react";
import {
  ModuleRegistry,
  AllCommunityModule,
  type ColDef,
  type GridReadyEvent,
  type CellValueChangedEvent,
  type SelectionChangedEvent,
  type IGetRowsParams,
} from "ag-grid-community";

import { Button, Input, App, Dropdown } from "antd";
import { PlusOutlined, ReloadOutlined, MoreOutlined } from "@ant-design/icons";
import { api } from "@/lib/api";
import { ViewSelector } from "@/components/grid/ViewSelector";
import type { CustomFieldDefinition, ListResponse } from "@/lib/types";
import { buildCustomColumns } from "./customColumns";

ModuleRegistry.registerModules([AllCommunityModule]);

export interface BulkAction<T> {
  key: string;
  label: string;
  danger?: boolean;
  /**
   * Receives the selected ids and rows. When the user picks "all matching filter",
   * `ids` is empty and `filterContext` carries the AG-Grid filter spec the action
   * should use against a server-side endpoint.
   */
  run: (ids: string[], rows: T[], filterContext: FilterContext | null) => Promise<void>;
}

export interface FilterContext {
  filterModel: Record<string, unknown>;
  quickSearch: string;
  totalRows: number;
}

export interface EntityGridConfig<T extends { id: string; custom_fields: Record<string, unknown> }> {
  title: string;
  /** The sidebar names some pages — no in-grid heading there. */
  hideTitle?: boolean;
  entityType: string;                     // for ViewSelector ("lead", "company_vendor", ...)
  defs: CustomFieldDefinition[];
  coreColumns: ColDef<T>[];
  listEndpoint: string;                   // POST endpoint for grid rows (e.g. "/leads/list")
  extraListBody?: Record<string, unknown>; // e.g. { company_type: "vendor" } for companies
  patchPath: (id: string) => string;       // e.g. (id) => `/leads/${id}`
  bulkUpdatePath: string;                  // e.g. "/leads/bulk-update"
  createNew?: () => Promise<T>;            // create-and-return (legacy: insert row immediately)
  onCreateClick?: () => void;              // preferred: open a drawer/modal; the caller POSTs on save
  onRowDoubleClick: (row: T) => void;
  searchPlaceholder?: string;
  bulkActions?: BulkAction<T>[];           // toolbar shows when rows are selected
  toolbarExtra?: React.ReactNode;          // page-specific controls (e.g. Leads' legacy toggle)
  /** No inline editing, no New, no bulk bar — for users who can view but not edit. */
  readOnly?: boolean;
}

export function EntityGrid<T extends { id: string; custom_fields: Record<string, unknown> }>(
  { config }: { config: EntityGridConfig<T> },
) {
  const { effective: themeMode } = useTheme();
  const gridTheme = themeMode === "dark" ? themeQuartz.withPart(colorSchemeDark) : themeQuartz;
  const { message } = App.useApp();
  const gridRef = useRef<AgGridReact<T>>(null);
  const [search, setSearch] = useState("");
  const searchRef = useRef("");
  const [selected, setSelected] = useState<T[]>([]);
  const [allMatching, setAllMatching] = useState(false);     // true when user picks "select all matching"
  const [totalRows, setTotalRows] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // v33's multiRow selection supplies its own checkbox column (configured via
  // selectionColumnDef below) — adding our own produced a second checkbox.
  const columnDefs = useMemo<ColDef<T>[]>(
    () => {
      const cols = [...config.coreColumns, ...buildCustomColumns<T>(config.defs)];
      // Read-only keeps every column but drops inline editing — the BE would
      // 403 the PATCH anyway; this stops the cell from flipping first.
      return config.readOnly ? cols.map((c) => ({ ...c, editable: false })) : cols;
    },
    [config.coreColumns, config.defs, config.readOnly],
  );

  const [hasFetched, setHasFetched] = useState(false);
  const filterModelRef = useRef<Record<string, unknown>>({});

  // ── Infinite row model ────────────────────────────────────────────────
  // Blocks of 100 rows stream in as the user scrolls; the list endpoints
  // already speak start_row/end_row + server-side sort/filter/search. This
  // replaces the old single 0–1000 fetch, which silently hid everything
  // past row 1,000 (Leads alone holds 100k). Keyed on a stable string so an
  // inline extraListBody object doesn't recreate the cache every render.
  const extraKey = JSON.stringify(config.extraListBody || {});
  const datasource = useMemo(() => ({
    getRows: async (params: IGetRowsParams) => {
      try {
        const body = {
          ...config.extraListBody,
          start_row: params.startRow,
          end_row: params.endRow,
          sort_model: params.sortModel,
          filter_model: params.filterModel,
          quick_search: searchRef.current || undefined,
        };
        filterModelRef.current = (params.filterModel as Record<string, unknown>) || {};
        const data = await api.post<ListResponse<T>>(config.listEndpoint, body);
        setTotalRows(data.total);
        params.successCallback(data.rows, data.total);
      } catch {
        params.failCallback();
      } finally {
        setHasFetched(true);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [config.listEndpoint, extraKey]);

  const stateKey = `crm.grid.colstate.${config.entityType}`;
  const saveTimer = useRef<number | null>(null);

  const onGridReady = useCallback((e: GridReadyEvent) => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(stateKey) : null;
      if (raw) {
        const state = JSON.parse(raw);
        e.api.applyColumnState({ state, applyOrder: true });
      }
    } catch {
      // ignore corrupt entries
    }
  }, [stateKey]);

  function persistColumnState() {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const a = gridRef.current?.api;
      if (!a || typeof window === "undefined") return;
      try {
        // Don't persist the checkbox col state (forces it back to standard each load).
        const state = a.getColumnState().filter((c) => c.colId !== "__select__");
        window.localStorage.setItem(stateKey, JSON.stringify(state));
      } catch {
        // localStorage full / disabled — silent.
      }
    }, 400);
  }

  function refresh() { gridRef.current?.api.purgeInfiniteCache(); }
  function applySearch() {
    searchRef.current = search;
    setAllMatching(false);
    refresh();
  }
  // The infinite model refetches through the datasource on its own when the
  // sort or filter changes — these handlers only maintain local state.
  function onFilterChanged() {
    const a = gridRef.current?.api;
    filterModelRef.current = (a?.getFilterModel() as Record<string, unknown>) || {};
    setAllMatching(false);
  }
  function onSortChangedRefetch() {
    persistColumnState();
  }

  function onSelectionChanged(e: SelectionChangedEvent<T>) {
    setSelected(e.api.getSelectedRows());
    if (e.api.getSelectedRows().length === 0) setAllMatching(false);
  }

  function clearSelection() {
    gridRef.current?.api.deselectAll();
    setSelected([]);
    setAllMatching(false);
  }

  function selectAllMatching() {
    setAllMatching(true);
  }

  function currentFilterContext(): FilterContext | null {
    const a = gridRef.current?.api;
    if (!a) return null;
    return {
      filterModel: (a.getFilterModel() as Record<string, unknown>) || {},
      quickSearch: searchRef.current || "",
      totalRows,
    };
  }

  // Paste batching
  const pasteBufRef = useRef<Map<string, Record<string, unknown>> | null>(null);

  function buildPatchEntry(colId: string, value: unknown) {
    const isCustom = !!config.defs.find((d) => d.id === colId);
    return isCustom ? { custom_fields: { [colId]: value } } : { [colId]: value };
  }

  function mergeBuf(id: string, colId: string, value: unknown) {
    const buf = pasteBufRef.current!;
    const existing = buf.get(id) || {};
    const entry = buildPatchEntry(colId, value);
    if ("custom_fields" in entry) {
      existing.custom_fields = {
        ...((existing.custom_fields as Record<string, unknown>) || {}),
        ...(entry.custom_fields as Record<string, unknown>),
      };
    } else { Object.assign(existing, entry); }
    buf.set(id, existing);
  }

  async function onCellValueChanged(e: CellValueChangedEvent<T>) {
    if (!e.data) return;
    const colId = e.column.getColId();
    if (pasteBufRef.current) { mergeBuf(e.data.id, colId, e.newValue); return; }
    try {
      await api.patch(config.patchPath(e.data.id), buildPatchEntry(colId, e.newValue));
    } catch (err: any) {
      message.error(err?.detail?.detail || "Update failed");
      e.node.setDataValue(colId, e.oldValue);
    }
  }

  async function onPasteEnd() {
    const buf = pasteBufRef.current;
    pasteBufRef.current = null;
    if (!buf || buf.size === 0) return;
    try {
      await api.post(config.bulkUpdatePath, {
        items: Array.from(buf.entries()).map(([id, patch]) => ({ id, patch })),
      });
      message.success(`Updated ${buf.size} row${buf.size === 1 ? "" : "s"}`);
    } catch (err: any) {
      message.error(err?.detail?.detail || "Bulk update failed");
      refresh();
    }
  }

  async function runBulk(action: BulkAction<T>) {
    const ids = allMatching ? [] : selected.map((r) => r.id);
    const ctx = allMatching ? currentFilterContext() : null;
    if (!allMatching && !ids.length) return;
    setBusyAction(action.key);
    try {
      await action.run(ids, selected, ctx);
      const n = allMatching ? totalRows : ids.length;
      message.success(`${action.label}: ${n} row${n === 1 ? "" : "s"}`);
      refresh();
      clearSelection();
    } catch (e: any) {
      message.error(e?.detail?.detail || `${action.label} failed`);
    } finally {
      setBusyAction(null);
    }
  }

  async function onCreate() {
    if (config.onCreateClick) {
      config.onCreateClick();
      return;
    }
    if (!config.createNew) return;
    try {
      const row = await config.createNew();
      message.success("Created");
      refresh();
      config.onRowDoubleClick(row);
    } catch (e: any) {
      message.error(e?.detail?.detail || "Create failed");
    }
  }

  const hasSelection = selected.length > 0;

  return (
    <div className="h-full flex flex-col">
      <div className="relative">
      <div className="px-4 py-3 border-b bg-surface flex gap-2 items-center">
        {config.hideTitle ? null : <h2 className="text-lg font-semibold mr-4">{config.title}</h2>}
        <Input.Search
          placeholder={config.searchPlaceholder || "Search"}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onSearch={applySearch}
          allowClear
          style={{ width: 320 }}
        />
        <Button icon={<ReloadOutlined />} onClick={refresh}>Refresh</Button>
        <ViewSelector
          entityType={config.entityType}
          currentConfig={() => {
            const a = gridRef.current?.api;
            if (!a) return {};
            return { columnState: a.getColumnState(), filterModel: a.getFilterModel() };
          }}
          applyConfig={(cfg) => {
            const a = gridRef.current?.api;
            if (!a) return;
            if (cfg.columnState) a.applyColumnState({ state: cfg.columnState as any, applyOrder: true });
            if (cfg.filterModel) a.setFilterModel(cfg.filterModel as any);
          }}
        />
        {/* Always show the total — silent truncation was the old failure mode. */}
        {hasFetched && (
          <span className="text-sm text-ink-3 tabular-nums whitespace-nowrap">
            {totalRows.toLocaleString()} row{totalRows === 1 ? "" : "s"}
          </span>
        )}
        <div className="flex-1" />
        {config.toolbarExtra}
        {!config.readOnly && (config.onCreateClick || config.createNew) && (
          <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>New</Button>
        )}
      </div>

      {hasSelection && (
        <div className="absolute inset-x-0 top-0 bottom-0 z-20 px-4 border-b bg-blue-50 dark:bg-blue-900/25 flex items-center gap-2 overflow-x-auto">
          <span className="text-sm">
            {allMatching
              ? `All ${totalRows} matching rows selected`
              : `${selected.length} selected`}
          </span>
          {!allMatching && totalRows > selected.length && (
            <Button size="small" type="link" onClick={selectAllMatching}>
              Select all {totalRows} matching
            </Button>
          )}
          <Button size="small" type="link" onClick={clearSelection}>Clear</Button>
          <div className="flex-1" />
          {!config.readOnly && (config.bulkActions || []).map((a) => (
            <Button
              key={a.key}
              size="small"
              danger={a.danger}
              loading={busyAction === a.key}
              onClick={() => runBulk(a)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      )}
      </div>

      <div className="flex-1 relative">
        {!hasFetched && (
          <div className="absolute inset-0 z-10 bg-surface p-4 space-y-2">
            {[0,1,2,3,4,5,6].map((i) => (
              <div key={i} className="flex gap-3 items-center">
                <div className="h-4 w-4 bg-surface-2 rounded animate-pulse" />
                <div className="h-4 flex-1 bg-surface-2 rounded animate-pulse" />
                <div className="h-4 w-24 bg-surface-2 rounded animate-pulse" />
                <div className="h-4 w-20 bg-surface-2 rounded animate-pulse" />
                <div className="h-4 w-32 bg-surface-2 rounded animate-pulse" />
              </div>
            ))}
          </div>
        )}
        {hasFetched && totalRows === 0 && (
          <div className="absolute inset-0 z-10 bg-surface flex flex-col items-center justify-center">
            <div className="text-5xl mb-3">📭</div>
            <div className="text-base font-medium text-ink">No {config.title.toLowerCase()} yet</div>
            {!config.readOnly && (
              <div className="text-sm text-ink-2 mt-1 mb-4">Click <strong>+ New</strong> above to create your first one.</div>
            )}
          </div>
        )}
        <AgGridReact<T>
          ref={gridRef}
          rowModelType="infinite"
          datasource={datasource}
          cacheBlockSize={100}
          maxConcurrentDatasourceRequests={1}
          infiniteInitialRowCount={40}
          columnDefs={columnDefs}
          defaultColDef={{ resizable: true, filter: true, sortable: true }}
          theme={gridTheme}
          rowClass="cursor-pointer"
          rowSelection={{ mode: "multiRow", enableClickSelection: false, headerCheckbox: false }}
          selectionColumnDef={{ width: 44, pinned: "left", resizable: false, suppressMovable: true }}
          onGridReady={onGridReady}
          onCellValueChanged={onCellValueChanged}
          onPasteStart={() => { pasteBufRef.current = new Map(); }}
          onPasteEnd={onPasteEnd}
          onSelectionChanged={onSelectionChanged}
          onFilterChanged={onFilterChanged}
          onColumnResized={persistColumnState}
          onColumnMoved={persistColumnState}
          onColumnVisible={persistColumnState}
          onColumnPinned={persistColumnState}
          onSortChanged={onSortChangedRefetch}
          onRowDoubleClicked={(e) => e.data && config.onRowDoubleClick(e.data)}
        />
      </div>
    </div>
  );
}
