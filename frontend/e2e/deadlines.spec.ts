import {
    calendarMonth, date, expect, joinProject, login, notificationAction, projectDetails, seedProject, setDeadline, test,
} from './fixtures'

test('pending, approved and rejected deadlines reconcile across real participant sessions', { tag: '@p0' }, async ({ actor, account }) => {
    const [owner, member] = await Promise.all([account('Manager owner', 'manager'), account('Participant')])
    const [lead, peer] = await Promise.all([actor(), actor()])
    const title = 'Manager review deadline'
    const start = date(10, 1)
    const original = date(11, 1)
    const approved = date(14, 1)
    const team = await seedProject(owner, { title, start_date: start, due_date: original, invitee_ids: [member.id] })
    await joinProject(member, team.id)
    await Promise.all([login(lead.page, owner), login(peer.page, member)])
    await Promise.all([calendarMonth(lead.page, start), calendarMonth(peer.page, start)])

    await setDeadline(peer.page, title, approved, 'Request extension')
    const before = await projectDetails(peer.page, title)
    await expect(before.getByLabel('End Date', { exact: true })).toHaveValue(original)
    await before.getByText('Deadline extension history').click()
    await expect(before.getByText(/Pending approval/)).toBeVisible()
    await before.getByRole('button', { name: 'Close dialog' }).click()
    await notificationAction(lead.page, title, 'Approve')

    for (const session of [lead, peer]) {
        const current = await projectDetails(session.page, title)
        await expect(current.getByLabel('End Date', { exact: true })).toHaveValue(approved)
        await current.getByRole('button', { name: 'Close dialog' }).click()
    }

    await setDeadline(peer.page, title, date(17, 1), 'Request extension')
    await notificationAction(lead.page, title, 'Reject')
    await peer.page.reload()
    await calendarMonth(peer.page, start)
    const history = await projectDetails(peer.page, title)
    await history.getByText('Deadline extension history').click()
    await expect(history.getByText(/ · Rejected · /)).toBeVisible()
    await expect(history.getByText('Allow time for the synthetic review', { exact: true })).toHaveCount(2)
    await expect(history.getByLabel('End Date', { exact: true })).toHaveValue(approved)
})

test('an accepted member directly extends an employee-owned team for both participants', { tag: '@p0' }, async ({ actor, account }) => {
    const [owner, member] = await Promise.all([account('Employee owner'), account('Direct participant')])
    const [lead, peer] = await Promise.all([actor(), actor()])
    const title = 'Direct team deadline'
    const start = date(11, 1)
    const due = date(16, 1)
    const team = await seedProject(owner, { title, start_date: start, due_date: start, invitee_ids: [member.id] })
    await joinProject(member, team.id)
    await Promise.all([login(lead.page, owner), login(peer.page, member)])
    await Promise.all([calendarMonth(lead.page, start), calendarMonth(peer.page, start)])
    const openOwner = await projectDetails(lead.page, title)
    await expect(openOwner.getByLabel('End Date', { exact: true })).toHaveValue(start)
    await setDeadline(peer.page, title, due, 'Extend deadline')
    await expect(openOwner.getByLabel('End Date', { exact: true })).toHaveValue(due)
    await expect((await projectDetails(peer.page, title)).getByLabel('End Date', { exact: true })).toHaveValue(due)
})

test('Personal Project extension requires a reason and persists after reload', { tag: '@p1' }, async ({ actor, account }) => {
    const owner = await account('Personal extension')
    const { page } = await actor()
    const start = date(11, 1)
    const due = date(15, 1)
    const title = 'Personal deadline'
    await seedProject(owner, { title, start_date: start, due_date: start })
    await login(page, owner)
    await calendarMonth(page, start)
    const dialog = await projectDetails(page, title)
    await dialog.getByLabel('End Date', { exact: true }).fill(due)
    await dialog.getByLabel('Extension reason').fill('   ')
    await dialog.getByRole('button', { name: 'Extend deadline' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Enter a reason for the extension.')
    await dialog.getByLabel('Extension reason').fill('Synthetic planning reason')
    await dialog.getByRole('button', { name: 'Extend deadline' }).click()
    await expect(dialog.getByText('Deadline extended.')).toBeVisible()
    await page.reload()
    await calendarMonth(page, start)
    const reopened = await projectDetails(page, title)
    await expect(reopened.getByLabel('End Date', { exact: true })).toHaveValue(due)
    await reopened.getByText('Deadline extension history').click()
    await expect(reopened.getByText('Synthetic planning reason')).toBeVisible()
})
