import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { backend, command, directory, mockOrigin, sampleOrigin } from "./backends.mjs";
import { accessToken, profileId } from "./providers.mjs";

const live = process.env.SAMPLE_E2E_LIVE === "1";
const baseURL = live ? "http://localhost:3000" : sampleOrigin;
const apiBaseURL = live ? process.env.TRINSIC_API_BASE_URL?.trim() : mockOrigin;
if (live) {
  for (const name of [
    "TRINSIC_API_BASE_URL",
    "TRINSIC_ACCESS_TOKEN",
    "TRINSIC_VERIFICATION_PROFILE_ID",
    "SAMPLE_E2E_VERIFY_URL",
  ]) {
    if (!process.env[name]) throw new Error(`Set ${name} for the live Test-environment suite.`);
  }
}

export default defineConfig({
  testDir: ".",
  testMatch: live ? "connect.spec.mjs" : "sample.spec.mjs",
  outputDir: `../node_modules/.cache/sample-e2e/${backend}/${live ? "live" : "fixtures"}`,
  fullyParallel: true,
  workers: 2,
  timeout: live ? 90_000 : 30_000,
  expect: { timeout: live ? 30_000 : 5_000 },
  use: {
    baseURL,
    browserName: "chromium",
    trace: live ? "off" : "retain-on-failure",
  },
  webServer: [
    ...(!live ? [{
      command: "node mock-connect.mjs",
      url: mockOrigin,
    }] : []),
    {
      command,
      cwd: fileURLToPath(new URL(`../../../api-${backend}/samples/server/${directory}`, import.meta.url)),
      url: baseURL,
      timeout: 120_000,
      stderr: live ? "ignore" : "pipe",
      env: {
        PORT: new URL(baseURL).port,
        SAMPLE_HOST: "127.0.0.1",
        TRINSIC_API_BASE_URL: apiBaseURL.replace(/\/+$/, ""),
        ...(!live && {
          TRINSIC_ACCESS_TOKEN: accessToken,
          TRINSIC_VERIFICATION_PROFILE_ID: profileId,
        }),
      },
    },
  ],
});
