"use client";

/** Settings → Organization — the predefined department and designation lists
 *  (2026-08-31). Free text is how 'Data Engg.' and 'Data Engineering' became
 *  two departments; these lists are the single spelling. A department can
 *  carry a head (approval routing, Remind-all) and is a permission boundary
 *  (scope 'department'); a designation maps to a DEFAULT profile that
 *  onboarding pre-selects, never forces.
 *  Second tab (2026-09-01): the Org Chart — the company tree drawn from
 *  users.manager_id. Read-only; cards open profiles. */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Input, Popover, Select, Switch, Tag } from "antd";

import { useRequirePermission } from "@/lib/permissions";
import { orgApi, type OrgDept, type OrgDesig } from "@/lib/org";
import { api } from "@/lib/api";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { OrgChart } from "@/components/org/OrgChart";

interface ProfileRow { id: string; name: string }
interface UserLite { id: string; name: string }

const TAB_KEY = "org-page-tab";

export default function OrganizationPage() {
  useRequirePermission("users", "view");
  const [tab, setTab] = useState<"lists" | "chart">(() => {
    if (typeof window !== "undefined" && sessionStorage.getItem(TAB_KEY) === "chart") return "chart";
    return "lists";
  });

  return (
    <div className={PAGE_SHELL}>
      <div className="flex gap-1.5 mb-4">
        {([["lists", "Departments & Designations"], ["chart", "Org Chart"]] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => { setTab(key); try { sessionStorage.setItem(TAB_KEY, key); } catch { /* private mode */ } }}
            className={
              "px-3.5 py-1 text-[13px] rounded-full border transition " +
              (tab === key
                ? "bg-indigo-50 dark:bg-indigo-900/25 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-400 font-semibold"
                : "bg-surface border-line text-ink-2 hover:border-line")
            }
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "lists" ? <OrgLists /> : <OrgChart />}
    </div>
  );
}

