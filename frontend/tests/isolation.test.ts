import { expect, test } from 'vitest'
import { unhandledRequests } from './mocks/server'

test('unknown requests fail at the interceptor and are recorded even when the client catches the error', async () => {
    const url = 'http://dot16-network-guard.invalid/no-handler'
    await expect(fetch(url)).rejects.toThrow()
    expect(unhandledRequests.splice(0)).toEqual([`GET ${url}`])
})
