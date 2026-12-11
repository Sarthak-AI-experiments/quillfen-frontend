"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Vendors moved out of Sales/Companies into Talent → Vendor Management
 *  (Satish, 2026-08-28): a vendor is a sourcing channel feeding requirements,
 *  not a sales account. Redirect keeps old links and bookmarks working. */
export default function VendorsRedirectPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/vendors"); }, [router]);
  return null;
}
