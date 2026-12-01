import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { backend, command, directory, mockOrigin, sampleOrigin } from "./backends.mjs";
import { accessToken, profileId } from "./providers.mjs";

export default defineConfig({
  testDir: ".",
  testMatch: "sample.spec.mjs",
  outputDir: `../node_modules/.cache/sample-e2e/${backend}`,
  fullyParallel: true,
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: sampleOrigin,
    browserName: "chromium",
    trace: "retain-on-failure",
  },
  webServer: [
    { command: "node mock-connect.mjs", url: mockOrigin },
    {
      command,
      cwd: fileURLToPath(new URL(`../../../api-${backend}/samples/server/${directory}`, import.meta.url)),
      url: sampleOrigin,
      timeout: 120_000,
      stderr: "pipe",
      env: {
        PORT: new URL(sampleOrigin).port,
        SAMPLE_HOST: "127.0.0.1",
        TRINSIC_API_BASE_URL: `${mockOrigin}/`,
        TRINSIC_ACCESS_TOKEN: accessToken,
        TRINSIC_VERIFICATION_PROFILE_ID: profileId,
      },
    },
  ],
});
