import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', cors: false },
  preview: { host: '127.0.0.1' },
  build: {
    rollupOptions: { output: { manualChunks: { three: ['three'], react: ['react', 'react-dom/client'] } } },
    chunkSizeWarningLimit: 650,
  },
})
