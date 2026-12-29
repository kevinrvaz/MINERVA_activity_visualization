import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 60000,
  workers: 1,
  webServer: {
    command: 'npm run build && npm run serve:dist -- --port 4386 --strictPort',
    url: 'http://127.0.0.1:4386/',
    reuseExistingServer: false,
    timeout: 90000,
  },
  use: {
    actionTimeout: 8000,
    viewport: { width: 1440, height: 900 },
    baseURL: 'http://127.0.0.1:4386',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
})
