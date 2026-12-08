import { useEffect, useId, useRef, useState } from 'react'
import { getAccessToken, sessionEndedEvent } from '../../auth/repositories/auth'
import CalendarModal from '../../calendar/components/CalendarModal'
import { decideDeadlineExtension } from '../../calendar/repositories/deadlines'
import { respondToInvitation } from '../../calendar/repositories/invitations'
import { getNotification, notificationLabel, type NotificationDetail } from '../repositories/notifications'

interface Props {
    id: number
    token: string
    version: number
    readError: boolean
    onRetryRead: () => void
    onClose: () => void
    onProcessed: () => void
}

function NotificationDetailModal({ id, token, version, readError, onRetryRead, onClose, onProcessed }: Props) {
    const titleId = useId()
    const [detail, setDetail] = useState<NotificationDetail | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [actionError, setActionError] = useState('')
    const [retry, setRetry] = useState(0)
    const [busy, setBusy] = useState(false)
    const [reviewedDeadline, setReviewedDeadline] = useState<string | null>(null)
    const inFlight = useRef<AbortController | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        const abort = () => controller.abort()
        const isCurrent = () => !controller.signal.aborted && getAccessToken() === token
        window.addEventListener(sessionEndedEvent, abort)
        queueMicrotask(() => {
            if (!isCurrent()) return
            setLoading(true)
            void getNotification(token, id, controller.signal).then(item => {
                if (!isCurrent()) return
                setDetail(item)
                setReviewedDeadline(current => current ?? item.request?.due_date ?? null)
                setError('')
            }).catch(() => {
                if (!isCurrent()) return
                setDetail(null)
                setError('Could not load the notification details.')
            }).finally(() => {
                if (isCurrent()) setLoading(false)
            })
        })
        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [id, retry, token, version])

    useEffect(() => {
        const abort = () => inFlight.current?.abort()
        window.addEventListener(sessionEndedEvent, abort)
        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [])

    async function process(action: 'accept' | 'decline' | 'approve' | 'reject') {
        const request = detail?.request
        if (!request?.request_id || inFlight.current || loading || getAccessToken() !== token) return
        const controller = new AbortController()
        inFlight.current = controller
        setBusy(true)
        setActionError('')
        try {
            if (request.kind === 'invitation' && (action === 'accept' || action === 'decline')) {
                await respondToInvitation(request.request_id, action === 'accept' ? 'accepted' : 'rejected', controller.signal)
            } else if (request.kind === 'extension' && action === 'approve') {
                if (!request.can_approve || !reviewedDeadline || request.due_date !== reviewedDeadline) return
                await decideDeadlineExtension(request.request_id, {
                    status: 'approved', expected_due_date: reviewedDeadline,
                }, controller.signal)
            } else if (request.kind === 'extension' && action === 'reject') {
                await decideDeadlineExtension(request.request_id, { status: 'rejected' }, controller.signal)
            }
            if (!controller.signal.aborted && getAccessToken() === token) onProcessed()
        } catch (failure) {
            if (!controller.signal.aborted && getAccessToken() === token) {
                setActionError(failure instanceof Error ? failure.message : 'Could not process the request.')
                setLoading(true)
                setRetry(value => value + 1)
            }
        } finally {
            inFlight.current = null
            if (!controller.signal.aborted && getAccessToken() === token) setBusy(false)
        }
    }

    const request = detail?.request
    const reviewed = request?.due_date === reviewedDeadline
    const showUnavailable = detail && !request && ['project_invitation', 'deadline_extension_requested'].includes(detail.type)
    return (
        <CalendarModal titleId={titleId} onClose={onClose}>
            <h2 id={titleId}>{detail ? notificationLabel(detail.type) : 'Notification'}</h2>
            {loading && <p role="status">{detail ? 'Refreshing details…' : 'Loading details…'}</p>}
            {error && <p role="alert">{error} <button type="button" onClick={() => setRetry(value => value + 1)}>Retry details</button></p>}
            {readError && <p role="alert">Could not mark this notification as read. <button type="button" onClick={onRetryRead}>Retry read</button></p>}
            {detail && !loading && (
                <>
                    {(request?.project_title ?? detail.project_title) && <h3>{request?.project_title ?? detail.project_title}</h3>}
                    <p>{detail.summary}</p>
                    <time dateTime={detail.created_at}>{new Date(detail.created_at).toLocaleString()}</time>
                    <dl>
                        {detail.sender && <><dt>{detail.schedule ? 'Changed by' : request?.kind === 'invitation' && detail.type === 'project_invitation' ? 'Inviter' : detail.type === 'deadline_extension_requested' ? 'Requester' : 'Sender'}</dt><dd>{detail.sender}</dd></>}
                        {(request || detail.result) && <><dt>Status</dt><dd>{request?.status ?? detail.result}</dd></>}
                        {request?.project_title && <>
                            <dt>Description</dt><dd>{request.description || 'No description'}</dd>
                            <dt>Start date</dt><dd>{request.start_date ?? 'No date set'}</dd>
                            <dt>{request.kind === 'extension' ? 'Current deadline' : 'Deadline'}</dt><dd>{request.due_date ?? 'No date set'}</dd>
                        </>}
                        {request?.requested_due_date && <><dt>Requested deadline</dt><dd>{request.requested_due_date}</dd></>}
                        {request?.extension_days != null && <><dt>{request.historical_period ? 'Extension period at submission' : 'Extension period'}</dt><dd>{request.extension_days} calendar days</dd></>}
                        {request?.reason && <><dt>Reason</dt><dd>{request.reason}</dd></>}
                        {detail.schedule && <>
                            <dt>Changed field</dt><dd>{detail.schedule.field === 'start_date' ? 'Start date' : 'Deadline'}</dd>
                            <dt>Previous date</dt><dd>{detail.schedule.previous_date ?? 'No date set'}</dd>
                            <dt>New date</dt><dd>{detail.schedule.new_date}</dd>
                        </>}
                    </dl>
                    {showUnavailable && <p>The associated request is unavailable.</p>}
                </>
            )}
            {actionError && <p role="alert">{actionError}</p>}
            {request?.request_id && !loading && (
                <div className="notification-actions">
                    {request.kind === 'invitation' ? (
                        <>
                            <button type="button" disabled={busy} onClick={() => void process('accept')}>Accept</button>
                            <button type="button" disabled={busy} onClick={() => void process('decline')}>Decline</button>
                        </>
                    ) : (
                        <>
                            {request.can_approve && (reviewed
                                ? <button type="button" disabled={busy} onClick={() => void process('approve')}>Approve</button>
                                : <button type="button" disabled={busy} onClick={() => setReviewedDeadline(request.due_date)}>Review updated deadline</button>)}
                            <button type="button" disabled={busy} onClick={() => void process('reject')}>Reject</button>
                        </>
                    )}
                </div>
            )}
            <button type="button" onClick={onClose}>Close</button>
        </CalendarModal>
    )
}

export default NotificationDetailModal
