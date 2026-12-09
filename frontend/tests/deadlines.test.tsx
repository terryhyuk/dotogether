import { fireEvent, screen, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { colleague, day, extension, profile, project } from './fixtures'
import { endpoint, json, server } from './mocks/server'
import { openApp } from './render'

test.each([
    { kind: 'personal', owner: true, mode: 'direct' },
    { kind: 'team', owner: false, mode: 'direct' },
    { kind: 'team', owner: false, mode: 'request' },
] as const)('uses the server permissions for $kind owner=$owner mode=$mode', async ({ kind, owner, mode }) => {
    let saved = project({
        project_type: kind, is_owner: owner, leader_id: owner ? profile.id : colleague.id,
        deadline_extension_mode: mode,
    })
    const rows: ReturnType<typeof extension>[] = []
    const writes: unknown[] = []
    const direct = mode === 'direct'
    server.use(
        http.get(endpoint('/projects/'), () => json([saved])),
        http.get(endpoint('/projects/10/team'), () => json({ leader: colleague, members: [profile] })),
        http.get(endpoint('/deadline-extensions/project/10'), () => json(rows)),
        http.post(endpoint('/deadline-extensions/'), async ({ request }) => {
            writes.push(await request.json())
            rows.push(extension({ status: direct ? 'applied' : 'pending' }))
            if (direct) saved = { ...saved, due_date: day(15) }
            return json(rows[0], { status: 201 })
        }),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    const dialog = within(screen.getByRole('dialog'))
    const submit = dialog.getByRole('button', { name: direct ? 'Extend deadline' : 'Request extension' })
    expect(submit).toBeDisabled()
    fireEvent.change(dialog.getByLabelText('End Date'), { target: { value: day(15) } })
    await user.type(dialog.getByLabelText('Extension reason'), '   ')
    await user.click(submit)
    expect(await dialog.findByText('Enter a reason for the extension.')).toBeVisible()
    expect(writes).toHaveLength(0)
    await user.type(dialog.getByLabelText('Extension reason'), 'Review time')
    await user.click(submit)
    expect(await dialog.findByText(direct ? 'Deadline extended.' : 'Extension request submitted.')).toBeVisible()
    const history = await dialog.findByText('Deadline extension history')
    await user.click(history)
    expect(await dialog.findByText(direct ? /2030-03-15 · Applied/ : /2030-03-15 · Pending approval/)).toBeVisible()
    expect(dialog.getByLabelText('End Date')).toHaveValue(day(direct ? 15 : 11))
    expect(writes).toEqual([{ project_id: 10, requested_due_date: day(15), reason: 'Review time' }])
})

test('completed projects show terminal history without deadline editing controls', async () => {
    server.use(
        http.get(endpoint('/projects/'), () => json([project({ is_completed: true, deadline_extension_mode: 'none' })])),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([extension({ status: 'closed' })])),
    )
    const { user } = openApp()
    await user.click(await screen.findByRole('button', { name: /Planning/ }))
    await user.click(await screen.findByText('Deadline extension history'))
    expect(screen.getByText(/Closed on completion/)).toBeVisible()
    expect(screen.getByLabelText('End Date')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Extend deadline|Request extension|Approve|Reject/ })).not.toBeInTheDocument()
})
