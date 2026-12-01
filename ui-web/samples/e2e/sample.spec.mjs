import { expect, test as base } from "@playwright/test";
import { mockOrigin } from "./backends.mjs";
import { fixtureIdentity, recommendationIp, recommendedProviderId } from "./fixtures.mjs";
import { providers } from "./providers.mjs";
import { expectFailedReturn, expectOfflineLaunchRejected, readQr, sessionResponse } from "./browser.mjs";
import { expectSampleIdentity } from "./identity-result.mjs";

const test = base.extend({
  holdRefreshes: async ({ page }, use) => {
    const releases = [];
    try {
      await use(async count => {
        const gates = Array.from({ length: count }, () => new Promise(resolve => releases.push(resolve)));
        let next = 0;
        // Keep the browser's refresh schedule and let each request reach the sample server.
        await page.route("**/refresh-content/*", async route => {
          await gates[next++];
          await route.continue();
        });
        return releases;
      });
    } finally {
      releases.forEach(release => release());
    }
  },
});

test.beforeEach(async ({ context }) => {
  await context.route("https://content.trinsic.id/assets/logo/favicon.ico", route => route.abort());
});

const onlineProviders = providers.filter(({ flow }) => flow !== "offline");
const pollingProviders = providers.filter(({ flow }) => flow === "deeplink" || flow === "content");
const providerButton = (page, provider) => page.getByRole("button", { name: `Launch ${provider.name}`, exact: true });

async function openSample(page, mode) {
  await page.goto("/");
  await page.getByRole("link", { name: `${mode} Provider Session` }).click();
}

async function launch(page, provider, mode = "Direct") {
  const path = `/create-${mode.toLowerCase()}-session/${provider.id}`;
  const created = sessionResponse(page, path);
  await providerButton(page, provider).click();
  const response = await created;
  expect(response.status()).toBe(200);
}

async function expectBrowserLaunch(page, provider) {
  const target = new URL(`/integrations/${provider.id}/launch`, mockOrigin);
  await expect(page).toHaveURL(url => url.origin === target.origin &&
    url.pathname === target.pathname && url.searchParams.get("launchMode") === "redirect");
  const sessionId = new URL(page.url()).searchParams.get("sessionId");
  expect(sessionId).toBeTruthy();
  return sessionId;
}

async function startPolling(page, provider) {
  await openSample(page, "Direct");
  await page.getByLabel("LaunchBrowser", { exact: true }).uncheck();
  await page.getByLabel("PollResult", { exact: true }).check();
  await page.getByLabel("False", { exact: true }).check();
  await launch(page, provider);
  await expect(page).toHaveURL(/\/direct-session\.html\?/);
  const params = new URL(page.url()).searchParams;
  const sessionId = params.get("sessionId");
  expect(sessionId).toBeTruthy();
  await expect(page.locator("#next-step")).toHaveText(provider.flow === "deeplink" ? "DeeplinkToMobile" : "ShowContent");
  await expect(page.locator("#session-id")).toHaveText(sessionId);
  await expect(page.locator("#done")).toHaveText("false");
  expect(params.has("resultsAccessKey")).toBe(false);
  return { sessionId, content: params.get("content"), refreshAfter: params.get("refreshAfter") };
}

async function expectResult(page, sessionId, provider, failure) {
  await expect(page.getByRole("heading", { name: "Session results" })).toBeVisible();
  await expect(page.locator("#session-id")).toHaveText(sessionId);
  const url = new URL(page.url());
  expect(url.pathname).toMatch(/^\/redirect(?:\.html)?$/);
  expect(url.searchParams.get("sessionId")).toBe(sessionId);
  expect(url.searchParams.has("redirectToken")).toBe(false);
  expect(url.searchParams.has("resultsAccessKey")).toBe(false);
  const result = JSON.parse(await page.locator("#results").textContent());
  expect(result.session).toMatchObject({ id: sessionId, done: true, success: !failure });
  if (failure) {
    expect(result.session.errorCode).toBe(failure);
    expect(result.identityData ?? null).toBeNull();
  } else {
    expectSampleIdentity(result.identityData, fixtureIdentity(provider.id));
  }
  expect(await page.evaluate(id => sessionStorage.getItem(`redirectToken:${id}`), sessionId)).toBeNull();
}

