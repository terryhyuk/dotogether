import { useEffect, useState } from 'react'
import { searchInvitees, type Invitee } from '../repositories/invitations'

interface InvitationPickerProps {
    selected: Invitee[]
    onChange: (selected: Invitee[]) => void
    disabled?: boolean
    unavailable?: number[]
}

function InvitationPicker({ selected, onChange, disabled, unavailable }: InvitationPickerProps) {
    const [query, setQuery] = useState('')
    const [results, setResults] = useState<Invitee[]>([])
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const term = query.trim()
        if (!term) return

        const controller = new AbortController()
        const timer = window.setTimeout(async () => {
            try {
                const matches = await searchInvitees(term, controller.signal)
                if (!controller.signal.aborted) setResults(matches)
            } catch (failure) {
                if (!controller.signal.aborted) {
                    setError(failure instanceof Error ? failure.message : 'Could not search users.')
                }
            } finally {
                if (!controller.signal.aborted) setLoading(false)
            }
        }, 250)

        return () => {
            window.clearTimeout(timer)
            controller.abort()
        }
    }, [attempt, query])

    return (
        <fieldset disabled={disabled}>
            <legend>Invite members</legend>
            <label>
                Search by name or department
                <input
                    type="search"
                    maxLength={100}
                    value={query}
                    onKeyDown={event => {
                        if (event.key === 'Enter') event.preventDefault()
                    }}
                    onChange={event => {
                        const value = event.target.value
                        setQuery(value)
                        setLoading(Boolean(value.trim()))
                        setResults([])
                        setError('')
                    }}
                />
            </label>
            {loading && <p role="status">Searching users…</p>}
            {error && (
                <p role="alert">{error}{' '}
                    <button type="button" onClick={() => {
                        setError('')
                        setLoading(true)
                        setAttempt(value => value + 1)
                    }}>Retry search</button>
                </p>
            )}
            {query.trim() && !loading && !error && results.length === 0 && <p>No matching users.</p>}
            {results.length > 0 && (
                <ul>
                    {results.map(user => {
                        const chosen = selected.some(invitee => invitee.id === user.id)
                        const blocked = unavailable?.includes(user.id)
                        return (
                            <li key={user.id}>
                                <button
                                    type="button"
                                    disabled={chosen || blocked || selected.length >= 50}
                                    onClick={() => onChange([...selected, user])}
                                >{user.name} · {user.department} · {user.position}{blocked ? ' (already invited or participating)' : ''}</button>
                            </li>
                        )
                    })}
                </ul>
            )}
            {selected.length > 0 && (
                <ul aria-label="Selected invitees">
                    {selected.map(user => (
                        <li key={user.id}>
                            {user.name} · {user.department}{' '}
                            <button type="button" onClick={() => onChange(selected.filter(invitee => invitee.id !== user.id))}>
                                Remove {user.name}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </fieldset>
    )
}

export default InvitationPicker
