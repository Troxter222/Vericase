import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:8765', headless: true },
  webServer: {
    command: (process.env.PHOENIX_PYTHON || '../.venv/bin/python') + ' -m uvicorn app.main:app --host 127.0.0.1 --port 8765',
    url: 'http://127.0.0.1:8765/api/v1/health',
    env: { PHOENIX_DATABASE_URL: 'sqlite:///phoenix-test.sqlite3' },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
