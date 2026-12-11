import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router'
import type { AuthenticatedContext } from '../auth/views/AuthenticatedLayout'
import CalendarModal from '../calendar/components/CalendarModal'
import AllCalendars from './AllCalendars'
import { confirmDeletion, getAdminPage, previewDeletion, type Page, type Preview } from './repository'
import './admin.css'

type Kind = 'users' | 'projects'
type Selected = { kind: Kind; id: number; label: string }

function AdminRecords({ token, initialKind = 'users' }: { token: string; initialKind?: Kind }) {
    const [kind, setKind] = useState<Kind>(initialKind)
    const [after, setAfter] = useState(0)
    const [revision, setRevision] = useState(0)
    const [page, setPage] = useState<Page | null>(null)
    const [selected, setSelected] = useState<Selected[]>([])
    const [preview, setPreview] = useState<Preview | null>(null)
    const [password, setPassword] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [status, setStatus] = useState('')
    const action = useRef<AbortController | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        void getAdminPage(token, kind, after, controller.signal).then(result => {
            if (!controller.signal.aborted) setPage(result)
        }).catch(failure => {
            if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load records.')
        })
        return () => controller.abort()
    }, [token, kind, after, revision])

    useEffect(() => () => action.current?.abort(), [])

    const selection = {
        user_ids: selected.filter(row => row.kind === 'users').map(row => row.id),
        project_ids: selected.filter(row => row.kind === 'projects').map(row => row.id),
    }

    function toggle(record: Selected) {
        setSelected(rows => rows.some(row => row.kind === record.kind && row.id === record.id)
            ? rows.filter(row => row.kind !== record.kind || row.id !== record.id)
            : [...rows, record])
    }

    function browse(nextKind: Kind, cursor: number) {
        setError('')
        setPage(null)
        setKind(nextKind)
        setAfter(cursor)
        setRevision(value => value + 1)
    }

    function closePreview() {
        setPreview(null)
        setPassword('')
        setError('')
    }

    async function submit(event?: FormEvent<HTMLFormElement>) {
        event?.preventDefault()
        if (action.current || !selected.length) return
        const controller = new AbortController()
        action.current = controller
        setBusy(true)
        setError('')
        setStatus('')
        try {
            if (preview) {
                const result = await confirmDeletion(token, selection, preview.confirmation, password, controller.signal)
                if (controller.signal.aborted) return
                closePreview()
                setSelected([])
                setStatus(`Deleted ${result.deleted_users} user(s) and ${result.deleted_projects} project(s).`)
                browse(kind, 0)
            } else {
                const result = await previewDeletion(token, selection, controller.signal)
                if (!controller.signal.aborted) setPreview(result)
            }
        } catch (failure) {
            if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'The request failed.')
        } finally {
            action.current = null
            if (!controller.signal.aborted) {
                setBusy(false)
                setPassword('')
            }
        }
    }

    return (
        <section className="admin-records">
            <h1>Super Admin</h1>
            <div className="admin-actions" aria-label="Record type">
                <button disabled={busy} aria-pressed={kind === 'users'} onClick={() => browse('users', 0)}>Users</button>
                <button disabled={busy} aria-pressed={kind === 'projects'} onClick={() => browse('projects', 0)}>Projects</button>
            </div>
            {status && <p role="status">{status}</p>}
            {error && !preview && <p role="alert">{error}</p>}
            {!page && !error && <p role="status">Loading records…</p>}
            {!page && error && !preview && <button onClick={() => browse(kind, after)}>Retry</button>}
            {page && (
                <ul className="admin-list">
                    {page.items.map(row => {
                        const label = 'email' in row ? row.name : row.title
                        const checked = selected.some(item => item.kind === kind && item.id === row.id)
                        return (
                            <li key={row.id}>
                                <label>
                                    <input type="checkbox" checked={checked} onChange={() => toggle({ kind, id: row.id, label })}
                                        disabled={busy || ('is_super_admin' in row && row.is_super_admin) || (!checked && selected.length >= 50)} />
                                    <strong>{label}</strong>
                                    <span>{'email' in row
                                        ? `${row.email} · ${row.department} · ${row.position}${row.is_super_admin ? ' · Super Admin (protected)' : ''}`
                                        : `${row.project_type} · ${row.is_completed ? 'Completed' : 'Open'} · Owner ID ${row.leader_id} · ${row.start_date ?? 'Unscheduled'} to ${row.due_date ?? 'No deadline'}`}</span>
                                </label>
                            </li>
                        )
                    })}
                    {page.items.length === 0 && <li>No records on this page.</li>}
                </ul>
            )}
            <div className="admin-actions">
                <button disabled={busy || after === 0} onClick={() => browse(kind, 0)}>First page</button>
                <button disabled={busy || page?.next_after == null}
                    onClick={() => { if (page?.next_after != null) browse(kind, page.next_after) }}>Next page</button>
            </div>
            {selected.length > 0 && (
                <div className="admin-actions">
                    <span>{selected.length} selected across users and projects</span>
                    <button disabled={busy} onClick={() => setSelected([])}>Clear selection</button>
                    <button disabled={busy} onClick={() => void submit()}>Review deletion</button>
                </div>
            )}
            {preview && (
                <CalendarModal titleId="admin-deletion-title" title="Confirm deletion" busy={busy} onClose={closePreview}>
                    <form onSubmit={event => void submit(event)}>
                        <p>These users and projects will be permanently deleted.</p>
                        <ul>
                            {preview.users.map(user => <li key={`user-${user.id}`}>User {user.name} (#{user.id})</li>)}
                            {preview.projects.map(project => <li key={`project-${project.id}`}>Project {project.title} (#{project.id})</li>)}
                        </ul>
                        <p>{preview.counts.memberships} memberships, {preview.counts.extensions} deadline requests,
                            {' '}{preview.counts.preferences} preferences, and {preview.counts.notifications} notifications affected.</p>
                        {preview.surviving_project_ids.length > 0 &&
                            <p>Surviving projects with affected records: {preview.surviving_project_ids.join(', ')}.</p>}
                        {error && <p role="alert">{error}</p>}
                        <label>Confirm your password
                            <input type="password" autoComplete="current-password" required maxLength={1024}
                                value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
                        </label>
                        <div className="admin-actions">
                            <button type="button" disabled={busy} onClick={closePreview}>Cancel</button>
                            <button type="submit" disabled={busy || !password}>Permanently delete selected records</button>
                        </div>
                    </form>
                </CalendarModal>
            )}
        </section>
    )
}

export default function Admin() {
    const { token, profile, profileError, retryProfile } = useOutletContext<AuthenticatedContext>()
    const [view, setView] = useState<'calendars' | 'users' | 'projects'>('calendars')
    if (profileError) return <button onClick={retryProfile}>Retry profile</button>
    if (!profile) return <p role="status">Checking admin access…</p>
    if (!profile.is_super_admin) return <p role="alert">Super Admin access required.</p>
    return (
        <>
            <nav className="admin-navigation" aria-label="Admin views">
                <button type="button" aria-pressed={view === 'calendars'} onClick={() => setView('calendars')}>All Calendars</button>
                <button type="button" aria-pressed={view === 'users'} onClick={() => setView('users')}>Users</button>
                <button type="button" aria-pressed={view === 'projects'} onClick={() => setView('projects')}>Projects</button>
            </nav>
            {view === 'calendars'
                ? <AllCalendars key={token} token={token} />
                : <AdminRecords key={`${token}-${view}`} token={token} initialKind={view} />}
        </>
    )
}
