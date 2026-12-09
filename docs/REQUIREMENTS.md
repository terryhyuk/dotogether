# DoTogether — Functional Requirements

## 1. Project Overview

DoTogether is a calendar-based to-do list application designed for personal and collaborative tasks.

Project motto: "Get things done, together."

The term "Project" refers to a scheduled to-do item, not a complex business project.

The application allows users to manage their personal schedules and collaborate with employees within the same department or across different departments.

Collaboration may represent department-level work organized by a manager or individual work requiring assistance from other employees.

Project ownership determines general project management permissions. The organizational position of the project creator determines the deadline extension procedure for Team Projects.

## 2. User Management

### 2.1 User Registration

Users must be able to register an account with the following information:

- Email.
- Password.
- Name.
- Department.
- Organizational position.

All registration fields are required.

New users must explicitly select a department from the following options:

- `Dev`
- `Design`
- `Sales`
- `Marketing`
- `HR`
- `Finance`
- `Operations`
- `Other`

The signup API accepts only the exact values above, including their capitalization. This rule applies to new registrations. Existing department values remain valid for existing accounts.

Users must select one of the following positions during registration:

- Employee.
- Manager.

Email addresses must be unique.

Registration data must be validated, and passwords must be securely hashed before storage.

Self-selection of organizational positions is permitted for the current application and demonstration scope.

Self-selected departments and positions are a portfolio demo limitation. Sensitive organizational data requires controlled account provisioning and role management.

### 2.2 Authentication

- Users must be able to log in and log out.
- Protected features require authentication.
- User identity and permissions must be verified on the backend.

### 2.3 Organizational Positions

The application distinguishes between two organizational positions:

- `employee`: A regular employee.
- `manager`: A department manager.

Organizational position determines:

- Organizational schedule viewing permissions.
- Deadline extension procedures for Team Projects created by the user.

Organizational position and project ownership are separate concepts.

All project owners have the same general project management permissions regardless of their organizational position or department.

A manager participating in a project created by an employee does not automatically receive project management authority.

The organizational position of the project creator determines whether regular participants must request approval before extending the project deadline.

### 2.4 User Search

- Users must be able to search for employees within their own department.
- Users must be able to search for employees across departments.
- Cross-department collaboration must be supported.
- Employee search and employee schedule viewing are separate permissions.
- Searching for an employee does not automatically grant access to their calendar.

### 2.5 Cross-Department Schedule Visibility

Organizational schedule viewing is available only to managers, including for schedules in their own department. Managers can select one other user, whether an employee or a manager. The selected schedule includes Personal Projects the user owns and Team Projects the user owns or currently participates in as an accepted participant. Employees retain their existing access to their own projects and shared projects they participate in.

Managers in the selected user's department can view project titles, dates, descriptions, and full deadline extension history, including reasons and statuses. Department matching uses the stored department values.

Managers may also view schedules across departments for collaboration planning.

Visible information is limited to:

- Project name.
- Start date.
- Deadline.

This applies to both Personal Projects and Team Projects.

Project descriptions, deadline extension reasons, and other detailed project information must not be exposed through general cross-department schedule viewing.

Section 6.6 defines a project-specific exception for currently accepted collaboration participants. Organizational schedule viewing uses a read-only calendar and the same valid date-range policy as My Calendar.

The purpose of this feature is to allow managers to identify employee availability before organizing collaborative tasks.

Schedule viewing does not grant project modification, management, or approval permissions.

## 3. Calendar Management

### 3.1 Calendar Display

- Users must be able to navigate between calendar months.
- The Today button must return to the current month without selecting a date.
- The current date must be marked with a circle around the date number only. Cell background highlighting is reserved for explicit user selection. Initial calendar access must leave all dates unselected.
- Users must be able to view their Personal Projects, Team Projects they own, and Team Projects they have accepted invitations to.
- Display projects as continuous bars covering both endpoints of their scheduled date range. Split bars at week boundaries and clip them to the visible month. Show one title per weekly segment.
- Give Team Projects priority over Personal Projects. Within each type, prioritize longer project durations, then ascending project IDs.
- Show at most three project lanes per week. Show a `+N more` control for dates with hidden projects, where `N` counts the hidden projects on that date. The control opens the full daily project list in display-priority order.

**Implemented in DOT-10.** The calendar fetches authorized projects on initial access, shows a newly created local project immediately, and fetches updated data on browser refresh. Automatic updates across connected users are planned under DOT-26 (Section 3.4).

