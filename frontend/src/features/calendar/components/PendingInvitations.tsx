import { useEffect, useState } from 'react'
import { getPendingInvitations, type PendingInvitation } from '../repositories/invitations'

function PendingInvitations({ version }: { version: number }) {
    const [invitations, setInvitations] = useState<PendingInvitation[]>([])
    const [error, setError] = useState('')

    useEffect(() => {
        const controller = new AbortController()
        void getPendingInvitations(controller.signal).then(rows => {
            if (!controller.signal.aborted) {
                setInvitations(rows)
                setError('')
            }
        }).catch(failure => {
            if (!controller.signal.aborted) {
                setError(failure instanceof Error ? failure.message : 'Could not load invitations.')
            }
        })
        return () => controller.abort()
    }, [version])

    if (!error && invitations.length === 0) return null
    return (
        <aside aria-label="Pending invitations">
            <h2>Pending invitations</h2>
            {error && <p role="status">{error}</p>}
            <ul>
                {invitations.map(invitation => <li key={invitation.id}>You were invited to {invitation.project_title}.</li>)}
            </ul>
        </aside>
    )
}

export default PendingInvitations
