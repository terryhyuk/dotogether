import { useState } from 'react'
import { createProject, formatProjectDate } from '../repositories/projects'

type ProjectModalProps = {
    onClose: () => void
    year: number
    month: number
    startDate: number
    endDate: number
}

function ProjectModal({
    onClose,
    year,
    month,
    startDate,
    endDate
}: ProjectModalProps) {
    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const formattedStartDate = formatProjectDate(year, month, startDate)
    const formattedEndDate = formatProjectDate(year, month, endDate)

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

        setError(null)
        setIsSubmitting(true)

        try {
            const trimmedDescription = description.trim()
            await createProject({
                title: trimmedTitle,
                description: trimmedDescription ? trimmedDescription : null,
                start_date: formattedStartDate,
                due_date: formattedEndDate,
            })
            onClose()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to create project.')
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <div className="modal-overlay">
            <div className="modal-content">
                <h2>Create Project</h2>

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
                        <p>Start Date: {formattedStartDate}</p>
                        <p>End Date: {formattedEndDate}</p>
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
                        <button type="submit" disabled={isSubmitting}>
                            {isSubmitting ? 'Creating...' : 'Create Project'}
                        </button>
                        <button type="button" onClick={onClose} disabled={isSubmitting}>
                            Cancel
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}

export default ProjectModal
