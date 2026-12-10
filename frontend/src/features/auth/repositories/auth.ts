import API_URL from '../../../api/client'

export type Position = 'employee' | 'manager'

export interface RegistrationData {
    email: string
    password: string
    name: string
    department: string
    position: Position
}

export type UserProfile = Omit<RegistrationData, 'password'> & { id: number; is_super_admin?: true }

export class RegistrationError extends Error {
    constructor(
        message: string,
        readonly invalidFields: string[] = [],
    ) {
        super(message)
    }
}

export async function register(data: RegistrationData): Promise<UserProfile> {
    let response: Response
    try {
        response = await fetch(`${API_URL}/users/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        })
    } catch {
        throw new RegistrationError('Could not reach the registration service. Check your connection and try again.')
    }

    if (response.ok) {
        return response.json()
    }

    const body: { detail?: unknown } | null = await response.json().catch(() => null)
    const detail = body?.detail
    if (response.status === 400 && detail === 'Email already registered') {
        throw new RegistrationError('This email is already registered.', ['email'])
    }
    if (response.status === 422 && Array.isArray(detail)) {
        const fields = detail
            .map((issue: { loc?: unknown } | null) => Array.isArray(issue?.loc) ? issue.loc[1] : undefined)
            .filter((field): field is string => typeof field === 'string')
        throw new RegistrationError('Check your registration information and try again.', fields)
    }
    throw new RegistrationError('Could not create your account. Please try again.')
}

const tokenKey = 'access_token'
export const sessionEndedEvent = 'dotogether:session-ended'

export function getAccessToken() {
    return sessionStorage.getItem(tokenKey)
}

export function clearSession(token: string) {
    if (getAccessToken() === token) {
        sessionStorage.removeItem(tokenKey)
        window.dispatchEvent(new Event(sessionEndedEvent))
    }
}

export async function getCurrentUser(token: string, signal: AbortSignal): Promise<UserProfile> {
    const response = await fetch(`${API_URL}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal,
    })
    signal.throwIfAborted()
    if (response.status === 401) clearSession(token)
    if (!response.ok) throw new Error('Could not load your profile.')
    return response.json()
}

export function removeLegacyToken() {
    localStorage.removeItem(tokenKey)
}

export function getTokenExpiry(token: string): number | null {
    try {
        const parts = token.split('.')
        if (parts.length !== 3) return null
        const payload: { exp?: unknown } | null = JSON.parse(
            atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')),
        )
        const expires = payload?.exp
        return typeof expires === 'number' && Number.isSafeInteger(expires) ? expires * 1000 : null
    } catch {
        return null
    }
}

export async function login(email: string, password: string, signal: AbortSignal): Promise<void> {
    let response: Response
    try {
        response = await fetch(`${API_URL}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password }),
            signal,
        })
    } catch {
        signal.throwIfAborted()
        throw new Error('Could not reach the authentication service. Check your connection and try again.')
    }

    signal.throwIfAborted()
    if (response.status === 401) throw new Error('Invalid email or password.')
    if (response.status === 422) throw new Error('Enter your email and password.')
    if (!response.ok) throw new Error('Could not log in. Please try again.')

    const data: { access_token?: unknown; token_type?: unknown } | null =
        await response.json().catch(() => null)
    signal.throwIfAborted()
    if (typeof data?.access_token !== 'string' || !data.access_token || data.token_type !== 'bearer') {
        throw new Error('Could not log in. Please try again.')
    }
    sessionStorage.setItem(tokenKey, data.access_token)
}
