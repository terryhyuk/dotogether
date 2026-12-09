import { defineConfig } from '@playwright/test'
import { isAbsolute, join } from 'node:path'
import { controlKey, requireLoopback } from './e2e/environment'

const ui = requireLoopback('DOT17_UI_URL')
const api = requireLoopback('DOT17_API_URL')
controlKey()
const outputDir = process.env.DOT17_ARTIFACTS
if (!outputDir || !isAbsolute(outputDir) || ui.port === api.port) throw new Error('Invalid isolated runner configuration.')

export default defineConfig({
    testDir: './e2e',
    projects: [
        { name: 'isolation', testMatch: 'isolation.spec.ts' },
        { name: 'chromium', testIgnore: 'isolation.spec.ts', dependencies: ['isolation'] },
    ],
    outputDir: join(outputDir, 'playwright'),
    workers: 1,
    fullyParallel: false,
    retries: 0,
    reporter: 'line',
    timeout: 40_000,
    expect: { timeout: 8_000 },
    use: {
        browserName: 'chromium',
        headless: true,
        launchOptions: { args: ['--no-proxy-server'] },
        baseURL: ui.origin,
        serviceWorkers: 'block',
        timezoneId: 'UTC',
        reducedMotion: 'reduce',
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
        video: 'off',
        viewport: { width: 1440, height: 980 },
    },
})
