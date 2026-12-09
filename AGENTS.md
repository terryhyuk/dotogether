# AGENTS.md

## Project and references

DoTogether is a date-based to-do calendar for personal and collaborative work. A Project is a scheduled task. The frontend uses React, TypeScript, Vite, React Router, and Oxlint. The backend uses FastAPI, Pydantic, SQLAlchemy, PostgreSQL, JWT, and pwdlib.

- [Functional requirements](docs/REQUIREMENTS.md) define business rules, permissions, and scope exclusions.
- [Approved ERD](docs/ERD.png) defines the intended database structure. Verify the live PostgreSQL schema and SQLAlchemy models before database work.
- The current Jira issue defines implementation scope and acceptance criteria. Check Jira and the existing code for implementation status.
- The [README development section](README.md#development) provides run, lint, and build commands.

## Scope and approvals

- Before implementation, verify the working directory, branch, and working tree. Review the Jira issue, relevant requirements, existing code, and ERD for database work. Report missing references, conflicts, and integrity risks. Present a plan covering expected files and verification, then wait for approval.
- After approval, complete the task and its verification, preserve user changes, and resolve routine decisions independently. Get approval for scope changes or significant unexpected decisions. Report unrelated improvements separately. Documented or planned features alone do not authorize implementation.
- Implementation approval covers the agreed work. Obtain separate authorization for restricted Git or Jira operations, destructive operations, and database changes outside the approved plan.
- For read-only requests, report findings without changing files, dependencies, database data or schema, Git state, or Jira.
- Obtain authorization for branch creation or switching, commits, pushes, pull request creation or merging, and branch deletion. Force-pushing or rewriting history requires explicit authorization. Never commit directly to `main` or `develop`, and never discard user changes.
- Use `main` for releases and `develop` for integration. Task branch names use `feature/`, `fix/`, or `docs/` and include the Jira key. Commit messages use an English description prefixed by the key, such as `DOT-8: Implement user registration`. Pull requests normally target `develop`. Wait for user review and approval before committing, pushing, or merging.
- Obtain authorization before creating, updating, deleting, or changing the status of a Jira issue. Mark work complete only after implementation and verification.

## Implementation guardrails

- Follow the existing architecture, folders, naming, and styling. Reuse existing code. Get approval for framework changes, new architectural patterns, file renames, or directory reorganizations. Add files and dependencies only when the approved task needs them. Keep changes readable and focused.
- Use typed TypeScript, React functional components and hooks, and feature repositories for API calls. Keep UI separate from API logic, avoid unjustified `any`, handle loading and errors, and prevent duplicate submissions where applicable.
- Inspect the existing routes and schemas before integrating APIs. Use [the API configuration](frontend/src/api/client.ts), the existing JWT flow and `access_token` key, and types matching the backend. Handle validation, authentication, authorization, network, and server errors. API contract changes require approval. Document any approved new endpoints or fields.
- Use existing FastAPI routers, Pydantic validation, SQLAlchemy operations, and appropriate HTTP statuses. Verify identity and permissions on the server. Enforce the documented project, collaboration, deadline, schedule visibility, and notification rules. Verify client-supplied identity, ownership, position, and permissions against server data. Never bypass checks for implementation or tests.
- Never expose or hardcode passwords, tokens, API keys, or other secrets. Never commit credentials or `.env` files. Obtain approval for security or data integrity changes outside the approved scope.
- Reuse existing database tables and columns. Structural changes, including schemas, tables, columns, constraints, and relationships, require explicit approval. Get approval before creating or executing migrations. Keep PostgreSQL and SQLAlchemy models consistent. Preserve existing data and use transactions for related writes.
- Do not reset, truncate, or drop existing databases or tables. Manual deletion or overwriting of existing user data requires explicit approval. Approved application-level writes are permitted. If the approved design cannot support a requirement, report the conflict before proposing a schema change.

## Verification and reporting

- Run relevant checks from the [README](README.md#development), existing automated tests when available, and the scenarios in the approved Jira criteria and applicable requirements. Cover success, error, edge cases, and authorization where relevant. Use safe test data. Get approval for new test frameworks and keep fixes for unrelated failures out of scope.
- Review the full diff for scope, requirements, regressions, credentials, and applicable validation, permissions, and ERD alignment. Report changed files, acceptance status, test results, untested cases, limitations, and any relevant follow-up. Distinguish automated checks from manual verification and report failed, skipped, or unavailable checks accurately.
- Report blockers promptly. Distinguish facts from assumptions and explain significant decisions concisely. Use English for source code, comments, UI text, repository documentation, Jira content, commit messages, and PR descriptions. Follow the user's language preference in conversation.
