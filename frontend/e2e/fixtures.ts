import { expect, test as base, type BrowserContext, type Page } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { controlKey, requireLoopback } from './environment'

export { expect }
export const ui = requireLoopback('DOT17_UI_URL').origin
export const api = requireLoopback('DOT17_API_URL').origin

type Person = { id: number; name: string; email: string; password: string }
type Role = 'employee' | 'manager'
type Session = { page: Page; context: BrowserContext; id: string }
type ProjectInput = {
    title: string
    start_date: string
    due_date: string
    description?: string
    invitee_ids?: number[]
}

export async function isolatedRequest(path: string, init?: RequestInit) {
    if (!path.startsWith('/') || path.startsWith('//') || new URL(path, api).origin !== api) {
        throw new Error('Refusing an API request outside the isolated test origin.')
    }
    return fetch(api + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) })
}

export async function streamControl(operation: 'active' | 'pause' | 'resume', actor: Session) {
    const response = await isolatedRequest(`/__dot17/${operation}/${actor.id}`, {
        headers: { 'X-Dot17-Control': controlKey() },
    })
    expect(response.status).toBe(200)
    return Number(await response.text())
}

export function personDetails(label: string, position: Role = 'employee', department = 'Dev') {
    const nonce = randomUUID().slice(0, 8)
    return {
        name: `${label} ${nonce}`, email: `${nonce}@example.test`,
        password: randomBytes(18).toString('hex'), department, position,
    }
}

async function authenticatedPost(person: Person, path: string, payload: unknown) {
    const login = await isolatedRequest('/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: person.email, password: person.password }),
    })
    expect(login.status).toBe(200)
    const { access_token: token } = await login.json() as { access_token: string }
    return isolatedRequest(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
    })
}

export async function seedProject(person: Person, project: ProjectInput) {
    const response = await authenticatedPost(person, '/projects/', project)
    expect(response.status).toBe(201)
    return await response.json() as { id: number; title: string }
}

export async function joinProject(person: Person, projectId: number) {
    // Read and act on the actual invitation so the real membership rules are exercised.
    const login = await isolatedRequest('/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: person.email, password: person.password }),
    })
    expect(login.status).toBe(200)
    const { access_token: token } = await login.json() as { access_token: string }
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    const pending = await isolatedRequest('/collaborations/pending', { headers })
    expect(pending.status).toBe(200)
    const invites = await pending.json() as { id: number }[]
    expect(invites).toHaveLength(1)
    const decision = await isolatedRequest(`/collaborations/${invites[0].id}/respond`, {
        method: 'POST', headers, body: JSON.stringify({ status: 'accepted' }),
    })
    expect(decision.status).toBe(204)
    const team = await isolatedRequest(`/projects/${projectId}/team`, { headers })
    expect(team.status).toBe(200)
}

export const test = base.extend<{
    actor: () => Promise<Session>
    account: (label: string, role?: Role, department?: string) => Promise<Person>
}>({
    actor: async ({ browser }, provide, info) => {
        const sessions: Session[] = []
        const blocked: string[] = []
        const create = async () => {
            const context = await browser.newContext({
                baseURL: ui, serviceWorkers: 'block', timezoneId: 'UTC',
                reducedMotion: 'reduce', viewport: { width: 1440, height: 980 },
            })
            const id = 'actor-' + randomUUID()
            await context.route('**/*', async route => {
                const url = new URL(route.request().url())
                if ((url.origin !== ui && url.origin !== api) || url.pathname.startsWith('/__dot17')) {
                    blocked.push(url.hostname)
                    await route.abort('blockedbyclient')
                    return
                }
                if (url.origin === api && url.pathname.startsWith('/events/')) {
                    await route.continue({ headers: { ...route.request().headers(), 'x-dot17-actor': id } })
                    return
                }
                await route.continue()
            })
            await context.routeWebSocket('**/*', socket => socket.close())
            try {
                const page = await context.newPage()
                const session = { page, context, id }
                sessions.push(session)
                return session
            } catch (error) {
                await context.close()
                throw error
            }
        }
        try {
            await provide(create)
        } finally {
            try {
                expect(blocked, 'Unexpected destinations must be blocked before network access.')
                    .toEqual(info.tags.includes('@network-guard') ? ['dot17-blocked.invalid'] : [])
            } finally {
                await Promise.all(sessions.map(async ({ page, context }, index) => {
                    try {
                        if (info.status !== info.expectedStatus && !page.isClosed()) {
                            const screenshot = await page.screenshot({ timeout: 2000 })
                            await info.attach(`actor-${index + 1}`, { body: screenshot, contentType: 'image/png' })
                        }
                    } finally {
                        await context.close()
                    }
                }))
            }
        }
    },
    account: async ({ browserName }, provide) => {
        if (browserName !== 'chromium') throw new Error('DOT-17 requires the pinned Chromium shell.')
        await provide(async (label, role, department) => {
            const details = personDetails(label, role, department)
            const response = await isolatedRequest('/users/signup', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(details),
            })
            expect(response.status).toBe(200)
            const { id } = await response.json() as { id: number }
            return { ...details, id }
        })
    },
})

