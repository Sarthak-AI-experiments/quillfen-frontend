"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { Modal, Input, Tag } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useDrawer, type DrawerKind } from "@/store/drawer";
import { Loading } from "@/components/ui";

interface SearchHit {
  kind: string;
  id: string;
  title: string;
  subtitle?: string;
  extra?: string;
  entity_type?: string | null;
  entity_id?: string | null;
}

const OPENABLE: DrawerKind[] = ["lead", "company", "candidate", "task"];

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const router = useRouter();
  const openDrawer = useDrawer((s) => s.openDrawer);
  const debounceRef = useRef<number | null>(null);

  // Cmd/Ctrl+K to open
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (!q.trim()) { setHits([]); return; }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api.get<{ results: SearchHit[] }>(
          `/search?q=${encodeURIComponent(q.trim())}&limit=6`,
        );
        // Cadences hidden from UI — drop cadence hits from search results.
        setHits(r.results.filter((h) => h.kind !== "cadence"));
        setActive(0);
      } catch {
        setHits([]);
      } finally {
        setLoading(false);
      }
    }, 150);
  }, [q, open]);

  const select = useCallback((h: SearchHit) => {
    setOpen(false);
    setQ("");
    if (h.kind === "message") {
      if (h.entity_type && h.entity_id && (OPENABLE as string[]).includes(h.entity_type)) {
        openDrawer(h.entity_type as DrawerKind, h.entity_id);
      }
      return;
    }
    // Cadences hidden from UI — ignore cadence search hits.
    if (h.kind === "cadence") {
      return;
    }
    if ((OPENABLE as string[]).includes(h.kind)) {
      openDrawer(h.kind as DrawerKind, h.id);
    }
  }, [openDrawer, router]);

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && hits[active]) { e.preventDefault(); select(hits[active]); }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs text-ink-2 border rounded px-2 py-1 hover:bg-surface-2 flex items-center gap-2"
      >
        <SearchOutlined />
        <span>Search</span>
        <kbd className="text-[10px] bg-surface-2 rounded px-1">{kbHint()}</kbd>
      </button>
      <Modal
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        closable={false}
        width={620}
        styles={{ body: { padding: 0 } }}
      >
        <Input
          autoFocus
          size="large"
          placeholder="Search leads, companies, candidates, tasks, emails…"
          prefix={<SearchOutlined />}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          variant="borderless"
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls="command-palette-listbox"
          aria-activedescendant={hits[active] ? `cmd-opt-${hits[active].kind}-${hits[active].id}` : undefined}
        />
        <div
          id="command-palette-listbox"
          role="listbox"
          aria-label="Search results"
          className="max-h-96 overflow-auto border-t"
        >
          {loading && <Loading className="!py-4" />}
          {!loading && q && hits.length === 0 && (
            <div className="p-6 text-center text-sm text-ink-2">No matches</div>
          )}
          {hits.map((h, i) => (
            <div
              key={`${h.kind}-${h.id}`}
              id={`cmd-opt-${h.kind}-${h.id}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => select(h)}
              className={`px-4 py-2 cursor-pointer ${i === active ? "bg-blue-50 dark:bg-blue-900/25" : ""}`}
            >
              <div className="flex items-center gap-2">
                <Tag color={kindColor(h.kind)}>{h.kind}</Tag>
                <span className="font-medium">{h.title}</span>
                {h.extra && <Tag>{h.extra}</Tag>}
              </div>
              {h.subtitle && (
                <div className="text-xs text-ink-2 mt-0.5 truncate">{h.subtitle}</div>
              )}
            </div>
          ))}
          {!q && (
            <div className="p-6 text-center text-xs text-ink-3">
              Type to search across the system.
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

function kbHint(): string {
  if (typeof navigator === "undefined") return "Ctrl+K";
  return /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘K" : "Ctrl+K";
}

function kindColor(k: string): string {
  switch (k) {
    case "lead": return "blue";
    case "company": return "geekblue";
    case "candidate": return "purple";
    case "task": return "orange";
    case "cadence": return "magenta";
    case "message": return "green";
    default: return "default";
  }
}
