import { devices, expect, test } from "@playwright/test";
import { expectFailedReturn, expectOfflineLaunchRejected, readQr, sessionResponse } from "./browser.mjs";
import { spidFixture } from "./fixtures.mjs";
import { connectEndpoint, expectIdentityMatchesWire, expectSampleIdentity } from "./identity-result.mjs";
import { providers } from "./providers.mjs";

const verifyOrigin = process.env.SAMPLE_E2E_VERIFY_URL;
const providerButton = (page, id) => page.locator(`button[onclick$="('${id}')"]`);
const modes = ["Direct", "Hosted"];

async function launch(page, provider, mode, configure = async () => {}) {
  await page.goto("/");
  await page.getByRole("link", { name: `${mode} Provider Session` }).click();
  await configure();
  const response = sessionResponse(page, `/create-${mode.toLowerCase()}-session/${provider.id}`);
  await providerButton(page, provider.id).click();
  expect((await response).status()).toBe(200);
}

async function finalResult(page, id) {
  await expect(page.getByRole("heading", { name: "Session results" })).toBeVisible();
  const result = JSON.parse(await page.locator("#results").textContent());
  expect(result.session).toMatchObject({ done: true, success: true });
  expect(await page.locator("#session-id").textContent()).toBe(result.session.id);
  if (id) expect(result.session.id).toBe(id);
  const url = new URL(page.url());
  expect(url.pathname).toMatch(/^\/redirect(?:\.html)?$/);
  expect(url.searchParams.get("sessionId")).toBe(result.session.id);
  expect(url.searchParams.has("redirectToken")).toBe(false);
  expect(url.searchParams.has("resultsAccessKey")).toBe(false);
  expect(result.identityData).toBeTruthy();
  await expectIdentityMatchesWire(page, result);
  return result;
}

async function onMobile(browser, complete) {
  const context = await browser.newContext(devices["Pixel 7"]);
  try {
    await complete(await context.newPage());
  } finally {
    await context.close();
  }
}

async function approveDeeplink(mobile, value) {
  expect(new URL(value).origin).toBe(new URL(verifyOrigin).origin);
  await mobile.goto(value);
  await mobile.getByTestId("approve-button").click();
}

async function submitCode(mobile, value) {
  expect(value).toMatch(/^\d{6}$/);
  await mobile.getByTestId("content-code-input").fill(value);
  await mobile.getByTestId("submit-button").click();
}

const providerActions = {
  "trinsic-test-idv": page => page.getByTestId("continue-button").click(),
  "trinsic-test-database-lookup": async page => {
    await page.locator("#identityCode").fill("123456");
    await page.getByTestId("given-name").fill("Alex");
    await page.getByTestId("family-name").fill("Example");
    await page.getByTestId("submit-button").click();
  },
  "trinsic-test-native-challenge": page => page.getByTestId("trigger-success").click(),
  "trinsic-test-sub-providers": async page => {
    await page.getByTestId("federated-integration-option-sub-provider-a").click();
    await page.getByTestId("trigger-success").click();
  },
  "trinsic-internal-tester": page => page.getByRole("link", { name: "Success", exact: true }).click(),
  "trinsic-mock-output": async page => {
    await page.getByTestId("mock-output-provider-search").fill("spid");
    await page.getByTestId("mock-output-provider-italy-spid").click();
    await page.getByTestId("mock-output-field-email").click();
    await page.getByTestId("mock-output-field-mobilePhone").click();
    await page.getByTestId("mock-output-submit").click();
  },
};

for (const provider of providers) {
  const action = providerActions[provider.id];
  if (!action) continue;
  for (const mode of modes) {
    test(`${mode} / ${provider.name} completes on Connect`, async ({ page }) => {
      await launch(page, provider, mode);
      await action(page);
      const result = await finalResult(page);
      if (provider.id === "trinsic-test-database-lookup") {
        expect(result.identityData.person).toMatchObject({ givenName: "Alex", familyName: "Example" });
      }
      if (provider.id === "trinsic-test-sub-providers") {
        expect(result.identityData.originatingSubProviderId).toBe("sub-provider-a");
      }
      if (provider.id === "trinsic-mock-output") {
        expectSampleIdentity(result.identityData, spidFixture);
      }
    });
  }
}

