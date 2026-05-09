import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const femsProxy = {
  '/fems-api': {
    target: 'https://fems.fs2c.usda.gov',
    changeOrigin: true,
    secure: true,
    rewrite: (p: string) => p.replace(/^\/fems-api/, ''),
  },
} as const

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { ...femsProxy },
  },
  preview: {
    proxy: { ...femsProxy },
  },
})
