import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react"

export interface DateRange {
    start: number
    end: number
}

interface SelectionActions {
    enabled: boolean
    onDay: (day: number) => void
    onRange: (range: DateRange) => void
    onProject: (id: number) => void
}

function getDay(target: Element, x: number): number | null {
    const cell = target.closest<HTMLElement>("[data-calendar-day], [data-calendar-heading], [data-calendar-action]")
    if (cell) return Number(cell.dataset.calendarDay ?? cell.dataset.calendarHeading ?? cell.dataset.calendarAction)

    const week = target.closest("[data-calendar-week]")
    if (!week || !target.closest("[data-calendar-project]")) return null

    // A spanning bar is a sibling of the cells, so use the pointer's column.
    let closest: { day: number; distance: number } | null = null
    for (const date of week.querySelectorAll<HTMLElement>("[data-calendar-day]")) {
        const { left, right } = date.getBoundingClientRect()
        const distance = Math.max(left - x, x - right, 0)
        if (!closest || distance < closest.distance) {
            closest = { day: Number(date.dataset.calendarDay), distance }
        }
    }
    return closest?.day ?? null
}

function getProject(target: Element): number | null {
    const bar = target.closest<HTMLElement>("[data-calendar-project]")
    return bar ? Number(bar.dataset.calendarProject) : null
}

function dateRange(first: number, last: number): DateRange {
    return { start: Math.min(first, last), end: Math.max(first, last) }
}

export function useCalendarSelection({ enabled, onDay, onRange, onProject }: SelectionActions) {
    const gridRef = useRef<HTMLDivElement>(null)
    const drag = useRef<{ day: number; project: number | null; moved: boolean } | null>(null)
    const [selectedRange, setSelectedRange] = useState<DateRange | null>(null)
    const [hoveredDay, setHoveredDay] = useState<number | null>(null)

    useEffect(() => {
        if (!enabled) return

        const cancelDrag = () => {
            if (!drag.current) return
            drag.current = null
            setSelectedRange(null)
        }

        const finishDrag = (event: MouseEvent) => {
            const start = drag.current
            if (!start || event.button !== 0) return

            const target = event.target
            const end = target instanceof Element && gridRef.current?.contains(target)
                ? getDay(target, event.clientX)
                : null
            if (end === null || !(target instanceof Element)) {
                cancelDrag()
                return
            }

            drag.current = null
            if (start.moved || start.day !== end) {
                const range = dateRange(start.day, end)
                setSelectedRange(range)
                onRange(range)
            } else if (start.project !== null && start.project === getProject(target)) {
                setSelectedRange(null)
                onProject(start.project)
            } else if (start.project === null && getProject(target) === null) {
                setSelectedRange(dateRange(end, end))
                onDay(end)
            } else {
                setSelectedRange(null)
            }
        }

        const clearOutside = (event: MouseEvent) => {
            if (event.target instanceof Node && !gridRef.current?.contains(event.target)) {
                setSelectedRange(null)
            }
        }

        window.addEventListener("mouseup", finishDrag)
        window.addEventListener("blur", cancelDrag)
        document.addEventListener("mousedown", clearOutside)
        return () => {
            window.removeEventListener("mouseup", finishDrag)
            window.removeEventListener("blur", cancelDrag)
            document.removeEventListener("mousedown", clearOutside)
        }
    }, [enabled, onDay, onProject, onRange])

    function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
        if (!enabled || event.button !== 0 || !(event.target instanceof Element)) return
        if (event.target.closest("[data-calendar-action]")) return
        const day = getDay(event.target, event.clientX)
        if (day === null) return

        event.preventDefault()
        event.target.closest<HTMLElement>("[data-calendar-day], [data-calendar-project]")?.focus({ preventScroll: true })
        const project = getProject(event.target)
        drag.current = { day, project, moved: false }
        if (project === null) setSelectedRange(dateRange(day, day))
    }

    function handleMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
        if (!(event.target instanceof Element)) return
        const day = getDay(event.target, event.clientX)
        setHoveredDay(day)
        if (!drag.current || day === null) return

        if (day !== drag.current.day) drag.current.moved = true
        if (drag.current.moved) setSelectedRange(dateRange(drag.current.day, day))
    }

    return { gridRef, selectedRange, setSelectedRange, hoveredDay, setHoveredDay, handleMouseDown, handleMouseMove }
}
