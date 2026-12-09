import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { listenForSessionEvents } from '../../../api/projectEvents'
import { getUnreadCount } from '../../notifications/repositories/notifications'
import NotificationPopover from '../../notifications/components/NotificationPopover'
import Sidebar from '../components/Sidebar'
import { clearSession, getAccessToken, getCurrentUser, getTokenExpiry, sessionEndedEvent, type UserProfile } from '../repositories/auth'

export interface AuthenticatedContext {
    token: string
    profile: UserProfile | null
    profileError: boolean
    retryProfile: () => void
    projectVersion: number
    invitationVersion: number
    notificationVersion: number
    refreshNotifications: () => void
}

function AuthenticatedLayout() {
    const navigate = useNavigate()
    const location = useLocation()
    const [notificationsOpen, setNotificationsOpen] = useState(false)
    const notificationTrigger = useRef<HTMLButtonElement>(null)
    const closeNotifications = useCallback(() => setNotificationsOpen(false), [])

    useEffect(() => {
        if (location.state?.openNotifications) {
            queueMicrotask(() => {
                setNotificationsOpen(true)
                navigate(location.pathname + location.search, { replace: true, state: null })
            })
        }
    }, [location, navigate])
    const [token] = useState(getAccessToken)
    const [profile, setProfile] = useState<UserProfile | null>(null)
    const [profileError, setProfileError] = useState(false)
    const [profileAttempt, setProfileAttempt] = useState(0)
    const [projectVersion, setProjectVersion] = useState(0)
    const [invitationVersion, setInvitationVersion] = useState(0)
    const [notificationVersion, setNotificationVersion] = useState(0)
    const [unreadCount, setUnreadCount] = useState<number | null>(null)

    useEffect(() => {
        if (!token || getAccessToken() !== token) return
        const controller = new AbortController()
        const abort = () => controller.abort()
        window.addEventListener(sessionEndedEvent, abort)
        queueMicrotask(() => {
            if (!controller.signal.aborted && getAccessToken() === token) {
                // Keep one stream per authenticated tab across route transitions.
                void listenForSessionEvents(token, {
                    signal: controller.signal,
                    onEvent: event => {
                        if (event === 'ready' || event === 'projects.changed') setProjectVersion(value => value + 1)
                        if (event === 'ready' || event === 'invitations.changed') setInvitationVersion(value => value + 1)
                        if (event === 'ready' || event === 'notifications.changed') setNotificationVersion(value => value + 1)
                    },
                    onUnauthorized: () => clearSession(token),
                })
            }
        })
        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [token])

    useEffect(() => {
        if (!token || getAccessToken() !== token) return
        const controller = new AbortController()
        const abort = () => controller.abort()
        window.addEventListener(sessionEndedEvent, abort)
        const isCurrent = () => !controller.signal.aborted && getAccessToken() === token
        void getUnreadCount(token, controller.signal).then(result => {
            if (isCurrent()) setUnreadCount(result.unread_count)
        }).catch(() => {
            if (isCurrent()) setUnreadCount(null)
        })
        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [notificationVersion, token])

    useEffect(() => {
        if (!token) return

        let expiryTimer: number | undefined
        const expires = getTokenExpiry(token) ?? 0
        const goToLogin = () => {
            setProfile(null)
            setUnreadCount(null)
            navigate('/', { replace: true })
        }
        const checkExpiry = () => {
            window.clearTimeout(expiryTimer)
            if (getAccessToken() !== token) {
                goToLogin()
                return
            }
            const remaining = expires - Date.now()
            if (remaining <= 0) clearSession(token)
            else expiryTimer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647))
        }

        window.addEventListener(sessionEndedEvent, goToLogin)
        window.addEventListener('focus', checkExpiry)
        window.addEventListener('pageshow', checkExpiry)
        checkExpiry()
        return () => {
            window.clearTimeout(expiryTimer)
            window.removeEventListener(sessionEndedEvent, goToLogin)
            window.removeEventListener('focus', checkExpiry)
            window.removeEventListener('pageshow', checkExpiry)
        }
    }, [navigate, token])

    useEffect(() => {
        if (!token || getAccessToken() !== token) return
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
    const retryProfile = () => {
        setProfileError(false)
        setProfileAttempt(value => value + 1)
    }
    const context: AuthenticatedContext = {
        token, profile, profileError, retryProfile, notificationVersion, projectVersion, invitationVersion,
        refreshNotifications: () => setNotificationVersion(value => value + 1),
    }

    return (
        <div className="authenticated-layout">
            <Sidebar
                profile={profile}
                unreadCount={unreadCount}
                profileError={profileError}
                onRetryProfile={retryProfile}
                notificationsOpen={notificationsOpen}
                notificationTrigger={notificationTrigger}
                onNotifications={() => setNotificationsOpen(open => !open)}
                onLogout={() => clearSession(token)}
            />
            {notificationsOpen && <NotificationPopover anchor={notificationTrigger} session={context} onClose={closeNotifications} />}
            <main className="authenticated-content">
                <Outlet context={context} />
            </main>
        </div>
    )
}

export default AuthenticatedLayout