export async function login(page: Page, person: Pick<Person, 'email' | 'password'>) {
    await page.goto('/')
    await page.getByLabel('Email').fill(person.email)
    await page.getByLabel('Password', { exact: true }).fill(person.password)
    await page.getByRole('button', { name: 'Login', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'My Calendar' })).toBeVisible()
}

export function date(day: number, monthOffset = 0) {
    const now = new Date()
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, day)).toISOString().slice(0, 10)
}

export async function calendarMonth(page: Page, target: string) {
    const now = new Date()
    const wanted = new Date(target + 'T12:00:00Z')
    const label = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(wanted)
    if (await page.getByRole('heading', { name: label, exact: true }).isVisible()) return
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    const delta = (wanted.getUTCFullYear() - now.getUTCFullYear()) * 12 + wanted.getUTCMonth() - now.getUTCMonth()
    for (let index = 0; index < Math.abs(delta); index++) {
        await page.getByRole('button', { name: delta > 0 ? 'Next' : 'Previous', exact: true }).click()
    }
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
}

export function bar(page: Page, title: string) {
    return page.locator('.calendar-grid').getByRole('button').filter({
        has: page.getByText(title, { exact: true }),
    })
}

export async function projectDetails(page: Page, title: string) {
    await bar(page, title).first().click()
    const dialog = page.getByRole('dialog', { name: title, exact: true })
    await expect(dialog).toBeVisible()
    return dialog
}

export async function createProject(page: Page, input: { title: string; start: string; end: string; description?: string; invitees?: string[] }) {
    await page.getByRole('button', { name: '+ New Project', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'Create Project' })
    await form.getByLabel('Project Name').fill(input.title)
    await form.getByLabel('Start Date').fill(input.start)
    await form.getByLabel('End Date').fill(input.end)
    if (input.description) await form.getByLabel('Description').fill(input.description)
    if (input.invitees?.length) {
        await form.getByRole('button', { name: 'Invite Members' }).click()
        for (const invitee of input.invitees) {
            await form.getByRole('searchbox').fill(invitee)
            await form.getByRole('button', { name: new RegExp(invitee) }).click()
        }
    }
    await form.getByRole('button', { name: 'Create Project', exact: true }).click()
    await expect(form).toBeHidden()
}

export async function inbox(page: Page) {
    await page.getByRole('button', { name: /^Notifications/ }).click()
    return page.getByRole('dialog', { name: 'Notifications', exact: true })
}

export async function notificationAction(page: Page, title: string, action: 'Accept' | 'Decline' | 'Approve' | 'Reject') {
    const panel = await inbox(page)
    await panel.getByRole('button', { name: new RegExp(title) }).first().click()
    await panel.getByRole('button', { name: action, exact: true }).click()
    await expect(panel.getByRole('button', { name: action, exact: true })).toHaveCount(0)
    await panel.getByRole('button', { name: 'Close notifications' }).click()
}

export async function setDeadline(page: Page, title: string, due: string, action: 'Request extension' | 'Extend deadline') {
    const dialog = await projectDetails(page, title)
    await dialog.getByLabel('End Date', { exact: true }).fill(due)
    await dialog.getByLabel('Extension reason').fill('Allow time for the synthetic review')
    await dialog.getByRole('button', { name: action, exact: true }).click()
    await expect(dialog.getByText(action === 'Extend deadline' ? 'Deadline extended.' : 'Extension request submitted.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Close dialog' }).click()
}
