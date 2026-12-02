import API_URL from '../../../api/client'

export interface CreateProjectRequest {
    title: string
    description: string | null
    start_date: string
    due_date: string
}

export interface Project {
    id: number
    leader_id: number
    title: string
    description: string | null
    start_date: string | null
    due_date: string | null
}

/**
 * Formats a calendar date (with 0-indexed JS month) as zero-padded YYYY-MM-DD.
 */
export function formatProjectDate(year: number, month: number, day: number): string {
    const paddedMonth = String(month + 1).padStart(2, '0')
    const paddedDay = String(day).padStart(2, '0')
    return `${year}-${paddedMonth}-${paddedDay}`
}

function extractErrorMessage(data: unknown, status: number): string {
    if (status === 401 || status === 403) {
        return 'Authentication required. Please log in again.'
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

    return 'Failed to create project.'
}

/**
 * Creates a new project via POST /projects/ using the stored JWT access token.
 */
export async function createProject(payload: CreateProjectRequest): Promise<Project> {
    const token = localStorage.getItem('access_token')
    if (!token) {
        throw new Error('Authentication required. Please log in first.')
    }

    let response: Response
    try {
        response = await fetch(`${API_URL}/projects/`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(payload),
        })
    } catch {
        throw new Error('Unable to connect to the server. Please try again.')
    }

    let data: unknown = null
    try {
        data = await response.json()
    } catch {
        data = null
    }

    if (!response.ok) {
        throw new Error(extractErrorMessage(data, response.status))
    }

    return data as Project
}
