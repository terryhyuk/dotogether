export function requireLoopback(name: string) {
    const value = process.env[name]
    if (!value || !/^http:\/\/127\.0\.0\.1:\d+$/.test(value)) {
        throw new Error(`Missing isolated ${name}; use the DOT-17 launcher.`)
    }
    const url = new URL(value)
    if (Number(url.port) < 1024 || url.port === '8000') throw new Error('Unsafe E2E port.')
    return url
}

export function controlKey() {
    const value = process.env.DOT17_CONTROL
    if (!value || !/^[a-f0-9]{48}$/.test(value)) throw new Error('Missing DOT-17 runner identity.')
    return value
}
