# DoTogether

**Get things done, together.**

DoTogether is a calendar-based to-do application for personal and collaborative work. A project is a scheduled task with a start date and deadline. Users can schedule personal tasks or coordinate shared tasks by inviting colleagues from their own department or another department. Managers have separate read-only schedule access according to the visibility rules below.

The [production frontend](https://dotogether-omega.vercel.app) is a Vite build hosted on Vercel. It connects over HTTPS to the [FastAPI backend on Render](https://dotogether-api.onrender.com), which uses a dedicated DoTogether database and role on the shared Render PostgreSQL instance. See the [deployment runbook](docs/DEPLOYMENT.md) for configuration, schema initialization, and release checks.

## Live Demo

[Open DoTogether](https://dotogether-omega.vercel.app) and sign in with either test account.

| Role | Email | Password | What to try |
| --- | --- | --- | --- |
| Manager | `demo@dotogether.test` | `1111` | Explore team management and collaboration by reviewing team schedules and inviting colleagues to projects you own. |
| Employee | `alex.kim@dotogether.test` | `1111` | Create personal tasks, respond to invitations, and view shared projects on your calendar. |

Once activated, the automatic reset will restore demo data daily at **4:00 AM Vancouver time** (`America/Vancouver`).

## Implemented features

- **Accounts and sessions** — Register and sign in with JWT authentication. Protected calendar access uses a browser-session token, which is cleared on logout.
- **Calendar scheduling** — Browse months, return to the current month, and create projects from a single date or a dragged date range. Projects appear as weekly bars with daily overflow and read-only details. The calendar displays completion, deadline warnings, and overdue status.
- **Personal and Team Projects** — Create a personal project or search for colleagues and invite them during creation. Owners can send additional invitations, cancel pending invitations, and review invitation history. Invitees can accept or reject. Acceptance adds the existing shared project to their calendar. Owners can remove accepted participants, and participants can leave incomplete Team Projects.
- **Live updates** — Authenticated Server-Sent Events (SSE) refresh project and invitation views for authorized users. The client reloads current data through REST after reconnecting. Notifications, unread counts, and open notification details also refresh for their authorized recipients.

## Technology stack

- **Frontend** — React, TypeScript, Vite, React Router, pnpm, and Oxlint.
- **Backend** — Python, FastAPI, Pydantic, SQLAlchemy, and Uvicorn.
- **Data and authentication** — PostgreSQL, JWT, and pwdlib password hashing.

## Architecture

```mermaid
flowchart LR
    UI["React calendar and auth views"] --> Repo["Frontend API repositories"]
    Repo -->|JWT over REST| API["FastAPI"]
    API -->|Authenticated SSE| Repo
    API -->|SQLAlchemy| DB[("PostgreSQL")]
```

React Router handles sign-in, registration, and protected calendar navigation. Feature repositories handle API calls. FastAPI validates requests and enforces access permissions. SSE sends refresh signals, and REST supplies the authorized data. The current SSE publisher runs in process and supports a single API worker and instance.

## Database design

The database has six tables. `users` stores account and organizational information, `projects` stores scheduled tasks and their permanent owners, and `collaboration_requests` stores invitations and participation history. `deadline_extensions` and `notifications` store extension history and recipient-specific notifications. Accepted participants share the same project record. `project_preferences` stores explicit private colors by user and project.

![Approved DoTogether entity-relationship diagram](docs/ERD.png)

## Interface

The application uses a shared dark theme and responsive authenticated sidebar. The sidebar notification panel overlays the current page so opening it does not reset calendar state. Authentication and project dialogs share the DoTogether emblem and common visual components; the login introduction respects reduced-motion preferences.

## Development

Use Python 3.12, PostgreSQL, and Node.js compatible with Vite 8 (`^20.19.0 || >=22.12.0`). Run the commands below from a local checkout.

### Backend

Start PostgreSQL and create a local database owned by your development role. Create `backend/.env` with the following settings, replacing the placeholders with local values and a strong JWT signing secret. Keep the file out of version control.

```dotenv
DATABASE_URL=postgresql+psycopg2://YOUR_LOCAL_ROLE:YOUR_LOCAL_PASSWORD@localhost:5432/dotogether
JWT_SECRET_KEY=YOUR_LOCAL_JWT_SECRET
```

From the repository root, set up the backend and start Uvicorn.

```sh
cd backend
python3 -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

The API runs at `http://localhost:8000`, with interactive API docs at `http://localhost:8000/docs`. Startup creates missing tables in a fresh database. Existing databases require the project’s approved migration process for schema changes.

### Backend API tests

Use Python 3.12 and put the PostgreSQL 16 tools `initdb` and `pg_ctl` on your `PATH`. From the repository root, use your backend virtual environment.

```sh
cd backend
python -m pip install -r requirements.txt -r requirements-test.txt
python -m pip check
python tests/run_isolated.py -q
```

To run the transaction, migration, and SSE tests by themselves, use the same runner.

```sh
python tests/run_isolated.py -q tests/test_db_integrity.py tests/test_events.py
```

The runner creates a private PostgreSQL cluster under `/tmp`, disables TCP for PostgreSQL, and passes an explicit `TEST_DATABASE_URL` to pytest. Each database-backed case gets a new database and synthetic data. Pytest checks the socket directory, cluster identity, and test role before collection. The API starts on loopback with an explicit database URL and a temporary JWT key. The runner disables dotenv fallback and removes the cluster it created when pytest exits. Direct pytest invocation without a verified test URL fails before application import.

The suite covers registration and JWT authentication, project lifecycle and permissions, invitations and membership, deadline extensions, employee schedules, personal colors, the notification inbox, single-worker SSE, and PostgreSQL commit, rollback, and constraint behavior. The SSE tests use real HTTP connections, including reconnection followed by REST reads. They exercise the application's single-worker publisher.

DOT-15 verification used Python 3.12.4 and PostgreSQL 16.14. Two full runs on fresh clusters each reported 47 passed, 0 failed, and 0 skipped. The suite covers selected regression scenarios and does not measure line or branch coverage.

Migrations `001`–`003` run in a separate disposable database initialized with the synthetic pre-DOT-20 schema in `backend/tests/pre_dot20.sql`. This fixture verifies the migration order, schema changes, and preserved data for a legacy account with a populated department. Migration `001` rejects legacy users with a null department. A separate test verifies that PostgreSQL rolls back the upgrade in this case. These runs use synthetic data and do not validate an existing installation's schema or data.

### Frontend

Install pnpm `12.26.0`, the version pinned in `frontend/package.json`. If pnpm is unavailable, install it with `npm install --global pnpm@12.26.0`. Confirm the version with `pnpm --version` from `frontend/`.

In a separate terminal, run the following from the repository root.

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm run dev
```

Open the URL printed by Vite and use the registration screen to create a local account. The frontend connects to `http://localhost:8000` by default. From `frontend/`, run `pnpm run lint` for Oxlint or `VITE_API_BASE_URL=https://api.example.invalid pnpm run build` to check TypeScript and build a bundle with a reserved test origin. Use an approved HTTPS API origin for a working production bundle. After building, run `pnpm run preview` to serve the production bundle locally.

### Frontend tests

Use Node.js 26 for the test suite and pnpm `12.26.0`. The pinned jsdom version declares a Node engine range of `^22.22.2 || ^24.15.0 || >=26.0.0`. DOT-16 verification used Node.js `26.7.0`.

From the repository root:

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm run test
pnpm run test:typecheck
pnpm run lint
VITE_API_BASE_URL=https://api.example.invalid pnpm run build
```

Use `pnpm run test:watch` for development or `pnpm run test tests/calendar.test.tsx` for a focused run. The test TypeScript configuration checks the application and test code together.

Vitest and React Testing Library exercise the UI in jsdom. MSW intercepts API calls and makes unhandled requests fail the test. The suite uses synthetic data and controlled SSE responses. It runs without starting the backend or a database. Tests cover authentication and protected routes, calendar selection and date calculations, project and team workflows, deadline decisions, employee schedules, notifications, private colors, API errors, and SSE reconnection.

DOT-16 verification ran the full suite twice. Both runs reported 75 passed, 0 failed, and 0 skipped across 13 files. The dedicated test typecheck, Oxlint, and production build passed. jsdom tests simulate input events and do not validate browser layout, physical pointer hit testing, or native modal behavior. Real backend integration and browser workflows are covered separately by DOT-17.

### Browser integration tests

Use Node.js 26, pnpm `12.26.0`, the Python 3.12 environment at `backend/venv` with `backend/requirements.txt` installed, and PostgreSQL 16 tools `initdb` and `pg_ctl` on your `PATH`. From the repository root:

```sh
backend/venv/bin/python scripts/test_e2e_readiness.py -v
cd frontend
pnpm install --frozen-lockfile
pnpm exec playwright install --only-shell chromium
pnpm run test:e2e --grep @smoke
pnpm run test:e2e
pnpm run test:e2e:typecheck
pnpm run lint
VITE_API_BASE_URL=https://api.example.invalid pnpm run build
```

Use `pnpm run test:e2e --grep @p0` for the essential workflows. The browser isolation smoke test runs first in a full suite. Each invocation starts a fresh private PostgreSQL cluster over a Unix socket, verifies its identity and empty schema, and then starts the real FastAPI app with a generated database URL and JWT key. The launcher disables inherited database settings and dotenv fallback, allocates dedicated loopback ports, and verifies readiness of its own processes. A redirect aborts readiness before the destination is contacted. The focused Python check verifies this behavior using test-owned loopback endpoints. A separate Vite configuration binds the app to the test API forwarder. Browser requests to other origins are blocked. Application API responses come from the real backend. The forwarder can close one actor's SSE transport so recovery is tested independently of other sessions.

The runner uses one Uvicorn worker, one Playwright worker, isolated browser contexts, and zero automatic retries. It tears down contexts and streaming connections, stops its own processes, checks that its ports are closed, and removes the temporary PostgreSQL directory. Screenshots, traces, and short server logs from failed runs are retained in a private directory outside the repository. Keep artifacts local because traces can include synthetic credentials and tokens. Video recording is disabled.

Verification on macOS arm64 used Node.js 26.7.0, Python 3.12.4, PostgreSQL 16.14, Playwright 1.65.2, and Chromium headless shell 159.0.8154.6. The initial smoke run passed in 8.0 seconds with a sampled peak process-tree RSS of 985 MiB. Two runs on separate fresh environments before the readiness redirect fix each reported 16 passed, 0 failed, 0 skipped, and 0 flaky. End-to-end elapsed time including startup and cleanup was 33.6 and 32.8 seconds, with sampled peaks of 1,607 and 1,819 MiB. RSS sums can count shared pages more than once. The browser shell occupied about 206 MiB on disk. The E2E typecheck, lint, and production build passed. After the redirect fix, both focused readiness checks passed, and a fresh E2E run reported 16 passed, 0 failed, 0 skipped, and 0 flaky in 34.4 seconds with a sampled peak of 1,591 MiB.

The suite covers real account and session workflows, project lifecycle, native calendar pointer and keyboard interactions, collaboration, deadline management, schedule visibility, notification persistence and privacy, SSE recovery, and per-user color synchronization. Coverage is limited to Chromium headless shell with desktop and narrow viewport checks. Cross-engine, physical touch, multi-worker SSE, historical migrations, and production deployment are outside this suite.

## Authenticated user API

- `GET /users/me` accepts a Bearer access token and returns the authenticated caller's `id`, `email`, `name`, `department`, and `position` (`employee` or `manager`).
- Missing, invalid, or expired credentials return `401 Unauthorized`.

## Employee schedules

Managers can search for an employee or another manager in **Employee Schedules** and view one user's calendar at a time. This view is read-only.

- `GET /users/{user_id}/schedule?month=YYYY-MM` returns the selected user's owned and currently accepted projects with valid date ranges that overlap the month. Summary entries expose only `title`, `start_date`, and `due_date`. Detailed entries add `description` and `deadline_extensions`, whose records contain `requested_due_date`, `status`, and `reason`.
- Detail access requires a department match with the selected user or a current accepted participant from the viewer's department on that specific Team Project. Details include all extension history statuses. The endpoint returns `401` for invalid authentication, `403` for an employee, `404` for an unknown target, or `422` for invalid input. An empty month returns `200` with an empty array.
- `GET /events/employee-schedules/{user_id}?month=YYYY-MM` uses the same authorization and scope. The `ready` event reconciles the view through REST on connection and reconnection. A payload-free `schedule.changed` event is sent only when the authorized schedule changes. The in-process publisher requires a single API worker and instance.

Registration lets users choose their own department and position for the portfolio demo. The application is unsuitable for sensitive organizational data without controlled account provisioning and role management.

## Project management API

- `POST /projects/` and `GET /projects/` return calendar entries with a server-derived `is_owner` flag.
- `PUT /projects/{project_id}` accepts one operation per request. Edit project details with any combination of `title`, `description`, and `start_date`. Omitted fields stay unchanged. Title and start date cannot be cleared, and start date cannot exceed the stored deadline.
- Send `{"is_completed": true}` with an optional `completion_timezone` (an IANA name such as `America/Vancouver`) to complete a project permanently. The backend uses its clock in that timezone to determine today, and uses UTC when the field is omitted. A supplied invalid timezone returns `422`. With a valid date range, early completion sets the deadline to the start date or that local date, whichever is later. Completion on or after the deadline keeps it unchanged. Missing dates are preserved, and pending extension requests become `closed`. Completed projects remain readable to authorized users, and only their owner can delete them.
- To reschedule an incomplete single-day Personal Project, send matching `start_date` and `due_date` values with the previous date as `original_date`. An outdated original date returns `409`. Rescheduling updates both dates together and creates no deadline extension record. The update route rejects other deadline changes.
- `DELETE /projects/{project_id}` creates an unread `project_deleted` notification for each accepted Team Project participant. The notification retains the project title after deletion.

## Personal project colors

My Calendar uses blue for Personal Projects and purple for Team Projects by default. Owners and current accepted participants can save their own HEX color, including on completed projects. The picker includes presets, custom controls, and a live preview. Neither the shared project nor Employee Schedules displays these preferences.

- `POST /projects/` accepts optional `personal_color` and stores it in the creation transaction. The caller's `POST /projects/` and `GET /projects/` responses include their own `personal_color` or `null`.
- `PUT /projects/{project_id}/preference` accepts `{"color":"#326D99"}` or `{"color":null}`. Reset deletes the preference row. Existing acceptance rules guard access. A preference stays private and dormant after removal or withdrawal and returns on acceptance of a later invitation.
- A committed change sends `projects.changed` only to the affected user's sessions. It creates no notification and does not update the organizational schedule stream.
- Apply the approved additive [project preference migration](backend/migrations/003_dot33_project_preferences.sql) after DOT-25 before deploying to an existing database. The migration is safe when the exact table was already created by first-run development setup. Established database startup does not create the table implicitly. Defaults require no rows.

## Collaboration API

- `GET /projects/{project_id}/team` returns the leader and current accepted participants as separate `leader` and `members` objects. Each profile contains only `id`, `name`, `department`, and `position`. The project leader and currently accepted participants may read the roster, including for completed projects. Other users receive `404`. This response excludes email and invitation history.
- `POST /collaborations/{request_id}/remove` lets the authenticated project owner remove the accepted participant identified by that collaboration record.
- `POST /collaborations/project/{project_id}/leave` lets the authenticated accepted participant leave. Owners cannot leave. Both endpoints return `204` on success, `401` without valid authentication, `404` for a missing or inaccessible membership, or `409` for an ineligible state such as a completed project.
- Project list entries include `can_leave_project`, which is true for accepted participants on incomplete Team Projects. Acceptance, removal, and withdrawal refresh authorized roster views through the existing `invitations.changed` event; the user whose access is revoked also receives the existing project invalidation so their project details close. The owner-only invitation history endpoint remains restricted to the owner.

## Deadline extension API

- `GET /deadline-extensions/project/{project_id}` returns history for the owner or a currently accepted participant, including on completed projects.
- `POST /deadline-extensions/` accepts `project_id`, a later `requested_due_date` in `YYYY-MM-DD` format, and a nonblank `reason`. The server returns `201` with an `applied` record for direct extensions or `pending` for participant requests on manager-owned Team Projects. Identical pending requests return `409`.
- `PATCH /deadline-extensions/{extension_id}` accepts `{"status":"rejected"}` or `{"status":"approved","expected_due_date":"YYYY-MM-DD"}`. Only the owner of a manager-owned Team Project can decide a pending request from a current participant. An outdated expected deadline returns `409`.
- Project calendar responses include `deadline_extension_mode` (`direct`, `request`, or `none`) and `can_decide_deadline_requests`. The existing project list includes `pending_deadline_count` for the calendar indicator. The count is zero for viewers who do not own the project. Server authorization uses the project owner's current position.
- Applied changes mark pending requests at or before the new deadline `superseded`. Membership revocation marks the departing participant's pending requests `withdrawn`. History, deadline changes, and notifications commit together before the calendar refresh event is sent.

## Notification inbox

Employees and managers can open **Notifications** in a sidebar-anchored panel without leaving the current calendar. The inbox shows the latest items first, and opening an item marks only that item as read. Linked invitations and deadline requests can be handled in the panel's detail view. **Pending requests** also discovers unlinked invitations and deadline requests through the existing collaboration, project list, and per-project history APIs. The redesign adds no notification or pending-request API.

- `GET /notifications?limit=30&cursor=…` returns `items` and `next_cursor` in descending timestamp and ID order. `GET /notifications/unread-count` returns `unread_count` across the full inbox.
- `GET /notifications/{notification_id}` returns an authorized detail projection for the modal. `PATCH /notifications/{notification_id}` accepts only `{"is_read":true}`. Business decisions still use the existing invitation and deadline endpoints and their concurrency checks.
- `GET /events/notifications` streams recipient-only, payload-free invalidations. Notification creation and business changes commit together. Clients reconcile using REST on connection and reconnection.
- The authenticated layout uses `GET /events/projects?include_notifications=true` to receive calendar, invitation, and notification invalidations over one connection per tab. The standalone streams keep their default event filters. Employee Schedules opens its separate scoped stream only while a schedule is selected.
- Actual Team Project start-date changes and direct or approved deadline extensions notify the owner, current accepted participants, and the actor once each. On approval, the requester receives the approval notice in place of a schedule-change notice. Schedule notifications retain the title, actor, changed field, and before/after dates.
- For an existing database on the DOT-20 schema, apply the approved additive [notification migration](backend/migrations/002_dot25_notification_links.sql) before deploying this version. It adds nullable request links and an event snapshot and preserves existing records. Legacy rows remain unlinked.

## Deployment verification (DOT-18)

- **Production workflow tests:** 13/13 scenarios passed after the focused timezone completion retest. The retest replaced the initial browser timeout with a passing result across Seoul, Vancouver, and UTC. Synthetic projects were removed through the application API.
- **Login timeout release:** [PR #32](https://github.com/terryhyuk/dotogether/pull/32) deployed successfully to Vercel Production. A manual release check confirmed the live timeout code and Render HTTPS API origin. Two dedicated synthetic users signed in successfully through the deployed frontend.
- **Evidence limitations:** The 90-second timeout was exercised in local tests. Full production build logs and operator evidence for the Render revision, database bootstrap, TLS, and effective isolation were unavailable in the acceptance review. The live bundle verifies the public API origin. The stored Vercel Production variable and its history were unavailable for independent inspection.

## Workflow and current status

Use the current [Jira issue](https://yonghyukterryyoon.atlassian.net/issues/?jql=project%20%3D%20DOT) to define scope and acceptance criteria. Start task branches from `develop` and include the Jira key in branch names and commit messages. Pull requests normally target `develop`. See [AGENTS.md](AGENTS.md) for approval and verification rules.

Registration, login and logout, calendar scheduling, invitations and responses, participant removal and withdrawal, and SSE refresh for those workflows are available in the current code. Owners can edit, complete, and delete projects, and can drag eligible single-day Personal Projects to another date. Project details, deadline extensions, and personal colors have separate save actions. Incoming decisions and unread counts are available in the sidebar notification panel. Jira tracks work in progress and completion.

- [Functional requirements and permissions](docs/REQUIREMENTS.md)
- [Approved database ERD](docs/ERD.png)
- [Development and agent guidelines](AGENTS.md)
