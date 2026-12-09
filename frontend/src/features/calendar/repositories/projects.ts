import API_URL from '../../../api/client'
import { clearSession, getAccessToken } from '../../auth/repositories/auth'

export interface CreateProjectRequest {
    personal_color?: string | null
    title: string
    description: string | null
    start_date: string
    due_date: string
    invitee_ids?: number[]
}

export type UpdateProjectRequest =
    | { title?: string; description?: string | null; start_date?: string }
    | { is_completed: true; completion_timezone?: string }
    | { start_date: string; due_date: string; original_date: string }

export interface Project {
    id: number
    leader_id: number
    title: string
    description: string | null
    start_date: string | null
    due_date: string | null
    is_completed: boolean
}

export interface CalendarProject extends Project {
    personal_color: string | null
    project_type: 'personal' | 'team'
    can_manage_invitations: boolean
    can_leave_project: boolean
    is_owner: boolean
    deadline_extension_mode: "direct" | "request" | "none"
    can_decide_deadline_requests: boolean
    pending_deadline_count: number
}

/**
 * Formats a calendar date (with 0-indexed JS month) as zero-padded YYYY-MM-DD.
 */
export function formatProjectDate(year: number, month: number, day: number): string {
    const paddedMonth = String(month + 1).padStart(2, '0')
    const paddedDay = String(day).padStart(2, '0')
    return `${year}-${paddedMonth}-${paddedDay}`
}

export function extractErrorMessage(data: unknown, status: number, fallback: string): string {
    if (status === 401) {
        return 'Authentication required. Please log in again.'
    }
    if (status === 403) {
        return 'You do not have permission to perform this action.'
    }

    if (data && typeof data === 'object' && 'detail' in data) {
        const detail = (data as { detail?: unknown }).detail
        if (typeof detail === 'string' && detail.trim()) {
            return detail
        }
        if (Array.isArray(detail) && detail.length > 0) {
            const messages = detail
                .map((item) =>
                    item &&
                    typeof item === 'object' &&
                    'msg' in item &&
                    typeof (item as { msg?: unknown }).msg === 'string'
                        ? (item as { msg: string }).msg
                        : null
                )
                .filter((msg): msg is string => msg !== null)
            if (messages.length > 0) {
                return messages.join(', ')
            }
        }
    }

    return fallback
}

async function requestProjects(token: string, options: RequestInit, path = '/projects/'): Promise<Response> {
    let response: Response
    try {
        const headers = new Headers(options.headers)
        headers.set('Authorization', `Bearer ${token}`)
        response = await fetch(`${API_URL}${path}`, {
            ...options,
            headers,
        })
    } catch {
        throw new Error('Unable to connect to the server. Please try again.')
    }
    if (response.status === 401 && !options.signal?.aborted) clearSession(token)
    return response
}

export async function getCalendarProjects(token: string, signal: AbortSignal): Promise<CalendarProject[]> {
    const response = await requestProjects(token, { signal, cache: 'no-store' })
    if (response.status === 403) throw new Error('You do not have permission to access the calendar.')
    if (!response.ok) throw new Error('Could not verify access to the calendar. Please try again.')
    const data: unknown = await response.json().catch(() => null)
    if (!Array.isArray(data)) throw new Error('Could not load projects. Please try again.')
    return data
}

/**
 * Creates a new project via POST /projects/ using the stored JWT access token.
 */
export async function createProject(payload: CreateProjectRequest): Promise<CalendarProject> {
    const token = getAccessToken()
    if (!token) {
        throw new Error('Authentication required. Please log in first.')
    }

    const response = await requestProjects(token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    })

    let data: unknown = null
    try {
        data = await response.json()
    } catch {
        data = null
    }

    if (!response.ok) {
        throw new Error(extractErrorMessage(data, response.status, 'Failed to create project.'))
    }

    return data as CalendarProject
}

export async function updateProject(id: number, payload: UpdateProjectRequest): Promise<void> {
    const token = getAccessToken()
    if (!token) throw new Error('Authentication required. Please log in first.')

    const response = await requestProjects(token, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    }, `/projects/${id}`)
    if (!response.ok) {
        const data: unknown = await response.json().catch(() => null)
        throw new Error(extractErrorMessage(data, response.status, 'Could not update the project.'))
    }
}

export async function updateProjectPreference(id: number, color: string | null): Promise<{ color: string | null }> {
    const token = getAccessToken()
    if (!token) throw new Error('Authentication required. Please log in first.')
    const response = await requestProjects(token, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color }),
    }, `/projects/${id}/preference`)
    if (!response.ok) {
        const data: unknown = await response.json().catch(() => null)
        throw new Error(extractErrorMessage(data, response.status, 'Could not save your project color.'))
    }
    return response.json()
}

export async function deleteProject(id: number): Promise<void> {
    const token = getAccessToken()
    if (!token) throw new Error('Authentication required. Please log in first.')

    const response = await requestProjects(token, { method: 'DELETE' }, `/projects/${id}`)
    if (!response.ok) {
        const data: unknown = await response.json().catch(() => null)
        throw new Error(extractErrorMessage(data, response.status, 'Could not delete the project.'))
    }
}

export function canRescheduleProject(project: CalendarProject): boolean {
    return project.is_owner && !project.is_completed && project.project_type === 'personal'
        && project.start_date !== null && project.start_date === project.due_date
}