### 3.2 Date Selection

- Users must be able to select a single date or a range of dates.
- Clicking empty space on any date, including a date with existing projects, opens project creation for that date. Clicking a project bar opens its details. Clicking `+N more` opens the full daily project list.
- The hover `+` opens project creation on every displayed date, including occupied dates and today.
- Dragging forward or backward across dates selects a creation range. Releasing a valid selection opens the creation modal with the earlier date as Start Date and the later date as End Date. Existing project bars must not block a drag that starts on a date background.
- Both Start Date and End Date must be editable in the creation modal, including when the modal opens from a single date. Same-day projects are allowed.
- Scheduling is date-based rather than time-based.
- Hourly and minute-based scheduling are outside the project scope.
- The start date must not be later than the deadline.

**Implemented in DOT-21.** A drag that starts on a date background selects a new creation range. A drag that starts on an eligible project bar reschedules that project under Section 5.4. A project bar click opens details. The original target determines the drag action. Rescheduling does not open project creation, the daily list, or project details. Ineligible bars do not start either drag action.

### 3.3 Project Status and Deadline Warnings

- Completed projects must be distinguishable from incomplete projects.
- Incomplete projects must display a flashing visual warning within their scheduled calendar area starting one calendar day before the deadline.
- The warning remains active through the deadline date while the project remains incomplete.
- Incomplete projects that have passed their deadlines must be displayed as overdue.
- Completed projects must not display deadline or overdue warnings.
- Use a steady warning when the user has enabled reduced motion.

Deadline warnings and overdue conditions must be calculated using the current date, project deadline, and completion status.

### 3.4 Real-Time Synchronization

Real-time synchronization is a mandatory MVP requirement planned under DOT-26. Connected, authorized users must receive project edits, deadline changes, completion, deletion, invitation and membership changes, and notifications and unread counts automatically.

- Authenticate connections and deliver events and project data only to authorized recipients.
- Handle connection loss, reconnect, and recover the latest data without requiring a manual refresh.
- Reuse the existing REST APIs and repository logic. Preserve initial calendar retrieval and manual refresh.
- Evaluate Server-Sent Events (SSE) as the preferred approach before choosing the implementation. Periodic polling must not be the primary synchronization mechanism.

### 3.5 Personal Calendar Colors

- My Calendar uses a distinct default color for Personal Projects and Team Projects.
- An owner or currently accepted participant may choose a preset or custom HEX color for an individual project. Show the color in a live calendar preview before saving it.
- Color preferences are private to the current user and must not change shared project data, other users' calendars, Employee Schedules, or business notifications.
- Resetting a preference restores the project-type default by deleting the user's preference.
- Preferences may be changed on completed projects. After participant removal or withdrawal, keep the preference private and inaccessible until that user is accepted again.

## 4. Project Management

### 4.1 Project Information

A project contains:

- Project name.
- Project description.
- Start date.
- Deadline.
- Project owner.
- Completion status.

The project owner is represented by the existing `leader_id` relationship.

Project completion is represented by `is_completed`.

New projects are incomplete by default.

### 4.2 Project Types

There are two project types:

- Personal Project.
- Team Project.

A project created without member invitations is classified as a Personal Project.

A project created with member invitations is classified as a Team Project.

Project types are determined during creation.

The organizational position of the creator or invited participants does not determine the project type.

- Personal Projects cannot be converted into Team Projects.
- Team Projects cannot be converted into Personal Projects.
- If collaboration becomes necessary for a Personal Project, the user must create a separate Team Project.
- A Team Project remains a Team Project even if all invitations are rejected or cancelled.
- A Team Project remains a Team Project if all regular participants leave and only the owner remains.

Existing collaboration request records must be retained when their participation or invitation status changes.

Project classification should use the existing collaboration request history rather than introducing a separate project type column.

### 4.3 Project Ownership

The user who creates a project becomes its owner.

Project ownership remains unchanged throughout the lifetime of the project.

The project owner has general management authority over the project regardless of organizational position or department.

Completed-project restrictions apply regardless of the owner's position or permissions (Section 9.1).

Regular participants may directly extend deadlines only when the Team Project was created by an employee, as defined in Section 8.

This exception does not grant other project management permissions.

