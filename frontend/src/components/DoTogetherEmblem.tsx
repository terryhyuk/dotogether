import { useId } from 'react'

export default function DoTogetherEmblem({ className = '' }: { className?: string }) {
    const id = useId()
    return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 144 72" className={`do-emblem ${className}`}>
            <defs>
                <linearGradient id={`${id}-first`} x2="1" y2="1">
                    <stop stopColor="#5044EC" /><stop offset="1" stopColor="#7770F2" />
                </linearGradient>
                <linearGradient id={`${id}-second`} x2="1" y2="1">
                    <stop stopColor="#887CF6" /><stop offset="1" stopColor="#C184FA" />
                </linearGradient>
            </defs>
            <rect className="emblem-first" x="4" y="6" width="93" height="38" rx="19" fill={`url(#${id}-first)`} />
            <rect className="emblem-second" x="47" y="28" width="93" height="38" rx="19" fill={`url(#${id}-second)`} opacity=".92" />
            <circle className="emblem-dot" cx="34" cy="58" r="8" fill="#37B6E9" />
        </svg>
    )
}
