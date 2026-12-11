"use client";

import type { ReactNode } from "react";

export interface PageHeaderProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  breadcrumbs?: Array<{ label: string; href?: string }>;
  actions?: ReactNode;
  filters?: ReactNode;
  tabs?: ReactNode;
  /** Section navigation (e.g. Interviews | Reports) — the header's FIRST row,
   *  with `actions` on the right, above filters. Use instead of `title` for
   *  hubs whose pages are siblings. */
  nav?: ReactNode;
  className?: string;
}

export function PageHeader({
  title, subtitle, breadcrumbs, actions, filters, tabs, nav, className,
}: PageHeaderProps) {
  return (
    <div className={`bg-surface border-b border-line ${className ?? ""}`}>
      <div className={title ? "px-6 pt-5 pb-3" : "px-6 pt-3 pb-3"}>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <div className="text-xs text-ink-2 mb-2 flex items-center gap-1">
            {breadcrumbs.map((b, i) => (
              <span key={i} className="flex items-center gap-1">
                {b.href ? (
                  <a href={b.href} className="hover:text-indigo-600 dark:hover:text-indigo-400">{b.label}</a>
                ) : (
                  <span>{b.label}</span>
                )}
                {i < breadcrumbs.length - 1 && <span className="text-ink-3">/</span>}
              </span>
            ))}
          </div>
        )}
        {nav && !title && (
          <div className="flex items-center justify-between gap-4 mb-3">
            <div className="min-w-0">{nav}</div>
            {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
          </div>
        )}
        <div className={`flex items-start justify-between gap-4 ${title ? "" : "hidden"}`}>
          <div className="min-w-0">
            {title && <h1 className="text-[22px] leading-7 font-semibold text-ink truncate">{title}</h1>}
            {subtitle && <p className="text-[13px] text-ink-2 mt-0.5">{subtitle}</p>}
          </div>
          {title && actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
        {(filters || (!title && !nav && actions)) && (
          <div className={`${title ? "mt-3" : ""} flex flex-wrap items-center gap-2`}>
            {filters}
            {!title && !nav && actions && (
              <>
                <span className="flex-1" />
                <span className="flex items-center gap-2 shrink-0">{actions}</span>
              </>
            )}
          </div>
        )}
      </div>
      {tabs && <div className="px-6">{tabs}</div>}
    </div>
  );
}
