"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ColDef } from "ag-grid-community";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Modal } from "antd";
import { EntityGrid, type BulkAction } from "@/components/grid/EntityGrid";
import { distinctSetValues } from "@/components/grid/customColumns";
import { CompanyDrawer, COMPANY_NEW } from "@/components/drawer/CompanyDrawer";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { formatDateTime } from "@/lib/datetime";
import { StatusPillRenderer } from "@/components/grid/cellRenderers";
import {
  pickAssignee, pickFromOptions, bulkPatch, bulkDelete, confirmDelete,
} from "@/components/grid/bulkActions";
import type { Company, CompanyType, CustomFieldDefinitionList, HygieneReport, UserRow } from "@/lib/types";

const STATUS_OPTIONS = ["active", "inactive", "prospect"];

export interface ClientStats {
  contacts: number; open_requirements: number; active_deployments: number;
  last_activity: string | null;
}

function buildCoreColumns(
  companyType: CompanyType,
  stats: Record<string, ClientStats> | undefined,
  users: UserRow[] | undefined,
  goTo: (url: string) => void,
): ColDef<Company>[] {
  if (companyType === "client") {
    // The identity fields (website/email/phone/city) were empty on nearly
    // every row — they live in the drawer. The grid shows what the CRM
    // actually knows about a client: who owns it, and what's running there.
    const st = (id: string) => stats?.[id];
    return [
      { field: "name", headerName: "Name", pinned: "left",
        filter: "agTextColumnFilter", sortable: true, width: 230,
        cellRenderer: (p: any) => p.value },
      { headerName: "Owner", width: 160, sortable: true,
        valueGetter: (p: any) => (users || []).find((u) => u.id === p.data?.owner_id)?.name || "" ,
        cellRenderer: (p: any) => p.value || "—" },
      { headerName: "Contacts", width: 110, sortable: true,
        valueGetter: (p: any) => st(p.data?.id)?.contacts ?? 0,
        cellRenderer: (p: any) => p.value || "—" },
      { headerName: "Open requirements", width: 160, sortable: true,
        valueGetter: (p: any) => st(p.data?.id)?.open_requirements ?? 0,
        cellRenderer: (p: any) => p.value || "—" },
      { headerName: "Active deployments", width: 165, sortable: true,
        valueGetter: (p: any) => st(p.data?.id)?.active_deployments ?? 0,
        cellRenderer: (p: any) => p.value || "—" },
      { headerName: "Last activity", width: 150, sortable: true,
        valueGetter: (p: any) => st(p.data?.id)?.last_activity || "",
        valueFormatter: (p: any) => p.value ? formatDateTime(p.value) : "—" },
      { field: "status", headerName: "Status", editable: true,
        cellEditor: "agSelectCellEditor", cellEditorParams: { values: STATUS_OPTIONS },
        cellRenderer: StatusPillRenderer,
        filter: "agSetColumnFilter", filterParams: { values: STATUS_OPTIONS },
        sortable: true, width: 130 },
    ];
  }
  return [
    { field: "name", headerName: "Name", pinned: "left", editable: true,
      filter: "agTextColumnFilter", sortable: true, width: 220 },
    { field: "website", headerName: "Website", editable: true,
      filter: "agTextColumnFilter", sortable: true, width: 200 },
    { field: "primary_email", headerName: "Email", editable: true,
      filter: "agTextColumnFilter", sortable: true, width: 220 },
    { field: "primary_phone", headerName: "Phone", editable: true,
      filter: "agTextColumnFilter", sortable: true, width: 160 },
    { field: "city", headerName: "City", editable: true,
      filter: "agSetColumnFilter",
      filterParams: distinctSetValues(`/companies/distinct/city?company_type=${companyType}`),
      sortable: true, width: 140 },
    { field: "country", headerName: "Country", editable: true,
      filter: "agSetColumnFilter",
      filterParams: distinctSetValues(`/companies/distinct/country?company_type=${companyType}`),
      sortable: true, width: 120 },
    { field: "status", headerName: "Status", editable: true,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: STATUS_OPTIONS },
      cellRenderer: StatusPillRenderer,
      filter: "agSetColumnFilter", filterParams: { values: STATUS_OPTIONS },
      sortable: true, width: 140 },
    { field: "created_at", headerName: "Created",
      filter: "agDateColumnFilter", sortable: true, width: 170,
      valueFormatter: (p: any) => p.value ? formatDateTime(p.value) : "" },
  ];
}

