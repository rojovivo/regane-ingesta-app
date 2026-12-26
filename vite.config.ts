import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

const basePath = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base: basePath,
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'REGANE · Registro de Ventana de Ingesta',
        short_name: 'REGANE',
        description:
          'PWA Offline-First para el registro diario de horarios de ingesta, sueño y peso del Estudio REGANE.',
        theme_color: '#1FA3A8',
        background_color: '#F3F5F7',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'es',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
        shortcuts: [
          {
            name: 'Despertar ahora',
            short_name: 'Despertar',
            description: 'Registra la hora actual como hora de despertar',
            url: './?stamp=wakeUpTime',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Primera ingesta ahora',
            short_name: '1ª ingesta',
            description: 'Registra la hora actual como primera ingesta del día',
            url: './?stamp=firstMealTime',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Última ingesta ahora',
            short_name: 'Última ingesta',
            description: 'Registra la hora actual como última ingesta del día',
            url: './?stamp=lastMealTime',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Dormir ahora',
            short_name: 'Dormir',
            description: 'Registra la hora actual como hora de dormir',
            url: './?stamp=sleepTime',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
