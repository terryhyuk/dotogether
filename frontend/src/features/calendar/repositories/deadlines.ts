import API_URL from '../../../api/client'
import { clearSession, getAccessToken } from '../../auth/repositories/auth'
import { extractErrorMessage } from './projects'

export interface DeadlineExtension {
    id: number
    user_id: number
    project_id: number
    status: string
    requested_due_date: string | null
    reason: string | null
}

type Decision = { status: 'approved'; expected_due_date: string } | { status: 'rejected' }

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const token = getAccessToken()
    if (!token) throw new Error('Authentication required. Please log in first.')
    const headers = new Headers(options.headers)
    headers.set('Authorization', `Bearer ${token}`)
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')

    let response: Response
    try {
        response = await fetch(`${API_URL}/deadline-extensions${path}`, {
            ...options, headers, cache: 'no-store',
        })
    } catch (failure) {
        if (options.signal?.aborted) throw failure
        throw new Error('Unable to connect to the server. Please try again.')
    }
    if (response.status === 401 && !options.signal?.aborted) clearSession(token)
    if (!response.ok) {
        const data: unknown = await response.json().catch(() => null)
        throw new Error(extractErrorMessage(data, response.status, 'Could not complete the deadline extension operation.'))
    }
    return response.json()
}

export function getDeadlineHistory(projectId: number, signal: AbortSignal): Promise<DeadlineExtension[]> {
    return request(`/project/${projectId}`, { signal })
}

export function submitDeadlineExtension(projectId: number, date: string, reason: string): Promise<DeadlineExtension> {
    return request('/', {
        method: 'POST',
        body: JSON.stringify({ project_id: projectId, requested_due_date: date, reason }),
    })
}

export function decideDeadlineExtension(id: number, decision: Decision, signal?: AbortSignal): Promise<DeadlineExtension> {
    return request(`/${id}`, { method: 'PATCH', body: JSON.stringify(decision), signal })
}