for (const provider of providers.filter(({ flow }) => flow === "deeplink" || flow === "content")) {
  test(`Direct / ${provider.name} completes on Connect`, async ({ page, browser }) => {
    await launch(page, provider, "Direct", async () => {
      await page.getByLabel("LaunchBrowser", { exact: true }).uncheck();
      await page.getByLabel("PollResult", { exact: true }).check();
      await page.getByLabel("False", { exact: true }).check();
    });
    await expect(page).toHaveURL(/\/direct-session\.html\?/);
    const { searchParams } = new URL(page.url());
    const sessionId = searchParams.get("sessionId");
    const initialContent = searchParams.get("content");
    expect(sessionId).toBeTruthy();
    expect(initialContent).toBeTruthy();
    await expect(page.locator("#done")).toHaveText("false");

    await onMobile(browser, async mobile => {
      const deeplink = provider.flow === "deeplink";
      const content = deeplink ? page.locator("#qrcode-canvas") : page.locator("#show-content");
      await expect(page.locator("#next-step")).toHaveText(deeplink ? "DeeplinkToMobile" : "ShowContent");
      await expect(content).toBeVisible();
      const readContent = () => deeplink ? readQr(content) : content.textContent();

      if (!deeplink) {
        await mobile.goto(new URL(`/integrations/show-content/${provider.id}/other`, verifyOrigin).href);
        await expect(mobile.getByTestId("content-code-input")).toBeVisible();
      }
      if (provider.refresh) {
        // Connect may return cached content while its server-side refresh time is still in the future.
        const response = await page.waitForResponse(async response => {
          if (response.status() !== 200 || response.request().method() !== "POST" ||
              new URL(response.url()).pathname !== `/refresh-content/${sessionId}`) return false;
          const refreshed = await response.json();
          return refreshed.nextStep.content !== initialContent;
        });
        const { nextStep } = await response.json();
        await expect.poll(readContent).toBe(nextStep.content);
      } else {
        await expect(page.locator("#content-refresh")).toHaveText("No");
        await expect.poll(readContent).toBe(initialContent);
      }

      const value = await readContent();
      if (deeplink) {
        await approveDeeplink(mobile, value);
      } else {
        await submitCode(mobile, value);
      }
      const result = await finalResult(page, sessionId);
      expect(result.identityData.originatingProviderId).toBe(provider.id);
    });
  });

  test(`Hosted / ${provider.name} completes on Connect`, async ({ page, browser }) => {
    await launch(page, provider, "Hosted");
    const deeplink = provider.flow === "deeplink";
    const link = page.getByTestId(deeplink ? "open-app" : "open-other-device");
    const code = page.getByTestId("content-code");
    await expect(link).toBeVisible();
    if (!deeplink) await expect(code).toHaveText(/^\d{6}$/);
    const readContent = () => deeplink ? link.getAttribute("href") : code.textContent();
    const initial = await readContent();
    expect(initial).toBeTruthy();

    await onMobile(browser, async mobile => {
      if (!deeplink) {
        await mobile.goto(new URL(await link.getAttribute("href"), page.url()).href);
        await expect(mobile.getByTestId("content-code-input")).toBeVisible();
      }
      if (provider.refresh) await expect.poll(readContent).not.toBe(initial);
      const value = await readContent();
      if (!provider.refresh) expect(value).toBe(initial);
      if (deeplink) {
        await approveDeeplink(mobile, new URL(value, page.url()).href);
      } else {
        await submitCode(mobile, value);
      }
      const result = await finalResult(page);
      expect(result.identityData.originatingProviderId).toBe(provider.id);
    });
  });
}

