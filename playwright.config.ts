import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  workers: 4,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5181', channel: 'chrome', launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] } },
  webServer: { command: 'npx vite preview --port 5181 --strictPort', url: 'http://localhost:5181', reuseExistingServer: false },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'phone', testMatch: /shell|start/, use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
})
