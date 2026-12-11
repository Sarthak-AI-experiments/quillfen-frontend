"use client";

/**
 * My Day is retired — it duplicated My Tasks (which has the richer view:
 * KPIs, quick-add, agenda, focus panel). The route stays for bookmarks and
 * old links and simply forwards there.
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function MyDayRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/admin/my-tasks");
  }, [router]);
  return null;
}
