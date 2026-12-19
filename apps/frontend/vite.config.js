import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } } },
  build: { chunkSizeWarningLimit: 700 },
})
