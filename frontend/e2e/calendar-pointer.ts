import { expect, type Locator, type Page } from '@playwright/test'

export function calendarCell(page: Page, day: number) {
    return page.getByRole('button', { name: `Create project for day ${day}`, exact: true })
}

export async function pointerPoint(target: Locator, background = false) {
    await target.scrollIntoViewIfNeeded()
    const point = await target.evaluate((element, emptySpace) => {
        const box = element.getBoundingClientRect()
        const fractions = emptySpace ? [[0.02, 0.55], [0.1, 0.9], [0.9, 0.9]] : [[0.5, 0.5]]
        for (const [xFraction, yFraction] of fractions) {
            const x = box.left + box.width * xFraction
            const y = box.top + box.height * yFraction
            if (element.contains(document.elementFromPoint(x, y))) return { x, y }
        }
        return null
    }, background)
    expect(point, 'The actual browser hit target should be the intended calendar control.').not.toBeNull()
    return point!
}

export async function drag(page: Page, from: Locator, to: Locator, range: boolean) {
    const end = await pointerPoint(to, true)
    const start = await pointerPoint(from, range)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 12 })
    await page.mouse.up()
}
