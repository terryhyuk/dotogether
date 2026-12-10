import { act, fireEvent, screen } from '@testing-library/react'
import { http } from 'msw'
import { expect, test, vi } from 'vitest'
import { deferred, profile, today, token } from './fixtures'
import { endpoint, failure, json, server } from './mocks/server'
import { openApp } from './render'

test('sign-in validates input, reports invalid credentials, and submits only once while pending', async () => {
    const gate = deferred()
    const bodies: unknown[] = []
    server.use(http.post(endpoint('/auth/login'), async ({ request }) => {
        bodies.push(await request.json())
        if (bodies.length === 1) return failure(401, 'Invalid credentials')
        await gate.promise
        return json({ access_token: token(), token_type: 'bearer' })
    }))
    const { user } = openApp('/', null)
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email and password.')
    expect(bodies).toHaveLength(0)
    await user.type(screen.getByLabelText('Email'), profile.email)
    await user.type(screen.getByLabelText('Password'), 'fixture-password')
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(await screen.findByText('Invalid email or password.')).toBeVisible()
    await user.dblClick(screen.getByRole('button', { name: 'Login' }))
    expect(await screen.findByRole('button', { name: 'Logging in…' })).toBeDisabled()
    gate.release()
    expect(await screen.findByRole('heading', { name: 'My Calendar' })).toBeVisible()
    expect(bodies).toEqual(Array(2).fill({ email: profile.email, password: 'fixture-password' }))
    expect(sessionStorage.getItem('access_token')).toBe(token())
    expect(localStorage.getItem('access_token')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBeNull()
})

test.each([
    [422, 'Enter your email and password.'],
    [503, 'Could not log in. Please try again.'],
    ['network', 'Could not reach the authentication service. Check your connection and try again.'],
] as const)('sign-in restores the button after %s failure', async (status, message) => {
    server.use(http.post(endpoint('/auth/login'), () =>
        status === 'network' ? Response.error() : failure(status, 'Sign-in failed'),
    ))
    const { user } = openApp('/', null)
    await user.type(screen.getByLabelText('Email'), profile.email)
    await user.type(screen.getByLabelText('Password'), 'fixture-password')
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled()
    expect(sessionStorage.getItem('access_token')).toBeNull()
})

test('sign-in aborts after 90 seconds and allows a retry', async () => {
    server.use(http.post(endpoint('/auth/login'), () =>
        json({ access_token: token(), token_type: 'bearer' }),
    ))
    const { user } = openApp('/', null)
    await user.type(screen.getByLabelText('Email'), profile.email)
    await user.type(screen.getByLabelText('Password'), 'fixture-password')

    vi.useFakeTimers()
    const aborted = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) =>
        new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                aborted()
                reject(init.signal?.reason)
            }, { once: true })
        }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Login' }))
    await act(() => vi.advanceTimersByTimeAsync(89_999))
    expect(aborted).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Logging in…' })).toBeDisabled()

    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(aborted).toHaveBeenCalledOnce()
    expect(screen.getByRole('alert')).toHaveTextContent('Login timed out. Please try again.')
    expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled()
    expect(sessionStorage.getItem('access_token')).toBeNull()

    vi.useRealTimers()
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(await screen.findByRole('heading', { name: 'My Calendar' })).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBe(token())
})

test('registration validates the form and maps duplicate-email and server field errors', async () => {
    const bodies: unknown[] = []
    server.use(http.post(endpoint('/users/signup'), async ({ request }) => {
        bodies.push(await request.json())
        if (bodies.length === 1) return failure(400, 'Email already registered')
        if (bodies.length === 2) return json({ detail: [{ loc: ['body', 'department'] }] }, { status: 422 })
        return json(profile)
    }))
    const { user } = openApp('/register', null)
    const submit = screen.getByRole('button', { name: 'Create account' })
    await user.click(submit)
    for (const name of ['Email', 'Password', 'Confirm Password', 'Name', 'Department', 'Organizational position']) {
        expect(screen.getByLabelText(name, { exact: true })).toHaveAttribute('aria-invalid', 'true')
    }
    expect(bodies).toHaveLength(0)
    await user.type(screen.getByLabelText('Email'), 'invalid')
    await user.type(screen.getByLabelText('Password', { exact: true }), 'fixture-password')
    await user.type(screen.getByLabelText('Confirm Password'), 'different')
    await user.type(screen.getByLabelText('Name'), ' Pat Example ')
    await user.selectOptions(screen.getByLabelText('Department'), 'Dev')
    await user.selectOptions(screen.getByLabelText('Organizational position'), 'manager')
    await user.click(submit)
    expect(screen.getByText('Passwords do not match.')).toBeVisible()
    expect(screen.getByText('Enter a valid email address.')).toBeVisible()
    expect(bodies).toHaveLength(0)
    await user.clear(screen.getByLabelText('Email'))
    await user.type(screen.getByLabelText('Email'), profile.email)
    await user.clear(screen.getByLabelText('Confirm Password'))
    await user.type(screen.getByLabelText('Confirm Password'), 'fixture-password')
    await user.click(submit)
    expect(await screen.findByText('This email is already registered.')).toBeVisible()
    await user.click(submit)
    expect(await screen.findByText('Check this field.')).toBeVisible()
    expect(screen.getByLabelText('Department')).toHaveAttribute('aria-invalid', 'true')
    await user.click(submit)
    expect(await screen.findByText('Your account is ready.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible()
    expect(bodies).toEqual(Array(3).fill({
        email: profile.email, password: 'fixture-password', name: profile.name, department: 'Dev', position: 'manager',
    }))
    expect(sessionStorage.getItem('access_token')).toBeNull()
})

test.each([null, token(today.getTime() - 1000)])('rejects a missing or expired session', async session => {
    localStorage.setItem('access_token', 'legacy-fixture')
    openApp('/calendar', session)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBeNull()
    expect(localStorage.getItem('access_token')).toBeNull()
})

test('a protected request returning 401 ends the active session', async () => {
    server.use(http.get(endpoint('/projects/'), () => failure(401, 'Expired')))
    openApp()
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBeNull()
})

test('a transient profile error can be retried without ending the session', async () => {
    let calls = 0
    server.use(http.get(endpoint('/users/me'), () => ++calls === 1 ? failure(503, 'Retry') : json(profile)))
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: 'Retry profile' }))
    expect(await screen.findByText(profile.name)).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBe(token())
})

test('a login response arriving after navigation cannot install a session', async () => {
    const gate = deferred()
    let requested = false
    server.use(http.post(endpoint('/auth/login'), async () => {
        requested = true
        await gate.promise
        return json({ access_token: token(), token_type: 'bearer' })
    }))
    const { user } = openApp('/', null)
    await user.type(screen.getByLabelText('Email'), profile.email)
    await user.type(screen.getByLabelText('Password'), 'fixture-password')
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(requested).toBe(true)
    await user.click(screen.getByRole('link', { name: 'Create an account' }))
    gate.release()
    expect(await screen.findByRole('heading', { name: 'Create an account' })).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBeNull()
})


test('restoring the page rechecks an expired session', async () => {
    openApp('/calendar', token(today.getTime() + 60_000))
    expect(await screen.findByRole('heading', { name: 'My Calendar' })).toBeVisible()
    vi.setSystemTime(today.getTime() + 61_000)
    fireEvent(window, new Event('pageshow'))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(sessionStorage.getItem('access_token')).toBeNull()
})
