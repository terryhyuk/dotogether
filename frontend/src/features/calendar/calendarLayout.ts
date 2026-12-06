import { formatProjectDate, type CalendarProject } from "./repositories/projects"

export type ProjectStatus = "" | "Completed" | "Deadline warning" | "Overdue"

export interface ScheduledProject {
    project: CalendarProject
    start: string
    end: string
    status: ProjectStatus
    duration: number
}

export interface WeekSegment {
    item: ScheduledProject
    firstColumn: number
    lastColumn: number
    lane: number
}

export interface CalendarWeek {
    days: (number | null)[]
    segments: WeekSegment[]
    hiddenByDay: Map<number, number>
    laneCount: number
}

const maxVisibleLanes = 3
const millisecondsPerDay = 86_400_000

export function buildCalendarLayout(year: number, month: number, today: Date, projects: CalendarProject[]) {
    const firstWeekday = new Date(year, month, 1).getDay()
    const lastDay = new Date(year, month + 1, 0).getDate()
    const firstDate = formatProjectDate(year, month, 1)
    const lastDate = formatProjectDate(year, month, lastDay)
    const todayKey = formatProjectDate(today.getFullYear(), today.getMonth(), today.getDate())
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
    const tomorrowKey = formatProjectDate(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate())

    const scheduled = projects.flatMap((project): ScheduledProject[] => {
        const { start_date: start, due_date: end } = project
        if (!start || !end || start > end || start > lastDate || end < firstDate) return []

        let status: ProjectStatus = ""
        if (project.is_completed) status = "Completed"
        else if (end < todayKey) status = "Overdue"
        else if (end <= tomorrowKey) status = "Deadline warning"

        // Date-only strings parse at UTC midnight, so daylight saving cannot affect duration.
        const duration = (Date.parse(end) - Date.parse(start)) / millisecondsPerDay + 1
        return [{ project, start, end, status, duration }]
    }).sort((a, b) =>
        Number(b.project.project_type === "team") - Number(a.project.project_type === "team") ||
        b.duration - a.duration ||
        a.project.id - b.project.id
    )

    const projectsByDay = Array.from({ length: lastDay + 1 }, (): ScheduledProject[] => [])
    const weeks: CalendarWeek[] = []
    for (let offset = 0; offset < firstWeekday + lastDay; offset += 7) {
        const days = Array.from({ length: 7 }, (_, column) => {
            const day = offset + column - firstWeekday + 1
            return day >= 1 && day <= lastDay ? day : null
        })
        const keys = days.map(day => day === null ? null : formatProjectDate(year, month, day))
        const segments: WeekSegment[] = []
        const hiddenByDay = new Map<number, number>()
        let laneCount = 0

        for (const item of scheduled) {
            const columns = keys.flatMap((key, column) =>
                key !== null && item.start <= key && key <= item.end ? [column] : [],
            )
            if (!columns.length) continue

            for (const column of columns) {
                const day = days[column]
                if (day !== null) projectsByDay[day].push(item)
            }
            const firstColumn = columns[0] + 1
            const lastColumn = columns[columns.length - 1] + 1
            let lane = 0
            for (const segment of segments) {
                if (firstColumn <= segment.lastColumn && segment.firstColumn <= lastColumn) {
                    lane = Math.max(lane, segment.lane + 1)
                }
            }
            if (lane >= maxVisibleLanes) {
                for (const column of columns) {
                    const day = days[column]
                    if (day !== null) hiddenByDay.set(day, (hiddenByDay.get(day) ?? 0) + 1)
                }
                continue
            }
            segments.push({ item, firstColumn, lastColumn, lane })
            laneCount = Math.max(laneCount, lane + 1)
        }

        weeks.push({ days, segments, hiddenByDay, laneCount })
    }

    return { weeks, projectsByDay, scheduled }
}
