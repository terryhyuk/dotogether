# DoTogether demo reset

The reserved accounts appear in this exact order in `DEMO_IDS`.

| Email | Department | Position |
| --- | --- | --- |
| demo@dotogether.test | Dev | Manager |
| alex.kim@dotogether.test | Dev | Employee |
| jamie.lee@dotogether.test | Dev | Employee |
| sarah.park@dotogether.test | Design | Employee |
| daniel.choi@dotogether.test | Design | Employee |

The API-only DOT-36 runner in `scripts/seed_demo.py` can populate an empty demo through the deployed API. Its reconciliation expects the same calendar day and unchanged data. Use the transactional runner below for daily regeneration and for converting existing DOT-36 accounts.

## Scope and safety

The runner checks the production URL, host, session identity, schema and protected Super Admin (ID 1). It updates the five users in place, restoring names, departments, positions and independently salted password hashes. Zero in the initial preview denotes a missing user. After initialization, pin the five returned IDs. A missing account can be restored under its previously reserved ID if both the email and ID are vacant. Never assign an arbitrary ID. Existing JWTs remain valid until expiry.

One transaction briefly blocks writes to the six affected tables. It deletes demo-owned projects, their invitations, extensions and preferences, and the demo recipients' related or detached notifications. Non-demo references to these projects or their children stop the transaction. Projects owned by others and their linked records remain intact. No users or audit entries are deleted. Other historical test accounts require independent identification and review.

The runner creates 7 personal and 8 team projects, 3 completed, with 13 accepted invitations and 26 notifications via the existing invitation helpers. Dates use Vancouver's local day. Each run replaces project IDs. Refresh open calendars after the job because direct maintenance does not publish API events.

## Production procedure

1. Keep `DEMO_RESET_ENABLED` unset. Confirm the approved external Render host independently. Use Python 3.12 with `backend/requirements.txt` from the repository root. Inject `DATABASE_URL` privately with the dedicated SQLAlchemy psycopg2 URL for `dotogether_user` on `dotogether`, port 5432, with `sslmode=verify-full` and a trusted CA. Set `DEMO_DB_HOST` separately to the exact hostname. Do not inherit PG variables or use Portfolio credentials.
2. Run the read-only preview and review all five identities and counts. Stop on any mismatch. Keep the output with the change record.

   ```sh
   export APP_ENV=production PYTHONPATH=backend
   python -m scripts.reset_demo
   ```

3. In a private encrypted backup directory, use a matching PostgreSQL client and a password prompt. Verify the archive and test recovery in an isolated empty database. Never restore over the shared service.

   ```sh
   umask 077
   backup="dotogether-$(date -u +%Y%m%dT%H%M%SZ).dump"
   PGSSLMODE=verify-full pg_dump -W -h "$DEMO_DB_HOST" -p 5432 -U dotogether_user -d dotogether -Fc -f "$backup" &&
     pg_restore --list "$backup" >/dev/null
   ```

4. Present the exact host, database, preview, backup verification and proposed recurring scope for final approval. Only after approval, inject `DEMO_PASSWORD` as the requested four-character string and set `DEMO_IDS` to the reviewed comma-separated preview IDs. Recheck the preview immediately before applying. Stop if scope changed.

   ```sh
   python -m scripts.reset_demo --apply
   python -m scripts.reset_demo
   ```

5. Verify logins, roles, calendars, counts and the protected account. Save the returned `restored_ids` as `DEMO_IDS` for future runs. On a failure, inspect a fresh preview before retrying. For committed mistakes, disable scheduling and recover only reviewed affected rows from the isolated restore under separate approval.
6. After release to the default branch and explicit scheduling approval, configure the GitHub environment `dotogether-demo` with secrets `DEMO_DATABASE_URL` and `DEMO_PASSWORD`, and variables `DEMO_DB_HOST` and `DEMO_IDS`. Confirm runner network access and CA trust. Set repository variable `DEMO_RESET_ENABLED=true` last. Remove it to pause future jobs. Monitor Actions for errors or missed runs. GitHub schedules target 04:00 America/Vancouver and may start late.
