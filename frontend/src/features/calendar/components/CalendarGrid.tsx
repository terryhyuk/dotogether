import type { MouseEventHandler, Ref } from "react"
import { createPortal } from "react-dom"
import { isProjectColor, projectColorStyle } from "../projectColors"
import type { CalendarWeek, ScheduledProject } from "../calendarLayout"
import { canRescheduleProject } from "../repositories/projects"
import type { CalendarProject } from "../repositories/projects"
import type { ScheduleProject } from "../repositories/employeeSchedules"
import type { AdminCalendarProject } from "../../admin/repository"
import type { DateRange, ProjectDragPreview } from "../hooks/useCalendarSelection"

interface CalendarGridProps {
    weeks: CalendarWeek<CalendarProject | ScheduleProject | AdminCalendarProject>[]
    projectsByDay: ScheduledProject<CalendarProject | ScheduleProject | AdminCalendarProject>[][]
    today: number | null
    selectedRange?: DateRange | null
    projectDragPreview?: ProjectDragPreview | null
    hoveredDay?: number | null
    gridRef?: Ref<HTMLDivElement>
    onMouseDown?: MouseEventHandler<HTMLDivElement>
    onMouseMove?: MouseEventHandler<HTMLDivElement>
    onMouseLeave?: MouseEventHandler<HTMLDivElement>
    onDay: (day: number) => void
    onCreate?: (day: number) => void
    onDailyList: (day: number) => void
    onProject: (id: number) => void
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

function personalBarStyle(project: CalendarProject | ScheduleProject | AdminCalendarProject) {
    if ("personal_color" in project && project.personal_color && isProjectColor(project.personal_color)) {
        return projectColorStyle(project.personal_color)
    }
    return undefined
}

function projectBarContent({ project, status }: ScheduledProject<CalendarProject | ScheduleProject | AdminCalendarProject>) {
    if (!("id" in project)) return <strong>{project.title}</strong>
    const pending = "is_owner" in project && project.is_owner ? project.pending_deadline_count : 0
    return (
        <>
            {pending > 0 ? (
                <span className="calendar-project-title">
                    <strong>{project.title}</strong>
                    <span className="calendar-project-pending" role="img"
                        aria-label={`${pending} pending deadline extension ${pending === 1 ? "request" : "requests"}`}>
                        <span aria-hidden="true">⏳︎ {pending}</span>
                    </span>
                </span>
            ) : <strong>{project.title}</strong>}
            <small>{project.project_type === "team" ? "Team" : "Personal"}{status && ` · ${status}`}</small>
        </>
    )
}

function CalendarGrid({
    weeks, projectsByDay, today, selectedRange = null, projectDragPreview, hoveredDay, gridRef, onMouseDown, onMouseMove,
    onMouseLeave, onDay, onCreate, onDailyList, onProject,
}: CalendarGridProps) {
    const draggedProject = projectDragPreview
        ? projectsByDay[projectDragPreview.sourceDay]?.find(({ key }) => key === projectDragPreview.projectId)
        : undefined

    return (
        <div className="calendar-grid" ref={gridRef} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave}>
            <div className="calendar-weekdays">
                {weekdays.map(day => <div key={day}>{day}</div>)}
            </div>
            <div className="calendar-weeks">
                {weeks.map(({ days, segments, hiddenByDay, laneCount }, weekIndex) => (
                    <div
                        className="calendar-week"
                        data-calendar-week
                        key={weekIndex}
                    >
                        {days.map((day, index) => {
                            const column = index + 1
                            const background = { gridColumn: column, gridRow: "1 / -1" }
                            if (day === null) return <div key={column} className="calendar-cell" style={background} aria-hidden />

                            const selected = selectedRange !== null && selectedRange.start <= day && day <= selectedRange.end
                            const count = projectsByDay[day].length
                            const hidden = hiddenByDay.get(day) ?? 0
                            const action = onCreate || count === 0 ? "Create project" : "View projects"
                            const dayControl = onCreate || count > 0
                            return (
                                <div key={column} className="calendar-day-content">
                                    {dayControl ? <button
                                        type="button"
                                        className={`calendar-cell calendar-cell--date${selected ? " calendar-cell--selected" : ""}`}
                                        style={background}
                                        data-calendar-day={day}
                                        aria-label={`${action} for day ${day}`}
                                        onClick={event => { if (!onCreate || event.detail === 0) onDay(day) }}
                                    /> : <div className="calendar-cell" style={background} aria-hidden />}
                                    <div
                                        className="calendar-date-heading"
                                        style={{ gridColumn: column, gridRow: 1 }}
                                        data-calendar-heading={day}
                                    >
                                        <span className="calendar-date-number" aria-current={today === day ? "date" : undefined}>{day}</span>
                                        {onCreate && <button
                                            type="button"
                                            className={`calendar-add${hoveredDay === day ? " calendar-add--visible" : ""}`}
                                            data-calendar-action={day}
                                            aria-label={`Add project for day ${day}`}
                                            onClick={event => {
                                                event.currentTarget.focus({ preventScroll: true })
                                                onCreate(day)
                                            }}
                                        >+</button>}
                                    </div>
                                    {draggedProject && projectDragPreview?.destinationDay === day && (
                                        <div
                                            aria-hidden="true"
                                            className="calendar-project calendar-project--personal calendar-project--drop-preview"
                                            style={{
                                                gridColumn: `${column} / ${column + 1}`,
                                                gridRow: "1 / -1",
                                                height: projectDragPreview.height,
                                                ...personalBarStyle(draggedProject.project),
                                            }}
                                            data-status={draggedProject.status}
                                        >
                                            {projectBarContent(draggedProject)}
                                        </div>
                                    )}
                                    {hidden > 0 && (
                                        <button
                                            type="button"
                                            className="calendar-more"
                                            style={{ gridColumn: column, gridRow: laneCount + 2 }}
                                            data-calendar-action={day}
                                            aria-label={`View all ${count} projects for day ${day}`}
                                            onClick={event => {
                                                event.currentTarget.focus({ preventScroll: true })
                                                onDailyList(day)
                                            }}
                                        >+{hidden} more</button>
                                    )}
                                </div>
                            )
                        })}
                        {segments.map(({ item, item: { project, key, status }, firstColumn, lastColumn, lane }) => (
                            <button
                                type="button"
                                key={key}
                                className={`calendar-project${"id" in project ? ` calendar-project--${project.project_type}` : ""}${draggedProject?.key === key ? " calendar-project--drag-source" : ""}`}
                                style={{ gridColumn: `${firstColumn} / ${lastColumn + 1}`, gridRow: lane + 2, ...personalBarStyle(project) }}
                                data-calendar-project={"id" in project ? project.id : undefined}
                                data-calendar-original-date={"is_owner" in project && canRescheduleProject(project) ? project.start_date ?? undefined : undefined}
                                data-status={status || undefined}
                                data-pending-deadline={"is_owner" in project && project.is_owner && project.pending_deadline_count > 0 ? true : undefined}
                                title={status ? `${project.title} · ${status}` : project.title}
                                onClick={event => { if (!onCreate || event.detail === 0) onProject(key) }}
                            >
                                {projectBarContent(item)}
                            </button>
                        ))}
                    </div>
                ))}
            </div>
            {draggedProject && projectDragPreview && createPortal(
                <div
                    aria-hidden="true"
                    className="calendar-project calendar-project--personal calendar-project--drag-overlay"
                    style={{
                        left: projectDragPreview.left,
                        top: projectDragPreview.top,
                        width: projectDragPreview.width,
                        height: projectDragPreview.height,
                        ...personalBarStyle(draggedProject.project),
                    }}
                    data-status={draggedProject.status}
                >
                    {projectBarContent(draggedProject)}
                </div>,
                document.body,
            )}
        </div>
    )
}

export default CalendarGrid
