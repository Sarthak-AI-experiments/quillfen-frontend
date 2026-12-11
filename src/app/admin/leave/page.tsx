"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The RM Leave Tracker retired — it duplicated the Leave module
 *  (/admin/attendance + Team Leave + Leave Summary). Redirect keeps old
 *  links working. */
export default function LeaveRedirectPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/attendance"); }, [router]);
  return null;
}
