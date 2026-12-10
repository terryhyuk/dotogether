# DoTogether deployment

DoTogether uses a Vercel Hobby static frontend and a Render Free web service with one Uvicorn worker. The API connects to the existing paid Render PostgreSQL instance with the dedicated `dotogether_user` role and `dotogether` database. Use this setup for a personal, non-commercial portfolio demo with synthetic data. Obtain approval for production database access and initialization, cloud changes, and deployment. Keep the existing Portfolio application, database, and permissions intact.

## Release and verify locally

1. Develop DOT-18 in `feature/DOT-18-deployment` and target `develop` in the pull request. Obtain separate approval to promote the verified release to `main`. Use the approved release revision for both services.
2. Follow the [README development checks](../README.md#development). Run the isolated backend and browser suites, frontend tests and typechecks, lint, and the production build with a reserved HTTPS API origin. Review the build output for the intended origin and secret exposure. Verify schema creation, reruns, and target and schema rejection against disposable PostgreSQL.
3. Confirm Hobby eligibility, available quotas, shared PostgreSQL capacity, and the service URLs before enabling public use. Leave automatic production deployments off until the release process is approved.

## Configure the services

| Service | Setting | Value |
| --- | --- | --- |
| Vercel Hobby | Root, preset, output | `frontend/`, Vite, `dist` |
| Vercel Hobby | Node, install, build | Node 26.x, pnpm `12.26.0` from `packageManager`, frozen lockfile, `pnpm run build` |
| Vercel Hobby | `VITE_API_BASE_URL` | Exact Render HTTPS origin without a trailing slash. Set it in Production. This value is public and embedded at build time. |
| Render Free | Root and build | `backend/`, `python -m pip install -r requirements.txt` |
| Render Free | `PYTHON_VERSION` | Pin a version verified against the lock set, starting with Python 3.12.4 used in local integration testing. |
| Render Free | `APP_ENV` | `production` |
| Render Free | `CORS_ALLOWED_ORIGINS` | Exact Vercel production HTTPS origin without a trailing slash. The setting accepts comma-separated origins. |
| Render Free | `DATABASE_URL` | `postgresql+psycopg2://dotogether_user:<encoded-password>@<internal-host>:5432/dotogether?sslmode=verify-full` |
| Render Free | `JWT_SECRET_KEY` | Independently generated, high-entropy signing key stored in the Render environment. |
| Render Free | Health check and port | `/health`, platform-provided `PORT` |

Use the same Render workspace and region as the database. Obtain the internal hostname from Render and assemble the DSN with the dedicated database and role. URL-encode the password. Include the independently approved port explicitly in the URL. The default `sslmode=verify-full` requires a trusted certificate that matches the approved hostname. Supply `sslrootcert` in the URL if a trusted CA file is needed. If the approved endpoint supports only encryption without verifiable identity, stop for review. An explicitly approved exception requires both `ALLOW_UNVERIFIED_DATABASE_TLS=1` and `sslmode=require`. That mode requires encryption without guaranteeing server identity. The application disables GSS encryption so it cannot substitute for TLS. Remove inherited `PG*` environment variables. The URL accepts only `sslmode` and `sslrootcert` query parameters. Keep secrets out of Git, frontend variables, logs, and documentation. Rotating the JWT key invalidates existing sessions. Keep preview deployments disconnected from the production API. A preview build also requires its own approved HTTPS API origin.

Pin the package manager and confirm the install version in Vercel build logs. If automatic detection selects a different version, use the supported Vercel package-manager pinning settings or an explicit install command such as `npx --yes pnpm@12.26.0 install --frozen-lockfile` and verify its result.

## Initialize the empty database once

Before issuing DDL, confirm the intended internal endpoint and backup posture with the database operator. The dedicated role may connect to Portfolio. Database `CONNECT` grants the ability to establish a session and table access is governed separately. Review effective role membership, database and schema creation privileges, table privileges beyond the four verified DML permissions, and access through views, sequences, and callable functions. Use existing operator evidence or separately authorized catalog-only checks. Escalate unexpected access for review. Preserve `PUBLIC` privileges, existing grants, and Portfolio objects.

For the first authorized Render deployment, replace the placeholders with the independently confirmed database hostname and port and set this temporary start command:

```sh
python -m app.bootstrap_database --expected-host "<internal-host>" --expected-port "<port>" && exec uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --workers 1
```

The bootstrap checks the configured hostname, port, and SSL policy before connecting. It then verifies active TLS, database identity, login and effective roles, and the default schema. It rejects non-system schemas outside `public`, including empty custom schemas. It serializes initialization, creates the model-defined schema in one transaction, and verifies it before commit. An already matching schema is safe to recheck. Partial or unexpected schemas stop the deployment and require operator review. Use the latest SQLAlchemy metadata and approved [ERD](ERD.png). Historical migrations `001`–`003` are for upgrades of prior schemas and are excluded from fresh initialization. Future production schema changes require an approved migration procedure.

After verifying startup and schema metadata, restore the normal Render start command:

```sh
uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --workers 1
```

Production app startup performs no DDL. Render supplies `RENDER` and `RENDER_SERVICE_ID`. When either marker is present, missing, invalid, or development `APP_ENV` causes startup to fail before creating a database engine. Set production values in the service environment. Render Free offers neither a pre-deploy command nor a one-off job, so the temporary start command performs the initial bootstrap.

## Verify production and record the release

1. Verify Render HTTPS, `/health`, encrypted database connectivity, schema metadata, and an authenticated database-backed request. Confirm production docs and OpenAPI are disabled. Review logs without collecting credentials or tokens. Check that the existing Portfolio URL responds normally using a read-only smoke check.
2. Deploy the Vercel build with the configured HTTPS API origin. Open and refresh `/register`, `/calendar`, `/employee-schedules`, and `/notifications`. Check auth redirects and static assets. Check REST and SSE preflights from the approved origin and rejection of an unapproved origin.
3. Use authorized synthetic test accounts to verify registration and validation errors, login/logout, Personal and Team Projects, calendar actions, invitations and collaboration permissions, deadline extension decisions, manager schedule visibility, and notification isolation and read state. Confirm the backend can resolve `America/Vancouver`, `Asia/Seoul`, and `UTC`. Check completion with a browser date that differs from UTC.
4. In separate sessions, check incremental SSE delivery and keepalive comments, authorized recipients, expired JWTs, and reconnect after a disconnect, restart, and cold start. Commit a synthetic change during a disconnect and verify that the client reloads current state after reconnect. Use direct browser-to-Render streaming for the test.
5. Document the verified production URL in the README, test results, and any unresolved issues. Resolve critical issues before completing DOT-18. For application rollback, restore a compatible release and its service configuration while preserving both databases. Demo provisioning, scheduled data refresh, and automatic reset require separate approval.

## Super Admin rollout (DOT-34)

Obtain separate approval for the production migration, deployment, and account promotion. An operator must verify the active database is DoTogether, compare live constraints and foreign keys with the models, and match the existing account's stable user ID and email against its authenticated `GET /users/me` result. Keep credential fields out of the verification record.

Apply `backend/migrations/004_dot34_super_admin.sql` before deploying the new backend to an existing database. The migration adds the privilege flag and audit table. It leaves every account unprivileged. After deployment and separate promotion approval, use a transaction limited to DoTogether: lock the verified row, confirm that no different account is privileged, update only that row's `is_super_admin` flag, and verify the returned ID and email before committing. Keep an operator record of that promotion. Repeating the procedure for the same account should leave the row unchanged. The existing email, password hash, and organizational position remain the same.

The existing email login is unchanged. `GET /users/me` includes `is_super_admin: true` only for the privileged account. The Admin screen uses `GET /admin/users` and `GET /admin/projects` with `after` and `limit` for pagination. `POST /admin/deletion-preview` accepts explicit `user_ids` and `project_ids`, and returns the reviewed impact plus a five-minute confirmation. `POST /admin/deletions` requires that same selection, the confirmation, and password re-entry. User deletion requires explicit selection of its owned projects. A successful deletion and its audit entry commit together. The audit records IDs and counts without credentials. Confirmation password throttling is per worker, consistent with the current single-worker deployment.

Verify the new application release and the account's Admin access with read-only requests before authorizing any production deletion. Keep operator access, migrations, and all administrative operations scoped to DoTogether.

## Operating limits

Render Free can spin down after 15 minutes without inbound traffic, take about a minute to start, and restart at any time. Its filesystem is ephemeral and the workspace has 750 free instance hours per month. Check shared bandwidth and build allowances for possible billing exposure. HTTP responses can end at Render's documented 100-minute limit or sooner. Outbound SSE heartbeats should not be relied on to keep the service awake. SSE subscribers live in a single process. REST refresh on reconnect restores present state after missed notifications.

The shared PostgreSQL instance shares CPU, memory, storage, connections, maintenance, and outages with Portfolio. Verify capacity and the API's connection budget before exposing it publicly. Vercel Hobby has personal, non-commercial use and quota limits. Pause the release for review if these constraints cannot be met with the existing resources.

Provider references: [Render Free](https://render.com/docs/free), [Render private network](https://render.com/docs/private-network), [Render SSE](https://render.com/articles/sse-vs-websockets-llm-streaming), [Vercel Vite](https://vercel.com/docs/frameworks/frontend/vite), [Vercel package managers](https://vercel.com/docs/package-managers), [Vercel Hobby](https://vercel.com/docs/plans/hobby).
