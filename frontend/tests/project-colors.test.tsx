import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { colleague, profile, project } from './fixtures'
import { endpoint, failure, json, server } from './mocks/server'
import { openApp } from './render'

const accent = (element: HTMLElement) => getComputedStyle(element).backgroundColor

test('default bar colors distinguish Personal and Team Projects', async () => {
    server.use(http.get(endpoint('/projects/'), () => json([
        project(), project({ id: 11, project_type: 'team', title: 'Team work' }),
    ])))
    openApp()
    expect(accent(await screen.findByRole('button', { name: /Planning/ }))).toBe('rgb(50, 109, 153)')
    expect(accent(screen.getByRole('button', { name: /Team work/ }))).toBe('rgb(99, 74, 154)')
})

test('a completed project can preview, save and reset its private color', async () => {
    let saved = project({ is_completed: true, project_type: 'team', is_owner: false, leader_id: 2 })
    const updates: unknown[] = []
    server.use(
        http.get(endpoint('/projects/'), () => json([saved])),
        http.get(endpoint('/projects/10/team'), () => json({ leader: colleague, members: [profile] })),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.put(endpoint('/projects/10/preference'), async ({ request }) => {
            const payload = await request.json() as { color: string | null }
            updates.push(payload)
            saved = { ...saved, personal_color: payload.color }
            return json(payload)
        }),
    )
    const { user } = openApp()
    const bar = await screen.findByRole('button', { name: /Planning/ })
    await user.click(bar)
    const modal = within(screen.getByRole('dialog'))
    await user.click(modal.getByText('Personal appearance'))
    expect(modal.getByRole('button', { name: 'Save my color' })).toBeDisabled()
    await user.click(modal.getByRole('button', { name: 'Custom color' }))
    fireEvent.change(screen.getByLabelText('HEX'), { target: { value: '#123' } })
    expect(screen.getByRole('button', { name: 'Apply color' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('HEX'), { target: { value: '#123456' } })
    await user.click(screen.getByRole('button', { name: 'Apply color' }))
    expect(accent(bar)).toBe('rgb(99, 74, 154)')
    const preview = modal.getByText('Planning', { selector: '.color-preview strong' }).parentElement!
    expect(accent(preview)).toBe('rgb(18, 52, 86)')
    expect(modal.getByRole('button', { name: 'Reset to default' })).toBeVisible()
    await user.click(modal.getByRole('button', { name: 'Save my color' }))
    await waitFor(() => expect(accent(bar)).toBe('rgb(18, 52, 86)'))
    await user.click(modal.getByRole('button', { name: 'Reset to default' }))
    await user.click(modal.getByRole('button', { name: 'Save my color' }))
    await waitFor(() => expect(accent(bar)).toBe('rgb(99, 74, 154)'))
    expect(updates).toEqual([{ color: '#123456' }, { color: null }])
})

test('a failed preset save keeps the committed calendar color', async () => {
    server.use(
        http.get(endpoint('/projects/'), () => json([project()])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
        http.put(endpoint('/projects/10/preference'), () => failure(503, 'Color could not be saved.')),
    )
    const { user } = openApp()
    const bar = await screen.findByRole('button', { name: /Planning/ })
    await user.click(bar)
    await user.click(screen.getByText('Personal appearance'))
    await user.click(screen.getByRole('button', { name: 'Berry' }))
    await user.click(screen.getByRole('button', { name: 'Save my color' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Color could not be saved.')
    expect(accent(bar)).toBe('rgb(50, 109, 153)')
})
