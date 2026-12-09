import {
    api, bar, calendarMonth, date, expect, inbox, joinProject, login, projectDetails, seedProject, streamControl, test,
} from './fixtures'

test('invitation, read persistence and SSE recovery cross independent real browser contexts', { tag: '@p0' }, async ({ actor, account }) => {
    const [owner, member] = await Promise.all([account('Notification owner'), account('Notification member')])
    const [lead, peer] = await Promise.all([actor(), actor()])
    const day = date(12, 1)
    const title = 'Recoverable shared plan'
    await Promise.all([login(lead.page, owner), login(peer.page, member)])
    await Promise.all([calendarMonth(lead.page, day), calendarMonth(peer.page, day)])
    await expect.poll(() => streamControl('active', peer)).toBe(1)
    await seedProject(owner, { title, start_date: day, due_date: day, invitee_ids: [member.id] })
    await expect(peer.page.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible()
    const panel = await inbox(peer.page)
    const item = panel.getByRole('button', { name: new RegExp(title) })
    await item.click()
    await panel.getByRole('button', { name: 'Accept', exact: true }).click()
    await expect(panel.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0)
    await panel.getByRole('button', { name: 'Close notifications' }).click()
    await expect(bar(peer.page, title)).toBeVisible()
    await expect(lead.page.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible()

    await peer.page.reload()
    await calendarMonth(peer.page, day)
    await expect(peer.page.getByRole('button', { name: 'Notifications, 0 unread' })).toBeVisible()
    const persisted = await inbox(peer.page)
    await expect(persisted.getByRole('button', { name: new RegExp(title) })).toContainText('Read')
    await persisted.getByRole('button', { name: 'Close notifications' }).click()

    await expect.poll(() => streamControl('active', peer)).toBe(1)
    await streamControl('pause', peer)
    try {
        await expect.poll(() => streamControl('active', peer)).toBe(0)
        const dialog = await projectDetails(lead.page, title)
        await dialog.getByRole('button', { name: 'Edit Project' }).click()
        await dialog.getByLabel('Project Name').fill('Changed while disconnected')
        await dialog.getByRole('button', { name: 'Save project details' }).click()
        await expect(lead.page.getByRole('dialog', { name: 'Changed while disconnected' })).toBeVisible()
        await expect(bar(peer.page, title)).toBeVisible()
        await expect(bar(peer.page, 'Changed while disconnected')).toHaveCount(0)
        const replacement = peer.page.waitForResponse(response =>
            response.url().startsWith(`${api}/events/projects?`) && response.ok())
        const reconciliation = peer.page.waitForResponse(response =>
            response.url() === `${api}/projects/` && response.ok())
        await streamControl('resume', peer)
        await Promise.all([replacement, reconciliation])
        await expect(bar(peer.page, 'Changed while disconnected')).toBeVisible()
    } finally {
        await streamControl('resume', peer)
    }
})

test('deleted-project notification persists and is private to the recipient', { tag: '@p1' }, async ({ actor, account }) => {
    const [owner, member] = await Promise.all([account('Deleting owner'), account('Deletion recipient')])
    const [lead, peer] = await Promise.all([actor(), actor()])
    const day = date(11, 1)
    const title = 'Deleted team snapshot'
    const team = await seedProject(owner, { title, start_date: day, due_date: day, invitee_ids: [member.id] })
    await joinProject(member, team.id)
    await Promise.all([login(lead.page, owner), login(peer.page, member)])
    await Promise.all([calendarMonth(lead.page, day), calendarMonth(peer.page, day)])
    const dialog = await projectDetails(lead.page, title)
    lead.page.once('dialog', prompt => prompt.accept())
    await dialog.getByRole('button', { name: 'Delete project' }).click()
    await expect(bar(peer.page, title)).toHaveCount(0)
    await peer.page.reload()
    const panel = await inbox(peer.page)
    const read = peer.page.waitForResponse(response => /\/notifications\/\d+$/.test(response.url())
        && response.request().method() === 'GET' && response.ok())
    await panel.getByRole('button', { name: /Project deleted/ }).click()
    const notification = await read
    await expect(panel.getByText(new RegExp(`project .*?${title}.*?deleted`, 'i'))).toBeVisible()
    const denied = await lead.page.evaluate(async url => {
        const response = await fetch(url, { headers: { Authorization: `Bearer ${sessionStorage.getItem('access_token')}` } })
        return response.status
    }, notification.url())
    expect(denied).toBe(404)
})
