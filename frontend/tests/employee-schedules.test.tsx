import { screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { colleague, day, deferred, profile } from './fixtures'
import { endpoint, eventStream, failure, json, server } from './mocks/server'
import { openApp } from './render'

test('employees cannot enter the manager schedule view by direct URL', async () => {
    openApp('/employee-schedules')
    expect(await screen.findByRole('alert')).toHaveTextContent('Only managers can view employee schedules.')
    expect(screen.queryByRole('link', { name: 'Employee Schedules' })).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
})

test.each([false, true])('manager sees the authorized schedule projection (detail=%s)', async detailed => {
    let month = ''
    const entry = { title: 'Available schedule', start_date: day(10), due_date: day(11) }
    server.use(
        http.get(endpoint('/users/me'), () => json({ ...profile, position: 'manager' })),
        http.get(endpoint('/users'), () => json([{ ...colleague, position: detailed ? 'employee' : 'manager' }])),
        http.get(endpoint('/events/employee-schedules/2'), ({ request }) => {
            const stream = eventStream(request)
            stream.send('event: ready\n\n')
            return stream.response
        }),
        http.get(endpoint('/users/2/schedule'), ({ request }) => {
            month = new URL(request.url).searchParams.get('month') ?? ''
            return json(month === '2030-03' ? [detailed ? {
                ...entry, description: 'Authorized notes',
                deadline_extensions: [{ requested_due_date: day(13), status: 'approved', reason: 'Review time' }],
            } : entry] : [])
        }),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('link', { name: 'Employee Schedules' }))
    await user.type(screen.getByRole('searchbox'), 'Lee')
    await user.click(await screen.findByRole('button', { name: /Lee Example/ }))
    await user.click(await screen.findByRole('button', { name: 'Available schedule' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Available schedule')).toBeVisible()
    expect(month).toBe('2030-03')
    if (detailed) {
        expect(dialog.getByText('Authorized notes')).toBeVisible()
        expect(dialog.getByText('Review time')).toBeVisible()
    } else {
        expect(dialog.queryByText('Deadline extension history')).not.toBeInTheDocument()
        expect(dialog.queryByText('Authorized notes')).not.toBeInTheDocument()
    }
    expect(dialog.queryByRole('button', { name: /Edit|Delete|Approve|Invite|color/i })).not.toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Close dialog' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('No projects scheduled for this month.')).toBeVisible()
    expect(month).toBe('2030-04')
})

test('schedule REST fallback loads without ready, then access loss clears the selected schedule', async () => {
    let streams = 0
    let oldSignal: AbortSignal | undefined
    server.use(
        http.get(endpoint('/users/me'), () => json({ ...profile, position: 'manager' })),
        http.get(endpoint('/users'), () => json([colleague])),
        http.get(endpoint('/events/employee-schedules/2'), ({ request }) => {
            if (++streams > 1) return failure(403, 'Schedule restricted')
            oldSignal = request.signal
            return eventStream(request).response
        }),
        http.get(endpoint('/users/2/schedule'), () => json([{ title: 'Initial schedule', start_date: day(10), due_date: day(11) }])),
    )
    const { user } = openApp('/employee-schedules')
    await user.type(await screen.findByRole('searchbox'), 'Lee')
    await user.click(await screen.findByRole('button', { name: /Lee Example/ }))
    expect(await screen.findByRole('button', { name: 'Initial schedule' }, { timeout: 2000 })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have access to employee schedules.')
    expect(screen.queryByRole('button', { name: 'Initial schedule' })).not.toBeInTheDocument()
    await waitFor(() => expect(oldSignal?.aborted).toBe(true))
})

test('a late response for the previous month cannot replace a newer schedule', async () => {
    const stale = deferred()
    let oldRequest: AbortSignal | undefined
    server.use(
        http.get(endpoint('/users/me'), () => json({ ...profile, position: 'manager' })),
        http.get(endpoint('/users'), () => json([colleague])),
        http.get(endpoint('/events/employee-schedules/2'), ({ request }) => {
            const stream = eventStream(request)
            stream.send('event: ready\n\n')
            return stream.response
        }),
        http.get(endpoint('/users/2/schedule'), async ({ request }) => {
            if (new URL(request.url).searchParams.get('month') === '2030-03') {
                oldRequest = request.signal
                await stale.promise
                return json([{ title: 'Stale schedule', start_date: day(10), due_date: day(10) }])
            }
            return json([{ title: 'April schedule', start_date: '2030-04-10', due_date: '2030-04-10' }])
        }),
    )
    const { user } = openApp('/employee-schedules')
    await user.type(await screen.findByRole('searchbox'), 'Lee')
    await user.click(await screen.findByRole('button', { name: /Lee Example/ }))
    await waitFor(() => expect(oldRequest).toBeDefined())
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('button', { name: 'April schedule' })).toBeVisible()
    stale.release()
    expect(oldRequest?.aborted).toBe(true)
    expect(screen.queryByRole('button', { name: 'Stale schedule' })).not.toBeInTheDocument()
})
