import { useId, useRef, useState, type PointerEvent } from 'react'
import { colorRgb, hexToHsv, hsvToHex, isProjectColor, projectColorStyle, projectPalette } from '../projectColors'

interface Props {
    color: string | null
    defaultColor: string
    onChange: (color: string | null) => void
}

function CustomColor({ initial, onApply, onCancel }: { initial: string; onApply: (color: string) => void; onCancel: () => void }) {
    const [hsv, setHsv] = useState(() => hexToHsv(initial))
    const [hex, setHex] = useState(initial)
    const valid = isProjectColor(hex)

    function update(next: typeof hsv) {
        setHsv(next)
        setHex(hsvToHex(next.h, next.s, next.v))
    }

    function selectPoint(event: PointerEvent<HTMLDivElement>) {
        const box = event.currentTarget.getBoundingClientRect()
        const clamp = (value: number) => Math.max(0, Math.min(1, value))
        update({ ...hsv, s: clamp((event.clientX - box.left) / box.width), v: 1 - clamp((event.clientY - box.top) / box.height) })
    }

    return (
        <div className="custom-color">
            <div className="section-heading"><strong>Custom color</strong>
                <button type="button" onClick={onCancel}>Cancel</button>
            </div>
            <div className="color-plane" aria-hidden="true" style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
                onPointerDown={event => {
                    event.currentTarget.setPointerCapture(event.pointerId)
                    selectPoint(event)
                }}
                onPointerMove={event => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) selectPoint(event)
                }}>
                <span style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
            </div>
            <div className="color-sliders">
                <label>Hue<input type="range" min="0" max="359" value={Math.round(hsv.h) % 360}
                    onChange={event => update({ ...hsv, h: Number(event.target.value) })} /></label>
                <label>Saturation<input type="range" min="0" max="100" value={Math.round(hsv.s * 100)}
                    onChange={event => update({ ...hsv, s: Number(event.target.value) / 100 })} /></label>
                <label>Brightness<input type="range" min="0" max="100" value={Math.round(hsv.v * 100)}
                    onChange={event => update({ ...hsv, v: Number(event.target.value) / 100 })} /></label>
            </div>
            <label>HEX<input type="text" maxLength={7} value={hex} aria-invalid={!valid}
                onChange={event => {
                    const value = event.target.value.toUpperCase()
                    setHex(value)
                    if (isProjectColor(value)) setHsv(hexToHsv(value))
                }} /></label>
            {valid ? <div className="rgb-values">{colorRgb(hex).map((channel, index) => (
                <span key={index}>{['R', 'G', 'B'][index]} {channel}</span>
            ))}</div> : <p role="status">Enter a color like #326D99.</p>}
            <button className="primary" type="button" disabled={!valid} onClick={() => onApply(hex)}>Apply color</button>
        </div>
    )
}

export default function ProjectColorPicker({ color, defaultColor, onChange }: Props) {
    const [custom, setCustom] = useState(false)
    const labelId = useId()
    const trigger = useRef<HTMLButtonElement>(null)
    const close = () => {
        setCustom(false)
        trigger.current?.focus()
    }

    return (
        <section className="project-color" aria-labelledby={labelId}>
            <div className="section-heading"><strong id={labelId}>Project color</strong><small>Only visible to you</small></div>
            <div className="color-palette">
                <button type="button" aria-pressed={color === null} onClick={() => onChange(null)}>Default</button>
                {projectPalette.map(([name, hex]) => (
                    <button type="button" key={hex} className="color-swatch" style={projectColorStyle(hex)}
                        aria-label={name} aria-pressed={color === hex} onClick={() => onChange(hex)}>
                        {color === hex ? '✓' : ''}
                    </button>
                ))}
                <button ref={trigger} type="button" className="color-swatch" aria-label="Custom color"
                    aria-expanded={custom} onClick={() => setCustom(!custom)}>+</button>
            </div>
            {custom && <CustomColor initial={color ?? defaultColor} onCancel={close} onApply={value => {
                onChange(value)
                close()
            }} />}
        </section>
    )
}
