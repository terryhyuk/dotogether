import { useLayoutEffect, useRef, useState, type FormEvent } from "react"
import type { ScheduledProject } from "../calendarLayout"
import CalendarModal from "./CalendarModal"
import { leaveProject } from "../repositories/invitations"
import { deleteProject, updateProject, type CalendarProject, type UpdateProjectRequest } from "../repositories/projects"
import ProjectDeadlines from "./ProjectDeadlines"
import ProjectInvitations from "./ProjectInvitations"

interface CalendarProjectDialogProps {
    date?: string
    projects: ScheduledProject[]
    details?: ScheduledProject
    invitationVersion: number
    deadlineVersion: number
    onProject: (id: number) => void
    onBack?: () => void
    onClose: () => void
    onProjectRemoved: (id: number) => void
    onRefreshProjects: () => void
}

function CalendarProjectDialog({ date, projects, details, invitationVersion, deadlineVersion, onProject, onBack, onClose, onProjectRemoved, onRefreshProjects }: CalendarProjectDialogProps) {
    const heading = useRef<HTMLHeadingElement>(null)
    const projectId = details?.project.id
    const inFlight = useRef(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState("")
    const [editing, setEditing] = useState<CalendarProject | null>(null)

    async function perform(action: () => Promise<void>, fallback: string) {
        if (inFlight.current) return
        inFlight.current = true
        setSaving(true)
        setError("")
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
        if (!editing) return
        const form = new FormData(event.currentTarget)
        const title = String(form.get("title") ?? "").trim()
        const description = String(form.get("description") ?? "")
        const start = String(form.get("start_date") ?? "")
        const update: UpdateProjectRequest = {
            ...(title !== editing.title && { title }),
            ...(description !== (editing.description ?? "") && { description: description || null }),
            ...(start !== (editing.start_date ?? "") && { start_date: start }),
        }
        if (!Object.keys(update).length) {
            setEditing(null)
            return
        }
        const id = editing.id
        void perform(async () => {
            await updateProject(id, update)
            setEditing(null)
            onRefreshProjects()
        }, "Could not save the project.")
    }

    useLayoutEffect(() => {
        heading.current?.focus()
    }, [date, projectId])

    return (
        <CalendarModal titleId="calendar-project-dialog-title" onClose={onClose}>
            <h2 id="calendar-project-dialog-title" tabIndex={-1} ref={heading}>
                {details ? details.project.title : `Projects for ${date}`}
            </h2>
            {details ? (
                <>
                    <p>{details.project.project_type === "team" ? "Team" : "Personal"}{details.status && ` · ${details.status}`}</p>
                    <dl>
                        <dt>Start Date</dt>
                        <dd><time dateTime={details.start}>{details.start}</time></dd>
                        <dt>End Date</dt>
                        <dd><time dateTime={details.end}>{details.end}</time></dd>
                    </dl>
                    {details.project.description && <p>{details.project.description}</p>}
                    <ProjectDeadlines project={details.project} version={deadlineVersion} onRefreshProjects={onRefreshProjects} />
                    {details.project.is_owner && !details.project.is_completed && (
                        editing ? (
                            <form onSubmit={save}>
                                <fieldset disabled={saving}>
                                    <label>Project Name <input name="title" required maxLength={200} defaultValue={editing.title} /></label>
                                    <label>Description <textarea name="description" defaultValue={editing.description ?? ""} /></label>
                                    <label>Start Date <input name="start_date" type="date" required={editing.start_date !== null}
                                        max={details.project.due_date ?? undefined} defaultValue={editing.start_date ?? ""} /></label>
                                    <button type="submit">Save changes</button>
                                    <button type="button" onClick={() => setEditing(null)}>Cancel editing</button>
                                </fieldset>
                            </form>
                        ) : (
                            <>
                                <button type="button" disabled={saving} onClick={() => { setError(""); setEditing(details.project) }}>Edit project</button>
                                <button type="button" disabled={saving} onClick={() => void perform(async () => {
                                    await updateProject(details.project.id, {
                                        is_completed: true,
                                        completion_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                                    })
                                    onRefreshProjects()
                                }, "Could not complete the project.")}>Mark complete</button>
                            </>
                        )
                    )}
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
                    {error && <p role="alert">{error}</p>}
                    {details.project.can_manage_invitations && (
                        <ProjectInvitations key={details.project.id} projectId={details.project.id} version={invitationVersion} />
                    )}
                </>
            ) : (
                <ul className="calendar-daily-projects">
                    {projects.map(({ project, status }) => (
                        <li key={project.id}>
                            <button type="button" onClick={() => onProject(project.id)}>
                                {project.title}
                            </button>
                            <small>{project.project_type === "team" ? "Team" : "Personal"}{status && ` · ${status}`}</small>
                        </li>
                    ))}
                </ul>
            )}
            {onBack && <button type="button" onClick={onBack}>Back to projects</button>}
            <button type="button" onClick={onClose}>Close</button>
        </CalendarModal>
    )
}

export default CalendarProjectDialog
