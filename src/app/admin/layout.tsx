"use client";

import { Suspense, useEffect, useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button, Dropdown, Segmented } from "antd";
import { ApartmentOutlined,
  HomeOutlined, CheckSquareOutlined, CalendarOutlined, RiseOutlined,
  ShopOutlined,
  RocketOutlined, SolutionOutlined, TeamOutlined, UnorderedListOutlined,
  SendOutlined, BarChartOutlined, ApiOutlined, AppstoreOutlined,
  UserOutlined, ScheduleOutlined, ClockCircleOutlined, ProjectOutlined,
  IdcardOutlined, LogoutOutlined, BookOutlined, ReadOutlined, TrophyOutlined,
  ThunderboltOutlined, FileTextOutlined, HistoryOutlined, FileDoneOutlined,
  QuestionCircleOutlined, SnippetsOutlined, SafetyOutlined,
  DashboardOutlined, AimOutlined, AuditOutlined, RobotOutlined, MailOutlined,
  MenuOutlined, MenuFoldOutlined, MenuUnfoldOutlined,
  AudioOutlined,
  PhoneOutlined,
  FileProtectOutlined,  BellOutlined, TableOutlined } from "@ant-design/icons";
import { api } from "@/lib/api";
import { clearTokens, isAuthenticated } from "@/lib/auth";
import { DrawerHost } from "@/components/DrawerHost";
import { DrawerUrlSync } from "@/components/DrawerUrlSync";
import { CommandPalette } from "@/components/CommandPalette";
import { NotificationsBell } from "@/components/NotificationsBell";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RouteProgress } from "@/components/ui";
import { VersionWatcher } from "@/components/VersionWatcher";
import { HelpButton } from "@/components/HelpButton";
import { PermissionsProvider, usePermissions } from "@/lib/permissions";
import type { Me, PermissionScope } from "@/lib/types";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <PermissionsProvider>
      <AdminShell>{children}</AdminShell>
    </PermissionsProvider>
  );
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const { pref: themePref, setPref: setThemePref } = useTheme();
  const { can } = usePermissions();

  // Sidebar: overlay drawer on phones (closed by default), collapsible on
  // desktop (choice remembered). One burger in the header drives both.
  const [navOpen, setNavOpen] = useState(false);        // mobile overlay
  const [navCollapsed, setNavCollapsed] = useState(false); // desktop
  useEffect(() => {
    try { if (localStorage.getItem("nav-collapsed") === "1") setNavCollapsed(true); } catch { /* ignore */ }
  }, []);
  useEffect(() => { setNavOpen(false); }, [pathname]); // navigating closes the drawer
  function toggleNav() {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      setNavCollapsed((c) => {
        try { localStorage.setItem("nav-collapsed", c ? "0" : "1"); } catch { /* ignore */ }
        return !c;
      });
    } else {
      setNavOpen((o) => !o);
    }
  }

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/login");
      return;
    }
    api.get<Me>("/auth/me").then((m) => {
      // Candidates land here only by accident — bounce them to /onboarding.
      if (m.is_candidate) {
        router.replace("/onboarding");
        return;
      }
      setMe(m);
    }).catch(() => {
      clearTokens();
      router.replace("/login");
    });
  }, [router]);

  function logout() {
    clearTokens();
    router.replace("/login");
  }

  // Daily-habit surfaces live as quick links in the top header (desktop);
  // on phones they stay inside the nav drawer so nothing gets lost.
  const timeItems: { href: string; label: string; icon: React.ReactNode; module?: string; minScope?: PermissionScope; exact?: boolean; adminOnly?: boolean }[] = [
    // exact: /admin/timesheets/team would otherwise prefix-match My Timesheet
    // and highlight both links at once.
    { href: "/admin/timesheets",      label: "My Timesheet",    icon: <ClockCircleOutlined />, module: "timesheets", exact: true },
    { href: "/admin/timesheets/history", label: "My History",    icon: <HistoryOutlined />,     module: "timesheets" },
    { href: "/admin/timesheets/team", label: "Team Timesheets", icon: <TeamOutlined />,        module: "timesheets", minScope: "team" },
    // Project admin (rates, membership). Members don't need it — they pick
    // their project from the dropdown inside My Timesheet.
    { href: "/admin/projects",        label: "Projects",        icon: <ProjectOutlined />,     module: "projects", minScope: "team" },
    // Reports: activity, attendance and consistency — members see their own numbers, managers their team, admins everyone.
    { href: "/admin/timesheets/reports", label: "Reports",      icon: <BarChartOutlined />,    module: "timesheets" },
  ];

  // People-module quick links — same contextual-header pattern as Time.
  // Profiles & Permission Sets are access control for people, so they live
  // here (routes unchanged, only the navigation home moved).
  // Employee records + access control. Team Space and Performance were
  // promoted to their own sidebar entries (high-traffic destinations, not
  // sub-pages of a person record); My Exit moved to the user menu — every
  // employee uses it once, ever.
  const peopleItems: typeof timeItems = [
    { href: "/admin/people",                       label: "People",                 icon: <TeamOutlined />,     module: "onboarding", minScope: "team" },
    { href: "/admin/onboarding/reports",           label: "Onboarding Reports",     icon: <BarChartOutlined />, module: "onboarding", minScope: "team" },
    { href: "/admin/settings/onboarding-templates", label: "Onboarding Templates",  icon: <IdcardOutlined />,   module: "settings" },
    // One link — profiles and permission sets are tabs on the same page now.
    { href: "/admin/settings/profiles",            label: "Permissions",            icon: <UserOutlined />,     module: "profiles" },
    { href: "/admin/settings/organization",        label: "Organization",           icon: <ApartmentOutlined />, module: "users", minScope: "all" },
  ];
  // Contextual header groups: the sidebar holds one destination per module;
  // that module's sub-pages appear in the header while you're inside it.
  // Order matters — more specific prefixes first (Leave's /admin/reports/leaves
  // must win over the Reports group's /admin/reports).
  const matchesPath = (prefixes: string[]) =>
    !!pathname && prefixes.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const headerGroupDefs: { paths: string[]; items: typeof timeItems }[] = [
    { paths: ["/admin/timesheets", "/admin/projects"], items: timeItems },
    { paths: ["/admin/jds"], items: [
      { href: "/admin/jds",          label: "Requirements", icon: <FileTextOutlined />, module: "jds", exact: true },
      { href: "/admin/jds/pipeline", label: "Pipeline",     icon: <AppstoreOutlined />, module: "jds" },
    ] },
    { paths: ["/admin/offers", "/admin/letters", "/admin/settings/salary-templates"], items: [
      { href: "/admin/offers",                    label: "Offers",           icon: <FileDoneOutlined />, module: "offers", exact: true },
      { href: "/admin/letters",                   label: "Letters",          icon: <FileTextOutlined />, module: "offers" },
      { href: "/admin/settings/salary-templates", label: "Salary templates", icon: <TableOutlined />,    module: "offers" },
    ] },
    { paths: ["/admin/screener"], items: [
      { href: "/admin/screener",         label: "Interviews", icon: <AudioOutlined />,    module: "interviews", exact: true },
      { href: "/admin/screener/reports", label: "Reports",    icon: <BarChartOutlined />, module: "interviews" },
    ] },
    { paths: ["/admin/people", "/admin/onboarding", "/admin/settings/profiles", "/admin/settings/permission-sets", "/admin/settings/onboarding-templates", "/admin/settings/organization"], items: peopleItems },
    // The shared surfaces — both modules feed these. Listed BEFORE the
    // leave group: find() is first-match and /admin/attendance would
    // prefix-shadow /admin/attendance/grid (the Month-Grid no-pills bug).
    { paths: ["/admin/approvals", "/admin/attendance/grid"], items: [
      { href: "/admin/approvals",       label: "Review",     icon: <CheckSquareOutlined />, module: "leaves", minScope: "team" },
      { href: "/admin/attendance/grid", label: "Attendance", icon: <CalendarOutlined />,    module: "leaves", minScope: "team" },
    ] },
    // Leave module pages — its own group, unchanged by the shared section.
    { paths: ["/admin/attendance", "/admin/reports/leaves", "/admin/settings/attendance", "/admin/settings/leave-balances"], items: [
      { href: "/admin/attendance",      label: "My Leave",      icon: <ScheduleOutlined />, module: "leaves", exact: true },
      { href: "/admin/attendance/team", label: "Team Leave",    icon: <TeamOutlined />,     module: "leaves", minScope: "team" },
      { href: "/admin/settings/attendance", label: "Holidays",  icon: <CalendarOutlined />, module: "leaves" },
      // Reports holds Payroll, Leave summary, Balances, Attendance, Approvals (2026-09-19) — the old Leave Summary and Balances pills fold in
      { href: "/admin/attendance/reports", label: "Reports",  icon: <BarChartOutlined />, module: "leaves", minScope: "team" },
    ] },
    // Pipeline and Lead Reports belonged to the never-adopted old flow; the
    // living sheet replaced it (reports return computed, in P1).
    { paths: ["/admin/leads", "/admin/settings/lead-team"], items: [
      { href: "/admin/leads",        label: "Leads",        icon: <RiseOutlined />,     module: "leads" },
      { href: "/admin/settings/lead-team", label: "Lead Settings", icon: <TeamOutlined />, module: "leads", minScope: "all" },
    ] },

    // Vendors sections. Agreement Templates is org-wide config that a
    // recruiter rarely touches, so it sits as a pill rather than competing
    // with Directory/Deployments for tab space.
    // Vendors' own family only. Deployments is a standalone page (Satish,
    // 2026-08-30: its header must not carry vendor/agreement pills) — no pill
    // group, the sidebar item names it.
    { paths: ["/admin/vendors"], items: [
      { href: "/admin/vendors",           label: "Vendors",             icon: <ShopOutlined />,     module: "vendors", exact: true },
      { href: "/admin/vendors/registrations", label: "Registrations",   icon: <IdcardOutlined />,   module: "vendors" },
      { href: "/admin/vendors/templates", label: "Agreement Templates", icon: <FileProtectOutlined />, module: "vendors" },
    ] },
    // Resume Analyser sections — real routes so the pills can match by path.
    { paths: ["/admin/resources", "/admin/mocks"], items: [
      { href: "/admin/resources",            label: "Roster",          icon: <SolutionOutlined />, module: "candidates", exact: true },
      { href: "/admin/resources/bench",      label: "Bench Sheet",     icon: <TableOutlined />,    module: "candidates" },
      { href: "/admin/resources/interviews", label: "Interviews",      icon: <CalendarOutlined />, module: "candidates" },
      { href: "/admin/mocks",                label: "Mock Interviews", icon: <AudioOutlined />,    module: "bench" },
    ] },
    { paths: ["/admin/resume-analyzer"], items: [
      { href: "/admin/resume-analyzer",           label: "Analyser",  icon: <ThunderboltOutlined />, module: "resume_analyzer", exact: true },
      { href: "/admin/resume-analyzer/runs",      label: "My runs",   icon: <HistoryOutlined />,     module: "resume_analyzer" },
      { href: "/admin/resume-analyzer/templates", label: "Templates", icon: <FileDoneOutlined />,    module: "resume_analyzer" },
      { href: "/admin/resume-analyzer/usage",     label: "Usage",     icon: <BarChartOutlined />,    module: "resume_analyzer", minScope: "team" },
    ] },
    // Notification Studio — its sections are pages now, not in-page tabs.
    // The four admin panels use minScope "all" so they hide from anyone who
    // can't act on them; My notifications is for everybody.
    { paths: ["/admin/settings/notifications"], items: [
      { href: "/admin/settings/notifications",              label: "My notifications", icon: <BellOutlined />,   module: "settings", exact: true },
      { href: "/admin/settings/notifications/settings",     label: "Events",           icon: <ApiOutlined />,    adminOnly: true },
      { href: "/admin/settings/notifications/templates",    label: "Email templates",  icon: <MailOutlined />,   adminOnly: true },
      { href: "/admin/settings/notifications/log",          label: "Email log",        icon: <AuditOutlined />,  adminOnly: true },
      { href: "/admin/settings/notifications/suppressions", label: "Suppressions",     icon: <SafetyOutlined />, adminOnly: true },
    ] },
    { paths: ["/admin/my-tasks", "/admin/tasks", "/admin/task-reports"], items: [
      { href: "/admin/my-tasks",     label: "My Tasks",     icon: <CheckSquareOutlined />,   module: "tasks" },
      { href: "/admin/tasks",        label: "All Tasks",    icon: <UnorderedListOutlined />, module: "tasks" },
      { href: "/admin/task-reports", label: "Task Reports", icon: <BarChartOutlined />,      module: "tasks", minScope: "team" },
    ] },
    { paths: ["/admin/reports", "/admin/dashboards", "/admin/audit", "/admin/outreach"], items: [
      { href: "/admin/reports",             label: "Reports",             icon: <BarChartOutlined />, module: "reports", exact: true },
      { href: "/admin/dashboards",          label: "Dashboards",          icon: <DashboardOutlined />, module: "dashboards", minScope: "team" },
      { href: "/admin/reports/recruitment", label: "Recruitment",         icon: <BarChartOutlined />, module: "reports" },
      { href: "/admin/reports/interviews",  label: "Interviews",          icon: <SolutionOutlined />, module: "interviews", minScope: "team" },
      { href: "/admin/outreach/compliance", label: "Outreach Compliance", icon: <SafetyOutlined />,   module: "reports" },
      // Targets live beside the dashboards that track them.
      { href: "/admin/settings/kpi-targets", label: "KPI Targets",        icon: <AimOutlined />,      module: "kpi_targets", minScope: "all" },
      { href: "/admin/audit",               label: "Audit Log",           icon: <AuditOutlined />,    module: "audit", minScope: "all" },
    ] },
    // Monthly Reports (2026-11-04): the team list for approvers, My reports for everyone.
    { paths: ["/admin/work-reports"], items: [
      { href: "/admin/work-reports",      label: "Team reports", icon: <TeamOutlined />,     module: "work_reports", minScope: "team", exact: true },
      { href: "/admin/work-reports/mine", label: "My reports",   icon: <FileDoneOutlined />, module: "work_reports" },
    ] },
    { paths: ["/admin/learn", "/admin/lms"], items: [
      { href: "/admin/learn",          label: "My Learning", icon: <ReadOutlined />,     module: "lms" },
      { href: "/admin/lms",            label: "Courses",     icon: <BookOutlined />,     module: "lms", minScope: "team", exact: true },
      { href: "/admin/lms/assign",     label: "Dashboard",   icon: <SendOutlined />,     module: "lms", minScope: "team" },
      { href: "/admin/lms/categories", label: "Categories",  icon: <AppstoreOutlined />, module: "lms", minScope: "team" },
      { href: "/admin/lms/reports",    label: "LMS Reports", icon: <BarChartOutlined />, module: "lms", minScope: "team" },
    ] },
  ];
  const headerGroup = headerGroupDefs.find((g) => matchesPath(g.paths))?.items ?? null;

  // `minScope` defaults to "own". Set it to "team" for manager-facing screens so
  // a self-scoped user (e.g. Member) doesn't see links they'd only bounce off.
  const sections: { title?: string; mobileOnly?: boolean; items: { href: string; label: string; icon: React.ReactNode; module?: string; minScope?: PermissionScope; exact?: boolean; also?: string[] }[] }[] = [
    {
      items: [
        { href: "/admin",          label: "Dashboard", icon: <HomeOutlined />, exact: true },
      ],
    },
    // One plain "Timesheets" entry → My Timesheet. Team Timesheets and
    // Projects live as quick links in the top header; `also` keeps this
    // item highlighted on the Projects page too.
    {
      // One section, three items (Satish, 2026-08-30): the two modules, plus
      // Review for what belongs to BOTH — Approvals (leave + timesheet queue)
      // and the Month Grid (derived from timesheet notes AND leave requests).
      // Each module keeps its own pages under its own item.
      // "Time" (audit 2026-09-19): "Attendance" used to name this section, the leave URL prefix AND the derived
      // record. Now: My Timesheet (what I did), Leave (time off), Attendance (the derived month grid), Review.
      title: "Time",
      items: [
        { href: "/admin/timesheets", label: "My Timesheet", icon: <ClockCircleOutlined />, module: "timesheets",
          also: ["/admin/projects"] },
        { href: "/admin/attendance", label: "Leave", icon: <ScheduleOutlined />, module: "leaves", exact: true,
          also: ["/admin/attendance/team", "/admin/attendance/reports", "/admin/reports/leaves", "/admin/settings/attendance", "/admin/settings/leave-balances"] },
        { href: "/admin/attendance/grid", label: "Attendance", icon: <CalendarOutlined />, module: "leaves", minScope: "team" },
        { href: "/admin/approvals", label: "Review", icon: <CheckSquareOutlined />, module: "leaves", minScope: "team" },
      ],
    },
    {
      // Recruiting — external candidates for client requirements. Renamed
      // from "People" so it can't be confused with the employee module.
      title: "Talent",
      items: [
        // The recruiter loop lives here: analyse → auto-attach → Selected.
        // Candidates moved to Resource Mgmt (2026-08-27) — profiles attach to
        // requirements straight from the analyser now, so the candidate list
        // is a resource pool, not part of the talent workflow.
        { href: "/admin/resume-analyzer", label: "Resume Analyser", icon: <ThunderboltOutlined />, module: "resume_analyzer" },
        { href: "/admin/screener",        label: "AI Screener",     icon: <AudioOutlined />,       module: "interviews" },
        { href: "/admin/jds",             label: "Requirements",    icon: <FileTextOutlined />,    module: "jds" },
        // Offer letters for selected profiles (2026-09-16). Salary templates
        // live under settings; the header group links the two.
        { href: "/admin/offers",          label: "Offers",          icon: <FileDoneOutlined />,    module: "offers" },
        // Vendors are a SOURCING channel for requirements, not a sales account
        // (Satish, 2026-08-28) — moved out of Sales/Companies into Talent.
        { href: "/admin/vendors",         label: "Vendors",         icon: <ShopOutlined />,      module: "vendors" },
        // Who is running where, and what ends soon — deployments are born
        // here (a profile gets selected), so the page lives here too.
      ],
    },
    {
      title: "Resource Mgmt",
      items: [
        { href: "/admin/resources", label: "Resources", icon: <SolutionOutlined />, module: "candidates",
          also: ["/admin/mocks"] },
        { href: "/admin/deployments",     label: "Deployments",     icon: <RocketOutlined />,    module: "vendors" },
      ],
    },
    {
      title: "Learning",
      items: [
        { href: "/admin/learn", label: "Learning", icon: <ReadOutlined />, module: "lms",
          also: ["/admin/lms"] },
      ],
    },
    {
      title: "People",
      items: [
        // One entry — Onboarding Reports and My Exit live as header quick
        // links on the People pages (same pattern as Timesheets). `also`
        // keeps this highlighted across the module's sub-pages.
        {
          href: "/admin/people", label: "People", icon: <TeamOutlined />,
          module: "onboarding", minScope: "team",
          also: ["/admin/onboarding", "/admin/settings/profiles", "/admin/settings/permission-sets", "/admin/settings/onboarding-templates", "/admin/settings/organization"],
        },
        // Promoted out of the People header: the company wall everyone opens
        // daily, and the manager review cycle — destinations, not sub-pages.
        { href: "/admin/team-space",  label: "Team Space",  icon: <AppstoreOutlined />, module: "bench", minScope: "team" },
        { href: "/admin/performance", label: "Performance", icon: <BarChartOutlined />, module: "bench", minScope: "team" },
      ],
    },
    {
      // One destination per module — sub-pages live in the contextual header.
      title: "Sales",
      items: [
        // Same module, second door: BDRs rehearse discovery and cold calls here.
        { href: "/admin/practice", label: "Call Practice", icon: <PhoneOutlined />, module: "interviews" },
        { href: "/admin/leads", label: "Leads", icon: <RiseOutlined />, module: "leads",
          also: ["/admin/settings/lead-team"] },
        { href: "/admin/companies/clients", label: "Companies", icon: <SolutionOutlined />, module: "companies",
          also: ["/admin/companies"] },
      ],
    },
    {
      title: "Work",
      items: [
        // One Tasks entry — opens My Tasks (assignee=me view); All Tasks and
        // Task Reports are header pills. My Day was retired the same way.
        { href: "/admin/my-tasks", label: "Tasks", icon: <CheckSquareOutlined />, module: "tasks",
          also: ["/admin/tasks", "/admin/task-reports"] },
        { href: "/admin/meetings", label: "Meetings", icon: <CalendarOutlined />, module: "meetings" },
        // Cadences hidden from UI (backend untouched). Re-enable: uncomment below.
        // { href: "/admin/cadences", label: "Cadences",  icon: <SendOutlined />, module: "cadences" },
      ],
    },
    {
      title: "Insights",
      items: [
        { href: "/admin/reports", label: "Reports", icon: <BarChartOutlined />, module: "reports", exact: true,
          also: ["/admin/reports/recruitment", "/admin/reports/interviews", "/admin/dashboards", "/admin/audit", "/admin/outreach", "/admin/settings/kpi-targets"] },
        // Everyone has one (own scope); approvers land on the team list, others on My reports.
        { href: "/admin/work-reports", label: "Monthly Reports", icon: <FileDoneOutlined />, module: "work_reports" },
      ],
    },
    {
      title: "Settings",
      items: [
        // Org-wide configuration only. Module config moved next to its module:
        // KPI Targets → Reports pills, Sales Integrations → Sales pills,
        // Leave Settings → Leave pills, Onboarding Templates → People pills
        // (same pattern as Profiles & Permission Sets earlier).
        { href: "/admin/settings/automation",        label: "Automation",    icon: <RobotOutlined />,   module: "automation", minScope: "all" },
        { href: "/admin/settings/integrations",  label: "Integrations",  icon: <ApiOutlined />,     module: "settings" },
        { href: "/admin/settings/custom-fields", label: "Custom Fields", icon: <AppstoreOutlined />, module: "settings" },
        { href: "/admin/settings/notifications", label: "Notifications & Email", icon: <MailOutlined />, module: "settings" },
        // Support utility — raised occasionally, so it sits with config
        // rather than beside Dashboard.
        { href: "/admin/tickets", label: "Tickets", icon: <QuestionCircleOutlined /> },
        // Legacy Users page retired — profile, hierarchy, and permission
        // sets all live on the People record's Access tab now.
        // Profiles & Permission Sets moved to the People module's header
        // quick links — access control lives with the people it governs.
      ],
    },
  ];

  function isActive(href: string, exact?: boolean) {
    if (!pathname) return false;
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(href + "/");
  }

  function navTourKey(href: string): string | undefined {
    if (href === "/admin/my-tasks")     return "nav-my-tasks";
    if (href === "/admin/task-reports") return "nav-task-reports";
    return undefined;
  }

  return (
    <div className="flex h-screen bg-surface-2">
      <Suspense fallback={null}>
        <RouteProgress />
      </Suspense>
      {/* Mobile drawer backdrop */}
      {navOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-30 md:hidden"
          onClick={() => setNavOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={`w-60 bg-surface border-r flex-col z-40
          ${navOpen ? "flex fixed inset-y-0 left-0 shadow-xl" : "hidden"}
          ${navCollapsed ? "md:hidden" : "md:flex"} md:static md:shadow-none`}
      >
        <div className="pl-4 pr-2 py-3 border-b flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            {/* Two lockups, one per theme: the ink wordmark disappears on
                the dark shell, so dark gets a light-ink render of the same file. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand-lockup.png" alt="Acme One" className="h-6 w-auto flex-none dark:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand-lockup-dark.png" alt="" aria-hidden className="h-6 w-auto flex-none hidden dark:block" />
          </div>
          <Button
            type="text"
            size="small"
            aria-label="Hide menu"
            icon={<MenuFoldOutlined />}
            onClick={toggleNav}
          />
        </div>
        <nav className="flex-1 overflow-y-auto p-2">
          {sections.map((section, sIdx) => {
            const visible = section.items.filter((n) => {
              // Permission matrix takes precedence when a module is declared.
              if (n.module) return can(n.module, "view", n.minScope ?? "own");
              // Items without a module (Dashboard, My Exit) are visible to all
              // signed-in users — they're entry points, not gated features.
              return true;
            });
            if (visible.length === 0) return null;
            return (
              <div key={sIdx} className={`${sIdx === 0 ? "" : "mt-4"}${section.mobileOnly ? " md:hidden" : ""}`}>
                {section.title && (
                  <div className="px-3 mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                    {section.title}
                  </div>
                )}
                <div className="space-y-0.5">
                  {visible.map((n) => {
                    const active = isActive(n.href, n.exact) || (n.also || []).some((h) => isActive(h));
                    return (
                      <Link
                        key={n.href}
                        href={n.href}
                        data-tour={navTourKey(n.href)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-colors ${
                          active
                            ? "bg-blue-50 dark:bg-blue-900/25 text-blue-700 dark:text-blue-400 font-medium"
                            : "text-ink hover:bg-surface-2"
                        }`}
                      >
                        <span className={`text-base ${active ? "text-blue-600 dark:text-blue-400" : "text-ink-3"}`}>{n.icon}</span>
                        <span>{n.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </aside>
      <main className="flex-1 overflow-hidden flex flex-col">
        <header className="h-12 border-b bg-surface flex items-center px-2 md:px-4 gap-2 md:gap-3">
          {/* Reopen controls only when the menu is hidden — the hide control
              lives inside the menu itself, next to the logo. */}
          {/* !important variants: antd's runtime button CSS (display:
              inline-flex) loads after Tailwind and would win otherwise. */}
          <Button
            type="text"
            className="md:!hidden"
            aria-label="Open menu"
            icon={<MenuOutlined />}
            onClick={() => setNavOpen(true)}
          />
          {navCollapsed && (
            <Button
              type="text"
              className="max-md:!hidden"
              aria-label="Show menu"
              icon={<MenuUnfoldOutlined />}
              onClick={toggleNav}
            />
          )}
          {/* Contextual quick links: the active module's sub-pages live in the
              header (Time pages, People pages), not module-unrelated screens.
              Icon-only on phones so everything stays reachable there too. */}
          {/* min-w-0 + overflow-x-auto: a wide group scrolls sideways instead
              of the two-word labels wrapping to two lines. */}
          <nav className={`items-center gap-1 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${headerGroup ? "flex" : "hidden"}`}>
            {(headerGroup || [])
              .filter((n) => !n.adminOnly || me?.profile_name === "Administrator")
              .filter((n) => (n.module ? can(n.module, "view", n.minScope ?? "own") : true))
              .map((n) => {
                const active = isActive(n.href, n.exact);
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    title={n.label}
                    data-tour={navTourKey(n.href)}
                    className={`flex flex-none items-center gap-1.5 px-2.5 py-1 rounded-full text-sm whitespace-nowrap transition-colors ${
                      active ? "bg-blue-50 dark:bg-blue-900/25 text-blue-700 dark:text-blue-400 font-medium" : "text-ink-2 hover:bg-surface-2"
                    }`}
                  >
                    <span className={active ? "text-blue-600 dark:text-blue-400" : "text-ink-3"}>{n.icon}</span>
                    <span className="hidden md:inline">{n.label}</span>
                  </Link>
                );
              })}
          </nav>
          <div className="flex-1" />
          <ErrorBoundary variant="inline" label="Search unavailable">
            <CommandPalette />
          </ErrorBoundary>
          <ErrorBoundary variant="inline" label="Notifications unavailable">
            <NotificationsBell />
          </ErrorBoundary>
          {me && (
            <Dropdown
              placement="bottomRight"
              trigger={["click"]}
              menu={{
                items: [
                  {
                    key: "who",
                    disabled: true,
                    label: (
                      <div className="py-1 cursor-default w-[236px]">
                        <div className="text-sm font-semibold text-ink truncate">{me.name}</div>
                        {me.profile_name && (
                          <div className="text-xs text-ink-2">{me.profile_name}</div>
                        )}
                      </div>
                    ),
                  },
                  { type: "divider" },
                  {
                    // Light / Auto / Dark. Auto = the team's clock: dark 7 pm–7 am IST.
                    // stopPropagation keeps the menu open while you pick.
                    key: "theme",
                    label: (
                      <div className="py-1 cursor-default w-[236px]" onClick={(e) => e.stopPropagation()}>
                        {/* Fixed width + one-line caption: the menu must not
                            resize as the choice changes. */}
                        <Segmented
                          size="small"
                          block
                          value={themePref}
                          onChange={(v) => setThemePref(v as "light" | "dark" | "auto")}
                          options={[
                            { value: "light", label: "☀ Light" },
                            { value: "auto", label: "◐ Auto" },
                            { value: "dark", label: "☾ Dark" },
                          ]}
                        />
                        <div className="mt-1 h-4 text-[11px] text-ink-3 whitespace-nowrap overflow-hidden text-ellipsis">
                          {themePref === "auto" ? "Dark 7 pm – 7 am IST (beta) · light by day" : themePref === "dark" ? "Dark (beta) — tell us what looks off" : "Always light"}
                        </div>
                      </div>
                    ),
                  },
                  { type: "divider" },
                  { key: "logout", label: "Sign out", danger: true, onClick: logout },
                ],
              }}
            >
              <button
                aria-label="Account menu"
                title={me.name}
                className="flex-none w-8 h-8 rounded-full grid place-items-center text-white text-xs font-semibold cursor-pointer border-0 shadow-sm hover:opacity-90 transition-opacity"
                style={{ background: "linear-gradient(135deg,#2F70FF,#7B61FF)" }}
              >
                {(me.name || "?")
                  .split(" ")
                  .map((w: string) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </button>
            </Dropdown>
          )}
        </header>
        <div className="flex-1 overflow-y-auto">
          <ErrorBoundary>{children}</ErrorBoundary>
        </div>
      </main>
      <ErrorBoundary variant="inline" label="Drawer crashed">
        <DrawerHost />
      </ErrorBoundary>
      <Suspense fallback={null}>
        <DrawerUrlSync />
      </Suspense>
      <ErrorBoundary variant="inline" label="Help unavailable">
        <HelpButton />
      </ErrorBoundary>
    </div>
  );
}
