"use client";

/**
 * Tour orchestration. Two tours live here — `assigner` and `assignee` — each
 * defined in its own file as a list of steps grouped by route. The launcher
 * decides which steps to play given the current pathname, and hands off across
 * routes via a `?tour=&step=` query string.
 *
 * Driver.js handles the highlight + popover. We only own:
 *   - Resolving the right starting step for the current page.
 *   - Persisting tour state across navigation (URL query).
 *   - Remembering completion in localStorage so the floating ? can show a dot.
 */
import "driver.js/dist/driver.css";
import { driver, type Driver, type DriveStep } from "driver.js";
import type { PermissionAction, PermissionScope } from "@/lib/types";

export type TourId =
  | "assigner"
  | "assignee"
  | "attendance-employee"
  | "attendance-manager"
  | "timesheets-employee"
  | "timesheets-manager"
  | "people-invite"
  | "users-management"
  | "team-leave-calendar"
  | "leave-summary-report";

export interface RouteSteps {
  pathname: string;          // e.g. "/admin/my-tasks"
  steps: DriveStep[];        // driver.js step defs
}

export interface TourDef {
  id: TourId;
  label: string;
  routes: RouteSteps[];      // ordered: first route is the start
  // Optional permission gate. If set, the HelpButton hides this tour from
  // users who don't have at least `minScope` for the module/action.
  requires?: {
    module: string;
    action: PermissionAction;
    minScope?: PermissionScope;
  };
}

const SEEN_PREFIX = "app-tour-seen:";

export function markSeen(id: TourId) {
  try { localStorage.setItem(SEEN_PREFIX + id, "1"); } catch {}
}

export function hasSeen(id: TourId): boolean {
  try { return localStorage.getItem(SEEN_PREFIX + id) === "1"; }
  catch { return false; }
}

let activeDriver: Driver | null = null;

function destroyActive() {
  if (activeDriver) {
    try { activeDriver.destroy(); } catch {}
    activeDriver = null;
  }
}

/**
 * Start a tour from the beginning. If the user is on the wrong page for the
 * first step, navigate there (the destination page will resume via
 * `maybeResumeTour`).
 */
export function startTour(
  def: TourDef,
  ctx: { pathname: string; push: (href: string) => void },
) {
  destroyActive();
  const first = def.routes[0];
  if (!first) return;

  if (ctx.pathname !== first.pathname) {
    ctx.push(`${first.pathname}?tour=${def.id}&step=0`);
    return;
  }
  playRoute(def, 0, ctx);
}

/**
 * Called from each page on mount. If `?tour=&step=` is present and the current
 * pathname matches the expected route, resume.
 */
export function maybeResumeTour(
  def: TourDef,
  ctx: {
    pathname: string;
    push: (href: string) => void;
    searchParams: URLSearchParams;
    clearQuery: () => void;
  },
) {
  const tourId = ctx.searchParams.get("tour");
  if (tourId !== def.id) return;
  const stepIdx = Number(ctx.searchParams.get("step") || "0");
  if (Number.isNaN(stepIdx)) return;

  // Find the matching route at this step. The "step" param indexes into the
  // *route segments*, not individual driver-steps — keeps the URL short.
  const routeAtIdx = def.routes[stepIdx];
  if (!routeAtIdx || routeAtIdx.pathname !== ctx.pathname) return;

  // Slight delay so the page actually renders its data-tour targets first.
  setTimeout(() => {
    playRoute(def, stepIdx, {
      pathname: ctx.pathname,
      push: ctx.push,
    });
    ctx.clearQuery();
  }, 250);
}

function playRoute(
  def: TourDef,
  routeIdx: number,
  ctx: { pathname: string; push: (href: string) => void },
) {
  const segment = def.routes[routeIdx];
  if (!segment) return;
  const hasNextRoute = routeIdx < def.routes.length - 1;
  const nextRoute = def.routes[routeIdx + 1];

  const drv = driver({
    showProgress: true,
    allowClose: true,
    nextBtnText: "Next →",
    prevBtnText: "← Back",
    doneBtnText: hasNextRoute ? "Continue →" : "Got it",
    steps: segment.steps,
    onDestroyed: () => {
      activeDriver = null;
    },
    onDestroyStarted: () => {
      // If we finished naturally (i.e., user clicked Done on the last step
      // of this segment), hop to the next route or mark seen.
      const activeIdx = drv.getActiveIndex();
      const lastIdx = segment.steps.length - 1;
      const finished = activeIdx === lastIdx;
      drv.destroy();
      if (finished && hasNextRoute && nextRoute) {
        ctx.push(`${nextRoute.pathname}?tour=${def.id}&step=${routeIdx + 1}`);
      } else if (finished && !hasNextRoute) {
        markSeen(def.id);
      }
    },
  });

  activeDriver = drv;
  drv.drive();
}
