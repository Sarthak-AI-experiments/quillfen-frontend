"use client";

/**
 * Shared header for the leave-related pages (/admin/attendance, .../team,
 * /admin/reports/leaves).
 *
 * Mirrors Zoho People's My Data → Leave Summary layout so the three pages
 * feel like one product: a date-range navigator on the left, a search input
 * + view toggle + primary CTA on the right, with optional stat chips below.
 *
 * Each consuming page composes the props it cares about — none of the
 * sections are required. Pass `dateRange={false}` to hide the navigator
 * entirely on pages where it doesn't make sense.
 */
import { ReactNode, useMemo } from "react";
import { Button, DatePicker, Input, Segmented, Tooltip } from "antd";
import {
  LeftOutlined,
  RightOutlined,
  SearchOutlined,
  PlusOutlined,
  UnorderedListOutlined,
  CalendarOutlined,
} from "@ant-design/icons";
import dayjs, { Dayjs } from "dayjs";

const { RangePicker } = DatePicker;

export type LeavePageView = "list" | "calendar";

interface LeavePageHeaderProps {
  /** Omit on pages the header pill already names — the action cluster,
   *  stats and date range still render. */
  title?: string;
  subtitle?: ReactNode;

  /** Date-range navigator. Omit (or pass `false`) to hide. */
  dateRange?: [Dayjs, Dayjs] | null;
  onDateRangeChange?: (range: [Dayjs, Dayjs]) => void;
  /** Granularity of the prev/next buttons. */
  rangeStep?: "month" | "year";

  /** Search box. Pass `search` + `onSearchChange` to enable. */
  search?: string;
  searchPlaceholder?: string;
  onSearchChange?: (q: string) => void;

  /** Stat chips (e.g. "Leave booked this year: 1.5 day(s)"). */
  stats?: { label: string; value: ReactNode; tone?: "neutral" | "positive" | "negative" | "warn" }[];

  /** View toggle. Omit to hide. */
  view?: LeavePageView;
  onViewChange?: (v: LeavePageView) => void;

  /** Primary CTA on the right. `dataTour` becomes `data-tour=` on the button. */
  primaryAction?: { label: string; onClick: () => void; icon?: ReactNode; dataTour?: string };

  /** Extra elements to render next to the CTA (e.g. CSV download). */
  extraActions?: ReactNode;
}

const TONE_CLASS: Record<NonNullable<LeavePageHeaderProps["stats"]>[number]["tone"] & string, string> = {
  neutral: "text-ink",
  positive: "text-green-700 dark:text-green-400",
  negative: "text-red-700 dark:text-red-400",
  warn: "text-orange-700 dark:text-orange-400",
};

export function LeavePageHeader(props: LeavePageHeaderProps) {
  const {
    title,
    subtitle,
    dateRange,
    onDateRangeChange,
    rangeStep = "month",
    search,
    searchPlaceholder = "Search…",
    onSearchChange,
    stats,
    view,
    onViewChange,
    primaryAction,
    extraActions,
  } = props;

  const hasDateRange = !!dateRange;
  const hasSearch = onSearchChange != null;
  const hasView = view != null && onViewChange != null;
  const hasCta = primaryAction != null;
  const hasTitle = !!title;

  const rangeLabel = useMemo(() => {
    if (!dateRange) return null;
    const [from, to] = dateRange;
    const sameYear = from.year() === to.year();
    if (rangeStep === "year" && sameYear && from.month() === 0 && to.month() === 11) {
      return from.format("YYYY");
    }
    return `${from.format("DD/MM/YYYY")} – ${to.format("DD/MM/YYYY")}`;
  }, [dateRange, rangeStep]);

  function step(direction: -1 | 1) {
    if (!dateRange || !onDateRangeChange) return;
    const [from, to] = dateRange;
    const unit = rangeStep === "year" ? "year" : "month";
    onDateRangeChange([
      from.add(direction, unit).startOf(unit),
      to.add(direction, unit).endOf(unit),
    ]);
  }

  return (
    <div className="space-y-3">
      {/* Title row */}
      <div className={`flex items-start flex-wrap gap-3 ${hasTitle ? "justify-between" : ""}`}>
        {hasTitle && (
          <div>
            <h1 className="text-xl font-semibold">{title}</h1>
            {subtitle && (
              <div className="text-sm text-ink-2 mt-0.5">{subtitle}</div>
            )}
          </div>
        )}

        {/* Action cluster — search, view toggle, CTA, extras. Without a
            title this row IS the toolbar: search leads left, actions right. */}
        <div className={`flex items-center gap-2 flex-wrap ${hasTitle ? "" : "w-full"}`}>
          {hasSearch && (
            <Input
              size="middle"
              prefix={<SearchOutlined className="text-ink-3" />}
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => onSearchChange!(e.target.value)}
              allowClear
              style={{ width: 260 }}
            />
          )}
          {!hasTitle && <span className="flex-1" />}
          {hasView && (
            <Segmented
              value={view}
              onChange={(v) => onViewChange!(v as LeavePageView)}
              options={[
                {
                  value: "list",
                  icon: (
                    <Tooltip title="List view">
                      <UnorderedListOutlined />
                    </Tooltip>
                  ),
                },
                {
                  value: "calendar",
                  icon: (
                    <Tooltip title="Calendar view">
                      <CalendarOutlined />
                    </Tooltip>
                  ),
                },
              ]}
            />
          )}
          {extraActions}
          {hasCta && (
            <Button
              type="primary"
              icon={primaryAction!.icon ?? <PlusOutlined />}
              onClick={primaryAction!.onClick}
              data-tour={primaryAction!.dataTour}
            >
              {primaryAction!.label}
            </Button>
          )}
        </div>
      </div>

      {/* Stats + date-range strip (only renders if any of them are set) */}
      {(hasDateRange || (stats && stats.length > 0)) && (
        <div className="flex items-center justify-between flex-wrap gap-4 bg-surface-2 border border-line rounded-lg px-3 py-2">
          {stats && stats.length > 0 && (
            <div className="flex items-center gap-5 text-sm flex-wrap">
              {stats.map((s, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="text-ink-2">{s.label}:</span>
                  <span className={`font-medium ${TONE_CLASS[s.tone ?? "neutral"]}`}>
                    {s.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {hasDateRange && (
            <div className="flex items-center gap-1">
              <Tooltip title={`Previous ${rangeStep}`}>
                <Button
                  size="small"
                  type="text"
                  icon={<LeftOutlined />}
                  onClick={() => step(-1)}
                />
              </Tooltip>
              <RangePicker
                value={dateRange}
                onChange={(v) => {
                  if (v && v[0] && v[1]) onDateRangeChange!([v[0], v[1]]);
                }}
                allowClear={false}
                format="DD/MM/YYYY"
                suffixIcon={<CalendarOutlined />}
                style={{ minWidth: 230 }}
              />
              <Tooltip title={`Next ${rangeStep}`}>
                <Button
                  size="small"
                  type="text"
                  icon={<RightOutlined />}
                  onClick={() => step(1)}
                />
              </Tooltip>
              {rangeLabel && (
                <span className="ml-2 text-xs text-ink-2 font-mono">
                  {rangeLabel}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
