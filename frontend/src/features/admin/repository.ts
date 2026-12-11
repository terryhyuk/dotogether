import API_URL from '../../api/client'
import { clearSession, type RegistrationData } from '../auth/repositories/auth'

export type AdminUser = Omit<RegistrationData, 'password'> & { id: number; is_super_admin: boolean }
export type AdminProject = {
    id: number
    title: string
    description: string | null
    leader_id: number
    start_date: string | null
    due_date: string | null
    is_completed: boolean
    project_type: 'personal' | 'team'
}
export type AdminCalendarProject = AdminProject & {
    description: string | null
    owner: { id: number; name: string; department: string; position: 'employee' | 'manager' }
    participants: { id: number; name: string; department: string; position: 'employee' | 'manager' }[]
}
export type Selection = { user_ids: number[]; project_ids: number[] }
export type Preview = {
    confirmation: string
    users: Omit<AdminUser, 'is_super_admin'>[]
    projects: AdminProject[]
    counts: Record<string, number>
    surviving_project_ids: number[]
}
export type Page = { items: (AdminUser | AdminProject)[]; next_after: number | null }

async function request<T>(token: string, path: string, signal: AbortSignal, body?: object): Promise<T> {
    const response = await fetch(`${API_URL}/admin${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
        cache: 'no-store',
        signal,
    })
    if (response.status === 401 && !signal.aborted) clearSession(token)
    const result = await response.json()
    if (!response.ok) {
        throw new Error(typeof result.detail === 'string' ? result.detail : 'The administrative request failed.')
    }
    return result as T
}

export function getAdminPage(token: string, kind: 'users' | 'projects', after: number, signal: AbortSignal) {
    return request<Page>(token, `/${kind}?after=${after}`, signal)
}

export async function getAdminCalendarProjects(
    token: string,
    filters: { userId: string; projectId: string; startDate: string; endDate: string },
    signal: AbortSignal,
): Promise<AdminCalendarProject[]> {
    const params = new URLSearchParams({ limit: '100' })
    if (filters.userId) params.set('user_id', filters.userId)
    if (filters.projectId) params.set('project_id', filters.projectId)
    if (filters.startDate) params.set('start_date', filters.startDate)
    if (filters.endDate) params.set('end_date', filters.endDate)
    const items: AdminCalendarProject[] = []
    let after = 0
    do {
        params.set('after', String(after))
        const page = await request<{ items: AdminCalendarProject[]; next_after: number | null }>(
            token, `/calendars?${params}`, signal,
        )
        items.push(...page.items)
        after = page.next_after ?? 0
        if (page.next_after === null) break
    } while (!signal.aborted)
    return items
}

export async function getAllAdminPages(token: string, kind: 'users' | 'projects', signal: AbortSignal) {
    const items: (AdminUser | AdminProject)[] = []
    let after = 0
    do {
        const page = await getAdminPage(token, kind, after, signal)
        items.push(...page.items)
        if (page.next_after === null) break
        after = page.next_after
    } while (!signal.aborted)
    return items
}

export function previewDeletion(token: string, selection: Selection, signal: AbortSignal) {
    return request<Preview>(token, '/deletion-preview', signal, selection)
}

export function confirmDeletion(
    token: string, selection: Selection, confirmation: string, password: string, signal: AbortSignal,
) {
    return request<{ deleted_users: number; deleted_projects: number }>(token, '/deletions', signal, {
        ...selection, confirmation, password,
    })
}