const redirect = providers.find(({ flow }) => flow === "redirect");
const delayed = providers.find(({ flow }) => flow === "delayed");
const handoff = providers.find(({ id }) => id === "trinsic-test-handoff");
const offline = providers.find(({ flow }) => flow === "offline");

for (const mode of modes) {
  for (const success of [true, false]) {
    test(`${mode} / browser redirect ${success ? "succeeds" : "fails"} on Connect`, async ({ page }) => {
      await launch(page, redirect, mode);
      await page.getByTestId(success ? "trigger-success" : "trigger-failure").click();
      if (success) {
        await finalResult(page);
      } else {
        await expectFailedReturn(page);
      }
    });
  }

  test(`${mode} / Test Delayed Results completes on Connect`, async ({ page }) => {
    const polls = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/poll-results/")) polls.push(request);
    });
    await launch(page, delayed, mode);
    if (mode === "Direct") {
      await expect(page).toHaveURL(/\/direct-poll-after-redirect\.html\?sessionId=/);
      await expect(page.locator("#done")).toHaveText("false");
    }
    await finalResult(page);
    if (mode === "Hosted") expect(polls).toHaveLength(0);
  });

  test(`${mode} / Test Handoff completes on Connect`, async ({ page, browser }) => {
    await launch(page, handoff, mode);
    const qr = page.getByTestId("qr-code");
    const symbol = qr.locator("svg");
    await expect(symbol).toBeVisible();
    const handoffUrl = await qr.getAttribute("data-testurl");
    expect(handoffUrl).toBeTruthy();
    const target = await readQr(symbol);
    expect(target).toBe(handoffUrl);

    await onMobile(browser, async mobile => {
      await mobile.goto(target);
      await mobile.getByTestId("trigger-success").click();
      await finalResult(page);
    });
  });
}

test("Direct and Hosted / Test Offline is hidden and rejects launch", async ({ page, request, baseURL }) => {
  const healthResponse = await fetch(connectEndpoint("/api/v1/sessions/providers/recommend"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TRINSIC_ACCESS_TOKEN}` },
    body: JSON.stringify({
      verificationProfileId: process.env.TRINSIC_VERIFICATION_PROFILE_ID,
      health: "Offline",
    }),
  });
  expect(healthResponse.status).toBe(200);
  const { recommendedProviders, remainder } = await healthResponse.json();
  expect([...recommendedProviders, ...remainder]).toContainEqual(expect.objectContaining({
    id: offline.id,
    health: expect.stringMatching(/^offline$/i),
  }));

  const redirectUrl = new URL("/redirect", baseURL).href;
  for (const mode of modes) {
    const sample = mode.toLowerCase();
    await page.goto(`/${sample}`);
    await expect(providerButton(page, redirect.id)).toBeVisible();
    await expect(providerButton(page, offline.id)).toHaveCount(0);
    await expectOfflineLaunchRejected(request, mode, offline.id, redirectUrl);

    const response = await fetch(connectEndpoint(`/api/v1/sessions/provider/${sample}`), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TRINSIC_ACCESS_TOKEN}` },
      body: JSON.stringify({
        redirectUrl,
        verificationProfileId: process.env.TRINSIC_VERIFICATION_PROFILE_ID,
        provider: offline.id,
        enableRedirectBackwardsCompatibility: false,
        ...(mode === "Direct" && { fallbackToHostedUI: true, capabilities: ["LaunchBrowser", "CaptureRedirect"] }),
      }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      status: 400,
      detail: `Provider '${offline.id}' is temporarily offline. Please check the Dashboard for details.`,
    });
  }
});

test("Connect recommends the complete online mock catalog", async ({ request }) => {
  const available = await request.get("/providers");
  expect(available.ok()).toBe(true);
  const { recommendedProviders, remainder } = await available.json();
  const mockIds = [...recommendedProviders, ...remainder].map(({ id }) => id)
    .filter(id => /^trinsic-(?:test-|mock-output$|internal-tester$)/.test(id));
  expect(mockIds.sort()).toEqual(providers.filter(({ flow }) => flow !== "offline").map(({ id }) => id).sort());
});