- Project ownership cannot be transferred.
- Regular participants cannot become the owner of an existing project.
- If the owner no longer wishes to manage the project, the owner must delete it.
- Another user may create a new project if the work needs to continue.

A newly created project is independent of the deleted project.

Existing participants and deadline extension history are not automatically transferred to a new project.

### 4.4 Project Ownership Examples

The following examples illustrate project ownership and deadline extension procedures:

**Example 1: Manager-created Team Project**

A manager creates a project and invites employees to perform department-level work.

- The manager is the project owner.
- The owner manages the project.
- Regular participants must submit deadline extension requests.
- The project owner approves or rejects those requests.
- An extension reason is mandatory.

**Example 2: Employee-created Team Project**

An employee creates a project and invites a designer to assist with UI development.

- The employee is the project owner.
- The owner manages the project.
- Both the owner and accepted participants can directly extend the deadline.
- No approval is required.
- An extension reason is mandatory.

**Example 3: Employee invites a manager**

An employee creates a project and invites a manager for assistance.

- The employee remains the project owner.
- The manager is a regular participant.
- Both users can directly extend the deadline with a reason.
- The manager does not receive additional project management permissions.

**Example 4: Manager invites other managers**

A manager creates a project and invites other managers.

- Only the creator has project management authority.
- Other managers are regular participants.
- Regular participants must submit deadline extension requests.
- Only the project owner can approve or reject those requests.

These examples do not represent additional project types.

All examples follow the same Personal Project and Team Project classification rules.

## 5. Personal Projects

### 5.1 Personal Project Ownership

The creator of a Personal Project is its owner.

Personal Project permissions are independent of the owner's organizational position.

Both managers and employees have the same permissions over their own Personal Projects.

### 5.2 Personal Project Permissions

The owner can:

- View the project.
- Modify the project name.
- Modify the project description.
- Modify the start date.
- Modify the deadline, subject to the extension rules in Sections 5.3 and 8.
- Mark the project as completed.
- Delete the project.

Personal Projects do not support member invitations.

Completed Personal Projects are subject to Section 9.1.

### 5.3 Personal Project Deadline Changes

- The owner can extend the deadline directly.
- A reason is required when extending the deadline.
- No extension request or approval is required.
- The updated deadline takes effect immediately.
- The extension reason must be retained using the existing deadline extension structure.
- The owner's department manager may view the schedule and extension reason but does not approve or reject the change.

Personal Project owners remain responsible for managing their own schedules.

Moving an incomplete single-day Personal Project under Section 5.4 is rescheduling and does not use the deadline extension workflow.

### 5.4 Single-Day Personal Project Rescheduling

The following rules apply to rescheduling:

- Only the owner may drag and drop an incomplete single-day Personal Project to a different date.
- Update the start date and deadline together to the destination date.
- Do not require a reason or a confirmation dialog. Do not create a deadline extension history record.
- Restore the original date if the API request fails.
- Prevent drag-and-drop rescheduling of multi-day Personal Projects, Team Projects, and completed projects.
- Enforce eligibility on the backend and follow the click and drag rules in Section 3.2.

## 6. Team Projects

### 6.1 Team Project Ownership

The creator of a Team Project becomes its permanent owner.

A Team Project may include employees and managers from the same department or different departments.

All accepted participants share the same project record.

Separate project records must not be created for individual participants.

General project management permissions are independent of organizational position.

Deadline extension procedures depend on the organizational position of the project creator.

### 6.2 Project Owner Permissions

The owner of a Team Project can:

- View the project.
- Modify the project name.
- Modify the project description.
- Modify the start date.
- Modify the deadline directly, subject to the extension rules in Section 8.
- Mark the project as completed.
- Invite other users.
- Cancel pending invitations.
- Remove project participants.
- Delete the project.

A reason is required when extending the deadline.

The project owner does not require approval from another user to extend the deadline.

For Team Projects created by managers, the owner can also approve or reject deadline extension requests submitted by regular participants.

For Team Projects created by employees, deadline extension approval is not required.

Completed Team Projects are subject to Section 9.1.

### 6.3 Regular Project Participants

Accepted participants who do not own the project can:

- View the project.
- View the shared schedule.
- Voluntarily leave the project.
- Extend or request an extension of the deadline according to the project creator's organizational position.

Regular participants cannot:

- Modify the project name.
- Modify the project description.
- Modify the start date.
- Approve or reject deadline extension requests.
- Mark the project as completed.
- Invite other users.
- Cancel invitations.
- Remove other participants.
- Delete the shared project.

