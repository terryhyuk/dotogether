import { useCallback, useEffect, useMemo, useState } from "react"
import { buildCalendarLayout } from "../calendarLayout"
import CalendarGrid from "../components/CalendarGrid"
import CalendarProjectDialog from "../components/CalendarProjectDialog"
import ProjectModal from "../components/ProjectModal"
import { useCalendarSelection, type DateRange } from "../hooks/useCalendarSelection"
import { canRescheduleProject, formatProjectDate, updateProject, type CalendarProject } from "../repositories/projects"
import type { UserProfile } from "../../auth/repositories/auth"

type CalendarProps = {
    projects: CalendarProject[]
    profile: UserProfile | null
    onProjectCreated: (project: CalendarProject) => void
    rosterVersion: number
    deadlineVersion: number
    onRefreshProjects: () => void
    onProjectRemoved: (id: number) => void
}

type CalendarDialog =
    | { type: "create"; range: DateRange }
    | { type: "daily"; day: number }
    | { type: "details"; projectId: number; day?: number }

const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" })

function Calendar({ projects, profile, rosterVersion, deadlineVersion, onProjectCreated, onRefreshProjects, onProjectRemoved }: CalendarProps) {
    const [today, setToday] = useState(() => new Date())
    const [currentDate, setCurrentDate] = useState(() => new Date())
    const [dialog, setDialog] = useState<CalendarDialog | null>(null)
    const [pendingMove, setPendingMove] = useState<{ id: number; original: string; destination: string } | null>(null)
    const [moveError, setMoveError] = useState("")
    const year = currentDate.getFullYear()
    const month = currentDate.getMonth()
    const todayInMonth = year === today.getFullYear() && month === today.getMonth()
        ? today.getDate()
        : null

    const { weeks, projectsByDay, scheduled } = useMemo(
        () => buildCalendarLayout(year, month, today, pendingMove ? projects.map(project =>
            project.id === pendingMove.id && canRescheduleProject(project) && project.start_date === pendingMove.original
                ? { ...project, start_date: pendingMove.destination, due_date: pendingMove.destination }
                : project,
        ) : projects),
        [year, month, today, projects, pendingMove],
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
        setDialog({ type: "create", range: { start: day, end: day } })
    }, [])

    const openRange = useCallback((range: DateRange) => setDialog({ type: "create", range }), [])
    const openProject = useCallback((projectId: number) => setDialog({ type: "details", projectId }), [])

    const reschedule = useCallback(async (id: number, day: number, original: string) => {
        const project = projects.find(item => item.id === id)
        const destination = formatProjectDate(year, month, day)
        if (pendingMove || original === destination) return
        if (!project || !canRescheduleProject(project) || project.start_date !== original) {
            setMoveError("The project changed while you were dragging it. Try again from the updated calendar.")
            onRefreshProjects()
            return
        }

        setMoveError("")
        setPendingMove({ id, original, destination })
        try {
            await updateProject(id, { start_date: destination, due_date: destination, original_date: original })
        } catch (failure) {
            setMoveError(failure instanceof Error ? failure.message : "Could not reschedule the project.")
        } finally {
            setPendingMove(null)
            onRefreshProjects()
        }
    }, [projects, year, month, pendingMove, onRefreshProjects])

    const {
        gridRef, selectedRange, setSelectedRange, hoveredDay, setHoveredDay,
        handleMouseDown, handleMouseMove, projectDragPreview, cancelDrag,
    } = useCalendarSelection({
        enabled: dialog === null,
        onDay: openDay,
        onRange: openRange,
        onProject: openProject,
        onReschedule: reschedule,
    })

    function changeMonth(date: Date) {
        cancelDrag()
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
                <h1>My Calendar</h1>
                <button type="button" className="primary" onClick={() => {
                    cancelDrag()
                    const day = selectedRange?.start ?? (todayInMonth ?? 1)
                    openRange(selectedRange ?? { start: day, end: day })
                }}>+ New Project</button>
            </header>

            {moveError && <p role="alert">{moveError}</p>}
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
                projectDragPreview={projectDragPreview}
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
                    onProjectRemoved={onProjectRemoved}
                    onRefreshProjects={onRefreshProjects}
                    projects={dialog?.type === "daily" ? projectsByDay[dialog.day] : []}
                    details={selectedProject}
                    deadlineVersion={deadlineVersion}
                    rosterVersion={rosterVersion}
                    currentUserId={profile?.id ?? null}
                    onProject={projectId => setDialog({
                        type: "details", projectId, day: dialog?.type === "daily" ? dialog.day : undefined,
                    })}
                    onAddProject={dialog?.type === "daily" ? () => setDialog({
                        type: "create", range: { start: dialog.day, end: dialog.day },
                    }) : undefined}
                    onBack={detailDay === undefined ? undefined : () => setDialog({ type: "daily", day: detailDay })}
                    onClose={() => setDialog(null)}
                />
            )}
        </div>
    )
}

export default Calendar
