import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import seo from './seo/vite-plugin-seo.js'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = process.env.VITE_PROXY_TARGET || env.VITE_PROXY_TARGET || 'http://127.0.0.1:8001'
  const renderer = process.env.VITE_RENDER_TARGET || env.VITE_RENDER_TARGET || 'http://127.0.0.1:3100'
  const disableHmr = ['1', 'true', 'yes'].includes(
    String(process.env.VITE_DISABLE_HMR || env.VITE_DISABLE_HMR || '').trim().toLowerCase()
  )

  const tunnelHeaders = {
    'ngrok-skip-browser-warning': '1',
    'bypass-tunnel-reminder': 'true',
    'X-Pinggy-No-Screen': '1',
  }

  return {
    plugins: [react(), seo()],
    server: {
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: disableHmr ? false : undefined,
      proxy: {
        '/api': { target: backend, changeOrigin: true, headers: tunnelHeaders },
        '/videos': { target: backend, changeOrigin: true, headers: tunnelHeaders },
        '/thumbnails': { target: backend, changeOrigin: true, headers: tunnelHeaders },
        '/gallery': { target: backend, changeOrigin: true, headers: tunnelHeaders },
        '/video': { target: backend, changeOrigin: true, headers: tunnelHeaders },
        '/render': { target: renderer, changeOrigin: true },
      }
    }
  }
})

