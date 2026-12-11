# crm-web — Frontend Project Guide

Next.js 15 (App Router) + Ant Design + AG Grid frontend for the internal CRM.
Pairs with `crm-api` (FastAPI backend, separate repo).

---

## 1. What it does

Spreadsheet-style daily CRM: leads, vendor/client companies, candidates,
tasks, meetings, cadences. Every entity has user-defined custom columns. The
grid is the primary surface; clicking a row opens a drawer with all the
related views (tasks, emails, meetings, documents, activity, conversions,
etc.).

Above the grid sit a global search palette (⌘K), a notifications bell, and a
saved-views selector. Drawers can be deep-linked, browser back/forward
behaves correctly, and selection state survives column reorder.

---

## 2. Stack

| Concern | Choice |
|---|---|
| Framework | Next.js 15 (App Router) |
| UI primitives | Ant Design (controls, modals, drawers, tables) |
| Layout / spacing | Tailwind |
| Grid | AG Grid Community (server-side row model) |
| Data fetching | TanStack Query v5 |
| Global state | Zustand (drawer + selection only) |
| Forms | Antd Form + custom debounced-save hook |
| Date/time | Native `Intl` + dayjs (drawer pickers) |

Why Antd + Tailwind together: Antd handles every interactive control out of
the box; Tailwind handles layout, spacing, and the few one-off bits where
hand-rolled CSS is cleaner. We don't reach into Antd's design tokens — that
boundary keeps the design surface predictable.

---

## 3. Repository layout

```
crm-web/
├── src/
│   ├── app/                        # Next.js App Router
│   │   ├── layout.tsx              # root <html> + AntdRegistry + Providers
│   │   ├── page.tsx                # redirects to /admin/my-tasks
│   │   ├── error.tsx               # global error route
│   │   ├── not-found.tsx           # 404 page
│   │   ├── login/
│   │   ├── admin/
│   │   │   ├── layout.tsx          # sidebar + header + DrawerHost + DrawerUrlSync
│   │   │   ├── leads/, candidates/, tasks/, my-tasks/, meetings/,
│   │   │   ├── cadences/, reports/, companies/{vendors,clients}/
│   │   │   └── settings/           # users + 7 custom-field admin pages + integrations
│   │
│   ├── components/
│   │   ├── Providers.tsx           # QueryClient + AntApp + ConfigProvider + ErrorBoundary
│   │   ├── ErrorBoundary.tsx       # page + inline variants
│   │   ├── EmptyState.tsx          # reusable empty-state with primary/secondary actions
│   │   ├── DrawerHost.tsx          # listens to drawer store, renders the right entity drawer
│   │   ├── DrawerUrlSync.tsx       # ?drawer=kind:id <-> store
│   │   ├── EntityLink.tsx          # clickable Tag that opens a drawer (keyboard-accessible)
│   │   ├── SaveIndicator.tsx       # idle/dirty/saving/saved/error indicator
│   │   ├── CommandPalette.tsx      # ⌘K global search
│   │   ├── NotificationsBell.tsx   # header bell
│   │   ├── CustomFieldsAdmin.tsx   # used by every settings/*-fields page
│   │   ├── CadenceEditorModal.tsx
│   │   ├── grid/
│   │   │   ├── EntityGrid.tsx      # the core grid component (every list page uses this)
│   │   │   ├── ViewSelector.tsx    # saved views
│   │   │   ├── customColumns.ts    # custom-field defs -> AG Grid ColDefs + distinctSetValues
│   │   │   └── bulkActions.tsx     # pickAssignee / pickFromOptions / bulkPatch / bulkDelete
│   │   └── drawer/
│   │       ├── LeadDrawer.tsx, CompanyDrawer.tsx, CandidateDrawer.tsx, TaskDrawer.tsx
│   │       ├── ActivityTab.tsx, TasksTab.tsx, EmailsTab.tsx, MeetingsTab.tsx,
│   │       ├── DocumentsTab.tsx, EngagementsTab.tsx, InterviewsTab.tsx,
│   │       ├── CadencesTab.tsx, ConversionsTab.tsx
│   │       ├── ComposeEmailModal.tsx, NewMeetingModal.tsx
│   │
│   ├── hooks/
│   │   ├── useDebouncedSave.ts     # 800 ms debounce + dedupe + status
│   │   ├── useDefinitions.ts       # custom-field defs query
│   │   └── useEntityLookup.ts      # batch resolve (entity_type, id) -> {name, deleted}
│   │
│   ├── lib/
│   │   ├── api.ts                  # fetch wrapper + refresh-token concurrency guard
│   │   ├── auth.ts                 # localStorage token helpers
│   │   ├── datetime.ts             # formatDateTime / formatMeetingTime / timeAgo (TZ-aware)
│   │   └── types.ts                # hand-written types (todo: generate from OpenAPI)
│   │
│   └── store/
│       └── drawer.ts               # zustand: { open: { kind, id } | null }
│
├── package.json
├── tsconfig.json
├── tailwind.config.ts
├── next.config.js
└── .env.example
```

