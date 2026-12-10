import { screen, within } from '@testing-library/react'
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
