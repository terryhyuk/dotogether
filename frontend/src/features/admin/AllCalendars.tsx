import { useEffect, useId, useMemo, useState } from 'react'
import CalendarGrid from '../calendar/components/CalendarGrid'
import CalendarModal from '../calendar/components/CalendarModal'
import { buildCalendarLayout } from '../calendar/calendarLayout'
import { formatProjectDate } from '../calendar/repositories/projects'
import type { ScheduledProject } from '../calendar/calendarLayout'
import { getAllAdminPages, getAdminCalendarProjects, type AdminCalendarProject, type AdminProject, type AdminUser } from './repository'

const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })

type Dialog = { day: number } | { project: number } | null

function ScheduleDetails({ project, status }: { project: AdminCalendarProject; status: string }) {
    return (
        <>
            <p>{project.project_type === 'team' ? 'Team Project' : 'Personal Project'} · {status}</p>
            {project.description && <p>{project.description}</p>}
            <dl>
                <dt>Owner</dt>
                <dd>{project.owner.name} · {project.owner.department} · {project.owner.position}</dd>
                <dt>Participants</dt>
                <dd>{project.participants.length
                    ? project.participants.map(person => `${person.name} (${person.department})`).join(', ')
                    : 'None'}</dd>
                <dt>Start date</dt><dd>{project.start_date ?? 'Not scheduled'}</dd>
                <dt>Deadline</dt><dd>{project.due_date ?? 'Not scheduled'}</dd>
                <dt>Status</dt><dd>{status}</dd>
            </dl>
        </>
    )
}

