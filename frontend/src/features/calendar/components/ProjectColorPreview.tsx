import { defaultProjectColors, projectColorStyle } from '../projectColors'

export default function ProjectColorPreview({ title, type, color, onReset }: {
    title: string
    type: 'personal' | 'team'
    color: string | null
    onReset: () => void
}) {
    return (
        <div className="color-preview">
            <div className="section-heading"><small>Calendar preview</small>
                {color && <button type="button" className="text-button" onClick={onReset}>Reset to default</button>}
            </div>
            <div className="calendar-project" style={projectColorStyle(color ?? defaultProjectColors[type])}>
                <strong>{title.trim() || 'Project name'}</strong>
                <small>{type === 'team' ? 'Team' : 'Personal'}</small>
            </div>
        </div>
    )
}
