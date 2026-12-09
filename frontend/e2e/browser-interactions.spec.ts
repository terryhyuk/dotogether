import { calendarCell, pointerPoint } from './calendar-pointer'
import { bar, calendarMonth, date, expect, inbox, login, seedProject, test } from './fixtures'

test('occupied-date background, bars and overflow target distinct dialogs with native focus and scroll', { tag: '@p0' }, async ({ actor, account }) => {
    const { page } = await actor()
    await page.setViewportSize({ width: 1280, height: 650 })
    const owner = await account('Overflow owner')
    const day = date(9, 1)
    for (let index = 1; index <= 9; index++) {
        await seedProject(owner, { title: `Daily task ${index}`, start_date: day, due_date: day })
    }
    await login(page, owner)
    await calendarMonth(page, day)
    const cell = calendarCell(page, 9)
    const point = await pointerPoint(cell, true)
    await page.mouse.click(point.x, point.y)
    const creation = page.getByRole('dialog', { name: 'Create Project' })
    await expect(creation.getByLabel('Start Date')).toHaveValue(day)
    await page.keyboard.press('Escape')
    await expect(creation).toBeHidden()

    const item = bar(page, 'Daily task 1')
    await item.click()
    const details = page.getByRole('dialog', { name: 'Daily task 1' })
    await expect(details).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(details).toBeHidden()
    await expect(item).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(details).toBeVisible()
    await details.getByRole('button', { name: 'Close dialog' }).click()

    const more = page.getByRole('button', { name: 'View all 9 projects for day 9' })
    await more.click()
    const daily = page.getByRole('dialog')
    const last = daily.getByRole('button', { name: /Daily task 9/ })
    await expect(last).toBeAttached()
    const scrollable = await daily.evaluate(dialog => [dialog, ...dialog.querySelectorAll('*')]
        .some(node => node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 10
            && ['auto', 'scroll'].includes(getComputedStyle(node).overflowY)))
    expect(scrollable).toBe(true)
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport()
    await last.click()
    await expect(page.getByRole('dialog', { name: 'Daily task 9' })).toBeVisible()
})

test('narrow viewport retains keyboard access to sidebar and notifications', { tag: '@p1' }, async ({ actor, account }) => {
    const { page } = await actor()
    await page.setViewportSize({ width: 390, height: 720 })
    await login(page, await account('Narrow manager', 'manager'))
    const expand = page.getByRole('button', { name: 'Expand sidebar' })
    await expect(expand).toBeVisible()
    await expand.press('Enter')
    await expect(page.getByRole('link', { name: 'Employee Schedules' })).toBeInViewport()
    const panel = await inbox(page)
    await expect(panel).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(page.getByRole('button', { name: /^Notifications/ })).toBeFocused()
})
