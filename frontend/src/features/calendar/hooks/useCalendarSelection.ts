import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react"

export interface DateRange {
    start: number
    end: number
}

interface SelectionActions {
    enabled: boolean
    onDay: (day: number) => void
    onRange: (range: DateRange) => void
    onProject: (id: number) => void
    onReschedule: (id: number, day: number, original: string) => void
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

type Drag = {
    day: number
    project: number | null
    originalDate: string | null
    x: number
    y: number
    moved: boolean
    bar: DOMRect | null
}

export interface ProjectDragPreview {
    projectId: number
    sourceDay: number
    destinationDay: number | null
    left: number
    top: number
    width: number
    height: number
}

function movedFromBar(start: Drag, event: { clientX: number; clientY: number }): boolean {
    return Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5
}

export function useCalendarSelection({ enabled, onDay, onRange, onProject, onReschedule }: SelectionActions) {
    const gridRef = useRef<HTMLDivElement>(null)
    const drag = useRef<Drag | null>(null)
    const [selectedRange, setSelectedRange] = useState<DateRange | null>(null)
    const [hoveredDay, setHoveredDay] = useState<number | null>(null)

    const [projectDragPreview, setProjectDragPreview] = useState<ProjectDragPreview | null>(null)

    const cancelDrag = useCallback(() => {
        if (!drag.current) return
        drag.current = null
        setProjectDragPreview(null)
        setSelectedRange(null)
    }, [])

    useEffect(() => {
        if (!enabled) {
            cancelDrag()
            return
        }

        const moveDrag = (event: MouseEvent) => {
            const start = drag.current
            if (!start) return
            if (!(event.buttons & 1)) {
                cancelDrag()
                return
            }

            const target = event.target
            const day = target instanceof Element && gridRef.current?.contains(target)
                ? getDay(target, event.clientX)
                : null
            if ((day !== null && day !== start.day) || (start.project !== null && movedFromBar(start, event))) {
                start.moved = true
            }
            if (start.project !== null && start.bar && start.moved) {
                setProjectDragPreview({
                    projectId: start.project,
                    sourceDay: start.day,
                    destinationDay: day === start.day ? null : day,
                    left: start.bar.left + event.clientX - start.x,
                    top: start.bar.top + event.clientY - start.y,
                    width: start.bar.width,
                    height: start.bar.height,
                })
            } else if (start.project === null && start.moved && day !== null) {
                setSelectedRange(dateRange(start.day, day))
            }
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
            setProjectDragPreview(null)
            if (start.project !== null) {
                setSelectedRange(null)
                if (start.moved || start.day !== end || movedFromBar(start, event)) {
                    if (start.originalDate && start.day !== end) {
                        onReschedule(start.project, end, start.originalDate)
                    }
                } else if (start.project === getProject(target)) {
                    onProject(start.project)
                }
            } else if (start.moved || start.day !== end) {
                const range = dateRange(start.day, end)
                setSelectedRange(range)
                onRange(range)
            } else if (getProject(target) === null) {
                setSelectedRange(dateRange(end, end))
                onDay(end)
            } else {
                setSelectedRange(null)
            }
        }

        const clearOutside = (event: MouseEvent) => {
            if (event.target instanceof Element && event.target.closest('[data-calendar-preserve-selection]')) return
            if (event.target instanceof Node && !gridRef.current?.contains(event.target)) {
                setSelectedRange(null)
            }
        }

        const cancelOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") cancelDrag()
        }

        window.addEventListener("mousemove", moveDrag)
        window.addEventListener("mouseup", finishDrag)
        window.addEventListener("keydown", cancelOnEscape)
        window.addEventListener("blur", cancelDrag)
        document.addEventListener("mousedown", clearOutside)
        return () => {
            window.removeEventListener("mousemove", moveDrag)
            window.removeEventListener("mouseup", finishDrag)
            window.removeEventListener("keydown", cancelOnEscape)
            window.removeEventListener("blur", cancelDrag)
            document.removeEventListener("mousedown", clearOutside)
        }
    }, [enabled, onDay, onProject, onRange, onReschedule, cancelDrag])

    function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
        if (!enabled || event.button !== 0 || !(event.target instanceof Element)) return
        if (event.target.closest("[data-calendar-action]")) return
        const day = getDay(event.target, event.clientX)
        if (day === null) return

        event.preventDefault()
        event.target.closest<HTMLElement>("[data-calendar-day], [data-calendar-project]")?.focus({ preventScroll: true })
        const project = getProject(event.target)
        const bar = event.target.closest<HTMLElement>("[data-calendar-project]")
        const originalDate = bar?.dataset.calendarOriginalDate ?? null
        drag.current = {
            day,
            project,
            originalDate,
            bar: originalDate && bar ? bar.getBoundingClientRect() : null,
            x: event.clientX,
            y: event.clientY,
            moved: false,
        }
        setSelectedRange(project === null ? dateRange(day, day) : null)
    }

    function handleMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
        if (!(event.target instanceof Element)) return
        const day = getDay(event.target, event.clientX)
        setHoveredDay(day)
    }

    return {
        gridRef, selectedRange, setSelectedRange, hoveredDay, setHoveredDay,
        handleMouseDown, handleMouseMove, projectDragPreview, cancelDrag,
    }
}
