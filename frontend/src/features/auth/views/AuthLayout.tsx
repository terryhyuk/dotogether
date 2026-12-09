import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import DoTogetherEmblem from '../../../components/DoTogetherEmblem'

const introKey = 'dotogether.intro-shown'

export default function AuthLayout() {
    const { pathname } = useLocation()
    const [playIntro] = useState(() => pathname === '/' && !sessionStorage.getItem(introKey))
    const [animationFinished, setAnimationFinished] = useState(false)

    useEffect(() => {
        if (playIntro) sessionStorage.setItem(introKey, 'true')
        const finish = window.setTimeout(() => setAnimationFinished(true), 2000)
        return () => window.clearTimeout(finish)
    }, [playIntro])
    useEffect(() => {
        if (pathname !== '/') queueMicrotask(() => setAnimationFinished(true))
    }, [pathname])

    return (
        <div className="auth-layout" data-intro={playIntro && !animationFinished && pathname === '/'}>
            <DoTogetherEmblem className="auth-intro" />
            <div className="auth-card">
                <div className="auth-brand">
                    <DoTogetherEmblem />
                    <strong>DoTogether</strong>
                </div>
                <p className="auth-tagline">Get things done, together.</p>
                <Outlet />
            </div>
        </div>
    )
}
