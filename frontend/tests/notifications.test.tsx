import { screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { colleague, day, extension, notice, project } from './fixtures'
import { endpoint, eventStream, failure, json, noContent, server } from './mocks/server'
import { openApp } from './render'

const inboxButton = () => screen.getByRole('button', { name: /^Notifications/ })

test('inbox preserves the calendar, marks only the opened item, and reads deleted-project snapshots', async () => {
    const item = notice()
    const another = notice({ id: 42, project_title: 'Other project', summary: 'Other item.' })
    let read = false
    const writes: unknown[] = []
    server.use(
        http.get(endpoint('/notifications'), () => json({
            items: [{ ...item, is_read: read }, another], next_cursor: null,
        })),
        http.get(endpoint('/notifications/41'), () => json({ ...item, is_read: read })),
        http.get(endpoint('/notifications/unread-count'), () => json({ unread_count: read ? 1 : 2 })),
        http.patch(endpoint('/notifications/41'), async ({ request }) => {
            writes.push(await request.json())
            read = true
            return json({ is_read: true })
        }),
    )
    const { user } = openApp()
    await screen.findByRole('heading', { name: 'My Calendar' })
    await user.click(screen.getByRole('button', { name: 'Next' }))
    const date = screen.getByRole('button', { name: 'Create project for day 11' })
    await user.click(date)
    await user.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(date).toHaveClass('calendar-cell--selected')
    await user.click(inboxButton())
    await user.click(await screen.findByRole('button', { name: /Planning was deleted/ }))
    expect(await screen.findByRole('heading', { name: 'Planning' })).toBeVisible()
    expect(screen.getByText('Planning was deleted.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Approve|Accept/ })).not.toBeInTheDocument()
    await waitFor(() => expect(inboxButton()).toHaveAccessibleName('Notifications, 1 unread'))
    await user.click(screen.getByRole('button', { name: /Back to notifications/ }))
    expect(await screen.findByRole('button', { name: /Planning was deleted.*Read/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /Other item.*Unread/ })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Close notifications' }))
    expect(inboxButton()).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'April 2030' })).toBeVisible()
    expect(date).toHaveClass('calendar-cell--selected')
    expect(writes).toEqual([{ is_read: true }])
})

test('inbox exposes loading, retry, empty and cursor pagination states', async () => {
    let calls = 0
    const cursors: Array<string | null> = []
    server.use(http.get(endpoint('/notifications'), ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor')
        cursors.push(cursor)
        if (++calls === 1) return failure(503, 'Inbox unavailable')
        if (calls === 2) return json({ items: [], next_cursor: null })
        return json(cursor ? { items: [notice({ id: 42, summary: 'Older entry' })], next_cursor: null }
            : { items: [notice()], next_cursor: 'older/date' })
    }))
    const { user } = openApp()
    await user.click(inboxButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load notifications.')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No notifications.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Close notifications' }))
    await user.click(inboxButton())
    await user.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Older entry')).toBeVisible()
    expect(cursors).toEqual([null, null, null, null, 'older/date'])
})

const invitation = { id: 21, project_title: 'Shared plan', invited_at: '2030-03-10T12:00:00Z' }

