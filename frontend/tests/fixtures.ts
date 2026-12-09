import type { UserProfile } from '../src/features/auth/repositories/auth'
import type { CalendarProject } from '../src/features/calendar/repositories/projects'
import type { DeadlineExtension } from '../src/features/calendar/repositories/deadlines'
import type { NotificationDetail } from '../src/features/notifications/repositories/notifications'

export const today = new Date(2030, 2, 10, 12)
export const day = (date: number) => `2030-03-${String(date).padStart(2, '0')}`
export const profile: UserProfile = {
    id: 1, name: 'Pat Example', email: 'pat@example.test', department: 'Dev', position: 'employee',
}
export const colleague = { id: 2, name: 'Lee Example', department: 'Design', position: 'manager' } as const

export function token(expires = today.getTime() + 600_000) {
    const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '')
        .replace(/\+/g, '-').replace(/\//g, '_')
    return `${encode({ alg: 'fixture' })}.${encode({ sub: '1', exp: Math.floor(expires / 1000) })}.fixture`
}

export function project(overrides: Partial<CalendarProject> = {}): CalendarProject {
    return {
        id: 10, leader_id: 1, title: 'Planning', description: 'Project notes',
        start_date: day(11), due_date: day(11), is_completed: false, personal_color: null,
        project_type: 'personal', can_manage_invitations: false, can_leave_project: false,
        is_owner: true, deadline_extension_mode: 'direct', can_decide_deadline_requests: false,
        pending_deadline_count: 0, ...overrides,
    }
}

export function extension(overrides: Partial<DeadlineExtension> = {}): DeadlineExtension {
    return {
        id: 31, project_id: 10, user_id: 2, requested_due_date: day(15),
        reason: 'Review time', status: 'pending', ...overrides,
    }
}

export function notice(overrides: Partial<NotificationDetail> = {}): NotificationDetail {
    return {
        id: 41, type: 'project_deleted', summary: 'Planning was deleted.', sender: 'Lee Example',
        project_title: 'Planning', created_at: '2030-03-10T12:00:00Z', is_read: false,
        request: null, schedule: null, result: 'deleted', ...overrides,
    }
}

export function deferred() {
    let release!: () => void
    const promise = new Promise<void>(resolve => { release = resolve })
    return { promise, release }
}
