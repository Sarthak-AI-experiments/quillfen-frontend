"use client";
import { VendorTemplatesTab } from "../_Templates";
import { PAGE_SHELL } from "@/components/ui";
import { useRequirePermission } from "@/lib/permissions";

export default function AgreementTemplatesPage() {
  useRequirePermission("vendors", "view");
  return (
    <div className={PAGE_SHELL}>
      <VendorTemplatesTab />
    </div>
  );
}
