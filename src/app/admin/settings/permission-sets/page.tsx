"use client";

/** Permission Sets lives as a tab on the Permissions page now — one header
 *  link instead of two near-identical ones. This route survives only so old
 *  bookmarks land in the right place. */
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function PermissionSetsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin/settings/profiles?tab=sets"); }, [router]);
  return null;
}
