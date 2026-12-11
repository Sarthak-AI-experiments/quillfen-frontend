"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Tag, Tooltip } from "antd";
import { WarningOutlined, FireOutlined, ClockCircleOutlined } from "@ant-design/icons";
import { STATE_PROBABILITY } from "@/lib/pipeline";
import type { PipelineLeadCard, PipelineOppCard } from "@/lib/types";

export type CardKind = "lead" | "opp";

/** A draggable card. `id` is prefixed (lead:/opp:) so a single DndContext can
 *  host both boards without id collisions; we strip the prefix before calling
 *  the transition API. */
function dragId(kind: CardKind, id: string) {
  return `${kind}:${id}`;
}
export function parseDragId(prefixed: string): { kind: CardKind; id: string } {
  const [kind, ...rest] = prefixed.split(":");
  return { kind: kind as CardKind, id: rest.join(":") };
}

interface LeadProps {
  kind: "lead";
  card: PipelineLeadCard;
  onOpen?: (id: string) => void;
}
interface OppProps {
  kind: "opp";
  card: PipelineOppCard;
  onOpen?: (id: string) => void;
}

export function KanbanCard(props: LeadProps | OppProps) {
  const id = dragId(props.kind, props.card.id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => props.onOpen?.(props.card.id)}
      className="bg-surface border border-line rounded-md px-3 py-2 mb-2 shadow-sm hover:border-blue-300 dark:hover:border-blue-700 hover:shadow cursor-grab active:cursor-grabbing select-none"
    >
      {props.kind === "lead" ? <LeadBody card={props.card} /> : <OppBody card={props.card} />}
    </div>
  );
}

function LeadBody({ card }: { card: PipelineLeadCard }) {
  return (
    <div>
      <div className="font-medium text-sm truncate">{card.full_name}</div>
      <div className="mt-1 flex items-center gap-2 flex-wrap">
        {card.lead_score != null && (
          <Tag color="blue" className="m-0">Score {card.lead_score}</Tag>
        )}
        {card.parked_until && (
          <Tooltip title={`Parked until ${card.parked_until}`}>
            <Tag color="orange" className="m-0">
              <ClockCircleOutlined /> Parked
            </Tag>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

function OppBody({ card }: { card: PipelineOppCard }) {
  const prob = card.probability ?? STATE_PROBABILITY[card.state] ?? null;
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-sm">
          {card.estimated_value != null
            ? `${card.currency || ""} ${card.estimated_value.toLocaleString()}`.trim()
            : "No value"}
        </span>
        {(card.escalated || card.stalled || card.amber) && (
          <Tooltip
            title={
              card.escalated
                ? `Escalated · idle ${card.idle_days ?? "?"}d`
                : `Stalled · idle ${card.idle_days ?? "?"}d`
            }
          >
            <span className={card.escalated ? "text-red-500" : "text-amber-500"}>
              {card.escalated ? <FireOutlined /> : <WarningOutlined />}
            </span>
          </Tooltip>
        )}
      </div>
      <div className="mt-1 flex items-center gap-2 flex-wrap">
        {prob != null && <Tag className="m-0">{prob}%</Tag>}
        {card.expected_close_date && (
          <span className="text-[11px] text-ink-3">{card.expected_close_date}</span>
        )}
        {card.idle_days != null && card.idle_days > 0 && (
          <span
            className={`text-[11px] ${
              card.escalated ? "text-red-500" : card.amber || card.stalled ? "text-amber-600 dark:text-amber-400" : "text-ink-3"
            }`}
          >
            idle {card.idle_days}d
          </span>
        )}
      </div>
    </div>
  );
}
