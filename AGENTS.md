# AGENTS.md

## 1. Project Overview

DoTogether is a calendar-based to-do list application for personal and collaborative tasks.

Project motto: "Get things done, together."

The term "Project" refers to a scheduled to-do item within the application, not a complex business project.

### Core Features

- User registration and authentication.
- Calendar-based task scheduling.
- Calendar project display with continuous weekly bars, three visible lanes, daily overflow, and completion and deadline indicators.
- Personal and team task management.
- Project member invitations and responses.
- Collaboration permission management.
- Collaboration within and across departments.

### Implemented Calendar Behavior

- DOT-10 loads authorized projects on calendar access, displays locally created projects immediately, and retrieves shared changes on manual refresh.
- The calendar supports date background clicks, a hover create control on every displayed date, read-only project details, drag selection in either direction, editable creation dates, and a circular today indicator independent of selection.

### Additional Planned Features

- Direct deadline extensions with mandatory reasons.
- Deadline extension requests and approval management for Manager-Created Team Projects.
- Deadline extension history.
- Project completion management.
- Owner-only rescheduling of incomplete single-day Personal Projects and completed-project restrictions (DOT-21).
- Notifications and unread notification counts.
- Mandatory MVP real-time synchronization (DOT-26). Evaluate SSE as the preferred approach before implementation. Periodic polling must not be the primary mechanism.

### Core Business Rules

- A project created without invitations is a Personal Project.
- A project created with invitations is a Team Project.
- Project types cannot be converted after creation.
- The project creator becomes its permanent owner.
- Project ownership cannot be transferred.
- General project management permissions belong to the project owner.
- Organizational position and project ownership are separate concepts.
- Personal Project owners can directly extend their deadlines.
- Manager-Created Team Project participants must request deadline extensions.
- Only the owner of a Manager-Created Team Project can approve or reject extension requests.
- Employee-Created Team Project owners and accepted participants can directly extend deadlines without approval.
- Every deadline extension requires a reason.
- Only the owner may reschedule an incomplete single-day Personal Project. Rescheduling moves both dates and requires no reason, confirmation, or extension history.
- Only the project owner can complete or delete the project.
- Completed projects remain viewable. Only owners can delete them. Editing, rescheduling, deadline extensions, and reopening are prohibited.
- Team Project deletion must generate notifications for accepted participants.

These rules are a summary of the functional requirements.

Detailed permissions, exceptions, and business rules must be reviewed in `docs/REQUIREMENTS.md`.

### Project Documentation

The project uses the following development references:

- `AGENTS.md`: Development procedures, coding standards, and AI coding agent instructions.
- `docs/REQUIREMENTS.md`: Functional requirements, business rules, and permission rules.
- Approved ERD: Database structure and relationships.
- Jira: Individual implementation tasks and acceptance criteria.
- `README.md`: Project information and setup instructions.

Before implementing any feature:

- Review the relevant requirements in `docs/REQUIREMENTS.md`.
- Review the approved ERD when database-related work is involved.
- Review the current Jira issue and its acceptance criteria.
- Inspect the existing implementation.
- Do not invent or independently redefine business rules.
- Report any conflicts between the requirements, ERD, Jira issue, and existing implementation before proceeding.

### Project Scope

DoTogether is a to-do list application, not a comprehensive project management platform.

Do not introduce complex project management features without explicit user approval.

Do not introduce organizational hierarchy-based project management workflows, multi-level approval processes, or ownership transfer features.

Planned features do not automatically belong to the current implementation scope.

Follow the approved Jira issue and its acceptance criteria.

## 2. Technology Stack

### Frontend

- React
- TypeScript
- Vite
- React Router
- Oxlint

### Backend

- Python
- FastAPI
- SQLAlchemy
- Pydantic
- PostgreSQL
- JWT authentication
- pwdlib for password hashing

Do not replace existing technologies or introduce alternative frameworks without approval.

## 3. Project Structure

