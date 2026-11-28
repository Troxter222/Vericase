import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  timeout: 100_000,
  workers: 1,
  use: {
    baseURL: process.env.SENTINEL_TEST_URL || 'http://127.0.0.1:8010',
    viewport: {width: 1400, height: 1000},
    reducedMotion: 'reduce',
    launchOptions: {args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']},
  },
})
