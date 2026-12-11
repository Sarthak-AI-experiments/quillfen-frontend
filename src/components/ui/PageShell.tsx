/**
 * The one page container. Every module page uses this so the content's left
 * edge and top gap are identical across the app — switching pages must never
 * shift the layout. The width cap lives HERE and nowhere else; a page that
 * hard-codes its own max-w reintroduces the jump.
 *
 * New pages: <PageShell>…</PageShell>. Existing pages retrofit by putting
 * PAGE_SHELL on their root div — same classes, no structural change.
 */
export const PAGE_SHELL = "p-4 md:p-6 max-w-[1400px] mx-auto";
/** Tabs as the first thing under the shell: AntD pads 12px above the label and
 *  16px below the bar, so tabbed pages sat lower than pages that open with a
 *  control. This pulls the bar to the shell edge and fixes the gap beneath. */
export const HUB_TABS = "-mt-2.5 [&_.ant-tabs-nav]:!mb-4";

export function PageShell({ children, className = "" }: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`${PAGE_SHELL} ${className}`}>{children}</div>;
}
