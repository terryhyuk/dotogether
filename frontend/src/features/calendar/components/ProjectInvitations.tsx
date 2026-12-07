import { useEffect, useRef, useState } from 'react'
import InvitationPicker from './InvitationPicker'
import {
    cancelInvitation, getProjectInvitations, removeParticipant, sendInvitations, type Invitee, type ProjectInvitation,
} from '../repositories/invitations'

interface ProjectInvitationsProps {
    projectId: number
    version: number
}

function ProjectInvitations({ projectId, version }: ProjectInvitationsProps) {
    const [invitations, setInvitations] = useState<ProjectInvitation[] | null>(null)
    const [selected, setSelected] = useState<Invitee[]>([])
    const [reload, setReload] = useState(0)
    const writeInFlight = useRef(false)
    const [submitting, setSubmitting] = useState(false)
    const [loadError, setLoadError] = useState('')
    const [writeError, setWriteError] = useState('')

    useEffect(() => {
        const controller = new AbortController()
        void getProjectInvitations(projectId, controller.signal).then(rows => {
            if (!controller.signal.aborted) {
                setInvitations(rows)
                setLoadError('')
            }
        }).catch(failure => {
            if (!controller.signal.aborted) {
                setLoadError(failure instanceof Error ? failure.message : 'Could not load invitations.')
            }
        })
        return () => controller.abort()
    }, [projectId, version, reload])

    async function updateInvitations(action: () => Promise<void>) {
        if (writeInFlight.current) return
        writeInFlight.current = true
        setSubmitting(true)
        setWriteError('')
        try {
            await action()
            setReload(value => value + 1)
        } catch (failure) {
            setWriteError(failure instanceof Error ? failure.message : 'Could not update invitations.')
            setReload(value => value + 1)
        } finally {
            writeInFlight.current = false
            setSubmitting(false)
        }
    }

    const unavailable = invitations?.filter(row => row.status === 'pending' || row.status === 'accepted')
        .map(row => row.invitee.id)

    return (
        <section aria-label="Project invitations">
            <h3>Project invitations</h3>
            {!invitations && !loadError && <p role="status">Loading invitations…</p>}
            {loadError && (
                <p role="alert">
                    {loadError}{' '}
                    <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button>
                </p>
            )}
            {writeError && <p role="alert">{writeError}</p>}
            {invitations && (
                <>
                    {invitations.length === 0 ? <p>No invitations yet.</p> : (
                        <ul>
                            {invitations.map(invitation => (
                                <li key={invitation.id}>
                                    {invitation.invitee.name} · {invitation.invitee.department} · {invitation.status}{' '}
                                    {invitation.status === 'pending' && (
                                        <button
                                            type="button"
                                            disabled={submitting}
                                            onClick={() => void updateInvitations(() => cancelInvitation(invitation.id))}
                                        >Cancel invitation for {invitation.invitee.name}</button>
                                    )}
                                    {invitation.status === 'accepted' && (
                                        <button
                                            type="button"
                                            disabled={submitting}
                                            onClick={() => void updateInvitations(() => removeParticipant(invitation.id))}
                                        >Remove {invitation.invitee.name}</button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                    <InvitationPicker selected={selected} onChange={setSelected} disabled={submitting} unavailable={unavailable} />
                    <button
                        type="button"
                        disabled={selected.length === 0 || submitting}
                        onClick={() => void updateInvitations(async () => {
                            await sendInvitations(projectId, selected.map(user => user.id))
                            setSelected([])
                        })}
                    >Send invitations</button>
                </>
            )}
        </section>
    )
}

export default ProjectInvitations
