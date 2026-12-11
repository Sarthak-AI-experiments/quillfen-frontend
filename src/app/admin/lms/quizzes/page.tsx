"use client";

/** Quiz management route. The nav entry now lives as a tab inside My
 *  Learning; this route is kept so existing links still resolve. */
import { useRequirePermission } from "@/lib/permissions";
import { QuizzesManager } from "@/components/lms/QuizzesManager";

export default function QuizzesPage() {
  useRequirePermission("lms", "view", "team");
  return <QuizzesManager />;
}
