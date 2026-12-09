import {
    bar, calendarMonth, createProject, date, expect, inbox, joinProject, login, notificationAction, projectDetails, seedProject, test,
} from './fixtures'

test('a real team invitation grants shared visibility until the owner removes the member', { tag: '@p0' }, async ({ actor, account }) => {
    const [owner, member, declined] = await Promise.all([
        account('Team owner'), account('Same department'), account('Other department', 'employee', 'Design'),
    ])
    const [lead, accepted, rejected] = await Promise.all([actor(), actor(), actor()])
    await Promise.all([login(lead.page, owner), login(accepted.page, member), login(rejected.page, declined)])
    const title = 'Shared design plan'
    const day = date(10, 1)
    await Promise.all([lead, accepted, rejected].map(session => calendarMonth(session.page, day)))
    await createProject(lead.page, { title, start: day, end: day, invitees: [member.name, declined.name] })
    await expect(bar(accepted.page, title)).toHaveCount(0)
    await notificationAction(accepted.page, title, 'Accept')
    await notificationAction(rejected.page, title, 'Decline')
    await expect(bar(accepted.page, title)).toBeVisible()
    await expect(bar(rejected.page, title)).toHaveCount(0)
    const participant = await projectDetails(accepted.page, title)
    await expect(participant.getByText(owner.name, { exact: true })).toBeVisible()
    await expect(participant.getByRole('button', { name: 'Edit Project' })).toHaveCount(0)
    await expect(participant.getByRole('button', { name: 'Delete project' })).toHaveCount(0)
    const roster = await projectDetails(lead.page, title)
    await roster.getByRole('button', { name: `Remove ${member.name}` }).click()
    await expect(participant).toBeHidden()
    await expect(bar(accepted.page, title)).toHaveCount(0)
    await expect(roster.getByText('No accepted team members yet.')).toBeVisible()
    await expect(bar(lead.page, title)).toBeVisible()
})

test('owner cancels an invitation and a member can leave without deleting the team', { tag: '@p1' }, async ({ actor, account }) => {
    const [owner, member, waiting] = await Promise.all([account('Owner'), account('Member'), account('Waiting')])
    const day = date(12, 1)
    const title = 'Collaboration history'
    const project = await seedProject(owner, {
        title, start_date: day, due_date: day, invitee_ids: [member.id, waiting.id],
    })
    await joinProject(member, project.id)
    const [lead, participant, pending] = await Promise.all([actor(), actor(), actor()])
    await Promise.all([login(lead.page, owner), login(participant.page, member), login(pending.page, waiting)])
    await Promise.all([calendarMonth(lead.page, day), calendarMonth(participant.page, day)])
    const ownerDialog = await projectDetails(lead.page, title)
    await ownerDialog.getByText('Invitation history', { exact: true }).click()
    await ownerDialog.getByRole('button', { name: `Cancel invitation for ${waiting.name}` }).click()
    await expect(ownerDialog.getByText(new RegExp(`${waiting.name}.*cancelled`))).toBeVisible()
    const pendingPanel = await inbox(pending.page)
    await pendingPanel.getByRole('button', { name: new RegExp(title) }).click()
    await expect(pendingPanel.getByRole('heading', { name: 'Project invitation' })).toBeVisible()
    await expect(pendingPanel.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0)
    const memberDialog = await projectDetails(participant.page, title)
    await memberDialog.getByRole('button', { name: 'Leave project' }).click()
    await expect(bar(participant.page, title)).toHaveCount(0)
    await expect(ownerDialog.getByText('No accepted team members yet.')).toBeVisible()
    await expect(bar(lead.page, title)).toBeVisible()
})