Deadline extension permissions are defined in Sections 6.4, 6.5, and 8.

Accepted participants cannot extend or request a deadline extension for a completed project.

The organizational position of a regular participant does not grant additional project management permissions.

The project leader and currently accepted participants may view the current Team Project roster, including for completed projects. The roster identifies the leader separately from accepted members and contains only each user's identifier, name, department, and position. It does not include email addresses, pending invitations, or invitation history. Pending invitees and users whose participation was removed or withdrawn cannot access the roster.

`GET /projects/{project_id}/team` returns separate `leader` and `members` objects with these fields. Unauthorized and nonexistent projects both return `404`. This roster read does not grant project management permissions or expose the owner-only collaboration history.

### 6.4 Manager-Created Team Projects

A Team Project created by a manager represents manager-organized collaborative work.

- The project owner can directly extend the deadline.
- Regular participants cannot directly extend the deadline.
- Regular participants must submit deadline extension requests.
- Only the project owner can approve or reject extension requests.
- An extension reason is mandatory for both direct extensions and extension requests.

These rules apply to all regular participants, including other managers.

No separate approval authority is assigned to other department managers.

### 6.5 Employee-Created Team Projects

A Team Project created by an employee represents collaborative work organized by an individual employee.

- The project owner can directly extend the deadline.
- Accepted participants can directly extend the deadline.
- No deadline extension request is required.
- No approval or rejection process is required.
- An extension reason is mandatory.
- The updated deadline takes effect immediately.
- The updated deadline must be reflected on all participants' calendars.
- Affected users must receive a schedule change notification.

These rules apply to all accepted participants, including managers.

Direct deadline extension permission does not grant other project management permissions.

### 6.6 Cross-Department Collaboration

Team Projects support collaboration within and across departments.

A manager may view the description and full deadline extension history of a Team Project with a currently accepted participant from the manager's department, regardless of the department of the user whose schedule is being viewed. History includes reasons and all statuses, including pending, applied, approved, rejected, withdrawn, superseded, and closed.

Pending, rejected, cancelled, removed, and withdrawn memberships grant no additional visibility. When no qualifying accepted participant remains, collaboration-based details become unavailable. Any independently authorized access is preserved.

This visibility does not grant project management or deadline approval permissions.

Participation from multiple departments must not create separate approval processes.

For Manager-Created Team Projects, only the project owner can approve or reject deadline extension requests.

For Employee-Created Team Projects, no approval process is required.

General cross-department employee schedule viewing remains subject to the limited visibility rules defined in Section 2.5.

## 7. Project Invitations

### 7.1 Sending Invitations

- Team Project owners can invite other registered users.
- Invitations may be sent to employees or managers within the same department or across departments.
- A user must not receive multiple pending invitations for the same project.
- Existing accepted participants must not receive duplicate invitations.
- A user who previously rejected an invitation may be invited again.
- A user whose previous invitation was cancelled may be invited again.
- An invitation notification must be generated for the invited user.

### 7.2 Invitation Responses

Users must be able to accept or reject invitations.

When an invitation is accepted:

- The user becomes a project participant.
- The existing Team Project appears on the user's calendar.
- The user shares the existing project record with other participants.
- The project owner receives an acceptance notification.

When an invitation is rejected:

- The user does not become a project participant.
- The project does not appear on the user's calendar.
- The project owner receives a rejection notification.
- The project owner may invite the user again.

Pending, rejected, or cancelled invitations must not display the project on the invited user's personal calendar.

### 7.3 Invitation Cancellation

- The project owner can cancel a pending invitation.
- A cancelled invitation must no longer be available for acceptance.
- Cancelling an invitation must not delete the project.
- The project owner may send a new invitation to the same user.
- Invitation history must be retained.

### 7.4 Participant Removal

- The project owner can remove accepted participants.
- A removed participant must lose access granted through project participation.
- The project must no longer appear on the removed participant's personal calendar.
- Removing a participant must not delete the shared project.
- Removing all regular participants must not change the project type.
- Existing collaboration request history must be retained. Set the accepted membership to `removed`.
- In the same transaction, set that participant's pending deadline extension requests for the project to `withdrawn`. Retain the requests. Withdrawn requests cannot be approved, including after the participant rejoins.
- Owners may re-invite removed or withdrawn participants using a new invitation record. Historical records remain unchanged, and duplicate pending or accepted memberships remain prohibited.
- Completed projects do not allow participant removal.