---

## 4. Architecture in two diagrams

### Drawers

```
                 ┌──────── any page ────────┐
                 │  EntityLink, CmdK hit,   │
                 │  notification click      │
                 └────────────┬─────────────┘
                              │ openDrawer(kind, id)
                              ▼
                       ┌────────────────┐
                       │  zustand store │  (src/store/drawer.ts)
                       │  { kind, id }  │
                       └───────┬────────┘
                ┌──────────────┴───────────────┐
                ▼                              ▼
        DrawerHost.tsx                  DrawerUrlSync.tsx
   (fetches defs by kind,           (mirrors ?drawer=kind:id
    renders LeadDrawer /             so refresh / back-button
    CompanyDrawer / ...)             / sharing all work)
```

### Grid

```
EntityGrid (props.config)
├── coreColumns (per page)
├── custom columns built from defs (lazy filter/sort cast)
├── server-side datasource → POST /<entity>/list
├── selection: row click toggles, header checkbox + "Select all matching"
├── bulkActions: { run(ids, rows, filterContext?) }
└── persists columnState to localStorage per entity_type
```

`bulkActions` close over `pickAssignee()` / `pickFromOptions()` and call
`bulkPatch(path, ids, patch, filterContext, extraBody)` —
filterContext is non-null when the user opted into "all matching" (server
resolves the filter to ids).

---

## 5. Pages

| Path | What it shows |
|---|---|
| `/` | Redirect to `/admin/my-tasks` |
| `/login` | Email + password (preserves `?redirect=`) |
| `/admin/my-tasks` | Personal task buckets (Overdue / Today / Upcoming / No-due) + Mine vs Delegated |
| `/admin/leads` | Leads grid |
| `/admin/companies/vendors` | Vendor companies grid |
| `/admin/companies/clients` | Client companies grid |
| `/admin/candidates` | Candidates grid |
| `/admin/tasks` | All tasks grid |
| `/admin/meetings` | List with `mine | all` × `upcoming | all` |
| `/admin/cadences` | Cadence cards + editor |
| `/admin/reports` | Funnel, conversions over time, cadence performance, owner leaderboard, activity. Per-card CSV. Owner + date-range filters. |
| `/admin/settings/integrations` | Connect Google + start watches |
| `/admin/settings/users` | Admin-only user management |
| `/admin/settings/<entity>-fields` | Custom-field admin per entity (lead / company-vendor / company-client / candidate / interview / task / conversion) |

---

## 6. Conventions

### Forms in drawers
Auto-save with debounce, never per-keystroke PATCHes:

```tsx
const doSave = useCallback(async (payload) => {
  await api.patch(`/leads/${leadId}`, payload);
}, [leadId]);

const { status, error, lastSavedAt, schedule, flush } =
  useDebouncedSave<Record<string, unknown>>(doSave);
```

`<SaveIndicator>` next to the drawer title shows `Editing → Saving… →
Saved → (idle)`. `flush()` is called on close to push pending edits.