```text
dotogether/
├── AGENTS.md
├── README.md
├── docs/
│   └── REQUIREMENTS.md
├── frontend/
│   ├── src/
│   │   ├── api/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   │   ├── repositories/
│   │   │   │   └── views/
│   │   │   └── calendar/
│   │   │       ├── components/
│   │   │       ├── repositories/
│   │   │       └── views/
│   │   ├── App.tsx
│   │   └── main.tsx
│   └── package.json
└── backend/
    ├── app/
    │   ├── routers/
    │   ├── utils/
    │   ├── database.py
    │   ├── models.py
    │   ├── schemas.py
    │   └── main.py
    └── requirements.txt
```

Follow the existing project structure.

The structure above includes planned project documentation.

The approved ERD should be maintained in the `docs/` directory.

Do not introduce new architectural patterns, rename existing files, or reorganize directories without approval.

Create new files and directories only when necessary for the approved task.

## 4. Development Workflow

### Before Implementation

1. Read `AGENTS.md`.
2. Review `docs/REQUIREMENTS.md`.
3. Review the approved ERD when database-related work is involved.
4. Check the current working directory.
5. Check the current Git branch and working tree status.
6. Review the Jira issue and its acceptance criteria.
7. Inspect the relevant existing source files.
8. Identify implementation requirements, dependencies, and potential risks.
9. Present a concise implementation plan, including expected file changes and verification steps.
10. Wait for user approval before implementation.

If required documentation, ERD information, or Jira information is unavailable, report the limitation rather than inventing requirements.

### After Approval

- Complete the approved implementation as a single task.
- Do not repeatedly request approval for individual files or routine implementation steps within the approved scope.
- Perform necessary verification as part of the approved task.
- Keep changes within the approved scope.
- Preserve existing user changes.
- Resolve routine implementation issues independently when they do not require scope changes.
- Stop and request approval if the scope must change.
- Report unexpected issues that require a significant implementation decision.

Implementation approval does not authorize restricted Git operations, unapproved database schema changes, destructive operations, or unrelated work.

If a database schema change is explicitly included in the approved implementation plan, complete the approved database work without repeatedly requesting approval for each individual schema operation.

### Read-Only Requests

When the user requests analysis, inspection, or review only:

- Do not create, modify, or delete files.
- Do not install dependencies.
- Do not modify database data or schemas.
- Do not change Git state.
- Do not modify Jira issues.
- Report findings without starting implementation.

## 5. Coding Standards

### General

- Write clean, readable, and maintainable code.
- Use meaningful variable and function names.
- Follow existing naming conventions.
- Write code comments and documentation in English.
- Avoid unnecessary abstractions and overengineering.
- Reuse existing code when appropriate.
- Do not perform unrelated refactoring.
- Do not introduce unnecessary dependencies.
- Preserve existing functionality unless changes are required by the approved task.

### Frontend

- Use TypeScript for new frontend source files.
- Define appropriate types for props, state, and API data.
- Avoid using `any` unless justified.
- Use React functional components and hooks.
- Keep API request logic in repository files.
- Keep UI components separate from API request logic.
- Handle loading, success, and error states appropriately.
- Prevent duplicate submissions where applicable.
- Follow existing styling and component conventions.
- Do not rely on frontend validation or permission checks as the sole security mechanism.

### Backend

- Follow the existing FastAPI router structure.
- Use Pydantic schemas for request and response validation.
- Use SQLAlchemy for database operations.
- Validate incoming data.
- Use appropriate HTTP status codes.
- Enforce authentication and authorization on the server.
- Enforce documented business rules on the server.
- Do not trust client-provided ownership, identity, organizational position, or permission information without verification.
- Do not expose sensitive information in API responses.
- Maintain data consistency when operations affect multiple records.

### Business Rule Implementation

- Use the existing `leader_id` relationship to determine project ownership.
- Use the existing organizational `position` field to determine applicable organizational permissions and Team Project deadline extension procedures.
- Use collaboration request records to determine accepted project participation.
- Do not grant project management permissions solely because a user is a manager.
- Do not allow collaboration roles to override the documented project ownership and deadline extension rules.
- Validate mandatory deadline extension reasons on the backend.
- Enforce deadline extension permissions according to `docs/REQUIREMENTS.md`.
- Enforce completed-project restrictions and single-day Personal Project rescheduling eligibility on the backend.
- When implementing DOT-21, distinguish project bar clicks from drags. Use the original drag target to separate date background range selection from eligible project bar rescheduling.
- Do not introduce separate approval workflows or additional permission structures without approval.

