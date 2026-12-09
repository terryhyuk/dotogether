import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test, vi } from 'vitest'
import { colleague, day, deferred, profile, project } from './fixtures'
import { endpoint, failure, json, noContent, server } from './mocks/server'
import { openApp } from './render'

test.each([false, true])('creates a project with the selected dates and invitees (team=%s)', async team => {
    const gate = deferred()
    const writes: unknown[] = []
    server.use(
        http.get(endpoint('/users'), ({ request }) => {
            expect(new URL(request.url).searchParams.get('q')).toBe('Lee')
            return json([colleague])
        }),
        http.post(endpoint('/projects/'), async ({ request }) => {
            writes.push(await request.json())
            await gate.promise
            return json(project({ title: 'Review plan', project_type: team ? 'team' : 'personal' }), { status: 201 })
        }),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: 'Create project for day 11' }))
    const modal = within(screen.getByRole('dialog', { name: 'Create Project' }))
    await user.click(modal.getByRole('button', { name: 'Create Project' }))
    expect(await modal.findByText('Project name is required.')).toBeVisible()
    await user.type(modal.getByLabelText('Project Name'), '  Review plan  ')
    fireEvent.change(modal.getByLabelText('End Date'), { target: { value: day(10) } })
    // Submit a reversed date pair and assert it never reaches the API.
    fireEvent.submit(modal.getByRole('button', { name: 'Create Project' }).closest('form')!)
    expect(await modal.findByText('Start Date must be on or before End Date.')).toBeVisible()
    expect(writes).toEqual([])
    fireEvent.change(modal.getByLabelText('End Date'), { target: { value: day(11) } })
    if (team) {
        await user.click(modal.getByRole('button', { name: 'Invite Members' }))
        await user.type(modal.getByRole('searchbox'), 'Lee')
        const colleagueButton = await modal.findByRole('button', { name: /Lee Example · Design/ })
        await user.click(colleagueButton)
        expect(colleagueButton).toBeDisabled()
    }
    await user.dblClick(modal.getByRole('button', { name: 'Create Project' }))
    expect(modal.getByRole('button', { name: 'Creating…' })).toBeDisabled()
    gate.release()
    expect(await screen.findByRole('button', { name: /Review plan/ })).toBeVisible()
    expect(writes).toEqual([{
        title: 'Review plan', description: null, start_date: day(11), due_date: day(11),
        personal_color: null, invitee_ids: team ? [colleague.id] : [],
    }])
})

test('owner can edit, complete using server state, and delete with confirmation', async () => {
    let saved = project()
    let deleted = false
    const updates: unknown[] = []
    server.use(
        http.get(endpoint('/projects/'), () => json(deleted ? [] : [saved])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.put(endpoint('/projects/10'), async ({ request }) => {
            const body = await request.json() as Record<string, unknown>
            updates.push(body)
            saved = body.is_completed ? { ...saved, is_completed: true, due_date: day(10), start_date: day(10) }
                : { ...saved, title: 'Revised planning', description: null }
            return json(saved)
        }),
        http.delete(endpoint('/projects/10'), () => { deleted = true; return noContent() }),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    await user.click(screen.getByRole('button', { name: 'Edit Project' }))
    await user.clear(screen.getByLabelText('Project Name'))
    await user.type(screen.getByLabelText('Project Name'), 'Revised planning')
    await user.clear(screen.getByLabelText('Description'))
    await user.click(screen.getByRole('button', { name: 'Save project details' }))
    expect(await screen.findByRole('heading', { name: 'Revised planning' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Mark complete' }))
    await waitFor(() => expect(screen.getByLabelText('End Date')).toHaveValue(day(10)))
    expect(screen.queryByRole('button', { name: 'Edit Project' })).not.toBeInTheDocument()
    expect(updates).toEqual([
        { title: 'Revised planning', description: null },
        { is_completed: true, completion_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    ])
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await user.click(screen.getByRole('button', { name: 'Delete project' }))
    expect(deleted).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Delete project' }))
    expect(await screen.findByText('No projects scheduled for this month.')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('participants can read team details and roster without owner controls or history requests', async () => {
    server.use(
        http.get(endpoint('/projects/'), () => json([project({
            project_type: 'team', is_owner: false, leader_id: 2, can_leave_project: true,
        })])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.get(endpoint('/projects/10/team'), () => json({ leader: colleague, members: [profile] })),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText(colleague.name)).toBeVisible()
    expect(dialog.getByText('Project notes')).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Leave project' })).toBeVisible()
    for (const name of ['Edit Project', 'Mark complete', 'Delete project', 'Invite Members']) {
        expect(dialog.queryByRole('button', { name })).not.toBeInTheDocument()
    }
    expect(dialog.queryByText('Invitation history')).not.toBeInTheDocument()
})

test('a failed edit leaves the draft available and shows the error', async () => {
    server.use(
        http.get(endpoint('/projects/'), () => json([project()])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.put(endpoint('/projects/10'), () => failure(409, 'Project changed; review the draft.')),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    await user.click(screen.getByRole('button', { name: 'Edit Project' }))
    await user.type(screen.getByLabelText('Project Name'), ' draft')
    await user.click(screen.getByRole('button', { name: 'Save project details' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Project changed; review the draft.')
    expect(screen.getByLabelText('Project Name')).toHaveValue('Planning draft')
})