## 8. Deadline Extension Management

### 8.1 General Rules

Only incomplete projects are eligible for deadline extensions or extension requests. A completed project cannot receive a deadline change through approval of a pending request.

Single-day Personal Project rescheduling under Section 5.4 is separate from deadline extension and does not require a reason or an extension history record. Existing extension rules continue to apply to multi-day Personal Projects and Team Projects.

A reason is mandatory for every deadline extension, regardless of:

- Project type.
- Project owner's organizational position.
- Requester's organizational position.
- Whether approval is required.

Deadline extension history must be retained using the existing `deadline_extensions` table.

- The requested date must be later than the current deadline and on or after the start date when present. Projects without a current deadline cannot be extended.
- Determine the workflow using the owner's current organizational position.
- Reject duplicate pending submissions by the same user for the same project, requested date, and trimmed reason. Distinct pending requests are allowed.
- When a deadline change is applied, mark pending requests at or before the new date `superseded` in the same transaction. Keep requests for later dates pending.
- Direct changes are recorded as `applied`. A pending request can become `approved`, `rejected`, `withdrawn`, `superseded`, or `closed`. Terminal requests remain ineligible for further decisions.
- Actual Team Project start-date changes and direct or approved deadline extensions notify the owner, current accepted participants, and the actor, with one schedule-change notification per recipient. An approved requester receives the approval notification in place of the schedule-change notification. Personal Project schedule changes, unchanged dates, title or description edits, completion, invitation cancellation, participant removal or withdrawal, and automatic `superseded` and `closed` transitions generate no additional persistent notifications.

The deadline extension procedure is determined by the project type, project owner's organizational position, and the acting user's relationship to the project.

### 8.2 Personal Project Deadline Extensions

Personal Project owners can extend their deadlines directly.

- No extension request is required.
- No approval is required.
- An extension reason is mandatory.
- The updated deadline takes effect immediately.
- The extension history must be retained.

These rules apply equally to employees and managers.

### 8.3 Manager-Created Team Project Deadline Extensions

The project owner can extend the deadline directly with a mandatory reason.

Accepted participants must submit deadline extension requests.

An extension request must include:

- The requested deadline.
- The reason for the extension.

The existing deadline remains unchanged while an extension request is pending.

A notification must be generated for the project owner.

Only the project owner can approve or reject the request.

Other managers cannot approve or reject the request, even if they belong to the same department or participate in the project.

### 8.4 Employee-Created Team Project Deadline Extensions

The project owner and all accepted participants can directly extend the deadline.

- An extension reason is mandatory.
- No extension request is required.
- No approval is required.
- The updated deadline takes effect immediately.
- The extension history must be retained.
- The updated deadline must be reflected on all participants' calendars.
- Affected users must receive a schedule change notification.

The organizational position of the acting participant does not affect this permission.

### 8.5 Approval and Rejection

Approval and rejection apply only to pending requests from current accepted participants in Manager-Created Team Projects. Approval requires the deadline the owner observed to match the current deadline and the requested date to remain valid.

When an extension request is approved:

- The project deadline is updated.
- The updated deadline is reflected on all participants' calendars.
- The extension reason and approval status are retained.
- The requester receives an approval notification.
- Affected users receive a schedule change notification.

When an extension request is rejected:

- The existing deadline remains unchanged.
- The rejection status is retained.
- The requester receives a rejection notification.

### 8.6 Direct Deadline Extension History

Direct deadline extensions must be recorded using the existing deadline extension structure.

The recorded information must identify:

- The related project.
- The user who extended the deadline.
- The updated deadline.
- The extension reason.
- The applicable extension status.

Direct deadline extensions must not create pending approval requests.

The existing deadline extension status structure should be reused where appropriate.

### 8.7 Deadline Extension Permission Summary

| Permission | Personal Project | Manager-Created Team Project | Employee-Created Team Project |
|---|---|---|---|
| Owner direct extension | Allowed | Allowed | Allowed |
| Participant direct extension | Not applicable | Not allowed | Allowed |
| Participant extension request | Not applicable | Required | Not required |
| Approval or rejection | Not required | Project owner only | Not required |
| Extension reason | Required | Required | Required |
| Extension history | Required | Required | Required |

## 9. Project Completion, Deletion, and Withdrawal

