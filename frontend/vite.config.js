import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import seo from './vite-plugin-seo.js'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = process.env.VITE_PROXY_TARGET || env.VITE_PROXY_TARGET || 'http://127.0.0.1:8001'
  const renderer = process.env.VITE_RENDER_TARGET || env.VITE_RENDER_TARGET || 'http://127.0.0.1:3100'

  return {
    plugins: [react(), seo()],
    server: {
      host: '0.0.0.0',
      allowedHosts: [
        'shortscraft.app',
        'www.shortscraft.app'
      ],
      proxy: {
        '/api': { target: backend, changeOrigin: true },
        '/videos': { target: backend, changeOrigin: true },
        '/thumbnails': { target: backend, changeOrigin: true },
        '/gallery': { target: backend, changeOrigin: true },
        '/video': { target: backend, changeOrigin: true },
        '/render': { target: renderer, changeOrigin: true },
      }
    }
  }
})

