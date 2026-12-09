import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const value = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_BASE_URL
    const url = URL.parse(value ?? '')
    if (url?.protocol !== 'https:' || value !== url.origin) {
      throw new Error('VITE_API_BASE_URL must be an HTTPS origin without a trailing slash.')
    }
  }

  return { plugins: [react()] }
})
