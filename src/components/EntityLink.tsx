"use client";

import { Tag } from "antd";
import { useDrawer, type DrawerKind } from "@/store/drawer";
import { EntityProfilePopover } from "@/components/EntityProfilePopover";

const OPENABLE: DrawerKind[] = ["lead", "company", "candidate", "task"];
const PROFILEABLE = new Set(["lead", "company", "candidate"]);

interface Props {
  entityType?: string | null;
  entityId?: string | null;
  label?: string;
  deleted?: boolean;
  color?: string;
  className?: string;
}

/**
 * Tag that opens the matching entity drawer when clicked. Falls back to a plain
 * tag if the entity_type isn't drawer-openable (e.g. cadence, meeting).
 */
export function EntityLink({
  entityType, entityId, label, deleted, color, className,
}: Props) {
  const openDrawer = useDrawer((s) => s.openDrawer);
  if (!entityType || !entityId) return null;
  const safeType: string = entityType;
  const safeId: string = entityId;
  const text = label || `${safeType}:${safeId.slice(0, 8)}`;
  const canOpen = (OPENABLE as string[]).includes(safeType);
  const tagColor = deleted ? "red" : color;

  if (!canOpen) {
    return (
      <Tag color={tagColor} className={className}>
        {text}{deleted && " (deleted)"}
      </Tag>
    );
  }
  function activate(e: { stopPropagation: () => void }) {
    e.stopPropagation();
    if (!deleted) openDrawer(safeType as DrawerKind, safeId);
  }
  const tag = (
    <Tag
      color={tagColor}
      className={`${className || ""} cursor-pointer`}
      style={{ cursor: "pointer" }}
      role="button"
      tabIndex={0}
      onClick={activate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate(e);
        }
      }}
    >
      {text}{deleted && " (deleted)"}
    </Tag>
  );

  if (deleted || !PROFILEABLE.has(safeType)) return tag;

  return (
    <EntityProfilePopover entityType={safeType as "lead"|"company"|"candidate"} entityId={safeId}>
      <span>{tag}</span>
    </EntityProfilePopover>
  );
}
