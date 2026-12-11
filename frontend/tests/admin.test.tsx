import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { profile } from './fixtures'
import { endpoint, json, server } from './mocks/server'
import { openApp } from './render'

test('a regular manager cannot open the Admin screen', async () => {
    server.use(http.get(endpoint('/users/me'), () => json({ ...profile, position: 'manager' })))
    openApp('/admin')
    expect(await screen.findByText('Super Admin access required.')).toBeVisible()
    expect(screen.queryByRole('link', { name: /^Admin$/ })).toBeNull()
})

test('admin protects its own row and submits only a reviewed selection', async () => {
    const operator = { ...profile, is_super_admin: true }
    const target = { ...profile, id: 52, name: 'Target', email: 'target@example.test', is_super_admin: false }
    let previewBody: unknown
    let confirmedBody: unknown
    server.use(
        http.get(endpoint('/users/me'), () => json(operator)),
        http.get(endpoint('/admin/users'), () => json({
            items: confirmedBody ? [operator] : [operator, target], next_after: null,
        })),
        http.get(endpoint('/admin/projects'), () => json({ items: [], next_after: null })),
        http.get(endpoint('/admin/calendars'), () => json({ items: [], next_after: null })),
        http.post(endpoint('/admin/deletion-preview'), async ({ request }) => {
            previewBody = await request.json()
            return json({
                users: [target], projects: [], confirmation: 'fixture-confirmation',
                counts: { memberships: 0, extensions: 0, preferences: 0, notifications: 0 },
                surviving_project_ids: [],
            })
        }),
        http.post(endpoint('/admin/deletions'), async ({ request }) => {
            confirmedBody = await request.json()
            return json({ deleted_users: 1, deleted_projects: 0 })
        }),
    )
    const { user } = openApp('/admin')
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    expect(await screen.findByRole('checkbox', { name: /Super Admin.*protected/ })).toBeDisabled()
    expect(screen.getByRole('link', { name: /^Admin$/ })).toBeVisible()
    await user.click(screen.getByRole('checkbox', { name: /Target/ }))
    await user.click(screen.getByRole('button', { name: 'Review deletion' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirm deletion' })
    const submit = within(dialog).getByRole('button', { name: 'Permanently delete selected records' })
    expect(previewBody).toEqual({ user_ids: [52], project_ids: [] })
    expect(submit).toBeDisabled()
    expect(confirmedBody).toBeUndefined()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(confirmedBody).toBeUndefined()

    await user.click(screen.getByRole('button', { name: 'Review deletion' }))
    const confirmed = await screen.findByRole('dialog', { name: 'Confirm deletion' })
    await user.type(within(confirmed).getByLabelText('Confirm your password'), 'synthetic-password')
    await user.click(within(confirmed).getByRole('button', { name: 'Permanently delete selected records' }))
    expect(await screen.findByText('Deleted 1 user(s) and 0 project(s).')).toBeVisible()
    expect(confirmedBody).toEqual({
        user_ids: [52], project_ids: [], confirmation: 'fixture-confirmation', password: 'synthetic-password',
    })
})

test('Super Admin can filter the unified calendar and inspect schedule ownership and participants', async () => {
    const operator = { ...profile, is_super_admin: true }
    const calendarProject = {
        id: 81, leader_id: 52, title: 'Launch planning', description: 'Coordinate release work.',
        start_date: '2030-03-11', due_date: '2030-03-13', is_completed: false, project_type: 'team',
        owner: { id: 52, name: 'Jamie Lee', department: 'Dev', position: 'employee' },
        participants: [{ id: 1, name: 'Pat Example', department: 'Dev', position: 'employee' }],
    }
    const observedCalendarQueries: URLSearchParams[] = []
    server.use(
        http.get(endpoint('/users/me'), () => json(operator)),
        http.get(endpoint('/admin/users'), () => json({ items: [operator, {
            ...calendarProject.owner, email: 'jamie@example.test', is_super_admin: false,
        }], next_after: null })),
        http.get(endpoint('/admin/projects'), () => json({ items: [calendarProject], next_after: null })),
        http.get(endpoint('/admin/calendars'), ({ request }) => {
            const params = new URL(request.url).searchParams
            observedCalendarQueries.push(params)
            return json({ items: [calendarProject], next_after: null })
        }),
    )
    const { user } = openApp('/admin')
    expect(await screen.findByRole('heading', { name: 'All Calendars' })).toBeVisible()
    expect(await screen.findByRole('button', { name: /Launch planning/ })).toBeVisible()
    await user.click(screen.getByRole('button', { name: /Launch planning/ }))
    expect(await screen.findByText('Jamie Lee · Dev · employee')).toBeVisible()
    expect(screen.getByText('Pat Example (Dev)')).toBeVisible()
    expect(screen.getByText('2030-03-11')).toBeVisible()
    expect(screen.getByText('2030-03-13')).toBeVisible()
    expect(screen.getByText('In progress')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.selectOptions(screen.getByLabelText('User'), '52')
    await user.selectOptions(screen.getByLabelText('Project'), '81')
    expect(await screen.findByText('1 project(s) match the selected filters.')).toBeVisible()
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2030-03-12' } })
    await waitFor(() => {
        const filtered = observedCalendarQueries.some(params =>
            params.get('user_id') === '52' && params.get('project_id') === '81' &&
            params.get('start_date') === '2030-03-12' && params.get('end_date') === '2030-03-31')
        expect(filtered).toBe(true)
    })
})
