"use client";

/** What has actually happened with this vendor.
 *
 *  Replaces the generic ActivityTab on vendor records. That component reads
 *  the audit log, which for a company only ever holds created / field edits /
 *  deleted — every real vendor event (a float, a reply, profiles arriving) is
 *  logged against the JOB DESCRIPTION. So the tab answered "what row changed"
 *  when the question is "what have we done with these people".
 *
 *  The server pre-renders each event as a sentence, so this file stays a
 *  presentation layer and the wording lives next to the data that shapes it.
 */
import { Empty, Timeline, Tag, Tooltip } from "antd";
import {
  SendOutlined, EyeOutlined, InboxOutlined, MessageOutlined,
  StopOutlined, EditOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { jdApi, type VendorTimelineEvent } from "@/lib/jds";
import { SkeletonRows } from "@/components/ui";

/** Icon + colour per event kind. Profiles arriving is the outcome everyone
 *  waits for, so it is the only one that gets the emphatic green. */
const STYLE: Record<string, { color: string; icon: React.ReactNode; label: string }> = {
  floated:  { color: "blue",   icon: <SendOutlined />,    label: "Floated" },
  viewed:   { color: "gray",   icon: <EyeOutlined />,     label: "Viewed" },
  replied:  { color: "cyan",   icon: <MessageOutlined />, label: "Replied" },
  profiles: { color: "green",  icon: <InboxOutlined />,   label: "Profiles" },
  declined: { color: "red",    icon: <StopOutlined />,    label: "Declined" },
  record:   { color: "gray",   icon: <EditOutlined />,    label: "Record" },
};

export function VendorTimeline({ vendorId }: { vendorId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["vendor-timeline", vendorId],
    queryFn: () => jdApi.vendorTimeline(vendorId),
    enabled: !!vendorId,
  });

  if (isLoading) return <SkeletonRows rows={4} cols={2} />;
  const events = data || [];
  if (events.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="Nothing yet — float a requirement and the history starts here."
      />
    );
  }

  return (
    <Timeline
      className="mt-1"
      items={events.map((e: VendorTimelineEvent) => {
        const s = STYLE[e.kind] || STYLE.record;
        return {
          color: s.color,
          dot: s.icon,
          children: (
            <div className="min-w-0 pb-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-sm text-ink">{e.title}</span>
                {e.jd_code && (
                  <Tag className="!mr-0 !text-[11px]">{e.jd_code}</Tag>
                )}
              </div>
              {e.detail && (
                <div className="text-xs text-ink-2 mt-0.5 whitespace-pre-wrap break-words">
                  {e.detail}
                </div>
              )}
              <div className="text-[11px] text-ink-3 mt-0.5">
                {/* Full timestamp on hover — people reconciling a float
                    against their inbox need the exact time. */}
                <Tooltip title={dayjs(e.at).format("MMM D, YYYY · HH:mm")}>
                  <span>{dayjs(e.at).format("MMM D, HH:mm")}</span>
                </Tooltip>
                {e.actor_name && <span> · {e.actor_name}</span>}
              </div>
            </div>
          ),
        };
      })}
    />
  );
}
