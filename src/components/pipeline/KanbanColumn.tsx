"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Tag } from "antd";
import { stateTagColor } from "@/lib/pipeline";

interface Props {
  state: string;
  itemIds: string[];   // prefixed drag ids (lead:/opp:) in this column
  count: number;
  children: React.ReactNode;
}

/** A single state column. Droppable over the whole column area so a card can be
 *  dropped even into an empty column. */
export function KanbanColumn({ state, itemIds, count, children }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${state}` });

  return (
    <div className="w-64 flex-shrink-0 flex flex-col">
      <div className="flex items-center justify-between px-1 mb-2">
        <Tag color={stateTagColor(state)} className="m-0">
          {state.replace(/_/g, " ")}
        </Tag>
        <span className="text-xs text-ink-3">{count}</span>
      </div>
      <div
        ref={setNodeRef}
        className={`flex-1 min-h-[120px] rounded-md p-2 transition-colors ${
          isOver ? "bg-blue-50 dark:bg-blue-900/25 ring-1 ring-blue-200 dark:ring-blue-800" : "bg-surface-2/60"
        }`}
      >
        <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
          {children}
        </SortableContext>
      </div>
    </div>
  );
}

export function colStateFromDroppableId(droppableId: string): string {
  return droppableId.startsWith("col:") ? droppableId.slice(4) : droppableId;
}
