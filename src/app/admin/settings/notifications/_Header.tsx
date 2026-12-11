"use client";

/** Shared header for the Notification Studio pages. The sections are header
 *  pills (see layout.tsx), so each page only supplies its subtitle. */
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { PAGE_SHELL } from "@/components/ui";

interface Me { id: string; profile_name?: string | null }

export function useIsAdmin(): boolean | undefined {
  const { data } = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me") });
  return data ? data.profile_name === "Administrator" : undefined;
}

export function StudioBody({ children }: { children: React.ReactNode }) {
  return <div className={PAGE_SHELL}>{children}</div>;
}

/** Admin-only pages render this instead of the panel when a non-admin lands
 *  on the URL directly — the pills already hide them. */
export function AdminOnly() {
  return (
    <div className="rounded-xl border border-line bg-surface p-8 text-center">
      <div className="text-sm font-medium text-ink">Administrators only</div>
      <div className="text-xs text-ink-2 mt-1">
        Your own notification preferences are under <b>My notifications</b>.
      </div>
    </div>
  );
}
