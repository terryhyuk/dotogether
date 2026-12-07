import { useLayoutEffect, useRef, useState } from "react"
import type { ScheduledProject } from "../calendarLayout"
import CalendarModal from "./CalendarModal"
import { InvitationRequestError, leaveProject } from "../repositories/invitations"
import ProjectInvitations from "./ProjectInvitations"

interface CalendarProjectDialogProps {
    date?: string
    projects: ScheduledProject[]
    details?: ScheduledProject
    invitationVersion: number
    onProject: (id: number) => void
    onBack?: () => void
    onClose: () => void
    onProjectLeft: (id: number) => void
    onRefreshProjects: () => void
}

function CalendarProjectDialog({ date, projects, details, invitationVersion, onProject, onBack, onClose, onProjectLeft, onRefreshProjects }: CalendarProjectDialogProps) {
    const heading = useRef<HTMLHeadingElement>(null)
    const projectId = details?.project.id
    const leaveInFlight = useRef(false)
    const [leaving, setLeaving] = useState(false)
    const [leaveError, setLeaveError] = useState("")

    async function withdraw(id: number) {
        if (leaveInFlight.current) return
        leaveInFlight.current = true
        setLeaving(true)
        setLeaveError("")
        try {
            await leaveProject(id)
            onProjectLeft(id)
        } catch (failure) {
            setLeaveError(failure instanceof Error ? failure.message : "Could not leave the project.")
            if (failure instanceof InvitationRequestError && (failure.status === 404 || failure.status === 409)) {
                onRefreshProjects()
            }
        } finally {
            leaveInFlight.current = false
            setLeaving(false)
        }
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
                    {details.project.can_leave_project && !details.project.is_completed && (
                        <button type="button" disabled={leaving} onClick={() => void withdraw(details.project.id)}>
                            {leaving ? "Leaving project…" : "Leave project"}
                        </button>
                    )}
                    {leaveError && <p role="alert">{leaveError}</p>}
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
