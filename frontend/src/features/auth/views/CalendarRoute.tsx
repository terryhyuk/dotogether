import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import Calendar from '../../calendar/views/Calendar'
import { verifyCalendarAccess } from '../../calendar/repositories/projects'
import { clearSession, getAccessToken, getTokenExpiry, sessionEndedEvent } from '../repositories/auth'

function CalendarRoute() {
    const navigate = useNavigate()
    const [token] = useState(getAccessToken)
    const [verified, setVerified] = useState(false)
    const [error, setError] = useState('')
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        if (!token) return

        const controller = new AbortController()
        let expiryTimer: number | undefined
        const goToLogin = () => navigate('/', { replace: true })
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

        // Defer the request so Strict Mode can discard its first effect without fetching.
        queueMicrotask(async () => {
            if (controller.signal.aborted) return
            checkExpiry()
            if (getAccessToken() !== token) return
            try {
                await verifyCalendarAccess(token, controller.signal)
                if (!controller.signal.aborted && getAccessToken() === token) setVerified(true)
            } catch (failure) {
                if (!controller.signal.aborted && getAccessToken() === token) {
                    setError(failure instanceof Error ? failure.message : 'Could not verify calendar access.')
                }
            }
        })

        return () => {
            controller.abort()
            window.clearTimeout(expiryTimer)
            window.removeEventListener('focus', checkExpiry)
            window.removeEventListener('pageshow', checkExpiry)
            window.removeEventListener(sessionEndedEvent, goToLogin)
        }
    }, [attempt, navigate, token])

    if (!token) return <Navigate to="/" replace />
    if (verified) return <Calendar onLogout={() => clearSession(token)} />
    if (error) {
        return (
            <main>
                <p role="alert">{error}</p>
                <button type="button" onClick={() => {
                    setError('')
                    setAttempt(attempt + 1)
                }}>Try again</button>
                <button type="button" onClick={() => clearSession(token)}>Log out</button>
            </main>
        )
    }
    return <p role="status">Checking calendar access…</p>
}

export default CalendarRoute
