import { createServer, request, type ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { controlKey, requireLoopback } from './environment'

const ui = requireLoopback('DOT17_UI_URL')
const api = requireLoopback('DOT17_API_URL')
const backend = requireLoopback('DOT17_BACKEND_URL')
const control = controlKey()
if (new Set([ui.port, api.port, backend.port]).size !== 3) throw new Error('E2E ports must differ.')
const configuration = fileURLToPath(new URL('../src/api/client.ts', import.meta.url))

function staysOnApi(location: string, origin: URL) {
    try {
        return new URL(location, origin).origin === origin.origin
    } catch {
        return false
    }
}

// Forward real HTTP responses byte for byte. The test control only closes a selected SSE transport.
function isolatedServices(): Plugin {
    return {
        name: 'dot17-isolated-services',
        enforce: 'pre',
        transform(source, id) {
            if (id !== configuration) return
            if (!source.includes('import.meta.env.VITE_API_BASE_URL')) {
                throw new Error('The API configuration changed; verify the E2E origin binding.')
            }
            // Replace the entire API module so this build cannot read production settings.
            return `export default ${JSON.stringify(api.origin)}`
        },
        async configureServer(vite) {
            const active = new Map<string, Set<ServerResponse>>()
            const paused = new Set<string>()
            const forwarder = createServer((incoming, outgoing) => {
                const path = incoming.url ?? ''
                if (path.startsWith('/__dot17')) {
                    if (incoming.headers['x-dot17-control'] !== control) {
                        outgoing.writeHead(403).end()
                        return
                    }
                    if (path === '/__dot17_ready') {
                        outgoing.end('ready')
                        return
                    }
                    const match = /^\/__dot17\/(pause|resume|active)\/([a-z0-9-]+)$/.exec(path)
                    if (!match) { outgoing.writeHead(404).end(); return }
                    const [, operation, actor] = match
                    if (operation === 'pause') {
                        paused.add(actor)
                        for (const response of active.get(actor) ?? []) response.destroy()
                    } else if (operation === 'resume') {
                        paused.delete(actor)
                    }
                    outgoing.end(String(active.get(actor)?.size ?? 0))
                    return
                }
                if (!path.startsWith('/') || path.startsWith('//')) {
                    outgoing.writeHead(400).end()
                    return
                }
                const actor = incoming.headers['x-dot17-actor']
                const stream = path.startsWith('/events/') && typeof actor === 'string' ? actor : undefined
                if (stream && paused.has(stream)) { outgoing.destroy(); return }
                const headers = { ...incoming.headers }
                headers.host = backend.host
                delete headers['x-dot17-actor']
                const upstream = request({
                    hostname: backend.hostname, port: backend.port, path, method: incoming.method, headers,
                }, response => {
                    // Browser routing may only see the first URL in a redirect chain.
                    const location = response.headers.location
                    if (location && !staysOnApi(location, api)) {
                        response.destroy()
                        outgoing.destroy()
                        return
                    }
                    if (stream && response.statusCode === 200) {
                        const connections = active.get(stream) ?? new Set()
                        connections.add(outgoing)
                        active.set(stream, connections)
                        outgoing.on('close', () => {
                            connections.delete(outgoing)
                            if (!connections.size) active.delete(stream)
                        })
                    }
                    outgoing.writeHead(response.statusCode ?? 502, response.headers)
                    response.on('error', () => outgoing.destroy())
                    response.pipe(outgoing)
                })
                outgoing.on('close', () => upstream.destroy())
                upstream.on('error', () => outgoing.destroy())
                incoming.pipe(upstream)
            })
            await new Promise<void>((resolve, reject) => {
                forwarder.once('error', reject)
                forwarder.listen(Number(api.port), api.hostname, resolve)
            })
            vite.httpServer?.once('close', () => {
                forwarder.close()
                forwarder.closeAllConnections()
            })
            vite.middlewares.use('/__dot17_ready', (request, response) => {
                if (request.headers['x-dot17-control'] !== control) response.writeHead(403).end()
                else response.end('ready')
            })
        },
    }
}

export default defineConfig({
    plugins: [react(), isolatedServices()],
    envDir: false,
    server: { host: ui.hostname, port: Number(ui.port), strictPort: true, hmr: false },
})