## 6. API Integration

- Inspect existing backend routes and schemas before implementing frontend API requests.
- Use the existing API configuration in `frontend/src/api/client.ts`.
- Ensure request and response types match the backend schemas.
- Follow the existing JWT authentication mechanism.
- Use the existing `access_token` storage key.
- Handle validation, authentication, authorization, network, and server errors.
- Do not duplicate API request logic unnecessarily.
- Do not change API contracts without approval.
- Do not introduce undocumented API endpoints or response fields.

## 7. Database and Security

### Database Design Reference

PostgreSQL is the project database.

The approved database design consists of five tables:

- `users`
- `projects`
- `collaboration_requests`
- `deadline_extensions`
- `notifications`

The approved ERD defines the database structure and relationships.

The detailed database requirements are maintained in `docs/REQUIREMENTS.md`.

The approved ERD represents the intended database design and must not be assumed to match the currently implemented database schema.

Inspect the existing PostgreSQL schema and SQLAlchemy models before implementing database-related changes.

### Database Rules

- Follow the approved ERD.
- Inspect the existing database models and relationships before implementing database-related features.
- Reuse existing tables and columns whenever appropriate.
- Do not introduce additional tables or columns without explicit approval.
- Do not modify database schemas, constraints, or relationships without approval.
- Do not create or execute database migrations without approval.
- Keep SQLAlchemy models and the PostgreSQL schema consistent.
- Do not reset, truncate, or drop existing databases or tables.
- Do not manually delete or overwrite existing user data without explicit approval.
- Normal application-level data operations required by an approved feature are permitted.
- Preserve existing data when applying approved schema changes.
- Use appropriate transactions when multiple related database operations must succeed together.
- Report potential database integrity issues before proceeding.

### Data Integrity Rules

- Maintain a single shared project record for all accepted participants.
- Preserve collaboration request history when invitation or participation statuses change.
- Prevent duplicate pending invitations.
- Prevent duplicate invitations to existing accepted participants.
- Retain deadline extension reasons and history while the related project exists.
- Record direct deadline extensions without creating pending approval requests.
- Keep shared project deadlines consistent across all participants.
- Preserve project deletion notifications after the related project has been deleted.
- Maintain independent notification read states for each recipient.
- Do not independently introduce additional database structures to resolve implementation problems.

If the approved database structure cannot support a documented requirement, report the conflict and request clarification before proposing schema changes.

### Security Rules

- Never expose passwords, tokens, API keys, or environment secrets.
- Never commit `.env` files or credentials.
- Do not hardcode credentials or secrets.
- Do not weaken authentication or authorization requirements.
- Enforce project ownership and collaboration permissions on the backend.
- Enforce deadline extension permissions on the backend.
- Enforce organizational schedule viewing restrictions on the backend.
- Restrict notifications to their intended recipients.
- Do not bypass permission checks to simplify implementation or testing.
- Request approval before making unapproved changes that affect database integrity or security.

## 8. Git and Jira Workflow

### Branches

- `main`: Stable release branch.
- `develop`: Integration branch.
- `feature/`: Feature development.
- `fix/`: Bug fixes.
- `docs/`: Documentation changes.

### Branch Naming

Include the Jira issue key in task-specific branch names.

Examples:

- `feature/DOT-8-user-registration`
- `fix/DOT-20-login-validation`
- `docs/DOT-19-ai-agent-guidelines`

### Commit Messages

Include the Jira issue key and a clear English description.

Example:

```text
DOT-8: Implement user registration
```

### Git Restrictions

- Do not create or switch branches without approval.
- Do not commit or push without approval.
- Do not create or merge pull requests without approval.
- Do not delete branches without approval.
- Never force-push or rewrite Git history without explicit approval.
- Do not commit directly to `main` or `develop`.
- Do not discard existing uncommitted user changes.

