import { useEffect, useRef, useState } from 'react'
import InvitationPicker from './InvitationPicker'
import {
    cancelInvitation, getProjectInvitations, getProjectTeam, removeParticipant, sendInvitations,
    type Invitee, type ProjectInvitation, type ProjectTeam,
} from '../repositories/invitations'

interface ProjectInvitationsProps {
    projectId: number
    version: number
    currentUserId: number | null
    isOwner: boolean
    canManage: boolean
}

function ProjectInvitations({ projectId, version, currentUserId, isOwner, canManage }: ProjectInvitationsProps) {
    const [selected, setSelected] = useState<Invitee[]>([])
    const [inviteOpen, setInviteOpen] = useState(false)
    const [reload, setReload] = useState(0)
    const [teamAttempt, setTeamAttempt] = useState(0)
    const [historyAttempt, setHistoryAttempt] = useState(0)
    const [teamSnapshot, setTeamSnapshot] = useState<{ version: number; attempt: number; data: ProjectTeam } | null>(null)
    const [teamFailure, setTeamFailure] = useState<{ version: number; attempt: number; message: string } | null>(null)
    const [historySnapshot, setHistorySnapshot] = useState<{ version: number; attempt: number; data: ProjectInvitation[] } | null>(null)
    const [historyFailure, setHistoryFailure] = useState<{ version: number; attempt: number; message: string } | null>(null)
    const writeInFlight = useRef(false)
    const [submitting, setSubmitting] = useState(false)
    const [writeError, setWriteError] = useState('')

    useEffect(() => {
        const controller = new AbortController()
        void getProjectTeam(projectId, controller.signal).then(data => {
            if (!controller.signal.aborted) {
                setTeamSnapshot({ version, attempt: teamAttempt, data })
                setTeamFailure(null)
            }
        }).catch(failure => {
            if (!controller.signal.aborted) {
                setTeamSnapshot(null)
                setTeamFailure({
                    version, attempt: teamAttempt,
                    message: failure instanceof Error ? failure.message : 'Could not load the project team.',
                })
            }
        })
        return () => controller.abort()
    }, [projectId, version, reload, teamAttempt])

    useEffect(() => {
        if (!isOwner) return
        const controller = new AbortController()
        void getProjectInvitations(projectId, controller.signal).then(rows => {
            if (!controller.signal.aborted) {
                setHistorySnapshot({ version, attempt: historyAttempt, data: rows })
                setHistoryFailure(null)
            }
        }).catch(failure => {
            if (!controller.signal.aborted) {
                setHistorySnapshot(null)
                setHistoryFailure({
                    version, attempt: historyAttempt,
                    message: failure instanceof Error ? failure.message : 'Could not load invitation history.',
                })
            }
        })
        return () => controller.abort()
    }, [isOwner, projectId, version, reload, historyAttempt])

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

    const currentTeam = teamSnapshot?.version === version && teamSnapshot.attempt === teamAttempt
        ? teamSnapshot.data : null
    const currentTeamError = teamFailure?.version === version && teamFailure.attempt === teamAttempt
        ? teamFailure.message : ''
    const currentInvitations = isOwner && historySnapshot?.version === version && historySnapshot.attempt === historyAttempt
        ? historySnapshot.data : null
    const currentHistoryError = isOwner && historyFailure?.version === version && historyFailure.attempt === historyAttempt
        ? historyFailure.message : ''
    const members = currentTeam?.members ?? []
    const history = currentInvitations?.filter(row => row.status !== 'accepted') ?? []
    const unavailable = [
        ...(currentTeam?.members.map(member => member.id) ?? []),
        ...(currentTeam ? [currentTeam.leader.id] : []),
        ...(currentInvitations?.filter(row => row.status === 'pending' || row.status === 'accepted')
            .map(row => row.invitee.id) ?? []),
    ]

    return (
        <section className="project-team" aria-label="Project team">
            <header className="project-team-section-heading">
                <div><h3>Project Leader</h3><span className="project-team-count">Leader</span></div>
            </header>
            {currentTeam && <PersonCard person={currentTeam.leader} you={currentTeam.leader.id === currentUserId} />}
            <header className="project-team-section-heading">
                <h3>Team Members</h3>
                <span className="project-team-count">{members.length}</span>
            </header>
            {!currentTeam && !currentTeamError && <p role="status">Loading team roster…</p>}
            {currentTeamError && (
                <p role="alert">
                    {currentTeamError}{' '}
                    <button type="button" onClick={() => setTeamAttempt(value => value + 1)}>Retry roster</button>
                </p>
            )}
            {writeError && <p role="alert">{writeError}</p>}
            {currentTeam && (
                <>
                    {members.length === 0 ? <p className="project-team-empty">No accepted team members yet.</p> : (
                        <ul className="project-team-list">
                            {members.map(member => {
                                const membership = currentInvitations?.find(row => row.status === 'accepted' && row.invitee.id === member.id)
                                return <li key={member.id}>
                                    <PersonCard person={member} you={member.id === currentUserId} />
                                    {canManage && <button type="button" disabled={submitting || !membership}
                                        onClick={() => {
                                            if (membership) void updateInvitations(() => removeParticipant(membership.id))
                                        }}>
                                        Remove {member.name}
                                    </button>}
                                </li>
                            })}
                        </ul>
                    )}
                    {canManage && (
                        <div className="project-team-invite">
                            <button type="button" aria-expanded={inviteOpen} onClick={() => setInviteOpen(value => !value)}>
                                {inviteOpen ? 'Close member search' : 'Invite Members'}
                            </button>
                            {inviteOpen && <>
                                {currentHistoryError && <p role="alert">{currentHistoryError}</p>}
                                {!currentInvitations && !currentHistoryError && <p role="status">Loading invitation history…</p>}
                                {currentHistoryError && <button type="button" onClick={() => setHistoryAttempt(value => value + 1)}>Retry invitations</button>}
                                <InvitationPicker selected={selected} onChange={setSelected} disabled={submitting} unavailable={unavailable} />
                                <button type="button" disabled={selected.length === 0 || submitting || !currentInvitations}
                                    onClick={() => void updateInvitations(async () => {
                                        await sendInvitations(projectId, selected.map(user => user.id))
                                        setSelected([])
                                        setInviteOpen(false)
                                    })}>Send invitations</button>
                            </>}
                        </div>
                    )}
                </>
            )}
            {isOwner && <details className="project-invitation-history">
                <summary>Invitation history</summary>
                {currentHistoryError && <p role="alert">{currentHistoryError}{' '}
                    <button type="button" onClick={() => setHistoryAttempt(value => value + 1)}>Retry invitations</button></p>}
                {!currentInvitations && !currentHistoryError && <p role="status">Loading invitation history…</p>}
                {currentInvitations && (history.length === 0 ? <p>No pending or previous invitations.</p> : (
                    <ul>
                        {history.map(invitation => <li key={invitation.id}>
                            {invitation.invitee.name} · {invitation.invitee.department} · {invitation.status}
                            {canManage && invitation.status === 'pending' && (
                                <button type="button" disabled={submitting}
                                    onClick={() => void updateInvitations(() => cancelInvitation(invitation.id))}>
                                    Cancel invitation for {invitation.invitee.name}
                                </button>
                            )}
                        </li>)}
                    </ul>
                ))}
            </details>}
        </section>
    )
}

function PersonCard({ person, you = false }: { person: Invitee; you?: boolean }) {
    const initials = person.name.trim().split(/\s+/).map(part => part[0]).slice(0, 2).join('').toLocaleUpperCase()
    return <div className="project-person-card">
        <span className="project-person-avatar" aria-hidden="true">{initials || '?'}</span>
        <span className="project-person-copy">
            <strong>{person.name}{you && ' (You)'}</strong>
            <small>{person.department} · {person.position === 'manager' ? 'Manager' : 'Employee'}</small>
        </span>
    </div>
}

export default ProjectInvitations
