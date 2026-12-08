import API_URL from './client'

type SessionEvent = 'ready' | 'projects.changed' | 'invitations.changed' | 'notifications.changed'

const maxFrameLength = 4096

async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: string) => void) {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    try {
        while (true) {
            const { value, done } = await reader.read()
            if (done) return
            buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n')
            let boundary = buffer.indexOf('\n\n')
            while (boundary !== -1 && boundary <= maxFrameLength) {
                const frame = buffer.slice(0, boundary)
                buffer = buffer.slice(boundary + 2)
                const event = frame.split('\n').find(line => line.startsWith('event:'))?.slice(6).trim()
                if (event) onEvent(event)
                boundary = buffer.indexOf('\n\n')
            }
            if (buffer.length > maxFrameLength) throw new Error('Project event frame is too large.')
        }
    } finally {
        await reader.cancel().catch(() => undefined)
        reader.releaseLock()
    }
}

function waitToRetry(delay: number, signal: AbortSignal) {
    return new Promise<void>(resolve => {
        function finish() {
            window.clearTimeout(timer)
            signal.removeEventListener('abort', finish)
            resolve()
        }
        const timer = window.setTimeout(finish, delay)
        signal.addEventListener('abort', finish, { once: true })
        if (signal.aborted) finish()
    })
}

interface StreamOptions {
    signal: AbortSignal
    onEvent: (event: string) => void
    onUnauthorized: () => void
    onUnavailable?: (status: number) => void
    onDisconnect?: () => void
}

async function listen(
    path: string,
    token: string,
    { signal, onEvent, onUnauthorized, onUnavailable, onDisconnect }: StreamOptions,
) {
    let retryDelay = 500
    while (!signal.aborted) {
        try {
            const response = await fetch(`${API_URL}${path}`, {
                headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
                cache: 'no-store',
                signal,
            })
            if (signal.aborted) {
                await response.body?.cancel()
                return
            }
            if (response.status === 401) {
                onUnauthorized()
                return
            }
            if (onUnavailable && (response.status === 403 || response.status === 404 || response.status === 422)) {
                await response.body?.cancel()
                if (!signal.aborted) onUnavailable(response.status)
                return
            }
            if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
                await response.body?.cancel()
            } else {
                let connected = false
                try {
                    await readEvents(response.body, event => {
                        if (signal.aborted) return
                        if (event === 'ready') {
                            retryDelay = 500
                            connected = true
                        }
                        onEvent(event)
                    })
                } finally {
                    if (connected && !signal.aborted) onDisconnect?.()
                }
            }
        } catch {
            // Network and stream failures use the same reconnect path.
        }

        if (signal.aborted) return
        await waitToRetry(retryDelay + Math.random() * retryDelay / 4, signal)
        retryDelay = Math.min(retryDelay * 2, 10_000)
    }
}

export function listenForSessionEvents(token: string, options: Omit<StreamOptions, 'onEvent'> & {
    onEvent: (event: SessionEvent) => void
}) {
    return listen('/events/projects?include_notifications=true', token, {
        ...options,
        onEvent: event => {
            if (event === 'ready' || event === 'projects.changed' || event === 'invitations.changed' || event === 'notifications.changed') {
                options.onEvent(event)
            }
        },
    })
}

type ScheduleEventOptions = Omit<StreamOptions, 'onEvent'> & {
    onEvent: (event: 'ready' | 'schedule.changed') => void
}

export function listenForEmployeeScheduleEvents(token: string, userId: number, month: string, options: ScheduleEventOptions) {
    return listen(`/events/employee-schedules/${userId}?month=${encodeURIComponent(month)}`, token, {
        ...options,
        onEvent: event => {
            if (event === 'ready' || event === 'schedule.changed') options.onEvent(event)
        },
    })
}
