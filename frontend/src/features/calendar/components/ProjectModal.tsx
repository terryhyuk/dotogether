import { useRef, useState } from 'react'
import ProjectColorPicker from './ProjectColorPicker'
import ProjectColorPreview from './ProjectColorPreview'
import { defaultProjectColors } from '../projectColors'
import CalendarModal from './CalendarModal'
import InvitationPicker from './InvitationPicker'
import type { Invitee } from '../repositories/invitations'
import { createProject, type CalendarProject } from '../repositories/projects'

type ProjectModalProps = {
    onClose: () => void
    onProjectCreated: (project: CalendarProject) => void
    initialStartDate: string
    initialEndDate: string
}

function ProjectModal({
    onClose,
    onProjectCreated,
    initialStartDate,
    initialEndDate
}: ProjectModalProps) {
    const [color, setColor] = useState<string | null>(null)
    const submitting = useRef(false)

    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [startDate, setStartDate] = useState(initialStartDate)
    const [endDate, setEndDate] = useState(initialEndDate)
    const [showInvitees, setShowInvitees] = useState(false)
    const [invitees, setInvitees] = useState<Invitee[]>([])
    const type = invitees.length ? 'team' : 'personal'
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()

        if (submitting.current) {
            return
        }

        const trimmedTitle = title.trim()
        if (!trimmedTitle) {
            setError('Project name is required.')
            return
        }

        if (trimmedTitle.length > 200) {
            setError('Project name must be 200 characters or fewer.')
            return
        }

        if (!startDate || !endDate) {
            setError('Start Date and End Date are required.')
            return
        }

        if (startDate > endDate) {
            setError('Start Date must be on or before End Date.')
            return
        }

        setError(null)
        e.currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus()
        submitting.current = true
        setIsSubmitting(true)

        try {
            const trimmedDescription = description.trim()
            const project = await createProject({
                title: trimmedTitle,
                description: trimmedDescription ? trimmedDescription : null,
                start_date: startDate,
                due_date: endDate,
                personal_color: color,
                invitee_ids: invitees.map(invitee => invitee.id),
            })
            onProjectCreated(project)
            onClose()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to create project.')
        } finally {
            submitting.current = false
            setIsSubmitting(false)
        }
    }

    return (
        <CalendarModal titleId="create-project-title" title="Create Project" busy={isSubmitting} onClose={() => {
            if (!isSubmitting) onClose()
        }}>

            <form className="project-form" onSubmit={handleSubmit}>
                <div className="date-pair">
                <div>
                    <label htmlFor="project-start-date">Start Date</label>
                    <input
                        id="project-start-date"
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                            setStartDate(e.target.value)
                            setError(null)
                        }}
                        required
                        disabled={isSubmitting}
                    />
                </div>

                <div>
                    <label htmlFor="project-end-date">End Date</label>
                    <input
                        id="project-end-date"
                        type="date"
                        value={endDate}
                        onChange={(e) => {
                            setEndDate(e.target.value)
                            setError(null)
                        }}
                        required
                        disabled={isSubmitting}
                    />
                </div>

                </div>
                <div className="project-name-field">
                    <label htmlFor="project-title">Project Name</label>
                    <input
                        id="project-title"
                        type="text"
                        placeholder="Enter project name"
                        value={title}
                        onChange={(e) => {
                            setTitle(e.target.value)
                            if (error) {
                                setError(null)
                            }
                        }}
                        disabled={isSubmitting}
                    />
                </div>

                <div className="project-description-field">
                    <label htmlFor="project-description">Description</label>
                    <textarea
                        id="project-description"
                        placeholder="Enter project description"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        disabled={isSubmitting}
                    />
                </div>

                <fieldset disabled={isSubmitting}>
                    <ProjectColorPicker color={color} defaultColor={defaultProjectColors[type]} onChange={setColor} />
                    <ProjectColorPreview color={color} type={type} title={title} onReset={() => setColor(null)} />
                </fieldset>

                {error && (
                    <p role="alert">
                        {error}
                    </p>
                )}

                <div>
                    <button
                        type="button"
                        aria-expanded={showInvitees}
                        disabled={isSubmitting}
                        onClick={() => setShowInvitees(visible => !visible)}
                    >
                        Invite Members{invitees.length > 0 && ` (${invitees.length} selected)`}
                    </button>
                    {showInvitees && (
                        <InvitationPicker selected={invitees} onChange={setInvitees} disabled={isSubmitting} />
                    )}
                </div>

                <footer className="modal-actions">
                    <button type="button" onClick={onClose} disabled={isSubmitting}>Cancel</button>
                    <button className="primary" type="submit" disabled={isSubmitting}>
                        {isSubmitting ? 'Creating…' : 'Create Project'}
                    </button>
                </footer>
            </form>
        </CalendarModal>
    )
}

export default ProjectModal
