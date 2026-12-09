import { useEffect, useRef, useState } from 'react'
import {
    getPendingInvitations, InvitationRequestError, respondToInvitation,
    type InvitationResponse, type PendingInvitation,
} from '../repositories/invitations'

interface PendingInvitationsProps {
    version: number
    onAccepted: () => void
}

function PendingInvitations({ version, onAccepted }: PendingInvitationsProps) {
    const [invitations, setInvitations] = useState<PendingInvitation[]>([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [responseError, setResponseError] = useState('')
    const [reload, setReload] = useState(0)
    const [responding, setResponding] = useState<ReadonlySet<number>>(new Set())
    const activeResponses = useRef(new Set<number>())
    const responseVersion = useRef(0)

    useEffect(() => {
        const controller = new AbortController()
        const requestedVersion = responseVersion.current
        const isCurrent = () => !controller.signal.aborted && requestedVersion === responseVersion.current

        queueMicrotask(() => { if (isCurrent()) setLoading(true) })
        void getPendingInvitations(controller.signal).then(rows => {
            if (isCurrent()) {
                setInvitations(rows)
                setLoadError('')
            }
        }).catch(failure => {
            if (isCurrent()) {
                setLoadError(failure instanceof Error ? failure.message : 'Could not load invitations.')
            }
        }).finally(() => {
            if (isCurrent()) setLoading(false)
        })
        return () => controller.abort()
    }, [version, reload])

    async function respond(id: number, status: InvitationResponse) {
        if (activeResponses.current.has(id)) return
        activeResponses.current.add(id)
        setResponding(new Set(activeResponses.current))
        setResponseError('')
        try {
            await respondToInvitation(id, status)
            responseVersion.current += 1
            setInvitations(rows => rows.filter(invitation => invitation.id !== id))
            setReload(value => value + 1)
            if (status === 'accepted') onAccepted()
        } catch (failure) {
            setResponseError(failure instanceof Error ? failure.message : 'Could not respond to the invitation.')
            if (failure instanceof InvitationRequestError && (failure.status === 404 || failure.status === 409)) {
                responseVersion.current += 1
                setInvitations(rows => rows.filter(invitation => invitation.id !== id))
                setReload(value => value + 1)
            }
        } finally {
            activeResponses.current.delete(id)
            setResponding(new Set(activeResponses.current))
        }
    }

    return (
        <aside aria-label="Pending invitations">
            <h3>Pending invitations</h3>
            {loading && <p role="status">Checking invitations…</p>}
            {!loading && !loadError && invitations.length === 0 && <p>No pending invitations.</p>}
            {loadError && (
                <p role="status">
                    {loadError}{' '}
                    <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button>
                </p>
            )}
            {responseError && <p role="alert">{responseError}</p>}
            <ul className="participant-list">
                {invitations.map(invitation => (
                    <li key={invitation.id} aria-busy={responding.has(invitation.id)}>
                        You were invited to {invitation.project_title}.{' '}
                        <button
                            type="button"
                            disabled={responding.has(invitation.id)}
                            aria-label={`Accept invitation to ${invitation.project_title}`}
                            onClick={() => void respond(invitation.id, 'accepted')}
                        >Accept</button>{' '}
                        <button
                            type="button"
                            disabled={responding.has(invitation.id)}
                            aria-label={`Reject invitation to ${invitation.project_title}`}
                            onClick={() => void respond(invitation.id, 'rejected')}
                        >Reject</button>
                    </li>
                ))}
            </ul>
        </aside>
    )
}

export default PendingInvitations
