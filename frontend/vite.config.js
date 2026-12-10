// vite.config.js
// This file tells Vite how to build and run our React project.

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // The react plugin allows Vite to understand JSX (React's HTML-in-JS syntax)
  plugins: [react()],

  server: {
    // The app will open on http://localhost:5173 when you run `npm run dev`
    port: 5173,

    // Proxy API requests to the FastAPI backend on port 8000.
    // This means the browser never has to know about port 8000 directly,
    // which avoids CORS (cross-origin) errors during development.
    proxy: {
      '/carb_counter': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/hypoglycemia': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/auth': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/prediction': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
