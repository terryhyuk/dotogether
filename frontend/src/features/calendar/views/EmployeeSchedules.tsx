import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router'
import { listenForEmployeeScheduleEvents } from '../../../api/projectEvents'
import { clearSession, getAccessToken, sessionEndedEvent } from '../../auth/repositories/auth'
import type { AuthenticatedContext } from '../../auth/views/AuthenticatedLayout'
import { buildCalendarLayout } from '../calendarLayout'
import CalendarGrid from '../components/CalendarGrid'
import EmployeeScheduleDialog from '../components/EmployeeScheduleDialog'
import { getEmployeeSchedule, ScheduleUnavailable, type ScheduleProject } from '../repositories/employeeSchedules'
import { searchInvitees, type Invitee } from '../repositories/invitations'
import { formatProjectDate } from '../repositories/projects'

const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })

function ScheduleMonth({ token, user, date }: { token: string; user: Invitee; date: Date }) {
    const year = date.getFullYear()
    const month = date.getMonth()
    const monthKey = formatProjectDate(year, month, 1).slice(0, 7)
    const [projects, setProjects] = useState<ScheduleProject[] | null>(null)
    const [failure, setFailure] = useState<Error | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [dialog, setDialog] = useState<{ day: number } | { project: number } | null>(null)
    const [today] = useState(() => new Date())

    useEffect(() => {
        const subscription = new AbortController()
        let pending: AbortController | undefined
        let initialRead: number | undefined
        const isCurrent = () => !subscription.signal.aborted && getAccessToken() === token
        function abort() {
            subscription.abort()
            pending?.abort()
            window.clearTimeout(initialRead)
        }
        function clearSchedule() {
            pending?.abort()
            setDialog(null)
            setProjects(null)
        }
        function fail(error: Error) {
            clearSchedule()
            setFailure(error)
            if (error instanceof ScheduleUnavailable) abort()
        }
        function refresh() {
            if (!isCurrent()) return
            window.clearTimeout(initialRead)
            clearSchedule()
            setFailure(null)
            const request = new AbortController()
            pending = request
            void getEmployeeSchedule(token, user.id, monthKey, request.signal).then(result => {
                if (!request.signal.aborted && isCurrent()) setProjects(result)
            }).catch(error => {
                if (!request.signal.aborted && isCurrent()) {
                    fail(error instanceof ScheduleUnavailable ? error : new Error('Could not load the schedule.'))
                }
            })
        }

        window.addEventListener(sessionEndedEvent, abort)
        queueMicrotask(() => {
            if (!isCurrent()) return
            // Prefer an initial read after the stream establishes its baseline.
            initialRead = window.setTimeout(refresh, 750)
            void listenForEmployeeScheduleEvents(token, user.id, monthKey, {
                signal: subscription.signal,
                onEvent: refresh,
                onUnauthorized: () => clearSession(token),
                onUnavailable: status => fail(new ScheduleUnavailable(status)),
                onDisconnect: () => {
                    clearSchedule()
                    setFailure(new Error('Live updates disconnected. Reconnecting…'))
                },
            })
        })

        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [attempt, monthKey, token, user.id])

    if (failure) return (
        <>
            <p role="alert">{failure.message}</p>
            <button type="button" onClick={() => {
                setFailure(null)
                setAttempt(value => value + 1)
            }}>Retry schedule</button>
        </>
    )
    if (!projects) return <p role="status">Loading schedule…</p>

    const todayInMonth = year === today.getFullYear() && month === today.getMonth() ? today.getDate() : null
    const { weeks, projectsByDay, scheduled } = buildCalendarLayout(year, month, today, projects)
    const day = dialog && 'day' in dialog ? dialog.day : undefined
    const selected = dialog && 'project' in dialog ? scheduled.find(project => project.key === dialog.project) : undefined

    return (
        <>
            {projects.length === 0 && <p>No projects scheduled for this month.</p>}
            <CalendarGrid
                weeks={weeks}
                projectsByDay={projectsByDay}
                today={todayInMonth}
                onDay={day => setDialog({ day })}
                onDailyList={day => setDialog({ day })}
                onProject={project => setDialog({ project })}
            />
            {(day !== undefined || selected) && (
                <EmployeeScheduleDialog
                    date={day === undefined ? undefined : formatProjectDate(year, month, day)}
                    projects={day === undefined ? [] : projectsByDay[day]}
                    initialProject={selected}
                    onClose={() => setDialog(null)}
                />
            )}
        </>
    )
}

function EmptyScheduleMonth({ date }: { date: Date }) {
    const year = date.getFullYear()
    const month = date.getMonth()
    const [today] = useState(() => new Date())
    const todayInMonth = year === today.getFullYear() && month === today.getMonth() ? today.getDate() : null
    const { weeks, projectsByDay } = buildCalendarLayout(year, month, today, [])

    return <CalendarGrid
        weeks={weeks}
        projectsByDay={projectsByDay}
        today={todayInMonth}
        onDay={() => {}}
        onDailyList={() => {}}
        onProject={() => {}}
    />
}

function ScheduleSearch({ token }: { token: string }) {
    const [query, setQuery] = useState('')
    const [results, setResults] = useState<Invitee[]>([])
    const [searchState, setSearchState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle')
    const [attempt, setAttempt] = useState(0)
    const [selected, setSelected] = useState<Invitee | null>(null)
    const [date, setDate] = useState(() => new Date())
    const term = query.trim()

    useEffect(() => {
        if (!term) return
        const controller = new AbortController()
        const abort = () => controller.abort()
        const timer = window.setTimeout(async () => {
            if (controller.signal.aborted || getAccessToken() !== token) return
            try {
                const users = await searchInvitees(term, controller.signal)
                if (!controller.signal.aborted && getAccessToken() === token) {
                    setResults(users)
                    setSearchState('loaded')
                }
            } catch {
                if (!controller.signal.aborted && getAccessToken() === token) setSearchState('error')
            }
        }, 250)
        window.addEventListener(sessionEndedEvent, abort)

        return () => {
            window.clearTimeout(timer)
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [attempt, term, token])

    return (
        <>
            <label>
                Search by name or department
                <input
                    type="search"
                    maxLength={100}
                    value={query}
                    onChange={event => {
                        const value = event.target.value
                        setQuery(value)
                        if (value.trim() === term) return
                        setResults([])
                        setSearchState(value.trim() ? 'loading' : 'idle')
                    }}
                />
            </label>
            {searchState === 'loading' && <p role="status">Searching users…</p>}
            {searchState === 'error' && (
                <p role="alert">Could not search users.{' '}
                    <button type="button" onClick={() => {
                        setSearchState('loading')
                        setAttempt(value => value + 1)
                    }}>Retry search</button>
                </p>
            )}
            {searchState === 'loaded' && results.length === 0 && <p>No matching users.</p>}
            {results.length > 0 && (
                <ul className="employee-schedule-results">
                    {results.map(user => (
                        <li key={user.id}>
                            <button
                                type="button"
                                aria-pressed={user.id === selected?.id}
                                onClick={() => setSelected(user)}
                            >{user.name} · {user.department} · {user.position}</button>
                        </li>
                    ))}
                </ul>
            )}
            {selected
                ? <h2>{selected.name} · {selected.department}</h2>
                : <p role="status">Select an employee above to view their schedule.</p>}
            <div className="calendar-month-controls">
                <button type="button" onClick={() => setDate(new Date(date.getFullYear(), date.getMonth() - 1, 1))}>Previous</button>
                <h3>{monthLabel.format(date)}</h3>
                <button type="button" onClick={() => setDate(new Date(date.getFullYear(), date.getMonth() + 1, 1))}>Next</button>
                <button type="button" onClick={() => setDate(new Date())}>Today</button>
            </div>
            {selected
                ? <ScheduleMonth key={`${selected.id}/${date.getFullYear()}/${date.getMonth()}`} token={token} user={selected} date={date} />
                : <EmptyScheduleMonth date={date} />}
        </>
    )
}

function EmployeeSchedules() {
    const { token, profile, profileError, retryProfile } = useOutletContext<AuthenticatedContext>()

    return (
        <>
            <h1>Employee Schedules</h1>
            {profileError ? (
                <>
                    <p role="alert">Could not verify schedule access.</p>
                    <button type="button" onClick={retryProfile}>Retry access check</button>
                </>
            ) : profile?.position === 'manager' ? <ScheduleSearch token={token} />
                : profile ? <p role="alert">Only managers can view employee schedules.</p>
                    : <p role="status">Checking schedule access…</p>}
        </>
    )
}

export default EmployeeSchedules
