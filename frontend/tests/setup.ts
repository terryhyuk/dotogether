import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { closeStreams, server, unhandledRequests } from './mocks/server'

// jsdom renders dialog elements but does not implement their modal lifecycle.
Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
})

beforeAll(() => {
    server.listen({ onUnhandledFrame: 'error' })
})

beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => Object.assign(new EventTarget(), {
        matches: false, media: query, onchange: null,
    }))
})

afterEach(() => {
    cleanup()
    closeStreams()
    server.resetHandlers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    sessionStorage.clear()
    localStorage.clear()
    window.history.replaceState(null, '', '/')
    // Repositories may catch the fetch rejection. Verify the violation independently.
    expect(unhandledRequests.splice(0)).toEqual([])
})

afterAll(() => server.close())