### API calls
Always go through `lib/api.ts`. Don't call `fetch` directly in components —
the wrapper handles JWT injection, refresh-on-401 (with concurrency guard),
and error normalization. Raise paths use the new `e.message` (an `ApiError`
extracts FastAPI's `{detail: "..."}` or 422 array shape).

### Date and time
Use `lib/datetime.ts`. Never call `new Date(x).toLocaleString()` directly —
the helper appends the local timezone abbreviation so users always know
what TZ the value is in.

```tsx
import { formatDateTime, formatMeetingTime, timeAgo } from "@/lib/datetime";

formatDateTime(activity.created_at);     // "3/5/2026, 4:30:00 PM IST"
formatMeetingTime(start, end);           // "Mon, Mar 5 · 3:00 PM–4:00 PM IST"
timeAgo(notification.created_at);        // "5m ago" / date if older than 7d
```

### Empty states
Use `<EmptyState>` for any "no rows" surface. Always include a primary
action when one exists, with a description that says *why the user might
want to do it*, not just what.

### Keyboard accessibility
Anything that responds to a click must respond to Enter and Space. The
shared pattern:

```tsx
<div
  role="button"
  tabIndex={0}
  onClick={onActivate}
  onKeyDown={(e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onActivate();
    }
  }}
>
```

Cmd-K palette uses proper combobox semantics
(`role=combobox` / `aria-activedescendant` / `role=option`).

### Error boundaries
Wrap any subsystem that can fail independently in `<ErrorBoundary
variant="inline" label="…" />`. The page-level boundary is mounted in
`Providers.tsx`.

---

## 7. Adding a new entity grid

The path is well-trodden. Steps:

1. Add `MyEntity` and `MyEntityList` to `lib/types.ts`.
2. Build a CORE columns array in your page file:
   ```ts
   const CORE: ColDef<MyEntity>[] = [
     { field: "name", pinned: "left", editable: true, filter: "agTextColumnFilter", sortable: true },
     // …
     { field: "created_at", filter: "agDateColumnFilter",
       valueFormatter: (p) => p.value ? formatDateTime(p.value) : "" },
   ];
   ```
3. Wire `<EntityGrid>` with the standard config:
   ```ts
   <EntityGrid<MyEntity>
     config={{
       title: "My Entities",
       entityType: "my_entity",
       defs,
       coreColumns: CORE,
       listEndpoint: "/my-entities/list",
       patchPath: (id) => `/my-entities/${id}`,
       bulkUpdatePath: "/my-entities/bulk-update",
       createNew: () => api.post<MyEntity>("/my-entities", {...}),
       onRowDoubleClick: (r) => setOpenId(r.id),
       searchPlaceholder: "Search …",
       bulkActions,
     }}
   />
   ```
4. Bulk actions follow the leads/candidates/tasks template: `pickAssignee`,
   `pickFromOptions`, `bulkPatch(... ctx)`, `bulkDelete(... ctx)`. Pass
   `extraBody` if the entity needs discriminator fields (like
   `company_type`).

The grid handles selection, paste batching, view selector, column
persistence, and the "Select all matching" banner for free.

---

## 8. Adding a new drawer tab

Drawers are a `<Tabs>` with one tab per concern. To add another:

1. Build the tab as a self-contained component in `components/drawer/`. It
   should take `entityType` + `entityId` (or whatever it needs) and
   manage its own React Query subscriptions.
2. Insert it into the right drawer's `Tabs items={...}` array.
3. If it does any mutation that should refresh the parent grid, the
   `DrawerHost` close handler already invalidates the right query keys —
   add new keys to its switch if needed.

---

## 9. Local development

### Prerequisites
- Node 20 or later
- pnpm 8 or later
- Backend running at `http://localhost:8000` (see crm-api `PROJECT.md`)

### First run
```bash
pnpm install
cp .env.example .env.local
# Adjust NEXT_PUBLIC_API_URL if the backend isn't on :8000
pnpm dev
```

App at http://localhost:3000.

### Default seeded credentials (from backend seed)
- `admin@local` / `admin1234`
- `manager@local` / `manager1234`
- `member@local` / `member1234`

### Sanity checks
```bash
pnpm exec tsc --noEmit       # type-check (should be 0 errors)
pnpm exec next build         # production build (should generate all 23 routes)
pnpm dev                     # dev server
```

---

## 10. Environment variables

Only one for now:

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000/api` | Backend base URL for the fetch wrapper |

In production, point this at your reverse proxy (e.g. `https://app.example.com/api`).

---

## 11. Useful keyboard shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Global search palette |
| `Enter` / `Space` on any chip/list-item | Activate (open drawer, mark notification read, etc.) |
| `↑` / `↓` / `Enter` in the palette | Navigate / select |
| `Esc` | Close modal or drawer |
| Double-click a row in any grid | Open its drawer |
| Click a row | Toggle selection |

---

## 12. Known follow-ups (from the production-readiness audit)

These are documented gaps, ordered by importance:

1. **First-run / empty-database onboarding checklist** on `/admin/my-tasks`
   ("Connect Google → Invite users → Define custom fields → Create a
   cadence").
2. **Email composer**: CC/BCC, signature, drafts, undo-send, "to" chip UI.
3. **Reports presets** (7d / 30d / 90d / QTD / YTD), URL state for sharing,
   real chart library (recharts) replacing the hand-rolled bar histogram.
4. **Cadence editor**: template-variable insertion menu, lead picker for
   preview should let you search beyond the first 50 leads.
5. **Telemetry**: Sentry, request-id headers on outbound API calls,
   web-vitals reporting.
6. **Build hygiene**: kill the few `as any` casts in `EntityGrid` and
   `lib/api.ts`; extract a shared `<EntityFormBody>` to dedupe the four
   drawer detail forms.
7. **OpenAPI types**: the `pnpm gen:api` script is wired up but not run on
   CI. Currently `lib/types.ts` is hand-written and drifts.
8. **Mobile / tablet**: responsive layout pass deferred. Sidebar is fixed
   `w-56`, drawers are fixed pixel widths, AG Grid wide-mode. Below ~900px
   the app is unusable.

---

## 13. Pointers for new contributors

- **Don't bypass the API wrapper.** Add a method to `lib/api.ts` if the
  default GET/POST/PATCH/DELETE doesn't fit (file downloads use
  `downloadAuthed`).
- **Don't reach into Ant Design tokens.** If you need branding, propose a
  change in `Providers.tsx`'s `ConfigProvider` theme.
- **One drawer at a time.** Stacked drawers were considered and dropped.
  The store has a single slot; `EntityLink` clicks switch the drawer
  rather than push.
- **Custom-field render functions** live in `customColumns.ts` (for
  grids) and the per-drawer `FieldFor` (for forms). Keep them in sync
  when adding a field type.
- **Don't add date formatting helpers.** Use `lib/datetime.ts`. If a new
  format is needed, add it there.
- **Confirmations for destructive actions** should always include impact
  preview — number of affected rows, attendees notified, history lost.
  Look at how cadence archive, user demote, and meeting cancel do it.

---

## 14. Build outputs

```
Route (app)                                Size     First Load JS
┌ ○ /                                      143 B    100 kB
├ ○ /_not-found                            143 B    100 kB
├ ○ /admin/cadences                        10.3 kB  353 kB
├ ○ /admin/candidates                      7.69 kB  681 kB
├ ○ /admin/companies/clients               6.32 kB  679 kB
├ ○ /admin/companies/vendors               6.32 kB  679 kB
├ ○ /admin/leads                           8.31 kB  685 kB
├ ○ /admin/meetings                        5.33 kB  374 kB
├ ○ /admin/my-tasks                        11.2 kB  395 kB
├ ○ /admin/reports                         7.58 kB  401 kB
├ ○ /admin/settings/{candidate,company-client,company-vendor,conversion,interview,lead,task}-fields
│                                           ~360 B  306 kB
├ ○ /admin/settings/integrations           3.42 kB  263 kB
├ ○ /admin/settings/users                  3.79 kB  377 kB
├ ○ /admin/tasks                           14.1 kB  641 kB
└ ○ /login                                 1.99 kB  238 kB
```

The grid-heavy pages (~680 kB first load) carry AG Grid Community.
Acceptable for an internal tool; if external-facing this would warrant
code-splitting AG Grid behind a dynamic import.
