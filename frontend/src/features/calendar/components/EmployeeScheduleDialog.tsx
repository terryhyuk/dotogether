import { useId, useState } from 'react'
import type { ScheduledProject } from '../calendarLayout'
import type { ScheduleProject } from '../repositories/employeeSchedules'
import CalendarModal from './CalendarModal'

type Entry = ScheduledProject<ScheduleProject>

type EmployeeScheduleDialogProps = {
    date?: string
    projects: Entry[]
    initialProject?: Entry
    onClose: () => void
}

function EmployeeScheduleDialog({ date, projects, initialProject, onClose }: EmployeeScheduleDialogProps) {
    const titleId = useId()
    const [selected, setSelected] = useState(initialProject)
    const project = selected?.project

    return (
        <CalendarModal titleId={titleId} onClose={onClose}>
            <h2 id={titleId}>{project?.title ?? `Projects for ${date}`}</h2>
            {project ? (
                <>
                    <dl>
                        <dt>Start date</dt><dd>{project.start_date}</dd>
                        <dt>Deadline</dt><dd>{project.due_date}</dd>
                    </dl>
                    {'deadline_extensions' in project && (
                        <>
                            {project.description && <p>{project.description}</p>}
                            <h3>Deadline extension history</h3>
                            {project.deadline_extensions.length ? (
                                <ul>
                                    {project.deadline_extensions.map(({ requested_due_date, status, reason }, index) => (
                                        <li key={index}>
                                            <strong>{status}</strong>{requested_due_date && ` · ${requested_due_date}`}
                                            {reason && <p>{reason}</p>}
                                        </li>
                                    ))}
                                </ul>
                            ) : <p>No deadline extensions.</p>}
                        </>
                    )}
                    {date && <button type="button" onClick={() => setSelected(undefined)}>Back to projects</button>}
                </>
            ) : (
                <ul className="calendar-daily-projects">
                    {projects.map(entry => (
                        <li key={entry.key}>
                            <button type="button" onClick={() => setSelected(entry)}>{entry.project.title}</button>
                        </li>
                    ))}
                </ul>
            )}
            <button type="button" onClick={onClose}>Close</button>
        </CalendarModal>
    )
}

export default EmployeeScheduleDialog
