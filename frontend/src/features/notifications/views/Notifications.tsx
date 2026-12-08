import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router'
import { getAccessToken, sessionEndedEvent } from '../../auth/repositories/auth'
import type { AuthenticatedContext } from '../../auth/views/AuthenticatedLayout'
import NotificationDetailModal from '../components/NotificationDetailModal'
import {
    getNotifications, markNotificationRead, notificationLabel, type NotificationItem,
} from '../repositories/notifications'

function Notifications() {
    const { token, notificationVersion, refreshNotifications } = useOutletContext<AuthenticatedContext>()
    const [items, setItems] = useState<NotificationItem[] | null>(null)
    const [more, setMore] = useState(false)
    const [pages, setPages] = useState(1)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(false)
    const [readError, setReadError] = useState<number | null>(null)
    const [selected, setSelected] = useState<number | null>(null)
    const reads = useRef(new Map<number, AbortController>())

    useEffect(() => {
        const controller = new AbortController()
        const abort = () => controller.abort()
        const isCurrent = () => !controller.signal.aborted && getAccessToken() === token
        window.addEventListener(sessionEndedEvent, abort)
        queueMicrotask(async () => {
            if (!isCurrent()) return
            setLoading(true)
            try {
                const result: NotificationItem[] = []
                let cursor: string | null = null
                for (let index = 0; index < pages; index++) {
                    const page = await getNotifications(token, cursor, controller.signal)
                    result.push(...page.items)
                    cursor = page.next_cursor
                    if (!cursor) break
                }
                if (isCurrent()) {
                    setItems(result)
                    setMore(cursor !== null)
                    setError(false)
                }
            } catch {
                if (isCurrent()) setError(true)
            } finally {
                if (isCurrent()) setLoading(false)
            }
        })
        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [notificationVersion, pages, token])

    useEffect(() => {
        const pending = reads.current
        const abort = () => {
            for (const controller of pending.values()) controller.abort()
            pending.clear()
        }
        window.addEventListener(sessionEndedEvent, abort)
        return () => {
            abort()
            window.removeEventListener(sessionEndedEvent, abort)
        }
    }, [])

    async function markRead(id: number) {
        if (reads.current.has(id) || getAccessToken() !== token) return
        const controller = new AbortController()
        reads.current.set(id, controller)
        setReadError(current => current === id ? null : current)
        try {
            await markNotificationRead(token, id, controller.signal)
            if (!controller.signal.aborted && getAccessToken() === token) refreshNotifications()
        } catch {
            if (!controller.signal.aborted && getAccessToken() === token) setReadError(id)
        } finally {
            reads.current.delete(id)
        }
    }

    return (
        <>
            <h1>Notifications</h1>
            {loading && <p role="status">{items ? 'Refreshing notifications…' : 'Loading notifications…'}</p>}
            {error && <p role="alert">Could not load notifications. <button type="button" onClick={refreshNotifications}>Retry</button></p>}
            {!loading && !error && items?.length === 0 && <p>No notifications.</p>}
            {items && items.length > 0 && (
                <ul className="notification-list">
                    {items.map(item => (
                        <li key={item.id}>
                            <button type="button" onClick={() => {
                                setSelected(item.id)
                                if (!item.is_read) void markRead(item.id)
                            }}>
                                <strong>{notificationLabel(item.type)}</strong>
                                <span>{[item.sender, item.project_title].filter(Boolean).join(' · ')}</span>
                                <span>{item.summary}</span>
                                <small>{item.is_read ? 'Read' : 'Unread'} · <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></small>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {more && <button type="button" disabled={loading} onClick={() => {
                setLoading(true)
                setPages(value => value + 1)
            }}>Load more</button>}
            {selected !== null && (
                <NotificationDetailModal
                    key={selected}
                    id={selected}
                    token={token}
                    version={notificationVersion}
                    readError={readError === selected}
                    onRetryRead={() => void markRead(selected)}
                    onClose={() => setSelected(null)}
                    onProcessed={refreshNotifications}
                />
            )}
        </>
    )
}

export default Notifications
