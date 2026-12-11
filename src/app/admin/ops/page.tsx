"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Ops retired — it was a launcher for pages that have standard homes:
 *  Employee Info → People, Tickets → Tickets, Mocks → Mock Interviews,
 *  Performance → /admin/performance. Redirect keeps old links working. */
export default function OpsRedirectPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/people"); }, [router]);
  return null;
}
