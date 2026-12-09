import { expect, test, vi } from 'vitest'
import { listenForEmployeeScheduleEvents, listenForSessionEvents } from '../src/api/projectEvents'
import { token } from './fixtures'
import { endpoint } from './mocks/server'

test('processes complete recognized frames across chunks and ignores comments and unrelated events', async () => {
    const controller = new AbortController()
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
        start(output) {
            for (const chunk of [': heartbeat\r\n\r\nevent: rea', 'dy\r\n\r', '\nevent: arbitrary\n\n',
                'event: projects.changed\ndata: {}\n\nevent: notifications.changed\n\n']) {
                output.enqueue(encoder.encode(chunk))
            }
            output.close()
        },
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, {
        headers: { 'Content-Type': 'text/event-stream' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const events: string[] = []
    await listenForSessionEvents(token(), {
        signal: controller.signal, onUnauthorized: vi.fn(),
        onEvent: event => { events.push(event); if (events.length === 3) controller.abort() },
    })
    expect(events).toEqual(['ready', 'projects.changed', 'notifications.changed'])
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(endpoint('/events/projects?include_notifications=true'), {
        headers: { Authorization: `Bearer ${token()}`, Accept: 'text/event-stream' },
        cache: 'no-store', signal: controller.signal,
    })
})

test.each([401, 403, 404, 422])('schedule stream handles terminal HTTP %i without retrying', async status => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }))
    vi.stubGlobal('fetch', fetchMock)
    const onUnauthorized = vi.fn()
    const onUnavailable = vi.fn()
    const onEvent = vi.fn()
    await listenForEmployeeScheduleEvents(token(), 2, '2030-03', {
        signal: new AbortController().signal, onUnauthorized, onUnavailable, onEvent,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(endpoint('/events/employee-schedules/2?month=2030-03'))
    expect(onEvent).not.toHaveBeenCalled()
    if (status === 401) {
        expect(onUnauthorized).toHaveBeenCalledTimes(1)
        expect(onUnavailable).not.toHaveBeenCalled()
    } else {
        expect(onUnavailable).toHaveBeenCalledExactlyOnceWith(status)
        expect(onUnauthorized).not.toHaveBeenCalled()
    }
})

test('invalid and oversized streams back off, and abort cancels the pending retry', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const controller = new AbortController()
    const onEvent = vi.fn()
    const fetchMock = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('plain', { headers: { 'Content-Type': 'text/plain' } }))
        .mockResolvedValueOnce(new Response('x'.repeat(4097), { headers: { 'Content-Type': 'text/event-stream' } }))
    vi.stubGlobal('fetch', fetchMock)
    const listening = listenForSessionEvents(token(), {
        signal: controller.signal, onUnauthorized: vi.fn(), onEvent,
    })
    await vi.advanceTimersByTimeAsync(499)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    controller.abort()
    await listening
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(onEvent).not.toHaveBeenCalled()
})
