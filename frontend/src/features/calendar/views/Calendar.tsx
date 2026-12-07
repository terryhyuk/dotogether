import { useCallback, useEffect, useMemo, useState } from "react"
import { buildCalendarLayout } from "../calendarLayout"
import CalendarGrid from "../components/CalendarGrid"
import CalendarProjectDialog from "../components/CalendarProjectDialog"
import PendingInvitations from "../components/PendingInvitations"
import ProjectModal from "../components/ProjectModal"
import { useCalendarSelection, type DateRange } from "../hooks/useCalendarSelection"
import { formatProjectDate, type CalendarProject } from "../repositories/projects"

type CalendarProps = {
    projects: CalendarProject[]
    onProjectCreated: (project: CalendarProject) => void
    invitationVersion: number
    onRefreshProjects: () => void
    onProjectLeft: (id: number) => void
    onLogout: () => void
}

type CalendarDialog =
    | { type: "create"; range: DateRange }
    | { type: "daily"; day: number }
    | { type: "details"; projectId: number; day?: number }

const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" })

function Calendar({ projects, invitationVersion, onProjectCreated, onRefreshProjects, onProjectLeft, onLogout }: CalendarProps) {
    const [today, setToday] = useState(() => new Date())
    const [currentDate, setCurrentDate] = useState(() => new Date())
    const [dialog, setDialog] = useState<CalendarDialog | null>(null)
    const year = currentDate.getFullYear()
    const month = currentDate.getMonth()
    const todayInMonth = year === today.getFullYear() && month === today.getMonth()
        ? today.getDate()
        : null

    const { weeks, projectsByDay, scheduled } = useMemo(
        () => buildCalendarLayout(year, month, today, projects),
        [year, month, today, projects],
    )

    useEffect(() => {
        let timer: number

        function scheduleMidnight() {
            const now = new Date()
            const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
            timer = window.setTimeout(updateToday, midnight.getTime() - now.getTime())
        }

        function updateToday() {
            window.clearTimeout(timer)
            setToday(new Date())
            scheduleMidnight()
        }

        scheduleMidnight()
        window.addEventListener("focus", updateToday)
        return () => {
            window.clearTimeout(timer)
            window.removeEventListener("focus", updateToday)
        }
    }, [])

    const openDay = useCallback((day: number) => {
        setDialog(projectsByDay[day].length
            ? { type: "daily", day }
            : { type: "create", range: { start: day, end: day } })
    }, [projectsByDay])

    const openRange = useCallback((range: DateRange) => setDialog({ type: "create", range }), [])
    const openProject = useCallback((projectId: number) => setDialog({ type: "details", projectId }), [])

    const {
        gridRef, selectedRange, setSelectedRange, hoveredDay, setHoveredDay, handleMouseDown, handleMouseMove,
    } = useCalendarSelection({
        enabled: dialog === null,
        onDay: openDay,
        onRange: openRange,
        onProject: openProject,
    })

    function changeMonth(date: Date) {
        setSelectedRange(null)
        setHoveredDay(null)
        setCurrentDate(date)
    }

    const selectedProject = dialog?.type === "details"
        ? scheduled.find(({ project }) => project.id === dialog.projectId)
        : undefined
    if (dialog?.type === "details" && !selectedProject) setDialog(null)

    const dailyDate = dialog?.type === "daily" ? formatProjectDate(year, month, dialog.day) : undefined
    const detailDay = dialog?.type === "details" ? dialog.day : undefined

    return (
        <div>
            <header className="calendar-header">
                <h1>DoTogether Calendar</h1>
                <button type="button" onClick={onLogout}>Log out</button>
            </header>

            <PendingInvitations version={invitationVersion} onAccepted={onRefreshProjects} />
            {scheduled.length === 0 && <p>No projects scheduled for this month.</p>}
            <div className="calendar-month-controls">
                <button type="button" onClick={() => changeMonth(new Date(year, month - 1, 1))}>Previous</button>
                <h2>{monthLabel.format(currentDate)}</h2>
                <button type="button" onClick={() => changeMonth(new Date(year, month + 1, 1))}>Next</button>
                <button type="button" onClick={() => changeMonth(new Date())}>Today</button>
            </div>

            <CalendarGrid
                weeks={weeks}
                projectsByDay={projectsByDay}
                today={todayInMonth}
                selectedRange={selectedRange}
                hoveredDay={hoveredDay}
                gridRef={gridRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setHoveredDay(null)}
                onDay={day => {
                    setSelectedRange({ start: day, end: day })
                    openDay(day)
                }}
                onCreate={day => {
                    const range = { start: day, end: day }
                    setSelectedRange(range)
                    openRange(range)
                }}
                onDailyList={day => {
                    setSelectedRange({ start: day, end: day })
                    setDialog({ type: "daily", day })
                }}
                onProject={openProject}
            />

            {dialog?.type === "create" && (
                <ProjectModal
                    onClose={() => setDialog(null)}
                    onProjectCreated={onProjectCreated}
                    initialStartDate={formatProjectDate(year, month, dialog.range.start)}
                    initialEndDate={formatProjectDate(year, month, dialog.range.end)}
                />
            )}

            {(dialog?.type === "daily" || selectedProject) && (
                <CalendarProjectDialog
                    key={selectedProject?.project.id ?? dailyDate}
                    date={dailyDate}
                    onProjectLeft={onProjectLeft}
                    onRefreshProjects={onRefreshProjects}
                    projects={dialog?.type === "daily" ? projectsByDay[dialog.day] : []}
                    details={selectedProject}
                    invitationVersion={invitationVersion}
                    onProject={projectId => setDialog({
                        type: "details", projectId, day: dialog?.type === "daily" ? dialog.day : undefined,
                    })}
                    onBack={detailDay === undefined ? undefined : () => setDialog({ type: "daily", day: detailDay })}
                    onClose={() => setDialog(null)}
                />
            )}
        </div>
    )
}

export default Calendar
