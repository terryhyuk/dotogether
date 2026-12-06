import { useState } from 'react'
import CalendarModal from './CalendarModal'
import { createProject, type Project } from '../repositories/projects'

type ProjectModalProps = {
    onClose: () => void
    onProjectCreated: (project: Project) => void
    initialStartDate: string
    initialEndDate: string
}

function ProjectModal({
    onClose,
    onProjectCreated,
    initialStartDate,
    initialEndDate
}: ProjectModalProps) {
    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [startDate, setStartDate] = useState(initialStartDate)
    const [endDate, setEndDate] = useState(initialEndDate)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()

        if (isSubmitting) {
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
        setIsSubmitting(true)

        try {
            const trimmedDescription = description.trim()
            const project = await createProject({
                title: trimmedTitle,
                description: trimmedDescription ? trimmedDescription : null,
                start_date: startDate,
                due_date: endDate,
            })
            onProjectCreated(project)
            onClose()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to create project.')
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <CalendarModal titleId="create-project-title" onClose={() => {
            if (!isSubmitting) onClose()
        }}>
            <h2 id="create-project-title">Create Project</h2>

            <form onSubmit={handleSubmit}>
                <div>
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

                <div>
                    <label htmlFor="project-description">Description</label>
                    <textarea
                        id="project-description"
                        placeholder="Enter project description"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        disabled={isSubmitting}
                    />
                </div>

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

                {error && (
                    <p role="alert" style={{ color: '#dc2626' }}>
                        {error}
                    </p>
                )}

                <div>
                    <button type="button" disabled={isSubmitting}>
                        Invite Members
                    </button>
                </div>

                <div>
                    <button type="submit" aria-disabled={isSubmitting}>
                        {isSubmitting ? 'Creating...' : 'Create Project'}
                    </button>
                    <button type="button" onClick={onClose} disabled={isSubmitting}>
                        Cancel
                    </button>
                </div>
            </form>
        </CalendarModal>
    )
}

export default ProjectModal
