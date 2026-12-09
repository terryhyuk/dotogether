import API_URL from '../../../api/client'
import { clearSession } from '../../auth/repositories/auth'

type ScheduleSummary = {
    title: string
    start_date: string
    due_date: string
}

type ScheduleExtension = {
    requested_due_date: string | null
    status: string
    reason: string | null
}

export type ScheduleProject = ScheduleSummary | (ScheduleSummary & {
    description: string | null
    deadline_extensions: ScheduleExtension[]
})

export class ScheduleUnavailable extends Error {
    constructor(readonly status: number) {
        super(status === 403 ? 'You do not have access to employee schedules.' : 'This schedule is unavailable.')
    }
}

export async function getEmployeeSchedule(token: string, userId: number, month: string, signal: AbortSignal): Promise<ScheduleProject[]> {
    const response = await fetch(`${API_URL}/users/${userId}/schedule?month=${encodeURIComponent(month)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal,
    })
    signal.throwIfAborted()
    if (response.status === 401) clearSession(token)
    if (response.status === 403 || response.status === 404 || response.status === 422) {
        throw new ScheduleUnavailable(response.status)
    }
    if (!response.ok) throw new Error('Could not load the schedule.')
    return response.json()
}
