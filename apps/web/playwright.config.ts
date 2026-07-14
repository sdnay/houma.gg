import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: process.env.CI ? 2 : 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4175",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 5"] } },
  ],
  webServer: {
    command: "pnpm exec vite --host 127.0.0.1 --port 4175 --strictPort",
    url: "http://127.0.0.1:4175/draft",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      VITE_OIDC_AUTHORITY: "",
      VITE_OIDC_CLIENT_ID: "",
      VITE_OIDC_REDIRECT_URI: "",
      VITE_OIDC_POST_LOGOUT_REDIRECT_URI: "",
      VITE_OIDC_SCOPE: "",
      VITE_ORGANIZATION_ID: "",
    },
  },
});
