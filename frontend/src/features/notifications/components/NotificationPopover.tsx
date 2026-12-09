import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { AuthenticatedContext } from '../../auth/views/AuthenticatedLayout'
import Notifications from '../views/Notifications'
import PendingRequests from './PendingRequests'

export default function NotificationPopover({ anchor, session, onClose }: {
    anchor: RefObject<HTMLButtonElement | null>
    session: AuthenticatedContext
    onClose: () => void
}) {
    const [showPending, setShowPending] = useState(false)
    const [position, setPosition] = useState({ top: 12, left: 12 })
    const panel = useRef<HTMLElement>(null)

    useLayoutEffect(() => {
        const trigger = anchor.current
        function positionPanel() {
            const rect = trigger?.getBoundingClientRect()
            const width = Math.min(416, window.innerWidth - 24)
            setPosition({
                left: Math.min((rect?.right ?? 0) + 12, window.innerWidth - width - 12),
                top: Math.min(Math.max(12, rect?.top ?? 12), Math.max(12, window.innerHeight - 390)),
            })
        }
        positionPanel()
        panel.current?.focus()
        window.addEventListener('resize', positionPanel)
        window.addEventListener('scroll', positionPanel, true)
        return () => {
            window.removeEventListener('resize', positionPanel)
            window.removeEventListener('scroll', positionPanel, true)
            trigger?.focus({ preventScroll: true })
        }
    }, [anchor])

    useLayoutEffect(() => {
        function keydown(event: KeyboardEvent) {
            if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
                event.preventDefault()
                onClose()
            }
            if (event.key !== 'Tab' || !panel.current) return
            const controls = [...panel.current.querySelectorAll<HTMLElement>('button:enabled, a[href], input:enabled')]
                .filter(element => element.getClientRects().length)
            const first = controls[0]
            const last = controls.at(-1)
            if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
                event.preventDefault()
                last?.focus()
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault()
                first?.focus()
            }
        }
        window.addEventListener('keydown', keydown)
        return () => window.removeEventListener('keydown', keydown)
    }, [onClose])

    return createPortal(
        <>
            <div className="notification-dismiss" aria-hidden="true" data-calendar-preserve-selection onClick={onClose} />
            <section className="notification-popover" id="notification-panel" role="dialog" aria-labelledby="notification-heading"
                ref={panel} tabIndex={-1} style={{ ...position, maxHeight: `min(42rem, calc(100dvh - ${position.top + 12}px))` }} data-calendar-preserve-selection>
                <header className="modal-header">
                    <h2 id="notification-heading">Notifications</h2>
                    <button type="button" aria-label="Close notifications" onClick={onClose}>×</button>
                </header>
                <nav aria-label="Notification sections" className="notification-tabs">
                    <button type="button" aria-pressed={!showPending} onClick={() => setShowPending(false)}>Inbox</button>
                    <button type="button" aria-pressed={showPending} onClick={() => setShowPending(true)}>Pending requests</button>
                </nav>
                <div className="notification-body">
                    {showPending ? <PendingRequests {...session} /> : <Notifications {...session} />}
                </div>
            </section>
        </>, document.body,
    )
}
