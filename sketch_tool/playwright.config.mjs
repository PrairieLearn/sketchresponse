import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  outputDir: '../.cache/playwright',
  use: { baseURL: 'http://127.0.0.1:8089', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command:
      'webpack serve --config webpack.development.js --host 127.0.0.1 --port 8089 --no-live-reload --no-hot',
    url: 'http://127.0.0.1:8089',
    reuseExistingServer: !process.env.CI,
  },
});
