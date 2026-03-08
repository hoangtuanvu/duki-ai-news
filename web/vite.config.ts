import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      // Google redirects the browser to this path — must be handled by the SPA,
      // not proxied to the backend. This rule must come before the /auth proxy.
      '/auth/google/callback': {
        target: 'http://localhost:8000',
        bypass: () => '/index.html',
      },
      '/api': 'http://localhost:8000',
      '/auth': 'http://localhost:8000',
      '/health': 'http://localhost:8000',
    },
  },
})
