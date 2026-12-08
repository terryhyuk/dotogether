import API_URL from '../../../api/client'
import { clearSession } from '../../auth/repositories/auth'

export interface NotificationItem {
    id: number
    type: string
    summary: string
    sender: string | null
    project_title: string | null
    created_at: string
    is_read: boolean
}

export interface NotificationDetail extends NotificationItem {
    request: {
        kind: 'invitation' | 'extension'
        status: string
        project_title: string | null
        description: string | null
        start_date: string | null
        due_date: string | null
        requested_due_date: string | null
        extension_days: number | null
        historical_period: boolean
        reason: string | null
        request_id: number | null
        can_approve: boolean
    } | null
    schedule: {
        field: 'start_date' | 'due_date'
        previous_date: string | null
        new_date: string
    } | null
    result: string | null
}

interface NotificationPage {
    items: NotificationItem[]
    next_cursor: string | null
}

async function request<T>(token: string, path: string, signal: AbortSignal, read = false): Promise<T> {
    const response = await fetch(`${API_URL}/notifications${path}`, {
        method: read ? 'PATCH' : 'GET',
        headers: read
            ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
            : { Authorization: `Bearer ${token}` },
        body: read ? JSON.stringify({ is_read: true }) : undefined,
        cache: 'no-store',
        signal,
    })
    signal.throwIfAborted()
    if (response.status === 401) clearSession(token)
    if (!response.ok) throw new Error('Unable to complete the notification request.')
    return response.json()
}

export function getNotifications(token: string, cursor: string | null, signal: AbortSignal) {
    return request<NotificationPage>(token, cursor ? `?cursor=${encodeURIComponent(cursor)}` : '', signal)
}

export function getUnreadCount(token: string, signal: AbortSignal) {
    return request<{ unread_count: number }>(token, '/unread-count', signal)
}

export function getNotification(token: string, id: number, signal: AbortSignal) {
    return request<NotificationDetail>(token, `/${id}`, signal)
}

export function markNotificationRead(token: string, id: number, signal: AbortSignal) {
    return request<{ is_read: boolean }>(token, `/${id}`, signal, true)
}

export function notificationLabel(type: string) {
    const labels: Record<string, string> = {
        project_invitation: 'Project invitation',
        project_invitation_accepted: 'Invitation accepted',
        project_invitation_rejected: 'Invitation declined',
        project_schedule_changed: 'Schedule changed',
        deadline_extension_requested: 'Deadline extension requested',
        deadline_extension_approved: 'Deadline extension approved',
        deadline_extension_rejected: 'Deadline extension rejected',
        project_deleted: 'Project deleted',
    }
    return Object.hasOwn(labels, type) ? labels[type] : 'Project notification'
}
