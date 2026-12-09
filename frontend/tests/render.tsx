import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'
import { today, token } from './fixtures'

export function openApp(path = '/calendar', session: string | null = token()) {
    vi.setSystemTime(today)
    window.history.replaceState(null, '', path)
    if (session) sessionStorage.setItem('access_token', session)
    return { ...render(<App />), user: userEvent.setup() }
}
