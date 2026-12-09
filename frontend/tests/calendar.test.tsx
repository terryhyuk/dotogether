import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { day, deferred, project } from './fixtures'
import { endpoint, eventStream, failure, json, server } from './mocks/server'
import { openApp } from './render'

const cell = (date: number) => screen.getByRole('button', { name: `Create project for day ${date}` })
const bar = (title = 'Planning') => screen.getByRole('button', { name: new RegExp(title) })

function drag(start: Element, end: Element) {
    fireEvent.mouseDown(start, { button: 0, buttons: 1, clientX: 5 })
    fireEvent.mouseMove(end, { buttons: 1, clientX: 20 })
    fireEvent.mouseUp(end, { button: 0, clientX: 20 })
}

function expectDates(start: number, end: number) {
    const dialog = screen.getByRole('dialog', { name: 'Create Project' })
    expect(within(dialog).getByLabelText('Start Date')).toHaveValue(day(start))
    expect(within(dialog).getByLabelText('End Date')).toHaveValue(day(end))
}

test('month navigation and Today do not select a date', async () => {
    const { user } = openApp()
    await screen.findByRole('heading', { name: 'March 2030' })
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    expect(screen.getByRole('heading', { name: 'February 2030' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('heading', { name: 'April 2030' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByRole('heading', { name: 'March 2030' })).toBeVisible()
    expect(screen.getByText('10', { selector: '[aria-current="date"]' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector('.calendar-cell--selected')).toBeNull()
})

test('empty space opens creation on empty and occupied dates; bars and overflow open different views', async () => {
    server.use(
        http.get(endpoint('/projects/'), () => json(Array.from({ length: 4 }, (_, index) =>
            project({ id: index + 10, title: `Planning ${index + 1}` })))),
        http.get(endpoint('/deadline-extensions/project/10'), () => json([])),
    )
    const { user } = openApp()
    await screen.findByRole('button', { name: /Planning 1/ })
    await user.click(cell(12))
    expectDates(12, 12)
    await user.click(screen.getByRole('button', { name: 'Close dialog' }))
    await user.click(cell(11))
    expectDates(11, 11)
    await user.click(screen.getByRole('button', { name: 'Close dialog' }))
    cell(11).focus()
    await user.keyboard('{Enter}')
    expectDates(11, 11)
    await user.click(screen.getByRole('button', { name: 'Close dialog' }))
    await user.click(bar('Planning 1'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Project notes')
    await user.click(screen.getByRole('button', { name: 'Close dialog' }))
    await user.click(screen.getByRole('button', { name: 'View all 4 projects for day 11' }))
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /Planning 4/ })).toBeVisible()
})

test.each([[10, 13], [13, 10]])('dragging dates %i to %i opens the normalized range', async (first, last) => {
    openApp()
    await screen.findByRole('heading', { name: 'My Calendar' })
    drag(cell(first), cell(last))
    expectDates(10, 13)
})

test('Escape cancels a date drag', async () => {
    openApp()
    await screen.findByRole('heading', { name: 'My Calendar' })
    fireEvent.mouseDown(cell(10), { buttons: 1 })
    fireEvent.mouseMove(cell(12), { buttons: 1 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.mouseUp(cell(12), { button: 0 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test.each([200, 409])('eligible rescheduling sends both dates and reconciles the calendar (%i)', async status => {
    let saved = project()
    let reads = 0
    const gate = deferred()
    const updates: unknown[] = []
    server.use(
        http.get(endpoint('/projects/'), () => { reads++; return json([saved]) }),
        http.put(endpoint('/projects/10'), async ({ request }) => {
            updates.push(await request.json())
            await gate.promise
            if (status === 409) return failure(409, 'The project date changed.')
            saved = project({ start_date: day(13), due_date: day(13) })
            return json(saved)
        }),
    )
    openApp()
    await screen.findByRole('button', { name: /Planning/ })
    drag(bar(), cell(13))
    await waitFor(() => expect(updates).toEqual([{ start_date: day(13), due_date: day(13), original_date: day(11) }]))
    expect(bar()).toHaveAttribute('data-calendar-original-date', day(13))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    gate.release()
    await waitFor(() => expect(reads).toBeGreaterThan(1))
    if (status === 409) expect(await screen.findByRole('alert')).toHaveTextContent('The project date changed.')
    await waitFor(() => expect(bar()).toHaveAttribute('data-calendar-original-date', day(status === 409 ? 11 : 13)))
})

test.each([
    { project_type: 'team' as const }, { due_date: day(12) }, { is_completed: true }, { is_owner: false },
])('an ineligible project cannot be dragged to a different day (%j)', async overrides => {
    server.use(http.get(endpoint('/projects/'), () => json([project(overrides)])))
    openApp()
    const item = await screen.findByRole('button', { name: /Planning/ })
    expect(item).not.toHaveAttribute('data-calendar-original-date')
    drag(item, cell(13))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(item).toBeVisible()
})

test('calendar retry recovers the initial load, and a later refresh failure keeps the last snapshot', async () => {
    let reads = 0
    let stream: ReturnType<typeof eventStream> | undefined
    const first = deferred()
    server.use(
        http.get(endpoint('/events/projects'), ({ request }) => {
            stream = eventStream(request)
            return stream.response
        }),
        http.get(endpoint('/projects/'), async () => {
            if (++reads === 1) {
                await first.promise
                return failure(503, 'Unavailable')
            }
            return reads === 2 ? json([project()]) : failure(503, 'Unavailable')
        }),
    )
    const { user } = openApp()
    expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('Checking calendar access')
    first.release()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not verify access')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: /Planning/ })).toBeVisible()
    await act(async () => stream!.send('event: projects.changed\n\n'))
    expect(await screen.findByText('Could not refresh projects. Showing the last loaded data.')).toBeVisible()
    expect(bar()).toBeVisible()
})

test('a date drag can pass over a project bar without moving it', async () => {
    server.use(http.get(endpoint('/projects/'), () => json([project()])))
    openApp()
    const existing = await screen.findByRole('button', { name: /Planning/ })
    fireEvent.mouseDown(cell(10), { button: 0, buttons: 1, clientX: 5 })
    fireEvent.mouseMove(existing, { buttons: 1, clientX: 10 })
    fireEvent.mouseUp(cell(13), { button: 0, clientX: 20 })
    expectDates(10, 13)
    expect(existing).toHaveAttribute('data-calendar-original-date', day(11))
})