### 9.1 Project Completion

DOT-10 displays completion status. DOT-21 implements completion and the read-only restrictions below. DOT-22 must enforce the same restrictions when handling deadline extensions.

- Only the project owner can mark a project as completed.
- Regular Team Project participants cannot complete the shared project.
- Completion status must be reflected on all participants' calendars.
- If both scheduled dates are present and valid, completion before the start date sets the deadline to the start date. Completion on or after the start date and before the deadline sets it to the current calendar date in the completing browser’s IANA timezone. The server derives that date from its own clock and uses UTC when no timezone is supplied. Completion on or after the deadline preserves it. Legacy missing dates remain unchanged.
- Completion closes all pending extension requests in the same transaction. It creates no extension history or persistent completion notification.
- Completed projects must not display deadline or overdue warnings.
- Completed projects remain available for read-only viewing by authorized users. Only the owner can delete a completed project.
- Prevent editing, rescheduling, deadline extensions, and reopening completed projects. Enforce these restrictions on the frontend and backend.

### 9.2 Project Deletion

- Only the project owner can delete the project.
- Deleting a Personal Project removes it from the owner's calendar.
- Deleting a Team Project removes it from all participants' calendars.
- A cancelled project may be deleted by its owner.
- Deleted projects must no longer be accessible through their previous invitations or participation records.
- Related collaboration requests and deadline extension records must be removed according to the database relationships.

When a Team Project is deleted:

- Accepted participants must receive a project deletion notification.
- The notification must contain the deleted project's name.
- The deletion notification must remain available after the project has been deleted.
- The notification must not require the deleted project record to remain accessible.

### 9.3 Participant Withdrawal

- Accepted regular participants can voluntarily leave an incomplete Team Project. Set the membership to `withdrawn` and apply the pending deadline request and history rules in Section 7.4 in the same transaction.
- Leaving a project removes it from the departing participant's personal calendar.
- The project remains available to the owner and other participants.
- A regular participant leaving a project must not delete the shared project.
- Existing collaboration request history must be retained.
- If all regular participants leave, the project remains a Team Project as long as the owner remains.

### 9.4 Owner Withdrawal

The project owner cannot leave a Team Project while keeping the project active.

If the owner no longer wishes to manage the project, the owner must delete it.

Project deletion notifications must be sent to affected participants.

Another user may create a new project if necessary.

Ownership transfer is not supported.

## 10. Notifications

### 10.1 Unified Notification Inbox

The application must provide a single notification inbox.

All supported notification types must be displayed within the same inbox.

Separate inboxes for invitations, deadline extension requests, and schedule changes are not required.

The inbox is intended for project-related notifications, not real-time messaging or chat.

### 10.2 Notification Events

Supported notification events include:

- Project invitations.
- Invitation acceptance.
- Invitation rejection.
- Project schedule changes.
- Deadline extension requests.
- Deadline extension approval.
- Deadline extension rejection.
- Project deletion.

Deadline extension request, approval, and rejection notifications apply only to Manager-Created Team Projects.

Team Project schedule-change notifications preserve the project title, actor, changed date field, previous date, and new date. Later project changes do not overwrite these details. Recipient eligibility follows Section 8.1 and excludes organizational viewers who have no eligible project relationship.

Notifications must be generated for the relevant recipients.

Each recipient must have an independent notification record.

### 10.3 Notification Information

Each notification contains:

- Notification identifier.
- Recipient user identifier.
- Related project identifier, when available.
- Notification type.
- Notification content.
- Creation date and time.
- Read status.

Notification content must provide enough information for the recipient to understand the event.

Notifications must be displayed in chronological order, with the newest notifications appearing first.

### 10.4 Unread Notifications

- Notifications must support read and unread states.
- New notifications must be unread by default.
- Users must be able to identify unread notifications.
- Users must be able to mark their notifications as read.
- The application must display the number of unread notifications.
- The unread notification count must reflect the current notification read states.
- Opening an individual notification marks it as read. Opening the inbox does not mark all notifications as read. The inbox has no mark-unread or bulk read operation. Read state is independent of invitation and deadline request status.

The in-panel detail uses the exact linked request and current server authorization. Only an active, actionable invitation or deadline extension request exposes decision controls. Users process incoming requests in the sidebar notification panel. The panel uses existing request APIs to expose eligible requests even if no notification is linked. Outgoing invitation management and extension submissions remain in project details. A successful decision leaves its linked action notification read. Pending extension periods use the current deadline and requested deadline in calendar days. Processed requests show the submission-time period only when the original deadline is recorded.

