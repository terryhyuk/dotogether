import { useEffect, useRef, useState, type FormEvent } from "react"
import {
    decideDeadlineExtension, getDeadlineHistory, submitDeadlineExtension, type DeadlineExtension,
} from "../repositories/deadlines"
import type { CalendarProject } from "../repositories/projects"

interface ProjectDeadlinesProps {
    project: CalendarProject
    version: number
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

function ProjectDeadlines({ project, version, onRefreshProjects }: ProjectDeadlinesProps) {
    const [history, setHistory] = useState<DeadlineExtension[] | null>(null)
    const [loadError, setLoadError] = useState("")
    const [writeError, setWriteError] = useState("")
    const [reload, setReload] = useState(0)
    const [editedDate, setEditedDate] = useState<string | null>(null)
    const [reason, setReason] = useState("")
    const [saving, setSaving] = useState(false)
    const inFlight = useRef(false)
    const projectId = project.id
    const requestedDate = editedDate ?? project.due_date ?? ""
    const mode = project.is_completed ? "none" : project.deadline_extension_mode
    const canDecide = !project.is_completed && project.can_decide_deadline_requests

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
            setEditedDate(null)
            setReason("")
        })
    }

    function decide(id: number, approve: boolean) {
        const expected = project.due_date
        if (approve && !expected) return
        void perform(async () => {
            await decideDeadlineExtension(id, approve && expected
                ? { status: "approved", expected_due_date: expected }
                : { status: "rejected" })
        })
    }

    const pendingReviews = canDecide ? history?.filter(entry => entry.status === "pending") ?? [] : []
    const otherEntries = canDecide ? history?.filter(entry => entry.status !== "pending") : history

    function deadlineEntry(entry: DeadlineExtension, review = false) {
        return (
            <li key={entry.id}>
                {entry.requested_due_date ?? "No date"} · {statusLabels[entry.status] ?? entry.status}
                {" · "}{entry.user_id === project.leader_id ? "Project owner" : `Participant #${entry.user_id}`}
                {review && (
                    <div>
                        <button type="button" disabled={saving || !project.due_date || !entry.requested_due_date}
                            onClick={() => decide(entry.id, true)}>Approve</button>
                        {" "}
                        <button type="button" disabled={saving}
                            onClick={() => decide(entry.id, false)}>Reject</button>
                    </div>
                )}
                {entry.reason && <p>{entry.reason}</p>}
            </li>
        )
    }

    return (
        <section aria-label="Deadline extensions">
            <h3>Deadline extensions</h3>
            {saving && <p role="status">Saving deadline change…</p>}
            {writeError && <p role="alert">{writeError}</p>}
            {pendingReviews.length > 0 && (
                <>
                    <h4>Pending requests to review</h4>
                    <ul>{pendingReviews.map(entry => deadlineEntry(entry, true))}</ul>
                </>
            )}
            {mode !== "none" && (
                <form onSubmit={submit}>
                    <fieldset disabled={saving}>
                        <label>Requested deadline <input type="date" required value={requestedDate}
                            onChange={event => setEditedDate(event.target.value)} /></label>
                        <label>Extension reason <textarea required value={reason}
                            onChange={event => setReason(event.target.value)} /></label>
                        <button type="submit">{mode === "direct" ? "Extend deadline" : "Request extension"}</button>
                    </fieldset>
                </form>
            )}
            {!history && !loadError && <p role="status">Loading deadline history…</p>}
            {loadError && <p role="alert">{loadError}{" "}
                <button type="button" onClick={() => setReload(count => count + 1)}>Retry</button>
            </p>}
            {history?.length === 0 && <p>No deadline history yet.</p>}
            {otherEntries && otherEntries.length > 0 && (
                <ul>{otherEntries.map(entry => deadlineEntry(entry))}</ul>
            )}
        </section>
    )
}

export default ProjectDeadlines