async function expectStepContent(page, provider, content) {
  if (provider.flow === "deeplink") {
    const canvas = page.locator("#qrcode-canvas");
    await expect(canvas).toBeVisible();
    await expect.poll(() => readQr(canvas)).toBe(content);
    await expect(page.locator("#show-content")).toBeHidden();
  } else {
    await expect(page.locator("#show-content")).toHaveText(content);
    await expect(page.locator("#qrcode-canvas")).toBeHidden();
  }
}

// Mock provider controls model the external user/device. All sample routes go
// through the browser and the running server, including result exchange.
for (const provider of pollingProviders) {
  test(`Direct / ${provider.name} renders and completes`, async ({ page, browser, request, holdRefreshes }) => {
    const releaseRefreshes = provider.refresh ? await holdRefreshes(2) : [];
    const { sessionId, content: initialContent, refreshAfter } = await startPolling(page, provider);
    if (provider.refresh) {
      expect(Date.parse(refreshAfter)).toBeGreaterThan(0);
      await expect(page.locator("#content-refresh")).toHaveText(`Yes, refreshing at ${refreshAfter}`);
    } else {
      await expect(page.locator("#content-refresh")).toHaveText("No");
    }
    const mobilePath = `/integrations/${provider.id}/mobile-device`;
    const wrappedPath = `/api/wrapped-integrations/${provider.id}/mobile-device-redirect`;
    if (provider.flow === "deeplink") {
      const target = new URL(initialContent);
      expect(target.origin).toBe(mockOrigin);
      expect(target.pathname).toBe(provider.refresh ? wrappedPath : mobilePath);
      if (provider.refresh) {
        expect(target.searchParams.get("deeplinkToken")).toBe(`${sessionId}.0+&#`);
      } else {
        expect(target.searchParams.get("sessionId")).toBe(sessionId);
        expect(target.searchParams.get("token")).toBe("0+&#");
      }
    } else {
      expect(initialContent).toBe("000001");
    }
    await expectStepContent(page, provider, initialContent);

    let content = initialContent;
    if (provider.refresh) {
      // Verify two generations so dropping the second refresh schedule fails too.
      for (const [revision, release] of releaseRefreshes.entries()) {
        const response = sessionResponse(page, `/refresh-content/${sessionId}`);
        release();
        const refreshed = await response;
        expect(refreshed.status()).toBe(200);
        const { nextStep: step } = await refreshed.json();
        expect(step.content).not.toBe(content);
        content = step.content;
        await expectStepContent(page, provider, content);
        const refreshStatus = revision === 0 ? `Yes, refreshing at ${step.refresh.refreshAfter}` : "No";
        await expect(page.locator("#content-refresh")).toHaveText(refreshStatus);
        if (revision === 1) expect(step.refresh ?? null).toBeNull();
      }
    }

    const device = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      const mobile = await device.newPage();
      if (provider.flow === "deeplink") {
        const target = await readQr(page.locator("#qrcode-canvas"));
        expect(target).toBe(content);
        expect(new URL(target).pathname).toBe(provider.refresh ? wrappedPath : mobilePath);
        await mobile.goto(target);
        await expect(mobile).toHaveURL(url =>
          url.pathname === mobilePath && url.searchParams.get("sessionId") === sessionId);
        await mobile.getByRole("button", { name: "Approve" }).click();
      } else {
        const code = await page.locator("#show-content").textContent();
        expect(code).toBe(content);
        await mobile.goto(`${mockOrigin}/integrations/${provider.id}/other?sessionId=${sessionId}`);
        await mobile.getByLabel("Verification code").fill(code);
        await mobile.getByRole("button", { name: "Succeed" }).click();
      }
      await expect(mobile.getByText("Verification recorded")).toBeVisible();
    } finally {
      await device.close();
    }

    await expectResult(page, sessionId, provider);
    const history = await (await request.get(`${mockOrigin}/requests/${sessionId}`)).json();
    expect(history.filter(entry => entry.operation === "refresh")).toHaveLength(provider.refresh ? 2 : 0);
    expect(history.at(-1)).toEqual({ operation: "results", withToken: false, done: true });

    // The browser navigates as soon as the terminal poll returns. Read the
    // completed result again through the poll route to validate its payload.
    const resultsAccessKey = await page.evaluate(id => sessionStorage.getItem(`resultsAccessKey:${id}`), sessionId);
    const pollResponse = await request.post(`/poll-results/${sessionId}`, { data: { resultsAccessKey } });
    expect(pollResponse.ok()).toBe(true);
    const pollResult = await pollResponse.json();
    expectSampleIdentity(pollResult.identityData, fixtureIdentity(provider.id));
  });
}

