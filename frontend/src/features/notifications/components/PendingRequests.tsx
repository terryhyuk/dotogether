import { useEffect, useRef, useState } from 'react'
import type { AuthenticatedContext } from '../../auth/views/AuthenticatedLayout'
import PendingInvitations from '../../calendar/components/PendingInvitations'
import { decideDeadlineExtension, getDeadlineHistory, type DeadlineExtension } from '../../calendar/repositories/deadlines'
import { getProjectInvitations } from '../../calendar/repositories/invitations'
import { getCalendarProjects, type CalendarProject } from '../../calendar/repositories/projects'

interface Review {
    request: DeadlineExtension
    project: CalendarProject
    requester: string
}

function DeadlineReview({ review, refreshing, loadError, onFinish, onBack }: { review: Review | undefined; refreshing: boolean; loadError: boolean; onFinish: () => void; onBack: () => void }) {
    const [reviewedDeadline, setReviewedDeadline] = useState(review?.project.due_date)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [result, setResult] = useState('')
    const pending = useRef<AbortController | null>(null)

    useEffect(() => () => pending.current?.abort(), [])
    const current = review?.project.due_date
    const requested = review?.request.requested_due_date
    const extensionDays = current && requested
        ? Math.round((Date.parse(`${requested}T00:00:00Z`) - Date.parse(`${current}T00:00:00Z`)) / 86_400_000)
        : null
    const canApprove = Boolean(current && requested && requested > current && requested >= (review?.project.start_date ?? '') && review?.request.reason?.trim())

    async function decide(approve: boolean) {
        if (!review || refreshing || pending.current || (approve && (!canApprove || !current || current !== reviewedDeadline))) return
        const controller = new AbortController()
        pending.current = controller
        setSaving(true)
        setError('')
        try {
            const saved = await decideDeadlineExtension(review.request.id, approve && current
                ? { status: 'approved', expected_due_date: current } : { status: 'rejected' }, controller.signal)
            if (!controller.signal.aborted) setResult(`Request ${saved.status}.`)
        } catch (failure) {
            if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not process the request.')
        } finally {
            pending.current = null
            if (!controller.signal.aborted) {
                setSaving(false)
                onFinish()
            }
        }
    }

    return (
        <section aria-label="Deadline request">
            <button className="text-button" type="button" onClick={onBack} autoFocus>‹ Back to pending requests</button>
            {result ? <p role="status">{result}</p> : refreshing ? <p role="status">Checking request…</p>
                : !review && loadError ? <p role="alert">Could not verify this request. <button type="button" onClick={onFinish}>Retry</button></p>
                    : !review ? <p role="status">This request is no longer available.</p> : (
                <>
                    <h3>{review.project.title}</h3>
                    <p>{review.requester} requested a new deadline.</p>
                    {review.project.description && <p>{review.project.description}</p>}
                    <dl>
                        <dt>Status</dt><dd>{review.request.status}</dd>
                        <dt>Start date</dt><dd>{review.project.start_date ?? 'No date set'}</dd>
                        <dt>Current deadline</dt><dd>{current ?? 'No deadline set'}</dd>
                        <dt>Requested deadline</dt><dd>{requested ?? 'No date set'}</dd>
                        {extensionDays !== null && <><dt>Extension period</dt><dd>{extensionDays} calendar days</dd></>}
                        <dt>Reason</dt><dd>{review.request.reason || 'No reason recorded'}</dd>
                    </dl>
                    <div className="notification-actions">
                        {canApprove && current !== reviewedDeadline
                            ? <button type="button" onClick={() => setReviewedDeadline(current)}>Review updated deadline</button>
                            : <button className="primary" type="button" disabled={!canApprove || saving}
                                onClick={() => void decide(true)}>Approve</button>}
                        <button type="button" disabled={saving} onClick={() => void decide(false)}>Reject</button>
                    </div>
                </>
            )}
            {error && <p role="alert">{error}</p>}
        </section>
    )
}

export default function PendingRequests({ token, projectVersion, invitationVersion, notificationVersion, refreshNotifications }: AuthenticatedContext) {
    const [reviews, setReviews] = useState<Review[]>([])
    const [errors, setErrors] = useState<string[]>([])
    const [loading, setLoading] = useState(true)
    const [attempt, setAttempt] = useState(0)
    const [selected, setSelected] = useState<number | null>(null)
    const [loadedVersion, setLoadedVersion] = useState('')
    const version = `${projectVersion}:${invitationVersion}:${notificationVersion}:${attempt}`
    const current = !loading && version === loadedVersion

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        async function load() {
            setLoading(true)
            const items: Review[] = []
            const failures: string[] = []
            try {
                const projects = await getCalendarProjects(token, signal)
                const candidates = projects.filter(project => project.can_decide_deadline_requests && project.pending_deadline_count > 0)
                // Limit HTTP/1.1 pressure while the authenticated SSE stream is open.
                for (let index = 0; index < candidates.length && !signal.aborted; index += 2) {
                    await Promise.all(candidates.slice(index, index + 2).map(async project => {
                        try {
                            const rows = await getDeadlineHistory(project.id, signal)
                            const members = await getProjectInvitations(project.id, signal)
                            const accepted = new Map(members.filter(member => member.status === 'accepted')
                                .map(member => [member.invitee.id, member.invitee.name] as const))
                            for (const request of rows) {
                                const requester = accepted.get(request.user_id)
                                if (request.status === 'pending' && request.user_id !== project.leader_id && requester) {
                                    items.push({ request, project, requester })
                                }
                            }
                        } catch {
                            failures.push(project.title)
                        }
                    }))
                }
            } catch {
                failures.push('Project list')
            }
            if (!signal.aborted) {
                setReviews(items.sort((a, b) => b.request.id - a.request.id))
                setErrors(failures)
                setLoadedVersion(version)
                setLoading(false)
            }
        }
        queueMicrotask(() => { if (!signal.aborted) void load() })
        return () => controller.abort()
    }, [token, version])

    if (selected !== null) return (
        <DeadlineReview key={selected} refreshing={!current} loadError={errors.length > 0} review={current ? reviews.find(item => item.request.id === selected) : undefined}
            onBack={() => setSelected(null)} onFinish={() => {
                setAttempt(value => value + 1)
                refreshNotifications()
            }} />
    )

    return (
        <div className="pending-requests">
            <PendingInvitations version={invitationVersion} onAccepted={refreshNotifications} />
            <section aria-label="Pending deadline extensions">
                <h3>Pending deadline extensions</h3>
                {!current && <p role="status">Checking requests…</p>}
                {current && errors.length > 0 && (
                    <p role="alert">Could not load: {errors.join(', ')}.{' '}
                        <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
                    </p>
                )}
                {current && errors.length === 0 && reviews.length === 0 && <p>No pending deadline extensions.</p>}
                {current && reviews.length > 0 && (
                    <ul className="notification-list">
                        {reviews.map(({ project, request, requester }) => (
                            <li key={request.id}><button type="button" onClick={() => setSelected(request.id)}>
                                <strong>{project.title}</strong>
                                <span>{requester} · {request.requested_due_date ?? 'No requested date'}</span>
                            </button></li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    )
}
