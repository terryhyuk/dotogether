import { HttpResponse, http } from 'msw'
import { setupServer } from 'msw/node'
import apiUrl from '../../src/api/client'
import { profile } from '../fixtures'

export const endpoint = (path: string) => `${apiUrl}${path}`
export const json = HttpResponse.json
export const noContent = () => new HttpResponse(null, { status: 204 })
export const failure = (status: number, detail: string) => json({ detail }, { status })

export const unhandledRequests: string[] = []

const activeStreams = new Set<() => void>()

export function eventStream(request: Request) {
    const encoder = new TextEncoder()
    let controller: ReadableStreamDefaultController<Uint8Array>
    function dispose() {
        activeStreams.delete(close)
        request.signal.removeEventListener('abort', close)
    }
    function close() {
        if (!activeStreams.has(close)) return
        dispose()
        controller.close()
    }
    const stream = new ReadableStream<Uint8Array>({
        start(value) { controller = value },
        cancel: dispose,
    })
    activeStreams.add(close)
    request.signal.addEventListener('abort', close, { once: true })
    if (request.signal.aborted) close()
    return {
        response: new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } }),
        send(chunk: string) {
            if (activeStreams.has(close)) controller.enqueue(encoder.encode(chunk))
        },
        close,
    }
}

export function closeStreams() {
    for (const close of activeStreams) close()
}

export const server = setupServer(
    http.get(endpoint('/users/me'), () => json(profile)),
    http.get(endpoint('/projects/'), () => json([])),
    http.get(endpoint('/notifications'), () => json({ items: [], next_cursor: null })),
    http.get(endpoint('/notifications/unread-count'), () => json({ unread_count: 0 })),
    http.get(endpoint('/events/projects'), ({ request }) => eventStream(request).response),
    http.all('*', ({ request }) => {
        unhandledRequests.push(`${request.method} ${request.url}`)
        return HttpResponse.error()
    }),
)
