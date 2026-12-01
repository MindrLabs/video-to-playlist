import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { templateDevServer } from './plugins/templates.ts'

export default defineConfig({
  plugins: [react(), templateDevServer()],
  server: {
    watch: { ignored: ['**/.output/**'] },
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', ws: true, changeOrigin: true },
      '/.output': { target: 'http://127.0.0.1:8080', changeOrigin: true },
    },
  },
})