export function CompaniesPage({ companyType }: { companyType: CompanyType }) {
  // Vendors are governed by `vendors`, clients by `companies`; the BE
  // resolves the module by company type the same way (2026-09-16). A
  // Recruiter — vendors: all, companies: view — gets clients read-only.
  const module = companyType === "vendor" ? "vendors" : "companies";
  useRequirePermission(module, "view");
  const { can } = usePermissions();
  const canCreate = can(module, "create");
  const canEdit = can(module, "edit");
  const canDelete = can(module, "delete");
  const router = useRouter();
  const entityType = `company_${companyType}`;
  const cfPath = companyType === "vendor" ? "/company-vendor-custom-fields" : "/company-client-custom-fields";

  const { data: defsData, refetch } = useQuery({
    queryKey: [entityType, "defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>(cfPath),
  });
  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
  });
  const defs = defsData?.definitions || [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { data: stats } = useQuery({
    queryKey: ["client-stats"],
    queryFn: () => api.get<Record<string, ClientStats>>("/companies/client-stats"),
    enabled: companyType === "client",
    staleTime: 60_000,
  });
  const { data: hygiene } = useQuery({
    queryKey: ["hygiene-report"],
    queryFn: () => api.get<HygieneReport>("/reports/hygiene"),
    enabled: companyType === "client",
    staleTime: 5 * 60_000,
  });
  const [hygieneOpen, setHygieneOpen] = useState<"incomplete" | "stale" | null>(null);

  const allBulkActions: BulkAction<Company>[] = [
    {
      key: "assign", label: "Reassign owner",
      run: async (ids, _rows, ctx) => {
        const userId = await pickAssignee(users || []);
        if (!userId) return;
        await bulkPatch("/companies/bulk-update", ids, { owner_id: userId }, ctx, { company_type: companyType });
      },
    },
    {
      key: "status", label: "Change status",
      run: async (ids, _rows, ctx) => {
        const status = await pickFromOptions("Set status to…", STATUS_OPTIONS);
        if (!status) return;
        await bulkPatch("/companies/bulk-update", ids, { status }, ctx, { company_type: companyType });
      },
    },
    {
      // Archive, not delete — same rule as everywhere else: reversible,
      // never a footgun in a bulk bar (the Candidates lesson).
      key: "archive", label: "Archive", danger: true,
      run: async (ids, _rows, ctx) => {
        const count = ctx ? ctx.totalRows : ids.length;
        if (!(await confirmDelete(count, "companies"))) return;
        await bulkDelete("/companies/bulk-delete", ids, ctx, { company_type: companyType });
      },
    },
  ];
  const bulkActions = allBulkActions.filter((a) => (a.key === "archive" ? canDelete : canEdit));

  const incomplete = hygiene?.incomplete_contacts || [];
  const stale = (hygiene?.stale_accounts || []).filter((a) => a.company_type !== "vendor");

  return (
    <div className="h-full flex flex-col">
      {companyType === "client" && (
        <div className="px-4 pt-2 pb-1 flex flex-wrap items-center gap-2 bg-surface border-b border-line">
          {/* Hygiene folded in (2026-08-31): two honest chips, not a page. */}
          <button type="button" onClick={() => incomplete.length && setHygieneOpen("incomplete")}
            className={"text-[12.5px] rounded-full px-2.5 py-0.5 border " + (
              incomplete.length ? "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400" : "border-transparent text-ink-3"
            )}>
            <b className="tabular-nums">{incomplete.length}</b> incomplete contact{incomplete.length === 1 ? "" : "s"}
          </button>
          <button type="button" onClick={() => stale.length && setHygieneOpen("stale")}
            className={"text-[12.5px] rounded-full px-2.5 py-0.5 border " + (
              stale.length ? "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400" : "border-transparent text-ink-3"
            )}>
            <b className="tabular-nums">{stale.length}</b> stale account{stale.length === 1 ? "" : "s"}
          </button>
        </div>
      )}
      <EntityGrid<Company>
        key={reloadKey + (stats ? 1000 : 0)}
        config={{
          title: companyType === "vendor" ? "Vendors" : "Clients",
          hideTitle: companyType === "client",
          entityType,
          defs,
          coreColumns: buildCoreColumns(companyType, stats, users, router.push),
          listEndpoint: "/companies/list",
          extraListBody: { company_type: companyType },
          patchPath: (id) => `/companies/${id}`,
          bulkUpdatePath: "/companies/bulk-update",
          onCreateClick: canCreate ? () => setOpenId(COMPANY_NEW) : undefined,
          readOnly: !canEdit,
          onRowDoubleClick: (r) => setOpenId(r.id),
          searchPlaceholder: "Search name, email, phone",
          bulkActions,
        }}
      />
      <CompanyDrawer
        companyId={openId}
        defs={defs}
        newCompanyType={companyType}
        onClose={() => { setOpenId(null); refetch(); }}
        onCreated={() => setReloadKey((k) => k + 1)}
      />
      <Modal
        open={!!hygieneOpen}
        centered
        footer={null}
        width={620}
        title={hygieneOpen === "incomplete" ? "Contacts missing key fields" : "Accounts gone quiet"}
        onCancel={() => setHygieneOpen(null)}
      >
        {hygieneOpen === "incomplete" ? (
          <div className="space-y-1.5 max-h-[380px] overflow-auto">
            {incomplete.map((c) => (
              <div key={c.id} className="flex items-center gap-2 text-[13px] border border-line rounded-lg px-3 py-1.5">
                <span className="font-medium">{c.full_name}</span>
                <span className="text-ink-2 truncate">{c.company_name}</span>
                <span className="flex-1" />
                <span className="text-[12px] text-amber-600 dark:text-amber-400">{(c.missing || []).join(", ")}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[380px] overflow-auto">
            {stale.map((a) => (
              <div key={a.id} className="flex items-center gap-2 text-[13px] border border-line rounded-lg px-3 py-1.5">
                <button type="button" className="font-medium text-indigo-600 dark:text-indigo-400" onClick={() => { setHygieneOpen(null); setOpenId(a.id); }}>{a.name}</button>
                <span className="flex-1" />
                <span className="text-[12px] text-ink-3">
                  {a.last_activity_at ? "last activity " + formatDateTime(a.last_activity_at) : "no activity recorded"}
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
