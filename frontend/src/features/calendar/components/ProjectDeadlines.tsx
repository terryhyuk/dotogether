import { useEffect, useRef, useState, type FormEvent } from "react"
import {
    getDeadlineHistory, submitDeadlineExtension, type DeadlineExtension,
} from "../repositories/deadlines"
import type { CalendarProject } from "../repositories/projects"

interface ProjectDeadlinesProps {
    project: CalendarProject
    version: number
    requestedDate: string
    onRequestedDateChange: (date: string) => void
    onRefreshProjects: () => void
}

const statusLabels: Record<string, string> = {
    pending: "Pending approval",
    applied: "Applied",
    approved: "Approved",
    rejected: "Rejected",
    withdrawn: "Withdrawn",
    superseded: "Superseded",
    closed: "Closed on completion",
}

function ProjectDeadlines({ project, version, requestedDate, onRequestedDateChange, onRefreshProjects }: ProjectDeadlinesProps) {
    const [history, setHistory] = useState<DeadlineExtension[] | null>(null)
    const [loadError, setLoadError] = useState("")
    const [writeSuccess, setWriteSuccess] = useState("")
    const [writeError, setWriteError] = useState("")
    const [reload, setReload] = useState(0)
    const [reason, setReason] = useState("")
    const [saving, setSaving] = useState(false)
    const inFlight = useRef(false)
    const projectId = project.id
    const mode = project.is_completed ? "none" : project.deadline_extension_mode
    const extendsDeadline = Boolean(project.due_date && requestedDate > project.due_date)

    useEffect(() => {
        const controller = new AbortController()
        void getDeadlineHistory(projectId, controller.signal).then(rows => {
            if (!controller.signal.aborted) {
                setHistory(rows)
                setLoadError("")
            }
        }).catch(failure => {
            if (!controller.signal.aborted) {
                setHistory(null)
                setLoadError(failure instanceof Error ? failure.message : "Could not load deadline history.")
            }
        })
        return () => controller.abort()
    }, [projectId, version, reload, project.due_date, project.is_completed])

    async function perform(action: () => Promise<void>) {
        if (inFlight.current) return
        inFlight.current = true
        setSaving(true)
        setWriteError("")
        setWriteSuccess("")
        try {
            await action()
        } catch (failure) {
            setWriteError(failure instanceof Error ? failure.message : "Could not update the deadline.")
        } finally {
            inFlight.current = false
            setSaving(false)
            setReload(count => count + 1)
            onRefreshProjects()
        }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const trimmedReason = reason.trim()
        if (!trimmedReason) {
            setWriteError("Enter a reason for the extension.")
            return
        }
        if (!project.due_date || requestedDate <= project.due_date) {
            setWriteError("The requested deadline must be later than the current deadline.")
            return
        }
        void perform(async () => {
            await submitDeadlineExtension(projectId, requestedDate, trimmedReason)
            if (mode !== "direct") onRequestedDateChange(project.due_date ?? "")
            setReason("")
            setWriteSuccess(mode === "direct" ? "Deadline extended." : "Extension request submitted.")
        })
    }

    function deadlineEntry(entry: DeadlineExtension) {
        return (
            <li key={entry.id}>
                {entry.requested_due_date ?? "No date"} · {statusLabels[entry.status] ?? entry.status}
                {" · "}{entry.user_id === project.leader_id ? "Project owner" : `Participant #${entry.user_id}`}
                {entry.reason && <p>{entry.reason}</p>}
            </li>
        )
    }

    return (
        <section className="project-section" aria-label="Deadline extensions">
            <h3>Deadline extensions</h3>
            {writeSuccess && <p role="status" className="success">{writeSuccess}</p>}
            {saving && <p role="status">Saving deadline change…</p>}
            {writeError && <p role="alert">{writeError}</p>}
            {mode !== "none" && project.due_date && (
                <form onSubmit={submit}>
                    <fieldset disabled={saving}>
                        {extendsDeadline ? <label>Extension reason <textarea required value={reason}
                            onChange={event => setReason(event.target.value)} /></label>
                            : <small>Select a later End Date above to {mode === "direct" ? "extend the deadline" : "request an extension"}.</small>}
                        <button className="primary" type="submit" disabled={!extendsDeadline}>{mode === "direct" ? "Extend deadline" : "Request extension"}</button>
                    </fieldset>
                </form>
            )}
            {!history && !loadError && <p role="status">Loading deadline history…</p>}
            {loadError && <p role="alert">{loadError}{" "}
                <button type="button" onClick={() => setReload(count => count + 1)}>Retry</button>
            </p>}
            {history?.length === 0 && <p>No deadline history yet.</p>}
            {history && history.length > 0 && (
                <details className="deadline-history"><summary>Deadline extension history</summary>
                    <ul>{history.map(entry => deadlineEntry(entry))}</ul>
                </details>
            )}
        </section>
    )
}

export default ProjectDeadlines
