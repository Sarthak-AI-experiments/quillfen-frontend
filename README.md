# Acme One — Web App

Web front end for **Acme One**, an AI-first CRM for staffing, recruitment and HR
teams. It is a single Next.js app with three faces:

- **Admin workspace** (`/admin`): recruiters, BD, HR, managers and employees
- **Candidate and vendor pages**: live AI interview, practice calls, careers
  page, offer and letter acceptance, onboarding with video KYC, vendor portal
- **Public verification pages**: interview reports, certificate verification

The API, all AI models and the business logic are in the companion repo
**quillfen-backend** (FastAPI). This app talks to it over REST and a WebSocket.

---

## AI and ML features (what the user sees)

### Live AI voice interview (`/screen`)

The candidate's side of the AI screener. They open a magic link, with no login.

- **Flow**: greeting, consent, lobby (with a countdown if the slot is scheduled),
  a full-screen voice call, then a thank-you page.
- **Voice**: microphone audio is captured with an AudioWorklet
  (`public/pcm-worklet.js`) as 16 kHz PCM and streamed over a WebSocket to the
  API. The API connects to Amazon Nova 2 Sonic, and the interviewer's voice
  streams back and plays immediately.
- **On screen**: an animated orb avatar, live captions of both sides, and a
  small self-video of the candidate.
- **Recording**: camera and microphone are recorded in the browser
  (MediaRecorder, WebM) and uploaded to S3 in chunks during the call.
- **Coding round**: for technical roles, an in-browser editor (CodeMirror) for
  Python, JavaScript and Java. Run and submit go to the API's sandbox.
- **Integrity signals**: a lobby selfie, periodic webcam snapshots, full-screen
  exits and tab switches are sent to the API as evidence for the recruiter.
  They are never used to auto-reject.
- **Fallback**: if the microphone is blocked or the WebSocket drops, the
  interview continues in text mode.

### Recruiter's screener workspace (`/admin/screener`)

- Invite candidates (single or bulk), schedule slots, re-invite, and copy the
  interview link for WhatsApp.
- Review and edit the **AI interview plan** before sending: topics, weighted
  requirements, coding exercises.
- See which interviews are live, then open each result: overall score,
  rubric with quoted evidence, **JD fit** (must / should / nice coverage),
  identity and integrity checks, full transcript, coding answers, and the
  call recording.
- A "simple view" in plain language and a detailed view. Recruiters record the
  human decision (proceed, hold, reject).
- Download the PDF report. `/report` is a shareable view of the same report.
- Reports page: interviews per recruiter, outcomes and score trends.

### Call Practice (`/admin/practice`, `/practice/join`)

Role-play training. The AI plays the person being called and pushes back with
objections, scene by scene.

- Build and edit practice plans: scenes, objections, pacing, pronunciation hints.
- Share a practice link: anyone can join from `/practice/join` without an account.
- Coaching report per call: facts covered or missed, objections handled,
  the close, and suggested lines.

### Resume analyser (`/admin/resume-analyzer`)

- Paste or pick a requirement, upload a resume (PDF or DOCX), and get a
  **match score before and after** an AI rewrite tailored to the role.
- A preview highlights every line the AI added or changed, so nothing invented
  slips through.
- Export to PDF or Word in the house template. Also includes run history,
  usage stats and per-client template mapping (`/admin/settings/resume-templates`).

### Other AI touches

- **Careers page applications** (`/apply`) arrive with an AI match % on the profile.
- **New requirements** get skills and seniority filled in from the pasted job
  description, plus suggested matches from the talent pool.
- **Onboarding video KYC** (`/onboarding/kyc`): the joiner records a short
  video, and the API checks it against their ID photos.
- **Monthly timesheet summaries**: AI-written summaries on work reports, with
  regenerate.

---

## Everything else in the workspace

| Area | Routes |
|---|---|
| Home | `/admin` dashboard, My Day, my tasks, team space |
| Recruitment | requirements with pipeline (`/admin/jds`), candidates, mocks, resources (talent pool), careers page settings |
| Vendors | vendor list, registrations review, agreements and templates, requirement sharing, duplicate warnings |
| Sales | BD leads sheet (`/admin/leads`), outreach templates and sequences, companies and contacts |
| Deployments | placements, payroll type, SOW access, rates for BD |
| Offers and letters | offers with approval, salary templates, letters; public accept pages at `/offer` and `/letter` |
| People | directory, org chart, invites, onboarding and offboarding, performance |
| Time | timesheets (employee and manager views), work reports, projects, task reports |
| Leave and attendance | leave requests, balances, team calendar, attendance (presence data comes from the API's geofenced check-ins) |
| Learning | LMS courses, the learner player (`/admin/learn`), quizzes, certificates (verify at `/cert/verify`) |
| Admin | settings, permissions, notification templates, audit log, tickets, ops dashboards |
| Vendor-facing | `/vendor-register` (self-registration), `/vendor-portal` (submit profiles) |

Guided product tours (driver.js) explain the leave, timesheet, attendance and
people screens to new users (`src/lib/tours/`).

---

## Tech stack

| Concern | Technology |
|---|---|
| Framework | **Next.js 15** (App Router, static export: `output: "export"`), **React 19**, **TypeScript** |
| UI | **Ant Design 5** (+ `@ant-design/plots`), **Tailwind CSS**, lucide-react |
| Data | **TanStack Query** v5, **Zustand** |
| Grids and calendars | **AG Grid**, **FullCalendar**, dnd-kit (drag and drop) |
| Editors | **TipTap** (rich text, templates), **CodeMirror** (coding round) |
| Media | Web Audio API (AudioWorklet), MediaRecorder, WebSocket |
| Auth | JWT from the API, Google sign-in (`@react-oauth/google`) |
| Other | dayjs and date-fns, DOMPurify, JSZip, driver.js |
| Hosting | Static files on S3 + CloudFront, deployed by GitHub Actions (deploy workflows are disabled until the infrastructure is set) |

---

## Running locally

Start the API first (see **quillfen-backend**), then:

```bash
pnpm install
cp .env.example .env.local
pnpm dev            # http://localhost:3000
```

Log in with the API's seeded users: `admin@local` / `admin1234`,
`manager@local` / `manager1234`, `member@local` / `member1234`.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | API base, e.g. `http://localhost:8000/api` |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google sign-in button (same OAuth client as the API). Leave blank to hide it |

`pnpm build` produces a static site in `out/`.

The voice interview needs a secure context (`https://` or `localhost`) for
microphone and camera access.

---

## White-labelling

Ships with the placeholder brand **Acme One** on `example.com`.
`python3 scripts/rebrand.py --help` swaps the names. See [BRANDING.md](BRANDING.md)
for the logo, icon and colour files to replace.
