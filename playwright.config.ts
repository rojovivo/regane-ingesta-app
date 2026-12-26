import { defineConfig, devices } from '@playwright/test';

// La misma ruta que en GitHub Pages, para probar la app tal como se publica
const basePath = '/regane-ingesta-app/';
const port = 4174;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}${basePath}`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    screenshot: 'only-on-failure',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
  projects: [
    { name: 'chrome-android', use: devices['Pixel 7'] },
    // Motor de Safari: solo lo que más puede cambiar en un iPhone
    { name: 'safari-iphone', use: devices['iPhone 13'], grep: /@iphone/ },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --port ${port} --strictPort`,
    env: { VITE_BASE_PATH: basePath },
    url: `http://localhost:${port}${basePath}`,
    timeout: 120_000,
  },
});
