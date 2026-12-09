import { act, screen, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { expect, test, vi } from 'vitest'
import { day, deferred, profile, project } from './fixtures'
import { endpoint, eventStream, json, server } from './mocks/server'
import { openApp } from './render'

test('session events refresh visible data, reconnect and stop on logout', async () => {
    const streams: ReturnType<typeof eventStream>[] = []
    const signals: AbortSignal[] = []
    let title = 'Initial plan'
    let unread = 0
    server.use(
        http.get(endpoint('/events/projects'), ({ request }) => {
            expect(new URL(request.url).searchParams.get('include_notifications')).toBe('true')
            expect(request.headers.get('accept')).toBe('text/event-stream')
            signals.push(request.signal)
            const stream = eventStream(request)
            streams.push(stream)
            stream.send('event: ready\n\n')
            return stream.response
        }),
        http.get(endpoint('/projects/'), () => json([project({ title, project_type: 'team', is_owner: false })])),
        http.get(endpoint('/projects/10/team'), () => json({
            leader: profile, members: unread === 0 ? [] : [{ ...profile, id: 2, name: 'New member' }],
        })),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.get(endpoint('/notifications/unread-count'), () => json({ unread_count: unread })),
    )
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Initial plan/ }))
    expect(await screen.findByText('No accepted team members yet.')).toBeVisible()
    unread = 2
    await act(async () => streams[0].send('event: invitations.changed\n\nevent: notifications.changed\n\n'))
    expect(await screen.findByText('New member')).toBeVisible()
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeVisible()
    title = 'Live update'
    await act(async () => streams[0].send('event: projects.changed\n\n'))
    expect(await screen.findByRole('heading', { name: 'Live update' })).toBeVisible()
    title = 'Recovered plan'
    await act(async () => streams[0].close())
    expect(await screen.findByRole('heading', { name: 'Recovered plan' }, { timeout: 2500 })).toBeVisible()
    expect(streams).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible()
    await waitFor(() => expect(signals[1].aborted).toBe(true))
})

test('a newer invalidation wins over an in-flight calendar snapshot', async () => {
    const stale = deferred()
    let stream: ReturnType<typeof eventStream> | undefined
    let reads = 0
    server.use(
        http.get(endpoint('/events/projects'), ({ request }) => {
            stream = eventStream(request)
            return stream.response
        }),
        http.get(endpoint('/projects/'), async () => {
            if (++reads === 1) {
                await stale.promise
                return json([project({ title: 'Stale snapshot' })])
            }
            return json([project({ title: 'Latest snapshot' })])
        }),
    )
    openApp()
    await waitFor(() => expect(reads === 1 && stream).toBeTruthy())
    // A scoped unread read confirms the event was consumed before releasing the stale response.
    let reconciliations = 0
    server.use(http.get(endpoint('/notifications/unread-count'), () => {
        reconciliations++
        return json({ unread_count: 1 })
    }))
    await act(async () => stream!.send('event: ready\n\n'))
    await waitFor(() => expect(reconciliations).toBe(1))
    stale.release()
    expect(await screen.findByRole('button', { name: /Latest snapshot/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Stale snapshot/ })).not.toBeInTheDocument()
})

test('schedule.changed refreshes only the selected target and month', async () => {
    let stream: ReturnType<typeof eventStream> | undefined
    let title = 'Initial schedule'
    let projectReads = 0
    server.use(
        http.get(endpoint('/users/me'), () => json({ ...profile, position: 'manager' })),
        http.get(endpoint('/users'), () => json([{ id: 2, name: 'Lee Example', department: 'Dev', position: 'employee' }])),
        http.get(endpoint('/projects/'), () => { projectReads++; return json([]) }),
        http.get(endpoint('/events/employee-schedules/2'), ({ request }) => {
            expect(new URL(request.url).searchParams.get('month')).toBe('2030-03')
            stream = eventStream(request)
            stream.send('event: ready\n\n')
            return stream.response
        }),
        http.get(endpoint('/users/2/schedule'), () => json([{ title, start_date: day(10), due_date: day(10) }])),
    )
    const { user } = openApp('/employee-schedules')
    await user.type(await screen.findByRole('searchbox'), 'Lee')
    await user.click(await screen.findByRole('button', { name: /Lee Example/ }))
    expect(await screen.findByRole('button', { name: 'Initial schedule' })).toBeVisible()
    title = 'Updated schedule'
    await act(async () => stream!.send('event: schedule.changed\n\n'))
    expect(await screen.findByRole('button', { name: 'Updated schedule' })).toBeVisible()
    expect(projectReads).toBe(0)
})
