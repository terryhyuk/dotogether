import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { getCurrentUser } from '../src/features/auth/repositories/auth'
import { respondToInvitation, searchInvitees } from '../src/features/calendar/repositories/invitations'
import { getCalendarProjects, updateProject } from '../src/features/calendar/repositories/projects'
import { colleague, deferred, token } from './fixtures'
import { endpoint, failure, json, noContent, server } from './mocks/server'

test('search encodes special characters and accepts a collaboration 204 response', async () => {
    const accessToken = token()
    sessionStorage.setItem('access_token', accessToken)
    server.use(
        http.get(endpoint('/users'), ({ request }) => {
            expect(new URL(request.url).searchParams.get('q')).toBe('Dev & Design + Ops')
            expect(request.headers.get('authorization')).toBe(`Bearer ${accessToken}`)
            return json([colleague])
        }),
        http.post(endpoint('/collaborations/21/respond'), async ({ request }) => {
            expect(await request.json()).toEqual({ status: 'accepted' })
            return noContent()
        }),
    )
    await expect(searchInvitees('Dev & Design + Ops', new AbortController().signal)).resolves.toEqual([colleague])
    await expect(respondToInvitation(21, 'accepted')).resolves.toBeUndefined()
})

test.each([
    [403, 'Forbidden', 'You do not have permission to perform this action.'],
    [409, 'Stale date', 'Stale date'],
    [500, '', 'Could not update the project.'],
] as const)('project repository maps HTTP %i without clearing the session', async (status, detail, message) => {
    sessionStorage.setItem('access_token', token())
    server.use(http.put(endpoint('/projects/10'), () => failure(status, detail)))
    await expect(updateProject(10, { title: 'Change' })).rejects.toThrow(message)
    expect(sessionStorage.getItem('access_token')).toBe(token())
})

test('network failure and malformed list responses are recoverable repository errors', async () => {
    server.use(http.get(endpoint('/projects/'), () => HttpResponse.error()))
    await expect(getCalendarProjects(token(), new AbortController().signal)).rejects.toThrow('Unable to connect')
    server.use(http.get(endpoint('/projects/'), () => json({ projects: [] })))
    await expect(getCalendarProjects(token(), new AbortController().signal)).rejects.toThrow('Could not load projects')
})

test('a delayed 401 for an old token cannot clear a newer session', async () => {
    const gate = deferred()
    const original = token()
    const replacement = token(2_000_000_000_000)
    sessionStorage.setItem('access_token', original)
    server.use(http.get(endpoint('/users/me'), async () => {
        await gate.promise
        return failure(401, 'Expired')
    }))
    const pending = getCurrentUser(original, new AbortController().signal)
    sessionStorage.setItem('access_token', replacement)
    gate.release()
    await expect(pending).rejects.toThrow('Could not load your profile')
    expect(sessionStorage.getItem('access_token')).toBe(replacement)
})
