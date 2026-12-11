"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** TNM ("Time & Entries") retired — it duplicated Team Timesheets, which is
 *  the daily-first source of truth. Redirect keeps old links working. */
export default function TnmRedirectPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/timesheets/team"); }, [router]);
  return null;
}
