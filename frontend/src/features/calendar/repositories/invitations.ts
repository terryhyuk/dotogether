import API_URL from '../../../api/client'
import { clearSession, getAccessToken } from '../../auth/repositories/auth'

export interface Invitee {
    id: number
    name: string
    department: string
    position: 'employee' | 'manager'
}

export interface ProjectInvitation {
    id: number
    invitee: Invitee
    status: string
}

export interface ProjectTeam {
    leader: Invitee
    members: Invitee[]
}

export interface PendingInvitation {
    id: number
    project_title: string
    invited_at: string
}

export type InvitationResponse = 'accepted' | 'rejected'

export class InvitationRequestError extends Error {
    constructor(message: string, readonly status: number) {
        super(message)
    }
}

async function request(path: string, options: RequestInit = {}) {
    const token = getAccessToken()
    if (!token) throw new Error('Authentication required. Please log in first.')

    const headers = new Headers(options.headers)
    headers.set('Authorization', `Bearer ${token}`)
    let response: Response
    try {
        response = await fetch(`${API_URL}${path}`, { ...options, headers, cache: 'no-store' })
    } catch (failure) {
        if (options.signal?.aborted) throw failure
        throw new Error('Unable to connect to the server. Please try again.')
    }

    if (response.ok) return response
    if (response.status === 401 && !options.signal?.aborted) clearSession(token)

    const body: { detail?: unknown } | null = await response.json().catch(() => null)
    const detail = body?.detail
    throw new InvitationRequestError(
        typeof detail === 'string' ? detail : 'Could not complete the collaboration request.',
        response.status,
    )
}

export async function searchInvitees(query: string, signal: AbortSignal): Promise<Invitee[]> {
    const timeout = AbortSignal.timeout(10_000)
    try {
        const response = await request(`/users?q=${encodeURIComponent(query)}`, {
            signal: AbortSignal.any([signal, timeout]),
        })
        return await response.json()
    } catch (failure) {
        if (!signal.aborted && timeout.aborted) throw new Error('The employee search timed out. Please try again.')
        throw failure
    }
}

export async function getProjectInvitations(projectId: number, signal: AbortSignal): Promise<ProjectInvitation[]> {
    const response = await request(`/collaborations/project/${projectId}`, { signal })
    return response.json()
}

export async function getProjectTeam(projectId: number, signal: AbortSignal): Promise<ProjectTeam> {
    const response = await request(`/projects/${projectId}/team`, { signal })
    return response.json()
}

export async function getPendingInvitations(signal: AbortSignal): Promise<PendingInvitation[]> {
    const response = await request('/collaborations/pending', { signal })
    return response.json()
}

export async function sendInvitations(projectId: number, inviteeIds: number[]) {
    await request('/collaborations/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectId, invitee_ids: inviteeIds }),
    })
}

export async function cancelInvitation(invitationId: number) {
    await request(`/collaborations/${invitationId}/cancel`, { method: 'POST' })
}

export async function respondToInvitation(invitationId: number, status: InvitationResponse, signal?: AbortSignal) {
    await request(`/collaborations/${invitationId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
        signal,
    })
}

export async function removeParticipant(invitationId: number) {
    await request(`/collaborations/${invitationId}/remove`, { method: 'POST' })
}

export async function leaveProject(projectId: number) {
    await request(`/collaborations/project/${projectId}/leave`, { method: 'POST' })
}