Pull requests should normally target `develop`.

### Jira Rules

- Use the current Jira issue as the implementation scope.
- Review the issue description and acceptance criteria before implementation.
- Ensure the Jira issue is consistent with the documented functional requirements and approved database design.
- Report outdated or conflicting acceptance criteria before implementation.
- Do not create, modify, or delete Jira issues without approval.
- Do not change Jira issue statuses without approval.
- Do not mark an issue as complete before implementation and verification are complete.
- Report any additional work as a recommendation rather than automatically expanding the current issue.

## 9. Development and Testing

### Frontend

Run the following commands from the `frontend` directory.

Start the development server:

```bash
npm run dev
```

Run lint checks:

```bash
npm run lint
```

Run TypeScript checks and production build:

```bash
npm run build
```

### Backend

Run the following command from the `backend` directory with the Python virtual environment activated.

```bash
python -m uvicorn app.main:app --reload
```

Default local backend URL:

```text
http://localhost:8000
```

### Verification Rules

- Run relevant lint and build checks after implementation.
- Verify the affected functionality against the acceptance criteria.
- Test relevant success, error, and edge cases.
- Verify authentication and authorization when applicable.
- Run existing automated tests when available.
- Do not use destructive operations against existing user data for testing.
- Do not claim that a test passed unless it was actually executed.
- Distinguish automated test results from manual verification.
- Report failed, skipped, or unavailable tests.
- Do not introduce new testing frameworks without approval.
- Do not modify unrelated code solely to resolve pre-existing test or lint failures.

### Business Rule Verification

When applicable to the approved task, verify:

- Personal Project and Team Project classification.
- Weekly bars, display priority, the three-lane limit, daily overflow, date and project interactions, and independent today and selection indicators.
- Editable creation dates and valid single-day and multi-day ranges.
- Single-day Personal Project rescheduling and restoration after an API failure.
- Completed-project restrictions on the frontend and backend.
- Project ownership permissions.
- Invitation and participation status handling.
- Manager-Created Team Project deadline extension requests.
- Employee-Created Team Project direct deadline extensions.
- Mandatory deadline extension reasons.
- Unauthorized project modification and approval attempts.
- Shared calendar updates.
- For DOT-26, automatic updates to authorized users, rejection of unauthorized recipients, and recovery after reconnection.
- Notification recipient authorization.
- Notification persistence after project deletion.

Only verify scenarios relevant to the approved implementation scope.

## 10. Final Review and Reporting

After implementation, review the complete diff.

Verify that:

- Changes satisfy the approved requirements.
- Changes remain within the current Jira issue scope.
- Database-related changes follow the approved ERD.
- Existing functionality has not been unintentionally affected.
- No unrelated files have been modified.
- No credentials or sensitive information have been exposed.
- Relevant validation and permission checks are present.

Provide a concise report containing:

1. Implementation summary.
2. Created and modified files.
3. Acceptance criteria status.
4. Test results.
5. Known issues and limitations.
6. Untested scenarios.
7. Recommended next steps.

Do not commit, push, or merge until the user reviews and approves the changes.

## 11. Communication Rules

- Keep responses concise and practical.
- Explain important technical decisions.
- Clearly distinguish confirmed facts from assumptions.
- Report blockers immediately.
- Ask questions only when clarification or approval is necessary.
- Do not repeatedly request approval for already approved work.
- Do not interrupt approved implementation for routine decisions that remain within the approved scope.
- Do not claim that unfinished work is complete.
- Do not hide errors, failed tests, or implementation limitations.
- Use English for project documentation, code comments, Jira content, commit messages, and pull request descriptions.
- Follow the user's preferred language for conversational explanations.

## 12. Scope Control

Only work on the current approved Jira issue.

Do not implement unrelated features, modify unrelated files, or expand the task without approval.

Do not independently modify documented business rules.

Do not introduce complex project management features into DoTogether.

When requirements are unclear, inspect the existing implementation and request clarification when necessary.

When additional improvements are identified, report them separately without implementing them.

Prioritize correctness, maintainability, security, and simplicity.
