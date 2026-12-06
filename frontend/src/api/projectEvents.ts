import API_URL from './client'

type ProjectEvent = 'ready' | 'projects.changed' | 'invitations.changed'

const maxFrameLength = 4096

async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: ProjectEvent) => void) {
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
                if (event === 'ready' || event === 'projects.changed' || event === 'invitations.changed') onEvent(event)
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

interface ProjectEventOptions {
    signal: AbortSignal
    onEvent: (event: ProjectEvent) => void
    onUnauthorized: () => void
}

export async function listenForProjectEvents(
    token: string,
    { signal, onEvent, onUnauthorized }: ProjectEventOptions,
) {
    let retryDelay = 500
    while (!signal.aborted) {
        try {
            const response = await fetch(`${API_URL}/events/projects`, {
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
            if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
                await response.body?.cancel()
            } else {
                await readEvents(response.body, event => {
                    if (signal.aborted) return
                    if (event === 'ready') retryDelay = 500
                    onEvent(event)
                })
            }
        } catch {
            // Network and stream failures use the same reconnect path.
        }

        if (signal.aborted) return
        await waitToRetry(retryDelay + Math.random() * retryDelay / 4, signal)
        retryDelay = Math.min(retryDelay * 2, 10_000)
    }
}