test.each(['accepted', 'rejected'] as const)('unlinked pending invitation is %s from the panel', async status => {
    let response: unknown
    let stream: ReturnType<typeof eventStream> | undefined
    server.use(
        http.get(endpoint('/events/projects'), ({ request }) => {
            stream = eventStream(request)
            return stream.response
        }),
        http.get(endpoint('/collaborations/pending'), () => json(response ? [] : [invitation])),
        http.get(endpoint('/projects/'), () => json(
            (response as { status?: string } | undefined)?.status === 'accepted' ? [project({ title: 'Shared plan' })] : [],
        )),
        http.post(endpoint('/collaborations/21/respond'), async ({ request }) => {
            response = await request.json()
            if (status === 'accepted') stream?.send('event: projects.changed\n\n')
            return noContent()
        }),
    )
    const { user } = openApp()
    await user.click(inboxButton())
    await user.click(screen.getByRole('button', { name: 'Pending requests' }))
    await user.click(await screen.findByRole('button', {
        name: `${status === 'accepted' ? 'Accept' : 'Reject'} invitation to Shared plan`,
    }))
    await waitFor(() => expect(response).toEqual({ status }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Accept invitation to Shared plan' })).not.toBeInTheDocument())
    if (status === 'accepted') expect(await screen.findByRole('button', { name: /Shared plan/ })).toBeVisible()
})

test('linked invitation actions disappear when the request becomes unavailable', async () => {
    const item = notice({
        type: 'project_invitation', summary: 'You were invited.', is_read: true, result: null,
        request: {
            kind: 'invitation', status: 'pending', request_id: 21, project_title: 'Shared plan',
            description: null, start_date: day(11), due_date: day(11), requested_due_date: null,
            reason: null, extension_days: null, historical_period: false, can_approve: false,
        },
    })
    let response: unknown
    server.use(
        http.get(endpoint('/notifications'), () => json({ items: [item], next_cursor: null })),
        http.get(endpoint('/notifications/41'), () => json(response ? { ...item, request: null } : item)),
        http.post(endpoint('/collaborations/21/respond'), async ({ request }) => {
            response = await request.json()
            return noContent()
        }),
    )
    const { user } = openApp()
    await user.click(inboxButton())
    await user.click(await screen.findByRole('button', { name: /You were invited/ }))
    await user.click(await screen.findByRole('button', { name: 'Decline' }))
    expect(await screen.findByText('The associated request is unavailable.')).toBeVisible()
    expect(response).toEqual({ status: 'rejected' })
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument()
})

test.each(['approved', 'rejected'] as const)('an unlinked deadline request can be %s by its owner', async status => {
    let current = project({ project_type: 'team', can_decide_deadline_requests: true, pending_deadline_count: 1 })
    let row = extension()
    let decision: unknown
    server.use(
        http.get(endpoint('/projects/'), () => json([current])),
        http.get(endpoint('/collaborations/pending'), () => json([])),
        http.get(endpoint('/collaborations/project/10'), () => json([{ id: 21, invitee: colleague, status: 'accepted' }])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([row])),
        http.patch(endpoint('/deadline-extensions/31'), async ({ request }) => {
            decision = await request.json()
            row = extension({ status })
            current = { ...current, pending_deadline_count: 0, due_date: day(status === 'approved' ? 15 : 11) }
            return json(row)
        }),
    )
    const { user } = openApp()
    await user.click(inboxButton())
    await user.click(screen.getByRole('button', { name: 'Pending requests' }))
    const section = within(await screen.findByRole('region', { name: 'Pending deadline extensions' }))
    await user.click(await section.findByRole('button', { name: /Planning/ }))
    await user.click(screen.getByRole('button', { name: status === 'approved' ? 'Approve' : 'Reject' }))
    expect(await screen.findByText(`Request ${status}.`)).toBeVisible()
    expect(decision).toEqual(status === 'approved' ? { status, expected_due_date: day(11) } : { status })
})

test('linked stale approval requires explicit review of the updated deadline', async () => {
    let due = day(11)
    let done = false
    const writes: unknown[] = []
    const item = notice({
        type: 'deadline_extension_requested', is_read: true, summary: 'More time requested.', result: null,
    })
    server.use(
        http.get(endpoint('/notifications'), () => json({ items: [item], next_cursor: null })),
        http.get(endpoint('/notifications/41'), () => json({ ...item, request: {
            kind: 'extension', status: done ? 'approved' : 'pending', request_id: done ? null : 31,
            project_title: 'Planning', description: 'Review', start_date: day(11), due_date: due,
            requested_due_date: day(15), reason: 'Review time', extension_days: 4,
            historical_period: false, can_approve: !done,
        } })),
        http.patch(endpoint('/deadline-extensions/31'), async ({ request }) => {
            writes.push(await request.json())
            if (writes.length === 1) {
                due = day(12)
                return failure(409, 'The deadline changed.')
            }
            done = true
            return json(extension({ status: 'approved' }))
        }),
    )
    const { user } = openApp()
    await user.click(inboxButton())
    await user.click(await screen.findByRole('button', { name: /More time requested/ }))
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The deadline changed.')
    const review = await screen.findByRole('button', { name: 'Review updated deadline' })
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    await user.click(review)
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(writes).toEqual([
        { status: 'approved', expected_due_date: day(11) }, { status: 'approved', expected_due_date: day(12) },
    ]))
})


test('the inbox can retry marking an item read without losing the open detail', async () => {
    let writes = 0
    const item = notice()
    server.use(
        http.get(endpoint('/notifications'), () => json({ items: [item], next_cursor: null })),
        http.get(endpoint('/notifications/41'), () => json({ ...item, is_read: writes > 1 })),
        http.patch(endpoint('/notifications/41'), () => ++writes === 1
            ? failure(503, 'Try again') : json({ is_read: true })),
        http.get(endpoint('/notifications/unread-count'), () => json({ unread_count: writes > 1 ? 0 : 1 })),
    )
    const { user } = openApp()
    await user.click(inboxButton())
    await user.click(await screen.findByRole('button', { name: /Planning was deleted/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not mark this notification as read.')
    await user.click(screen.getByRole('button', { name: 'Retry read' }))
    await waitFor(() => expect(inboxButton()).toHaveAccessibleName('Notifications, 0 unread'))
    expect(await screen.findByRole('heading', { name: 'Planning' })).toBeVisible()
    expect(writes).toBe(2)
})
