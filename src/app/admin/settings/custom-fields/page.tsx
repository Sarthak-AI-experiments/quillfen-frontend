"use client";

import { useState } from "react";
import { PAGE_SHELL, HUB_TABS } from "@/components/ui";
import { Tabs } from "antd";
import { CustomFieldsAdmin } from "@/components/CustomFieldsAdmin";
import { useRequirePermission } from "@/lib/permissions";

const ENTITIES = [
  { key: "lead",           label: "Lead",       basePath: "/lead-custom-fields",            queryKey: "lead-field-defs" },
  { key: "company_vendor", label: "Vendor",     basePath: "/company-vendor-custom-fields",  queryKey: "company_vendor-defs" },
  { key: "company_client", label: "Client",     basePath: "/company-client-custom-fields",  queryKey: "company_client-defs" },
  { key: "candidate",      label: "Candidate",  basePath: "/candidate-custom-fields",       queryKey: "candidate-defs" },
  { key: "interview",      label: "Interview",  basePath: "/interview-custom-fields",       queryKey: "interview-defs" },
  { key: "task",           label: "Task",       basePath: "/task-custom-fields",            queryKey: "task-defs" },
  { key: "conversion",     label: "Conversion", basePath: "/conversion-custom-fields",      queryKey: "conversion-defs" },
];

export default function Page() {
  useRequirePermission("settings", "view", "team");
  const [active, setActive] = useState(ENTITIES[0].key);

  return (
    <div className={PAGE_SHELL}>
      <h1 className="text-xl font-semibold mb-4">Custom Fields</h1>
      <Tabs className={HUB_TABS}
        activeKey={active}
        onChange={setActive}
        items={ENTITIES.map((e) => ({
          key: e.key,
          label: e.label,
          children: (
            <CustomFieldsAdmin
              title={`${e.label} custom fields`}
              basePath={e.basePath}
              queryKey={e.queryKey}
            />
          ),
        }))}
        destroyInactiveTabPane
      />
    </div>
  );
}
