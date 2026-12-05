import API_URL from '../../../api/client'

export type Position = 'employee' | 'manager'

export interface RegistrationData {
    email: string
    password: string
    name: string
    department: string
    position: Position
}

type RegisteredUser = Omit<RegistrationData, 'password'> & { id: number }

export class RegistrationError extends Error {
    constructor(
        message: string,
        readonly invalidFields: string[] = [],
    ) {
        super(message)
    }
}

export async function register(data: RegistrationData): Promise<RegisteredUser> {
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

export async function login(email: string, password: string) {

    const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            email,
            password,
        }),
    })

    const data = await response.json()

    if (!response.ok){
        throw new Error(data.detail || 'Login failed')
    }
    return data
}
