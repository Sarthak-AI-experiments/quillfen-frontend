"use client";
import { JdsView } from "./_View";
import { useRequirePermission } from "@/lib/permissions";

export default function JdsPage() {
  useRequirePermission("jds", "view");
  return <JdsView />;
}
