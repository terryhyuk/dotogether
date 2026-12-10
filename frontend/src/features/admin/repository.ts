import API_URL from '../../api/client'
import { clearSession, type RegistrationData } from '../auth/repositories/auth'

export type AdminUser = Omit<RegistrationData, 'password'> & { id: number; is_super_admin: boolean }
export type AdminProject = {
    id: number
    title: string
    leader_id: number
    start_date: string | null
    due_date: string | null
    is_completed: boolean
    project_type: 'personal' | 'team'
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