test("Direct / result completes while refresh is in flight", async ({ page, request, holdRefreshes }) => {
  const [releaseRefresh] = await holdRefreshes(1);
  const provider = providers.find(({ id }) => id === "trinsic-test-show-content-refresh");
  const { sessionId } = await startPolling(page, provider);
  expect((await request.post(`${mockOrigin}/complete-during-refresh/${sessionId}`)).ok()).toBe(true);
  const refresh = sessionResponse(page, `/refresh-content/${sessionId}`);
  releaseRefresh();
  expect((await refresh).status()).toBe(400);
  await expectResult(page, sessionId, provider);
});

test("Direct / polling displays a provider failure result", async ({ page, browser }) => {
  const provider = pollingProviders.find(({ id }) => id === "trinsic-test-show-content");
  const { sessionId, content } = await startPolling(page, provider);
  const device = await browser.newContext();
  try {
    const mobile = await device.newPage();
    await mobile.goto(`${mockOrigin}/integrations/${provider.id}/other?sessionId=${sessionId}`);
    await mobile.getByLabel("Verification code").fill(content);
    await mobile.getByRole("button", { name: "Fail" }).click();
    await expectResult(page, sessionId, provider, "UserAbandoned");
  } finally {
    await device.close();
  }
});

for (const provider of onlineProviders) {
  const modes = provider.flow === "hosted" ? ["Direct", "Hosted"] : ["Hosted"];
  for (const mode of modes) {
    test(`${mode} / ${provider.name} returns and exchanges results`, async ({ page }) => {
      await openSample(page, mode);
      await launch(page, provider, mode);
      const sessionId = await expectBrowserLaunch(page, provider);
      await page.getByRole("button", { name: "Succeed" }).click();
      await expectResult(page, sessionId, provider);
    });
  }
}

const redirect = providers.find(({ flow }) => flow === "redirect");
for (const outcome of ["Succeed", "Fail"]) {
  test(`Direct / browser redirect can ${outcome.toLowerCase()}`, async ({ page, request }) => {
    await openSample(page, "Direct");
    await page.getByLabel("False", { exact: true }).check();
    await launch(page, redirect);
    const sessionId = await expectBrowserLaunch(page, redirect);
    await page.getByRole("button", { name: outcome }).click();
    if (outcome === "Succeed") {
      await expectResult(page, sessionId, redirect);
    } else {
      await expectFailedReturn(page, sessionId);
      const history = await (await request.get(`${mockOrigin}/requests/${sessionId}`)).json();
      expect(history).toEqual([]);
    }
  });
}

test("Direct / pending redirect polls with a one-time token", async ({ page, request }) => {
  const provider = providers.find(({ flow }) => flow === "delayed");
  await openSample(page, "Direct");
  await page.getByLabel("False", { exact: true }).check();
  await launch(page, provider);
  const sessionId = await expectBrowserLaunch(page, provider);
  await page.getByRole("button", { name: "Succeed" }).click();
  await expect(page).toHaveURL(new RegExp(`/direct-poll-after-redirect\\.html\\?sessionId=${sessionId}$`));
  await expect(page.locator("#done")).toHaveText("false");
  await expectResult(page, sessionId, provider);
  const history = await (await request.get(`${mockOrigin}/requests/${sessionId}`)).json();
  expect(history).toEqual([
    { operation: "results", withToken: true, done: false },
    { operation: "results", withToken: false, done: false },
    { operation: "results", withToken: false, done: true },
    { operation: "results", withToken: false, done: true },
  ]);
});

