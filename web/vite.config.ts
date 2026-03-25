import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // Split heavy third-party libs into separately-cached chunks (bundle-barrel-imports).
        // Each chunk is hashed and served with long-term Cache-Control,
        // so users who update app code don't re-download unchanged vendor bundles.
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-ui': ['lucide-react'],
          'vendor-markdown': ['react-markdown', 'remark-gfm'],
          'vendor-i18n': ['i18next', 'react-i18next', 'i18next-browser-languagedetector'],
          'vendor-state': ['zustand'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Google OAuth callback is an SPA route under /auth — bypass proxy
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
