import { useRef, useState, type CSSProperties, type FormEvent } from "react"
import type { ScheduledProject } from "../calendarLayout"
import CalendarModal from "./CalendarModal"
import ProjectColorPicker from "./ProjectColorPicker"
import ProjectColorPreview from "./ProjectColorPreview"
import { defaultProjectColors, isProjectColor } from "../projectColors"
import { leaveProject } from "../repositories/invitations"
import { deleteProject, updateProject, updateProjectPreference, type CalendarProject, type UpdateProjectRequest } from "../repositories/projects"
import ProjectDeadlines from "./ProjectDeadlines"
import ProjectInvitations from "./ProjectInvitations"

interface CalendarProjectDialogProps {
    date?: string
    projects: ScheduledProject[]
    details?: ScheduledProject
    deadlineVersion: number
    rosterVersion: number
    currentUserId: number | null
    onProject: (id: number) => void
    onAddProject?: () => void
    onBack?: () => void
    onClose: () => void
    onProjectRemoved: (id: number) => void
    onRefreshProjects: () => void
}

type ProjectEditDraft = Pick<CalendarProject, "id" | "title" | "description" | "start_date">

function CalendarProjectDialog({ date, projects, details, deadlineVersion, rosterVersion, currentUserId, onProject, onAddProject, onBack, onClose, onProjectRemoved, onRefreshProjects }: CalendarProjectDialogProps) {
    const projectId = details?.project.id
    const inFlight = useRef(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState("")
    const [draftColor, setDraftColor] = useState<string | null | undefined>(undefined)
    const [feedback, setFeedback] = useState("")
    const [editing, setEditing] = useState<ProjectEditDraft | null>(null)
    const [deadlineDraft, setDeadlineDraft] = useState<{ projectId: number; baseline: string | null; value: string } | null>(null)
    const projectDueDate = details?.project.due_date ?? null
    const requestedDate = deadlineDraft && deadlineDraft.projectId === projectId && deadlineDraft.baseline === projectDueDate
        ? deadlineDraft.value : projectDueDate ?? ""

    function setRequestedDate(value: string) {
        if (projectId !== undefined) setDeadlineDraft({ projectId, baseline: projectDueDate, value })
    }

    async function perform(action: () => Promise<void>, fallback: string) {
        if (inFlight.current) return
        inFlight.current = true
        setSaving(true)
        setError("")
        setFeedback("")
        try {
            await action()
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : fallback)
            onRefreshProjects()
        } finally {
            inFlight.current = false
            setSaving(false)
        }
    }

    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!editing || !details) return
        const title = editing.title.trim()
        const description = editing.description ?? ""
        const start = editing.start_date ?? ""
        const update: UpdateProjectRequest = {
            ...(title !== details.project.title && { title }),
            ...(description !== (details.project.description ?? "") && { description: description || null }),
            ...(start !== (details.project.start_date ?? "") && { start_date: start }),
        }
        if (!Object.keys(update).length) {
            setEditing(null)
            return
        }
        void perform(async () => {
            await updateProject(editing.id, update)
            setEditing(null)
            setFeedback("Project details saved.")
            onRefreshProjects()
        }, "Could not save the project.")
    }

    const currentColor = details?.project.personal_color ?? null
    const color = draftColor !== undefined ? draftColor : currentColor
    const canEditProject = Boolean(details?.project.is_owner && !details.project.is_completed)
    const canChangeDeadline = Boolean(details && !details.project.is_completed
        && details.project.deadline_extension_mode !== "none" && details.project.due_date)

    function startEditing(project: CalendarProject) {
        setError("")
        setEditing({ id: project.id, title: project.title, description: project.description, start_date: project.start_date })
    }

    function saveColor() {
        if (projectId === undefined) return
        void perform(async () => {
            await updateProjectPreference(projectId, color)
            setDraftColor(undefined)
            setFeedback("Your project color was saved.")
            onRefreshProjects()
        }, "Could not save your project color.")
    }

    return (
        <CalendarModal titleId="calendar-project-dialog-title" busy={saving}
            className={!details ? "calendar-modal--daily" : undefined} onClose={onClose}
            title={details ? details.project.title : (
                <span className="calendar-daily-title">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                        <rect x="3.5" y="5" width="17" height="15" rx="2" />
                        <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9h17" />
                    </svg>
                    <span>
                        <span>{date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "Projects"}</span>
                        <small>{projects.length} {projects.length === 1 ? "project" : "projects"}</small>
                    </span>
                </span>
            )}>
            {details ? (
                <>
                    <p>{details.project.project_type === "team" ? "Team" : "Personal"}{details.status && ` · ${details.status}`}</p>
                    {editing ? (
                        <form className="project-form" onSubmit={save}>
                            <fieldset disabled={saving}>
                                <label className="project-name-field">Project Name
                                    <input required maxLength={200} value={editing.title}
                                        onChange={event => setEditing({ ...editing, title: event.target.value })} />
                                </label>
                                <label className="project-description-field">Description
                                    <textarea value={editing.description ?? ""}
                                        onChange={event => setEditing({ ...editing, description: event.target.value })} />
                                </label>
                                <div className="date-pair">
                                    <label>Start Date
                                        <input type="date" required={editing.start_date !== null}
                                            max={details.project.due_date ?? undefined} value={editing.start_date ?? ""}
                                            onChange={event => setEditing({ ...editing, start_date: event.target.value || null })} />
                                    </label>
                                    <label>End Date
                                        <input type="date" aria-label="End Date" min={details.project.due_date ?? undefined}
                                            disabled={!canChangeDeadline} value={requestedDate}
                                            onChange={event => setRequestedDate(event.target.value)} />
                                    </label>
                                </div>
                            </fieldset>
                            <div className="project-form-actions">
                                <button type="submit" disabled={saving}>Save project details</button>
                                <button type="button" disabled={saving} onClick={() => setEditing(null)}>Done editing</button>
                            </div>
                        </form>
                    ) : (
                        <>
                            <div className="date-pair project-date-pair">
                                <label>Start Date
                                    <input type="date" readOnly value={details.project.start_date ?? ""} />
                                </label>
                                <label>End Date
                                    <input type="date" aria-label="End Date" readOnly={!canChangeDeadline}
                                        min={details.project.due_date ?? undefined} disabled={!canChangeDeadline}
                                        value={requestedDate} onChange={event => setRequestedDate(event.target.value)} />
                                </label>
                            </div>
                            {details.project.description && <p>{details.project.description}</p>}
                            {canEditProject && (
                                <>
                                    <button type="button" disabled={saving} onClick={() => startEditing(details.project)}>Edit Project</button>
                                    <button type="button" disabled={saving} onClick={() => void perform(async () => {
                                        await updateProject(details.project.id, {
                                            is_completed: true,
                                            completion_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                                        })
                                        onRefreshProjects()
                                    }, "Could not complete the project.")}>Mark complete</button>
                                </>
                            )}
                        </>
                    )}
                    <ProjectDeadlines project={details.project} version={deadlineVersion} requestedDate={requestedDate}
                        onRequestedDateChange={setRequestedDate} onRefreshProjects={onRefreshProjects} />
                    <details className="project-section">
                        <summary>Personal appearance</summary>
                        <fieldset disabled={saving}>
                            <ProjectColorPicker color={color} defaultColor={defaultProjectColors[details.project.project_type]}
                                onChange={setDraftColor} />
                            <ProjectColorPreview title={details.project.title} type={details.project.project_type}
                                color={color} onReset={() => setDraftColor(null)} />
                            <button type="button" className="primary" disabled={draftColor === undefined || color === currentColor}
                                onClick={saveColor}>Save my color</button>
                        </fieldset>
                    </details>
                    {details.project.is_owner && (!editing || details.project.is_completed) && (
                        <button type="button" disabled={saving} onClick={() => {
                            if (!window.confirm(`Delete "${details.project.title}"?`)) return
                            void perform(async () => {
                                await deleteProject(details.project.id)
                                onProjectRemoved(details.project.id)
                            }, "Could not delete the project.")
                        }}>Delete project</button>
                    )}
                    {details.project.can_leave_project && !details.project.is_completed && (
                        <button type="button" disabled={saving} onClick={() => void perform(async () => {
                            await leaveProject(details.project.id)
                            onProjectRemoved(details.project.id)
                        }, "Could not leave the project.")}>Leave project</button>
                    )}
                    {feedback && <p role="status" className="success">{feedback}</p>}
                    {error && <p role="alert">{error}</p>}
                    {details.project.project_type === "team" && (
                        <ProjectInvitations key={details.project.id} projectId={details.project.id}
                            version={rosterVersion} currentUserId={currentUserId} isOwner={details.project.is_owner}
                            canManage={details.project.can_manage_invitations} />
                    )}
                </>
            ) : (
                <ul className="calendar-daily-projects">
                    {projects.map(({ project, status }) => {
                        const accent = project.personal_color && isProjectColor(project.personal_color)
                            ? project.personal_color : defaultProjectColors[project.project_type]
                        const pendingReview = project.is_owner && project.pending_deadline_count > 0
                        return (
                            <li key={project.id}>
                                <button type="button" className="calendar-daily-project-card"
                                    style={{ "--project-accent": accent } as CSSProperties}
                                    title={project.title} onClick={() => onProject(project.id)}>
                                    <span className="calendar-daily-accent" aria-hidden="true" />
                                    <span className="calendar-daily-project-main">
                                        <strong>{project.title}</strong>
                                        <span className="calendar-daily-project-meta">
                                            <span>{project.project_type === "team" ? "Team" : "Personal"}</span>
                                            <span aria-hidden="true">·</span>
                                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                                                <rect x="3.5" y="5" width="17" height="15" rx="2" />
                                                <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9h17" />
                                            </svg>
                                            <span>{formatDateRange(project.start_date, project.due_date)}</span>
                                        </span>
                                    </span>
                                    <span className="calendar-daily-statuses" aria-label="Project status">
                                        {status === "Deadline warning" && <span className="calendar-status calendar-status--warning">Deadline warning</span>}
                                        {status === "Overdue" && <span className="calendar-status calendar-status--overdue">Overdue</span>}
                                        {status === "Completed" && <span className="calendar-status calendar-status--completed">Completed</span>}
                                        {pendingReview && <span className="calendar-status calendar-status--pending">Pending review · {project.pending_deadline_count}</span>}
                                    </span>
                                </button>
                            </li>
                        )
                    })}
                </ul>
            )}
            {onBack && <button type="button" onClick={onBack}>Back to projects</button>}
            <footer className={`modal-actions${!details ? " calendar-daily-actions" : ""}`}>
                {!details && <button type="button" className="primary" onClick={onAddProject}>Add Project</button>}
                <button type="button" disabled={saving} onClick={onClose}>Close</button>
            </footer>
        </CalendarModal>
    )
}

function formatDateRange(start: string | null, end: string | null) {
    const format = (value: string | null) => value
        ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
        : "Not set"
    return start === end ? format(start) : `${format(start)} – ${format(end)}`
}

export default CalendarProjectDialog