for (const provider of providers.filter(({ flow }) => flow === "fallback")) {
  test(`Direct / ${provider.name} requires Hosted fallback`, async ({ page }) => {
    await openSample(page, "Direct");
    await page.getByLabel("False", { exact: true }).check();
    const rejected = sessionResponse(page, `/create-direct-session/${provider.id}`);
    const alert = page.waitForEvent("dialog").then(async dialog => {
      const message = dialog.message();
      await dialog.accept();
      return message;
    });
    await providerButton(page, provider).click();
    expect((await rejected).status()).toBe(400);
    expect(await alert).toContain("Request failed");
    await expect(page).toHaveURL(/\/direct(?:\.html)?$/);
    await page.getByLabel("True", { exact: true }).check();
    await launch(page, provider);
    const sessionId = await expectBrowserLaunch(page, provider);
    await page.getByRole("button", { name: "Succeed" }).click();
    await expectResult(page, sessionId, provider);
  });
}

test("Provider discovery renders recommendations and remainder", async ({ page }) => {
  await page.route("https://ipwhois.app/json/", route => route.fulfill({ json: { ip: recommendationIp } }));
  await openSample(page, "Direct");
  const labels = page.locator("#recommendedProviders .launch-name");
  await expect(labels).toHaveText(onlineProviders.map(({ name }) => `Launch ${name}`));
  const providersLoaded = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/providers" && url.searchParams.get("ipAddress") === recommendationIp;
  });
  await page.getByLabel("Use IP to recommend Providers").check();
  const response = await providersLoaded;
  expect(response.status()).toBe(200);
  const { recommendedProviders, remainder } = await response.json();
  expect(recommendedProviders.map(({ id }) => id)).toEqual([recommendedProviderId]);
  expect(remainder.map(({ id }) => id)).toEqual(onlineProviders.filter(({ id }) => id !== recommendedProviderId).map(({ id }) => id));

  const recommended = onlineProviders.find(({ id }) => id === recommendedProviderId);
  const expectedOrder = [recommended, ...onlineProviders.filter(({ id }) => id !== recommendedProviderId)];
  await expect(labels).toHaveText(expectedOrder.map(({ name }) => `Launch ${name}`));
  const image = providerButton(page, recommended).locator("img");
  const expectedLogo = recommendedProviders[0].appLogoUrl
    ? `${mockOrigin}/logo.svg`
    : `${mockOrigin}/legacy-logo.svg`;
  await expect(image).toHaveAttribute("src", expectedLogo);
  await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBeGreaterThan(0);
});

test("Direct and Hosted / Test Offline is hidden and returns an error", async ({ page, request, baseURL }) => {
  const offline = providers.find(({ flow }) => flow === "offline");
  const redirectUrl = new URL("/redirect", baseURL).href;
  const offlineLaunches = async () => (await request.get(`${mockOrigin}/offline-launches`)).json();
  const previousLaunches = await offlineLaunches();
  for (const mode of ["Direct", "Hosted"]) {
    await openSample(page, mode);
    await expect(providerButton(page, redirect)).toBeVisible();
    await expect(providerButton(page, offline)).toHaveCount(0);
    await expectOfflineLaunchRejected(request, mode, offline.id, redirectUrl);
  }
  expect((await offlineLaunches()).slice(previousLaunches.length)).toEqual(["Direct", "Hosted"]);
});

test("Direct / mutually exclusive capabilities show an error without creating a session", async ({ page }) => {
  await openSample(page, "Direct");
  await page.getByLabel("PollResult", { exact: true }).check();
  const creations = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/create-direct-session/")) creations.push(request);
  });
  const alert = page.waitForEvent("dialog").then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    return message;
  });
  await providerButton(page, redirect).click();
  expect(await alert).toContain("LaunchBrowser and PollResult cannot be selected together");
  expect(creations).toHaveLength(0);
});
