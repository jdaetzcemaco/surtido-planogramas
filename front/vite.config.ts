import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Proxy de /api al back local: front y API quedan en el mismo origen, como con el backend enlazado
// de la Static Web App en Azure, y la cookie HttpOnly de sesión viaja sin CORS (H3b).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: process.env.SIP_API_LOCAL ?? 'http://localhost:3000', changeOrigin: false },
    },
  },
})