export default function AllCalendars({ token }: { token: string }) {
    const [users, setUsers] = useState<AdminUser[]>([])
    const [projectOptions, setProjectOptions] = useState<AdminProject[]>([])
    const [optionsError, setOptionsError] = useState('')
    const [projectResult, setProjectResult] = useState<{ key: string; items: AdminCalendarProject[] } | null>(null)
    const [requestFailure, setRequestFailure] = useState<{ key: string; message: string } | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [viewDate, setViewDate] = useState(() => new Date())
    const [userId, setUserId] = useState('')
    const [projectId, setProjectId] = useState('')
    const [startDate, setStartDate] = useState(() => {
        const today = new Date()
        return formatProjectDate(today.getFullYear(), today.getMonth(), 1)
    })
    const [endDate, setEndDate] = useState(() => {
        const today = new Date()
        return formatProjectDate(today.getFullYear(), today.getMonth(), new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate())
    })
    const [dialog, setDialog] = useState<Dialog>(null)
    const titleId = useId()
    const year = viewDate.getFullYear()
    const month = viewDate.getMonth()
    const today = useState(() => new Date())[0]
    const requestKey = [token, userId, projectId, startDate, endDate, attempt].join('|')
    const projects = projectResult?.key === requestKey ? projectResult.items : null
    const failure = requestFailure?.key === requestKey ? requestFailure.message : ''

    useEffect(() => {
        const controller = new AbortController()
        void Promise.all([
            getAllAdminPages(token, 'users', controller.signal),
            getAllAdminPages(token, 'projects', controller.signal),
        ]).then(([userRows, projectRows]) => {
            if (controller.signal.aborted) return
            setUsers(userRows.filter((row): row is AdminUser => 'email' in row))
            setProjectOptions(projectRows.filter((row): row is AdminProject => 'title' in row))
        }).catch(error => {
            if (!controller.signal.aborted) setOptionsError(error instanceof Error ? error.message : 'Could not load filter options.')
        })
        return () => controller.abort()
    }, [token])

    useEffect(() => {
        const controller = new AbortController()
        void getAdminCalendarProjects(token, { userId, projectId, startDate, endDate }, controller.signal)
            .then(result => { if (!controller.signal.aborted) setProjectResult({ key: requestKey, items: result }) })
            .catch(error => {
                if (!controller.signal.aborted) setRequestFailure({
                    key: requestKey,
                    message: error instanceof Error ? error.message : 'Could not load calendars.',
                })
            })
        return () => controller.abort()
    }, [endDate, projectId, requestKey, startDate, token, userId])

    const layout = useMemo(() => projects
        ? buildCalendarLayout(year, month, today, projects)
        : null, [month, projects, today, year])
    const selectedEntry = dialog && 'project' in dialog
        ? layout?.scheduled.find(item => item.key === dialog.project)
        : undefined
    const selectedProject = selectedEntry?.project
    const day = dialog && 'day' in dialog ? dialog.day : undefined

    function changeMonth(offset: number) {
        const next = new Date(year, month + offset, 1)
        setViewDate(next)
        setStartDate(formatProjectDate(next.getFullYear(), next.getMonth(), 1))
        setEndDate(formatProjectDate(next.getFullYear(), next.getMonth(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()))
    }

    return (
        <section className="admin-records admin-calendars">
            <h1>All Calendars</h1>
            <div className="admin-calendar-filters">
                <label>User
                    <select value={userId} onChange={event => setUserId(event.target.value)}>
                        <option value="">All users</option>
                        {users.map(user => <option key={user.id} value={user.id}>{user.name} · {user.department}</option>)}
                    </select>
                </label>
                <label>Project
                    <select value={projectId} onChange={event => setProjectId(event.target.value)}>
                        <option value="">All projects</option>
                        {projectOptions.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
                    </select>
                </label>
                <label>From
                    <input aria-label="From date" type="date" value={startDate} onChange={event => setStartDate(event.target.value)} />
                </label>
                <label>Through
                    <input aria-label="Through date" type="date" value={endDate} onChange={event => setEndDate(event.target.value)} />
                </label>
            </div>
            {optionsError && <p role="alert">{optionsError}</p>}
            {failure && <p role="alert">{failure}</p>}
            {!projects && !failure && <p role="status">Loading calendars…</p>}
            {failure && <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry calendars</button>}
            <div className="calendar-month-controls">
                <button type="button" onClick={() => changeMonth(-1)}>Previous</button>
                <h2>{monthLabel.format(viewDate)}</h2>
                <button type="button" onClick={() => changeMonth(1)}>Next</button>
                <button type="button" onClick={() => {
                    const current = new Date()
                    setViewDate(current)
                    setStartDate(formatProjectDate(current.getFullYear(), current.getMonth(), 1))
                    setEndDate(formatProjectDate(current.getFullYear(), current.getMonth(), new Date(current.getFullYear(), current.getMonth() + 1, 0).getDate()))
                }}>Today</button>
            </div>
            {projects && layout && (
                <>
                    <p>{projects.length} project(s) match the selected filters.</p>
                    {projects.length === 0 && <p>No projects match the selected filters.</p>}
                    <CalendarGrid
                        weeks={layout.weeks}
                        projectsByDay={layout.projectsByDay}
                        today={year === today.getFullYear() && month === today.getMonth() ? today.getDate() : null}
                        onDay={selectedDay => setDialog({ day: selectedDay })}
                        onDailyList={selectedDay => setDialog({ day: selectedDay })}
                        onProject={selected => setDialog({ project: selected })}
                    />
                </>
            )}
            {(day !== undefined || selectedProject) && layout && (
                <CalendarModal
                    titleId={titleId}
                    title={selectedProject?.title ?? `Projects for ${formatProjectDate(year, month, day ?? 1)}`}
                    onClose={() => setDialog(null)}
                >
                    {selectedProject ? (
                        <>
                            <ScheduleDetails project={selectedProject} status={selectedEntry?.status || 'In progress'} />
                            {day !== undefined && <button type="button" onClick={() => setDialog({ day })}>Back to date</button>}
                        </>
                    ) : day !== undefined && (
                        <ul className="calendar-daily-projects">
                            {layout.projectsByDay[day].map((entry: ScheduledProject<AdminCalendarProject>) => (
                                <li key={entry.key}>
                                    <button type="button" onClick={() => setDialog({ project: entry.key })}>
                                        {entry.project.title} · {entry.project.owner.name}
                                    </button>
                                </li>
                            ))}
                            {!layout.projectsByDay[day].length && <li>No projects scheduled for this date.</li>}
                        </ul>
                    )}
                    <button type="button" onClick={() => setDialog(null)}>Close</button>
                </CalendarModal>
            )}
        </section>
    )
}
