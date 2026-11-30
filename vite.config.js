import 'dotenv/config'
import { Buffer } from 'node:buffer'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function apiServerPlugin() {
  return {
    name: 'api-server-plugin',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ? req.url.split('?')[0] : ''
        if (url === '/api/health') {
          try {
            const mod = await server.ssrLoadModule('/api/health.ts')
            return mod.default(req, res)
          } catch (err) {
            console.error('API health error:', err)
            res.statusCode = 500
            res.end(JSON.stringify({ error: err.message }))
            return
          }
        }
        if (url === '/api/coach/generate') {
          try {
            const chunks = []
            for await (const chunk of req) {
              chunks.push(chunk)
            }
            const raw = Buffer.concat(chunks).toString('utf-8')
            try {
              req.body = raw ? JSON.parse(raw) : {}
            } catch {
              req.body = {}
            }
            const mod = await server.ssrLoadModule('/api/coach/generate.ts')
            return await mod.default(req, res)
          } catch (err) {
            console.error('API coach error:', err)
            res.statusCode = 500
            res.end(JSON.stringify({ error: err.message }))
            return
          }
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), apiServerPlugin()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        bypass(req) {
          if (req.url && (req.url.startsWith('/api/health') || req.url.startsWith('/api/coach/generate'))) {
            return req.url
          }
        },
      },
    },
  },
})