Example:

- New 1
- New 2
- New 3

### 10.5 Notification Persistence

Notifications must be stored independently from collaboration request and deadline extension read states.

Deleting a project must not automatically delete its notifications.

The related project identifier must support a null value after project deletion.

Notification content must remain readable even when the related project no longer exists.

The backend must enforce notification ownership so users cannot read or modify another user's notifications. A notification grants no project permission. Legacy notifications without request links remain readable and non-actionable.

Eligible notification writes and the associated business operation commit together. Recipient-scoped live updates are published after a successful commit. The inbox and open detail recover the latest authorized state on connection and reconnection.

## 11. Future Features

The following features are outside the current core implementation scope:

- Department-level calendar filtering.
- Organization-wide calendar viewing for authorized management users.

These features are separate from the limited cross-department schedule viewing required for collaboration planning.

These features must not be implemented without an approved Jira issue.

## 12. Scope Restrictions

DoTogether is a calendar-based to-do list application.

Do not introduce comprehensive project management features without explicit approval.

The following features are outside the current scope:

- Real-time chat.
- Hourly or minute-based scheduling.
- Manual conversion between Personal Projects and Team Projects.
- Project ownership transfer.
- Department-level approval workflows involving managers other than the project owner.
- Multi-level approval workflows.
- Complex organizational hierarchy management.
- Complex project management workflows.

Manager-Created Team Projects and Employee-Created Team Projects are not separate database project types.

They are Team Projects with different deadline extension procedures.

Documented features do not automatically authorize implementation.

Implementation must follow the approved Jira issue and its acceptance criteria.

## 13. Database Design Reference

The approved database design consists of six tables:

- `users`
- `projects`
- `collaboration_requests`
- `deadline_extensions`
- `notifications`
- `project_preferences`

### 13.1 Users

The users table stores:

- User identifier.
- Email.
- Password hash.
- Name.
- Department.
- Organizational position.

The department is required.

Organizational position is represented by `position` and must support only `employee` and `manager`.

The project creator's organizational position determines the deadline extension procedure for Team Projects.

Organizational position must not override project ownership or grant unrelated project management permissions.

Organizational position changes after registration are outside the current implementation scope.

### 13.2 Projects

The projects table stores:

- Project identifier.
- Project owner identifier.
- Project title.
- Project description.
- Start date.
- Deadline.
- Completion status.

The existing `leader_id` identifies the permanent project owner.

General project management authority must be determined using `leader_id`.

Deadline extension procedures must be determined using the project type and the project owner's organizational position.

The `is_completed` field represents project completion and defaults to false.

### 13.3 Collaboration Requests

The collaboration requests table manages:

- Project invitations.
- Invitation responses.
- Accepted project participation.
- Invitation cancellation.
- Participant removal and withdrawal.
- Collaboration request history.

Existing status and role fields must be reviewed and reused where appropriate.

The existing role field must not override the project ownership, participation, or deadline extension rules defined in this document.

Invitation and participation status changes must not unnecessarily delete historical records.

Only accepted participants may receive participation-based deadline extension permissions.

### 13.4 Deadline Extensions

The deadline extensions table manages:

- Deadline extension requests.
- Requested deadlines.
- Extension reasons.
- Approval and rejection statuses.
- Direct deadline extension history.

The existing `user_id` identifies the user requesting or performing the deadline extension.

Requested deadlines and extension reasons must be validated.

Pending extension requests apply only to regular participants in Manager-Created Team Projects.

Direct extensions must be recorded without requiring a pending approval process.

Approval authority, when required, belongs exclusively to the related project's owner.

A separate approver relationship is not required for the current approval workflow.

### 13.5 Notifications

The notifications table contains:

- `id`
- `user_id`
- `project_id`
- `is_read`
- `type`
- `created_at`
- `info`
- `collaboration_request_id`
- `deadline_extension_id`
- `event_data`

The `user_id` identifies the notification recipient.

The `project_id` identifies the related project and must support `ON DELETE SET NULL`.

The `is_read` field defaults to false.

The `info` field stores readable content independently of project records. Nullable `event_data` stores structured event snapshots. A notification may link to at most one request through the nullable collaboration or deadline extension foreign keys. Both use `ON DELETE SET NULL`. Existing notifications remain unlinked.

