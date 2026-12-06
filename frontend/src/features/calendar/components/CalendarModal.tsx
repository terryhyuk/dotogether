import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react"

interface CalendarModalProps {
    titleId: string
    onClose: () => void
    children: ReactNode
}

function CalendarModal({ titleId, onClose, children }: CalendarModalProps) {
    const dialogRef = useRef<HTMLDialogElement>(null)

    useLayoutEffect(() => {
        const dialog = dialogRef.current
        const opener = document.activeElement
        dialog?.showModal()

        return () => {
            dialog?.close()
            if (opener instanceof HTMLElement && opener.isConnected && !dialog?.contains(opener)) {
                opener.focus({ preventScroll: true })
            }
        }
    }, [])

    function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
        if (event.key !== "Tab") return

        const dialog = event.currentTarget
        const controls = dialog.querySelectorAll<HTMLElement>("button:enabled, input:enabled, textarea:enabled")
        const first = controls[0]
        const last = controls[controls.length - 1]
        const active = document.activeElement
        if (!first || !last) {
            event.preventDefault()
        } else if (event.shiftKey && (active === first || !Array.from(controls).some(control => control === active))) {
            event.preventDefault()
            last.focus()
        } else if (!event.shiftKey && active === last) {
            event.preventDefault()
            first.focus()
        }
    }

    return (
        <dialog
            className="modal-content"
            aria-labelledby={titleId}
            ref={dialogRef}
            onKeyDown={keepTabInside}
            onCancel={event => {
                event.preventDefault()
                onClose()
            }}
        >
            {children}
        </dialog>
    )
}

export default CalendarModal
