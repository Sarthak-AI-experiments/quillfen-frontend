"use client";

/**
 * Frontend permissions: fetches /permissions/me once after login and exposes
 * helpers (`can`, `scope`, `<Can>`, `useRequirePermission`) that gate UI.
 *
 * BE remains the source of truth — this is UX only. Hidden buttons and 403s
 * must agree, but the BE enforces regardless of what the FE thinks.
 */
import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import type {
  MyPermissions, PermissionAction, PermissionScope,
} from "@/lib/types";

const SCOPE_RANK: Record<PermissionScope, number> = {
  none: 0, own: 1, team: 2, department: 3, all: 4,
};

interface PermissionsContextValue {
  loading: boolean;
  data: MyPermissions | null;
  can: (module: string, action: PermissionAction, minScope?: PermissionScope) => boolean;
  scope: (module: string, action: PermissionAction) => PermissionScope;
  refresh: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsContextValue | null>(null);


export function PermissionsProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<MyPermissions | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await api.get<MyPermissions>("/permissions/me");
      setData(res);
    } catch (e) {
      // 401 is handled by api.ts (redirects to /login); for other errors fall back to "no permissions"
      if (!(e instanceof ApiError) || e.status !== 401) {
        setData({ is_admin: false, permission_sets: [], profile: null, effective: {}, locked_modules: [] });
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const value = useMemo<PermissionsContextValue>(() => ({
    loading,
    data,
    can: (module, action, minScope = "own") => {
      if (!data) return false;
      if (data.locked_modules?.includes(module)) return false;
      if (data.is_admin) return true;
      const got = data.effective?.[module]?.[action] ?? "none";
      return SCOPE_RANK[got] >= SCOPE_RANK[minScope];
    },
    scope: (module, action) => {
      if (!data) return "none";
      if (data.locked_modules?.includes(module)) return "none";
      if (data.is_admin) return "all";
      return data.effective?.[module]?.[action] ?? "none";
    },
    refresh: load,
  }), [loading, data]);

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}


export function usePermissions(): PermissionsContextValue {
  const ctx = useContext(PermissionsContext);
  if (!ctx) {
    throw new Error("usePermissions must be used inside <PermissionsProvider>");
  }
  return ctx;
}


/** Inline gate. Renders children only if the user has the permission. */
export function Can({
  module, action, minScope = "own", fallback = null, children,
}: {
  module: string;
  action: PermissionAction;
  minScope?: PermissionScope;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { can, loading } = usePermissions();
  if (loading) return null;
  return <>{can(module, action, minScope) ? children : fallback}</>;
}


/** Page-level guard — redirects to /admin if the user lacks view on the module. */
export function useRequirePermission(
  module: string,
  action: PermissionAction = "view",
  minScope: PermissionScope = "own",
) {
  const router = useRouter();
  const { can, loading } = usePermissions();
  useEffect(() => {
    if (loading) return;
    if (!can(module, action, minScope)) {
      router.replace("/admin");
    }
  }, [loading, module, action, minScope, can, router]);
  return { loading, allowed: !loading && can(module, action, minScope) };
}
