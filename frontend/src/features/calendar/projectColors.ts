export const defaultProjectColors = { personal: '#326D99', team: '#634A9A' } as const

export const projectPalette = [
    ['Violet', '#634A9A'], ['Blue', '#326D99'], ['Green', '#306D55'], ['Teal', '#266E76'],
    ['Berry', '#904473'], ['Amber', '#9D6638'], ['Red', '#963E4C'], ['Slate', '#4C586A'],
] as const

export function isProjectColor(value: string) {
    return /^#[0-9a-f]{6}$/i.test(value)
}

export function colorRgb(color: string) {
    return [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16))
}

export function projectColorStyle(color: string) {
    const [red, green, blue] = colorRgb(color).map(value => {
        const channel = value / 255
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
    })
    const luminance = .2126 * red + .7152 * green + .0722 * blue
    return { backgroundColor: color, color: luminance > .179 ? '#000' : '#fff' }
}

export function hexToHsv(hex: string) {
    const [r, g, b] = colorRgb(hex).map(channel => channel / 255)
    const value = Math.max(r, g, b)
    const delta = value - Math.min(r, g, b)
    let hue = 0
    if (delta) {
        if (value === r) hue = (g - b) / delta
        else if (value === g) hue = (b - r) / delta + 2
        else hue = (r - g) / delta + 4
    }
    return { h: (hue * 60 + 360) % 360, s: value ? delta / value : 0, v: value }
}

export function hsvToHex(h: number, s: number, v: number) {
    const channel = (n: number) => {
        const k = (n + h / 60) % 6
        const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
        return Math.round(value * 255).toString(16).padStart(2, '0')
    }
    return `#${channel(5)}${channel(3)}${channel(1)}`.toUpperCase()
}
