"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDrawer, type DrawerKind } from "@/store/drawer";

const PARAM = "drawer";
const VALID_KINDS: DrawerKind[] = ["lead", "company", "candidate", "task", "cadence", "meeting", "person"];

function parse(value: string | null): { kind: DrawerKind; id: string } | null {
  if (!value) return null;
  const [kind, id] = value.split(":");
  if (!id || !(VALID_KINDS as string[]).includes(kind)) return null;
  return { kind: kind as DrawerKind, id };
}

function serialize(open: { kind: DrawerKind; id: string } | null): string | null {
  return open ? `${open.kind}:${open.id}` : null;
}

/**
 * Two-way sync between the drawer store and the URL ?drawer=kind:id query param.
 * Mounted once near the root (admin layout). Mounting it lets users:
 *   - Share a deep link to an entity (?drawer=lead:abc123)
 *   - Press browser back/forward to close/reopen drawers
 *   - Reload without losing context
 */
export function DrawerUrlSync() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const open = useDrawer((s) => s.open);
  const openDrawer = useDrawer((s) => s.openDrawer);
  const closeDrawer = useDrawer((s) => s.closeDrawer);

  // Track what we last wrote so we don't keep pushing after navigation events.
  const lastWritten = useRef<string | null>(null);

  // URL → store
  useEffect(() => {
    const fromUrl = parse(params.get(PARAM));
    const same = !!fromUrl && !!open
      && fromUrl.kind === open.kind && fromUrl.id === open.id;
    if (fromUrl && !same) {
      openDrawer(fromUrl.kind, fromUrl.id);
    } else if (!fromUrl && open) {
      closeDrawer();
    }
    // We intentionally only depend on the URL — store changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Store → URL
  useEffect(() => {
    const want = serialize(open);
    if (want === lastWritten.current) return;
    lastWritten.current = want;

    const next = new URLSearchParams(params.toString());
    if (want) next.set(PARAM, want);
    else next.delete(PARAM);
    const qs = next.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    // replace so we don't fill history with every drawer flip; users still get
    // back/forward via Next.js's router events on actual navigation.
    router.replace(url, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return null;
}
