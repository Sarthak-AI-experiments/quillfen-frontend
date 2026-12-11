"use client";

import { Button, Empty } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";

interface Props {
  title?: string;
  description?: ReactNode;
  primaryAction?: { label: string; onClick: () => void; icon?: ReactNode };
  secondaryAction?: { label: string; onClick: () => void };
  /** Tighter inline variant for use inside drawer tabs. */
  size?: "default" | "compact";
}

export function EmptyState({
  title = "Nothing here yet",
  description,
  primaryAction,
  secondaryAction,
  size = "default",
}: Props) {
  return (
    <div className={size === "compact" ? "py-6" : "py-10"}>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <div>
            <div className="text-sm font-medium text-ink mb-1">{title}</div>
            {description && (
              <div className="text-xs text-ink-2 max-w-sm mx-auto">{description}</div>
            )}
          </div>
        }
      >
        {(primaryAction || secondaryAction) && (
          <div className="flex justify-center gap-2 mt-3">
            {primaryAction && (
              <Button
                type="primary"
                icon={primaryAction.icon ?? <PlusOutlined />}
                onClick={primaryAction.onClick}
              >
                {primaryAction.label}
              </Button>
            )}
            {secondaryAction && (
              <Button onClick={secondaryAction.onClick}>{secondaryAction.label}</Button>
            )}
          </div>
        )}
      </Empty>
    </div>
  );
}
