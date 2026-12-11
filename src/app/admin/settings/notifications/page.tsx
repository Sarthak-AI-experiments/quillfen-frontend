"use client";

import { MyPrefs } from "./_tabs";
import { StudioBody } from "./_Header";
import { useRequirePermission } from "@/lib/permissions";

export default function MyNotificationsPage() {
  // Same rule as the sidebar entry (module "settings"): the bell used to link
  // everyone here, so a resource with only Timesheet/Leave saw every event
  // in the product — timesheet review, analyser runs, tasks — none of it
  // theirs to tune. Without the module they are sent back to the dashboard.
  const { loading, allowed } = useRequirePermission("settings");
  if (loading || !allowed) return null;
  return (
    <div>
      <StudioBody><MyPrefs /></StudioBody>
    </div>
  );
}
