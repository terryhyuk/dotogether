import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { listenForProjectEvents } from '../../../api/projectEvents'
import Calendar from '../../calendar/views/Calendar'
import { getCalendarProjects, type CalendarProject } from '../../calendar/repositories/projects'
import Sidebar from '../components/Sidebar'
import { clearSession, getAccessToken, getCurrentUser, getTokenExpiry, sessionEndedEvent, type UserProfile } from '../repositories/auth'

function CalendarRoute() {
    const navigate = useNavigate()
    const [token] = useState(getAccessToken)
    const [projects, setProjects] = useState<CalendarProject[] | null>(null)
    const [error, setError] = useState('')
    const [attempt, setAttempt] = useState(0)
    const [profile, setProfile] = useState<UserProfile | null>(null)
    const [profileError, setProfileError] = useState(false)
    const [profileAttempt, setProfileAttempt] = useState(0)
    const [invitationVersion, setInvitationVersion] = useState(0)
    const [deadlineVersion, setDeadlineVersion] = useState(0)
    const localVersion = useRef(0)
    const refreshCalendar = useRef<(() => void) | null>(null)

    useEffect(() => {
        if (!token) return

        const controller = new AbortController()
        let expiryTimer: number | undefined
        let refreshTimer: number | undefined
        let retryDelay = 1000
        let refreshPending = false
        let refreshing = false
        let hasLoaded = false
        let eventVersion = 0
        const isCurrent = () => !controller.signal.aborted && getAccessToken() === token
        const goToLogin = () => {
            controller.abort()
            setProfile(null)
            navigate('/', { replace: true })
        }
        const expires = getTokenExpiry(token)
        const checkExpiry = () => {
            window.clearTimeout(expiryTimer)
            if (getAccessToken() !== token) {
                goToLogin()
                return
            }
            const remaining = (expires ?? 0) - Date.now()
            if (remaining <= 0) {
                clearSession(token)
            } else {
                expiryTimer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647))
            }
        }

        window.addEventListener(sessionEndedEvent, goToLogin)
        window.addEventListener('focus', checkExpiry)
        window.addEventListener('pageshow', checkExpiry)

        async function refreshProjects() {
            if (!isCurrent() || !token) return
            window.clearTimeout(refreshTimer)
            refreshPending = true
            if (refreshing) return

            refreshing = true
            while (refreshPending && isCurrent()) {
                refreshPending = false
                const requestedLocalVersion = localVersion.current
                const requestedEventVersion = eventVersion
                try {
                    const loaded = await getCalendarProjects(token, controller.signal)
                    if (!isCurrent()) break
                    if (requestedLocalVersion !== localVersion.current || requestedEventVersion !== eventVersion) {
                        // A newer change arrived while the snapshot was in flight.
                        refreshPending = true
                        continue
                    }
                    hasLoaded = true
                    retryDelay = 1000
                    setProjects(loaded)
                    setError('')
                } catch (failure) {
                    if (!isCurrent()) break
                    setError(failure instanceof Error ? failure.message : 'Could not load projects.')
                    if (hasLoaded && !refreshPending) {
                        refreshTimer = window.setTimeout(() => void refreshProjects(), retryDelay)
                        retryDelay = Math.min(retryDelay * 2, 10_000)
                    }
                }
            }
            refreshing = false
        }

        function invalidateProjects() {
            eventVersion += 1
            setDeadlineVersion(version => version + 1)
            void refreshProjects()
        }
        refreshCalendar.current = invalidateProjects

        // Subscribe before the initial read when possible, with a fallback if SSE is unavailable.
        queueMicrotask(() => {
            if (!isCurrent()) return
            checkExpiry()
            if (!isCurrent()) return
            refreshTimer = window.setTimeout(() => void refreshProjects(), 750)
            void listenForProjectEvents(token, {
                signal: controller.signal,
                onEvent: event => {
                    if (event === 'ready' || event === 'invitations.changed') {
                        setInvitationVersion(version => version + 1)
                    }
                    if (event === 'ready' || event === 'projects.changed') {
                        invalidateProjects()
                    }
                },
                onUnauthorized: () => clearSession(token),
            })
        })

        return () => {
            refreshCalendar.current = null
            controller.abort()
            window.clearTimeout(expiryTimer)
            window.clearTimeout(refreshTimer)
            window.removeEventListener('focus', checkExpiry)
            window.removeEventListener('pageshow', checkExpiry)
            window.removeEventListener(sessionEndedEvent, goToLogin)
        }
    }, [attempt, navigate, token])

    useEffect(() => {
        if (!token || getAccessToken() !== token || (getTokenExpiry(token) ?? 0) <= Date.now()) return

        const controller = new AbortController()
        const abort = () => controller.abort()
        const isCurrent = () => !controller.signal.aborted && getAccessToken() === token
        window.addEventListener(sessionEndedEvent, abort)

        void getCurrentUser(token, controller.signal).then(user => {
            if (isCurrent()) setProfile(user)
        }).catch(() => {
            if (isCurrent()) setProfileError(true)
        })

        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [profileAttempt, token])

    if (!token) return <Navigate to="/" replace />
    const addCreatedProject = (project: CalendarProject) => {
        localVersion.current += 1
        setProjects(current => current && [
            ...current.filter(item => item.id !== project.id),
            project,
        ])
    }

    return (
        <div className="authenticated-layout">
            <Sidebar
                profile={profile}
                profileError={profileError}
                onRetryProfile={() => {
                    setProfileError(false)
                    setProfileAttempt(value => value + 1)
                }}
                onLogout={() => clearSession(token)}
            />
            <main className="authenticated-content">
                {projects ? (
                    <>
                        {error && <p role="status">Could not refresh projects. Showing the last loaded data.</p>}
                        <Calendar
                            projects={projects}
                            invitationVersion={invitationVersion}
                            deadlineVersion={deadlineVersion + invitationVersion}
                            onProjectCreated={addCreatedProject}
                            onRefreshProjects={() => refreshCalendar.current?.()}
                            onProjectRemoved={id => {
                                localVersion.current += 1
                                setProjects(current => current?.filter(project => project.id !== id) ?? null)
                                refreshCalendar.current?.()
                            }}
                        />
                    </>
                ) : error ? (
                    <>
                        <p role="alert">{error}</p>
                        <button type="button" onClick={() => {
                            setError('')
                            setAttempt(attempt + 1)
                        }}>Try again</button>
                    </>
                ) : <p role="status">Checking calendar access…</p>}
            </main>
        </div>
    )
}

export default CalendarRoute
