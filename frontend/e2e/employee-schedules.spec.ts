import { type Page } from '@playwright/test'
import { api, calendarMonth, date, expect, joinProject, login, projectDetails, seedProject, test } from './fixtures'

async function chooseEmployee(page: Page, name: string, day: string) {
    await page.getByRole('link', { name: 'Employee Schedules' }).click()
    await page.getByRole('searchbox').fill(name)
    await page.getByRole('button', { name: new RegExp(name) }).click()
    await calendarMonth(page, day)
}

test('schedule projection follows department and live participation changes', { tag: '@p0' }, async ({ actor, account }) => {
    const [owner, same, cross, member] = await Promise.all([
        account('Schedule owner', 'employee', 'Dev'), account('Dev manager', 'manager', 'Dev'),
        account('Design manager', 'manager', 'Design'), account('Design participant', 'employee', 'Design'),
    ])
    const [lead, detailed, summarized] = await Promise.all([actor(), actor(), actor()])
    const title = 'Restricted schedule'
    const notes = 'Synthetic schedule detail'
    const day = date(12, 1)
    const team = await seedProject(owner, {
        title, start_date: day, due_date: day, description: notes, invitee_ids: [member.id],
    })
    await Promise.all([login(lead.page, owner), login(detailed.page, same), login(summarized.page, cross)])
    await lead.page.goto('/employee-schedules')
    await expect(lead.page.getByRole('alert')).toContainText('Only managers can view employee schedules.')
    const forbidden = await lead.page.evaluate(async url => {
        const response = await fetch(url, { headers: { Authorization: `Bearer ${sessionStorage.getItem('access_token')}` } })
        return response.status
    }, `${api}/users/${member.id}/schedule?month=${day.slice(0, 7)}`)
    expect(forbidden).toBe(403)
    await lead.page.goto('/calendar')
    await calendarMonth(lead.page, day)
    await Promise.all([chooseEmployee(detailed.page, owner.name, day), chooseEmployee(summarized.page, owner.name, day)])

    const detail = await projectDetails(detailed.page, title)
    await expect(detail.getByText(notes)).toBeVisible()
    await expect(detail.getByRole('button', { name: /Edit|Delete|Approve/ })).toHaveCount(0)
    const summary = await projectDetails(summarized.page, title)
    await expect(summary.getByText(notes)).toHaveCount(0)
    await expect(summary.getByText('Deadline extension history')).toHaveCount(0)

    const projection = (visible: boolean) => summarized.page.waitForResponse(async response => {
        if (!response.url().startsWith(`${api}/users/${owner.id}/schedule?`) || !response.ok()) return false
        const rows = await response.json() as { title: string; description?: string }[]
        return rows.some(row => row.title === title && (row.description === notes) === visible)
    })
    const gained = projection(true)
    await joinProject(member, team.id)
    await gained
    await expect(summary).toBeHidden()
    await expect((await projectDetails(summarized.page, title)).getByText(notes)).toBeVisible()

    const roster = await projectDetails(lead.page, title)
    const lost = projection(false)
    await roster.getByRole('button', { name: `Remove ${member.name}` }).click()
    await lost
    await expect(summary).toBeHidden()
    await expect((await projectDetails(summarized.page, title)).getByText(notes)).toHaveCount(0)
    await expect(detail.getByText(notes)).toBeVisible()
})
