import { expect, test } from 'vitest'
import { buildCalendarLayout } from '../src/features/calendar/calendarLayout'
import { day, project, today } from './fixtures'

test('includes both endpoints and clips multi-day bars to the visible month and separate weeks', () => {
    const result = buildCalendarLayout(2030, 2, today, [
        project({ start_date: '2030-02-28', due_date: day(4) }),
    ])
    expect(result.weeks.map(week => week.segments.map(({ firstColumn, lastColumn }) => [firstColumn, lastColumn])))
        .toEqual([[[6, 7]], [[1, 2]], [], [], [], []])
    expect(result.projectsByDay.slice(1, 6).map(items => items.length)).toEqual([1, 1, 1, 1, 0])
    expect(result.scheduled[0].duration).toBe(5)
})

test('prioritizes Team Projects and then duration and id, counting only hidden bars per date', () => {
    const result = buildCalendarLayout(2030, 2, today, [
        project({ id: 4, start_date: day(10) }), project({ id: 3 }), project({ id: 2 }),
        project({ id: 1, project_type: 'team' }),
    ])
    const week = result.weeks.find(entry => entry.days.includes(11))!
    expect(week.segments.map(item => item.item.project.id)).toEqual([1, 4, 2])
    expect(week.hiddenByDay.get(11)).toBe(1)
    expect(week.hiddenByDay.has(10)).toBe(false)
    expect(result.projectsByDay[11].map(item => item.project.id)).toEqual([1, 4, 2, 3])
})

test.each([
    [9, false, 'Overdue'], [10, false, 'Deadline warning'], [11, false, 'Deadline warning'],
    [12, false, ''], [9, true, 'Completed'], [11, true, 'Completed'],
])('calculates the deadline display for day %i and completed=%s', (date, completed, status) => {
    const result = buildCalendarLayout(2030, 2, today, [
        project({ start_date: day(date), due_date: day(date), is_completed: completed }),
    ])
    expect(result.scheduled[0].status).toBe(status)
})

test('retains leap day and counts date-only durations across a daylight-saving boundary', () => {
    const leap = buildCalendarLayout(2032, 1, today, [
        project({ start_date: '2032-02-28', due_date: '2032-03-01' }),
        project({ id: 11, start_date: null }), project({ id: 12, start_date: '2032-03-04', due_date: '2032-03-02' }),
    ])
    expect(leap.projectsByDay[29]).toHaveLength(1)
    expect(leap.scheduled.map(item => item.duration)).toEqual([3])
    const march = buildCalendarLayout(2030, 2, today, [project({ start_date: day(9), due_date: day(11) })])
    expect(march.scheduled[0].duration).toBe(3)
})
