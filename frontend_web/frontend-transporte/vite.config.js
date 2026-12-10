import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// El navegador llama a /api en el mismo puerto de la web y Vite lo reenvía al
// backend de esta máquina. Así solo hace falta abrir el 5173 al exterior y la
// cookie de sesión es del mismo origen que la página.
// En modo e2e no se usa: ahí Cypress responde /api con datos de prueba.
const proxyApi = { '/api': { target: 'http://localhost:3000' } }

// Configuración mínima de Vite con soporte para React
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  preview: {
    proxy: mode === 'e2e' ? undefined : proxyApi,
    host: true
  },
  server: {
    proxy: mode === 'e2e' ? undefined : proxyApi,
    // Escucha en todas las interfaces (0.0.0.0), no solo en localhost:
    // sin esto la web no se abre desde fuera en http://52.22.207.110:5173.
    host: true,
    port: 5173,
    // El backend solo acepta este origen (FRONTEND_URL). Si el puerto está
    // ocupado, mejor fallar con un aviso que abrir en otro y que el login
    // diga "No se pudo conectar con el servidor".
    strictPort: true,
    // Abre el navegador al arrancar, salvo cuando lo reinicia iniciar.bat
    // tras una caída: así no se abre una pestaña nueva en cada reinicio.
    // Tampoco en modo e2e (npm run cy:run:system): ahí el navegador es el de Cypress.
    open: mode !== 'e2e' && !process.env.DVIAJE_SIN_ABRIR
  }
}))
