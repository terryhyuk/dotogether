import { useEffect, useRef, useState } from 'react'
import '../../../App.css'
import { clearSession, getAccessToken, login } from '../repositories/auth'
import { Link, useNavigate } from 'react-router'

const loginTimeoutMs = 90_000
const loginTimeoutReason = Symbol('login timeout')

function Login() {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const pendingLogin = useRef<AbortController | null>(null)
    const navigate = useNavigate()

    useEffect(() => {
        const endSession = () => {
            const token = getAccessToken()
            if (token !== null) clearSession(token)
        }

        endSession()
        window.addEventListener('pageshow', endSession)
        return () => {
            pendingLogin.current?.abort()
            pendingLogin.current = null
            window.removeEventListener('pageshow', endSession)
        }
    }, [])

    const handleLogin = async(e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (pendingLogin.current) return
        if (!email.trim() || !password.trim()) {
            setError('Enter your email and password.')
            return
        }

        const controller = new AbortController()
        pendingLogin.current = controller
        const timeout = window.setTimeout(() => controller.abort(loginTimeoutReason), loginTimeoutMs)
        setIsSubmitting(true)
        setError('')
        try {
            await login(email, password, controller.signal)
            if (!controller.signal.aborted) navigate('/calendar')
        } catch (failure) {
            if (controller.signal.reason === loginTimeoutReason && pendingLogin.current === controller) {
                setError('Login timed out. Please try again.')
            } else if (!controller.signal.aborted) {
                setError(failure instanceof Error ? failure.message : 'Could not log in. Please try again.')
            }
        } finally {
            window.clearTimeout(timeout)
            if (pendingLogin.current === controller) {
                pendingLogin.current = null
                setIsSubmitting(false)
            }
        }
    }

    return (
        <main className="login-box">
            <h1>Sign in</h1>

                <form onSubmit={handleLogin}>
                    <label>Email<input
                        type="email"
                        aria-label="Email"
                        autoComplete="username"
                        placeholder="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                    /></label>

                    <label>Password<input
                        type="password"
                        aria-label="Password"
                        autoComplete="current-password"
                        placeholder="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                    /></label>

                    <button type="submit" disabled={isSubmitting}>
                        {isSubmitting ? 'Logging in…' : 'Login'}
                    </button>
                    {error && <p role="alert">{error}</p>}
                </form>
                <p><Link to="/register">Create an account</Link></p>
        </main>
    )
}

export default Login
