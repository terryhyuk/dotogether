import { test, expect, isolatedRequest, login, streamControl } from './fixtures'

test('fails closed and opens the isolated app with a real authenticated SSE connection', {
    tag: ['@smoke', '@p0', '@network-guard'],
}, async ({ actor, account, browser }) => {
    const user = await actor()
    const person = await account('Smoke')
    await login(user.page, person)
    await expect.poll(() => streamControl('active', user)).toBe(1)
    await expect(user.page.getByText(person.name, { exact: true })).toBeVisible()
    const untrusted = await user.page.evaluate(async () => {
        try { await fetch('http://dot17-blocked.invalid/guard'); return 'reached' }
        catch { return 'blocked' }
    })
    expect(untrusted).toBe('blocked')
    await expect(isolatedRequest('http://dot17-blocked.invalid/guard')).rejects.toThrow('outside the isolated')
    expect((await isolatedRequest('/__dot17_ready')).status).toBe(403)
    await user.context.close()
    await expect.poll(() => streamControl('active', user)).toBe(0)
    console.log(`Browser verified: Chromium ${browser.version()}`)
})
