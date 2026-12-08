import { useEffect, useState } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router'
import Sidebar from '../components/Sidebar'
import { clearSession, getAccessToken, getCurrentUser, getTokenExpiry, sessionEndedEvent, type UserProfile } from '../repositories/auth'

export interface AuthenticatedContext {
    token: string
    profile: UserProfile | null
    profileError: boolean
    retryProfile: () => void
}

function AuthenticatedLayout() {
    const navigate = useNavigate()
    const [token] = useState(getAccessToken)
    const [profile, setProfile] = useState<UserProfile | null>(null)
    const [profileError, setProfileError] = useState(false)
    const [profileAttempt, setProfileAttempt] = useState(0)

    useEffect(() => {
        if (!token) return

        let expiryTimer: number | undefined
        const expires = getTokenExpiry(token) ?? 0
        const goToLogin = () => {
            setProfile(null)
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
    const context: AuthenticatedContext = { token, profile, profileError, retryProfile }

    return (
        <div className="authenticated-layout">
            <Sidebar
                profile={profile}
                profileError={profileError}
                onRetryProfile={retryProfile}
                onLogout={() => clearSession(token)}
            />
            <main className="authenticated-content">
                <Outlet context={context} />
            </main>
        </div>
    )
}

export default AuthenticatedLayout
