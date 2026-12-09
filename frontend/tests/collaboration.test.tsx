import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { expect, test } from 'vitest'
import InvitationPicker from '../src/features/calendar/components/InvitationPicker'
import { colleague, deferred, profile, project, token } from './fixtures'
import { endpoint, failure, json, noContent, server } from './mocks/server'
import { openApp } from './render'

test('owner cancels pending invitations and removes accepted participants', async () => {
    const pending = { ...colleague, id: 3, name: 'Sam Example' }
    let rows = [{ id: 21, status: 'accepted', invitee: colleague }, { id: 22, status: 'pending', invitee: pending }]
    server.use(
        http.get(endpoint('/projects/'), () => json([project({ project_type: 'team', can_manage_invitations: true })])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.get(endpoint('/projects/10/team'), () => json({
            leader: profile, members: rows.filter(row => row.status === 'accepted').map(row => row.invitee),
        })),
        http.get(endpoint('/collaborations/project/10'), () => json(rows)),
        http.post(endpoint('/collaborations/22/cancel'), () => {
            rows = rows.map(row => row.id === 22 ? { ...row, status: 'cancelled' } : row)
            return noContent()
        }),
        http.post(endpoint('/collaborations/21/remove'), () => {
            rows = rows.map(row => row.id === 21 ? { ...row, status: 'removed' } : row)
            return noContent()
        }),
        http.get(endpoint('/users'), () => json([colleague, pending])),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    await user.click(screen.getByText('Invitation history'))
    await user.click(await screen.findByRole('button', { name: 'Cancel invitation for Sam Example' }))
    expect(await screen.findByText(/Sam Example · Design · cancelled/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Invite Members' }))
    await user.type(screen.getByRole('searchbox'), 'Design')
    expect(await screen.findByRole('button', { name: /Lee Example.*already invited or participating/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Remove Lee Example' }))
    expect(await screen.findByText('No accepted team members yet.')).toBeVisible()
    expect(await screen.findByText(/Lee Example · Design · removed/)).toBeVisible()
})

test('a participant can leave and the project disappears from their calendar', async () => {
    let left = false
    server.use(
        http.get(endpoint('/projects/'), () => json(left ? [] : [
            project({ project_type: 'team', is_owner: false, can_leave_project: true, leader_id: 2 }),
        ])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.get(endpoint('/projects/10/team'), () => json({ leader: colleague, members: [profile] })),
        http.post(endpoint('/collaborations/project/10/leave'), () => { left = true; return noContent() }),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave project' }))
    expect(await screen.findByText('No projects scheduled for this month.')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('the invitation picker ignores stale results and can retry a failed search', async () => {
    const stale = deferred()
    let firstStarted = false
    let attempts = 0
    server.use(http.get(endpoint('/users'), async ({ request }) => {
        if (new URL(request.url).searchParams.get('q') === 'old') {
            firstStarted = true
            await stale.promise
            return json([{ ...colleague, name: 'Stale result' }])
        }
        if (++attempts === 1) return failure(503, 'Search unavailable.')
        return json([colleague])
    }))
    sessionStorage.setItem('access_token', token())
    const user = userEvent.setup()
    render(<InvitationPicker selected={[]} disabled={false} onChange={() => undefined} />)
    const input = screen.getByRole('searchbox')
    await user.type(input, 'old')
    await waitFor(() => expect(firstStarted).toBe(true))
    await user.clear(input)
    await user.type(input, 'new')
    expect(await screen.findByRole('alert')).toHaveTextContent('Search unavailable.')
    await user.click(screen.getByRole('button', { name: 'Retry search' }))
    expect(await screen.findByRole('button', { name: /Lee Example/ })).toBeVisible()
    stale.release()
    expect(screen.queryByRole('button', { name: /Stale result/ })).not.toBeInTheDocument()
})
