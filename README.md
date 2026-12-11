# crm-web

Next.js 15 frontend for the internal CRM. Phase 1: login, leads grid, custom-field admin, users admin, lead detail drawer.

## Stack

- Next.js 15 App Router + TypeScript
- Ant Design (buttons, forms, modals, drawer, tables)
- Tailwind for layout
- AG Grid Community (server-side row model)
- TanStack Query

## Local setup

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Open http://localhost:3000 — redirects to /login.

After running the API seed:
- admin@local / admin1234
- manager@local / manager1234
- member@local / member1234

## Notes

- Phase 1.5 will add: file/entity_ref/formula custom field types, S3 uploads, saved-views UI, advanced cell paste, OpenAPI-typed client (`pnpm gen:api`).
- Drawer tabs Tasks/Meetings/Documents/Activity are placeholders for later phases.