function OrgLists() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const depts = useQuery({ queryKey: ["org-depts"], queryFn: orgApi.departments });
  const desigs = useQuery({ queryKey: ["org-desigs"], queryFn: orgApi.designations });
  const users = useQuery({ queryKey: ["users-lite-org"], queryFn: () => api.get<UserLite[]>("/users") });
  const profiles = useQuery({ queryKey: ["profiles-lite"], queryFn: () => api.get<ProfileRow[]>("/permissions/profiles") });
  const [newDept, setNewDept] = useState("");
  const [newDesig, setNewDesig] = useState("");

  function refetch() {
    qc.invalidateQueries({ queryKey: ["org-depts"] });
    qc.invalidateQueries({ queryKey: ["org-desigs"] });
  }
  const oops = (e: unknown) => message.error((e as Error).message || "Failed");

  return (
    <div className="grid gap-6 xl:grid-cols-2 items-start">
      <section className="rounded-xl border border-line bg-surface">
        <div className="px-4 py-2.5 border-b border-line flex items-center gap-2">
          <span className="text-[13px] font-semibold text-ink">Departments</span>
          <span className="text-[12px] text-ink-3">head routes approvals · a permission boundary</span>
        </div>
        <div className="p-3 space-y-2">
          {depts.isLoading ? <SkeletonRows rows={4} cols={3} /> : (depts.data || []).map((d) => (
            <DeptRow key={d.id} d={d} users={users.data || []} onChanged={refetch} onError={oops} />
          ))}
          <div className="flex gap-2 pt-1">
            <Input
              size="small" placeholder="New department" value={newDept}
              onChange={(e) => setNewDept(e.target.value)}
              onPressEnter={async () => {
                if (!newDept.trim()) return;
                try { await orgApi.createDepartment({ name: newDept.trim() }); setNewDept(""); refetch(); }
                catch (e) { oops(e); }
              }}
            />
            <Button size="small" type="primary" disabled={!newDept.trim()} onClick={async () => {
              try { await orgApi.createDepartment({ name: newDept.trim() }); setNewDept(""); refetch(); }
              catch (e) { oops(e); }
            }}>Add</Button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-line bg-surface">
        <div className="px-4 py-2.5 border-b border-line flex items-center gap-2">
          <span className="text-[13px] font-semibold text-ink">Designations</span>
          <span className="text-[12px] text-ink-3">a rank — its profile is the onboarding default</span>
        </div>
        <div className="p-3 space-y-2">
          {desigs.isLoading ? <SkeletonRows rows={4} cols={3} /> : (desigs.data || []).map((g) => (
            <DesigRow key={g.id} g={g} profiles={profiles.data || []} onChanged={refetch} onError={oops} />
          ))}
          <div className="flex gap-2 pt-1">
            <Input
              size="small" placeholder="New designation" value={newDesig}
              onChange={(e) => setNewDesig(e.target.value)}
              onPressEnter={async () => {
                if (!newDesig.trim()) return;
                try { await orgApi.createDesignation({ name: newDesig.trim() }); setNewDesig(""); refetch(); }
                catch (e) { oops(e); }
              }}
            />
            <Button size="small" type="primary" disabled={!newDesig.trim()} onClick={async () => {
              try { await orgApi.createDesignation({ name: newDesig.trim() }); setNewDesig(""); refetch(); }
              catch (e) { oops(e); }
            }}>Add</Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function DeptRow({ d, users, onChanged, onError }: {
  d: OrgDept; users: { id: string; name: string }[]; onChanged: () => void; onError: (e: unknown) => void;
}) {
  return (
    <div className={`flex items-center gap-2 flex-wrap rounded-lg border border-line px-2.5 py-1.5 ${d.active ? "" : "opacity-50"}`}>
      <Input
        size="small" variant="borderless" className="!p-0 !font-medium flex-1 min-w-[110px] max-w-[200px]"
        defaultValue={d.name}
        onBlur={async (e) => {
          const v = e.target.value.trim();
          if (v && v !== d.name) { try { await orgApi.updateDepartment(d.id, { name: v }); onChanged(); } catch (err) { onError(err); } }
        }}
      />
      <Popover
        title={null}
        content={
          (d.member_names || []).length
            ? <div className="max-h-[240px] overflow-auto space-y-0.5">
                {(d.member_names || []).map((n) => <div key={n} className="text-[13px]">{n}</div>)}
              </div>
            : <span className="text-[12px] text-ink-3">Nobody assigned yet</span>
        }
      >
        <Tag className="!text-[11px] cursor-default">{d.members} member{d.members === 1 ? "" : "s"}</Tag>
      </Popover>
      <div className="flex-1" />
      <Select
        size="small" allowClear showSearch optionFilterProp="label"
        placeholder="Head" className="!w-[150px] shrink-0"
        value={d.head_user_id || undefined}
        options={users.map((u) => ({ value: u.id, label: u.name }))}
        onChange={async (v) => { try { await orgApi.updateDepartment(d.id, { head_user_id: v || null }); onChanged(); } catch (e) { onError(e); } }}
      />
      <Switch
        size="small" checked={d.active}
        onChange={async (v) => { try { await orgApi.updateDepartment(d.id, { active: v }); onChanged(); } catch (e) { onError(e); } }}
      />
    </div>
  );
}

function DesigRow({ g, profiles, onChanged, onError }: {
  g: OrgDesig; profiles: { id: string; name: string }[]; onChanged: () => void; onError: (e: unknown) => void;
}) {
  return (
    <div className={`flex items-center gap-2 flex-wrap rounded-lg border border-line px-2.5 py-1.5 ${g.active ? "" : "opacity-50"}`}>
      <Input
        size="small" variant="borderless" className="!p-0 !font-medium flex-1 min-w-[110px] max-w-[220px]"
        defaultValue={g.name}
        onBlur={async (e) => {
          const v = e.target.value.trim();
          if (v && v !== g.name) { try { await orgApi.updateDesignation(g.id, { name: v }); onChanged(); } catch (err) { onError(err); } }
        }}
      />
      <Popover
        title={null}
        content={
          (g.member_names || []).length
            ? <div className="max-h-[240px] overflow-auto space-y-0.5">
                {(g.member_names || []).map((n) => <div key={n} className="text-[13px]">{n}</div>)}
              </div>
            : <span className="text-[12px] text-ink-3">Nobody assigned yet</span>
        }
      >
        <Tag className="!text-[11px] cursor-default">{g.members} member{g.members === 1 ? "" : "s"}</Tag>
      </Popover>
      <div className="flex-1" />
      <Select
        size="small" allowClear
        placeholder="Default profile" className="!w-[160px] shrink-0"
        value={g.default_profile_id || undefined}
        options={profiles.map((p) => ({ value: p.id, label: p.name }))}
        onChange={async (v) => { try { await orgApi.updateDesignation(g.id, { default_profile_id: v || null }); onChanged(); } catch (e) { onError(e); } }}
      />
      <Switch
        size="small" checked={g.active}
        onChange={async (v) => { try { await orgApi.updateDesignation(g.id, { active: v }); onChanged(); } catch (e) { onError(e); } }}
      />
    </div>
  );
}
