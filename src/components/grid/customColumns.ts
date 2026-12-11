import type { ColDef } from "ag-grid-community";
import type { CustomFieldDefinition } from "@/lib/types";
import { api } from "@/lib/api";

/**
 * Use as `filterParams` on an `agSetColumnFilter` to load distinct values from the API.
 * Example: `filterParams: distinctSetValues("/leads/distinct/source")`
 */
export function distinctSetValues(path: string) {
  return {
    values: async (params: { success: (vals: string[]) => void }) => {
      try {
        const r = await api.get<{ values: string[] }>(path);
        params.success(r.values);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error(`[distinctSetValues] failed for ${path}:`, e);
        // Empty rather than blocking the filter UI — but logged so it's visible.
        params.success([]);
      }
    },
  };
}

function filterTypeFor(t: CustomFieldDefinition["type"]): string {
  switch (t) {
    case "number": case "currency": return "agNumberColumnFilter";
    case "date": case "datetime": return "agDateColumnFilter";
    case "single_select": case "multi_select": return "agSetColumnFilter";
    default: return "agTextColumnFilter";
  }
}

function cellEditorFor(t: CustomFieldDefinition["type"]): string | undefined {
  switch (t) {
    case "long_text": return "agLargeTextCellEditor";
    case "number": case "currency": return "agNumberCellEditor";
    case "date": case "datetime": return "agDateStringCellEditor";
    case "checkbox": return "agCheckboxCellEditor";
    case "single_select": return "agSelectCellEditor";
    default: return undefined;
  }
}

function cellEditorParamsFor(def: CustomFieldDefinition) {
  if (def.type === "single_select") return { values: def.options || [] };
  if (def.type === "long_text") return { maxLength: 10000, rows: 8, cols: 50 };
  return undefined;
}

function valueFormatterFor(def: CustomFieldDefinition) {
  if (def.type === "checkbox") return (p: any) => p.value === true ? "✓" : p.value === false ? "—" : "";
  if (def.type === "multi_select") return (p: any) => Array.isArray(p.value) ? p.value.join(", ") : "";
  return undefined;
}

export function buildCustomColumns<T extends { custom_fields: Record<string, unknown> }>(
  defs: CustomFieldDefinition[],
): ColDef<T>[] {
  return defs
    .filter((d) => !d.archived)
    .sort((a, b) => a.order - b.order)
    .map((def) => ({
      colId: def.id,
      headerName: def.label,
      valueGetter: (p) => (p.data?.custom_fields ?? {})[def.id],
      valueSetter: (p) => {
        if (!p.data) return false;
        p.data.custom_fields = { ...(p.data.custom_fields || {}), [def.id]: p.newValue };
        return true;
      },
      editable: true,
      filter: filterTypeFor(def.type),
      cellEditor: cellEditorFor(def.type),
      cellEditorParams: cellEditorParamsFor(def),
      valueFormatter: valueFormatterFor(def),
      sortable: true,
      width: 180,
    }));
}