### 13.6 Project Preferences

Only a project owner or current accepted participant can set a private My Calendar color, including on a completed project. The composite key is `(user_id, project_id)`, both foreign keys cascade on parent deletion, and `color` stores validated canonical `#RRGGBB`. Default colors use no preference row. Reset deletes the user's row.

Removal and withdrawal hide the preference. A later acceptance restores the saved choice. Color changes never alter shared project fields, appear in Employee Schedules, or generate business notifications. Committed changes refresh the affected user's active sessions through existing SSE.

### 13.7 Database Restrictions

The approved ERD is the reference for database structure.

Physical table and column names must remain consistent with the SQLAlchemy models and approved database schema.

Existing tables, columns, and relationships must be reused whenever appropriate.

Do not introduce additional tables or columns without explicit approval.

Do not modify database relationships or constraints without approval.

## 14. Data Integrity and Authorization

- Project participants must share a single project record.
- Project ownership must remain unchanged after creation.
- Duplicate pending invitations must be prevented.
- Existing accepted participants must not receive duplicate invitations.
- Re-invitations after rejection or cancellation must be supported.
- Collaboration request history must be preserved while the related project exists.
- Project ownership and organizational position must remain separate.
- General project management permissions must belong to the project owner.
- Personal Project owners can directly extend their deadlines regardless of organizational position.
- Manager-Created Team Project participants must request approval before extending deadlines.
- Employee-Created Team Project participants can directly extend deadlines without approval.
- Every deadline extension must include a reason.
- Only the owner of an incomplete single-day Personal Project may reschedule it under Section 5.4. This action requires no extension reason or history record.
- Completed-project restrictions must be enforced on the frontend and backend as defined in Section 9.1.
- Only the owner of a Manager-Created Team Project can approve or reject extension requests.
- Regular participants must not receive additional management authority based on their organizational position.
- Project-specific permissions must be enforced on the backend.
- Shared project changes must remain consistent across authorized participants' calendars. Automatic delivery is required for the MVP under Section 3.4.
- Unauthorized users must not modify or delete projects.
- Cross-department schedule viewing must be restricted to authorized managers.
- Cross-department schedule viewing must expose only the permitted project information.
- Schedule viewing must not automatically grant project management permissions.
- Notifications must be accessible only to their recipients.
- Project deletion notifications must remain available after project deletion.
- Related database operations must maintain data consistency.

## 15. Technical Implementation Considerations

This document defines functional requirements and business rules.

The approved ERD defines the database structure.

Implementation must prioritize existing tables, columns, and relationships.

The following technical details must be reviewed when implementing the relevant approved Jira issues:

- Shared dark visual styling, responsive authenticated navigation, accessible keyboard controls, and reduced-motion behavior for the branded authentication introduction.
- Private per-user project color preferences, HEX validation, default colors without preference rows, authorization on reads and writes, and post-commit same-account synchronization.
- A notification popover that preserves the mounted calendar and uses existing notification, collaboration, project, deadline-history, and SSE behavior to present all actionable incoming requests.

- Invitation and participation status management.
- Duplicate invitation prevention.
- Project type persistence.
- Owner-based project authorization.
- Single-day Personal Project rescheduling eligibility, atomic date updates, and restoration on API failure.
- Completed-project restrictions in the UI and API.
- Deadline extension permissions based on the project creator's organizational position.
- Direct deadline extension history.
- Deadline extension request and approval handling.
- Shared deadline updates.
- Real-time synchronization transport evaluation, recipient authorization, reconnection, and data recovery.
- Notification generation and read-state management.
- Notification persistence after project deletion.
- Database constraints and transaction handling.
- Input validation and error handling.
- Authentication and authorization.
- Relevant edge cases and automated tests.

Review the existing database structure and implementation before proposing changes.

Do not independently introduce additional business rules or database structures.

If implementation reveals an unresolved requirement, report it and request clarification before proceeding.

## 16. Development Reference

Development procedures, coding standards, Git restrictions, testing requirements, and AI coding agent instructions are defined in `AGENTS.md`.

Functional requirements and business rules are defined in `docs/REQUIREMENTS.md`.

The approved ERD defines the database design.

Jira defines the scope and acceptance criteria of individual implementation tasks.

All implementation work must follow the approved requirements, database design, and development guidelines.
