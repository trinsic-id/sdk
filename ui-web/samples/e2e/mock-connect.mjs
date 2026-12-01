import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { backend, mockOrigin, sampleOrigin } from "./backends.mjs";
import { fixtureIdentity, recommendationIp, recommendedProviderId } from "./fixtures.mjs";
import { accessToken, profileId, providers } from "./providers.mjs";

const sessions = new Map();
const offlineLaunches = [];
const refreshInterval = 2_500;
const logoUrl = `${mockOrigin}/logo.svg`;
const legacyLogoUrl = `${mockOrigin}/legacy-logo.svg`;
const expectedSdkVersion = process.env.SAMPLE_E2E_EXPECT_SDK_VERSION;

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

function makeStep(session) {
  const { provider, id, method, revision, refreshable } = session;
  let content;
  if (method === "DeeplinkToMobile") {
    const target = refreshable
      ? new URL(`/api/wrapped-integrations/${provider.id}/mobile-device-redirect`, mockOrigin)
      : new URL(`/integrations/${provider.id}/mobile-device`, mockOrigin);
    if (refreshable) {
      target.searchParams.set("deeplinkToken", `${id}.${revision}+&#`);
    } else {
      target.searchParams.set("sessionId", id);
      target.searchParams.set("token", "0+&#");
    }
    content = target.href;
  } else if (method === "ShowContent") {
    content = String(revision + 1).padStart(6, "0");
  } else {
    const target = new URL(`/integrations/${provider.id}/launch`, mockOrigin);
    target.searchParams.set("sessionId", id);
    content = target.href;
  }

  if (!refreshable || revision >= 2) {
    session.refreshAt = null;
    return { method, content, refresh: null };
  }
  session.refreshAt = Date.now() + refreshInterval;
  return {
    method,
    content,
    refresh: {
      refreshAfter: new Date(session.refreshAt).toISOString(),
      expiresAt: new Date(session.refreshAt + refreshInterval).toISOString(),
      timeToLiveSeconds: 2 * refreshInterval / 1000,
    },
  };
}

function createSession(body, provider, method, refreshable, collectionMethod, pendingReturn) {
  const id = randomUUID();
  const session = {
    id, provider, method, refreshable, collectionMethod, pendingReturn,
    redirectUrl: body.redirectUrl,
    resultsAccessKey: randomUUID(),
    redirectToken: randomUUID(),
    created: Math.floor(Date.now() / 1000),
    revision: 0,
    requests: [],
  };
  session.step = makeStep(session);
  sessions.set(id, session);
  return session;
}

function result(session) {
  const done = session.outcome !== undefined;
  const success = session.outcome === "success";
  return {
    session: {
      id: session.id, created: session.created, updated: Math.floor(Date.now() / 1000),
      done, success, errorCode: !done || success ? null : session.outcome,
    },
    identityData: success ? fixtureIdentity(session.provider.id) : null,
  };
}

function renderProvider(response, session) {
  const input = session.method === "ShowContent"
    ? '<label>Verification code <input name="code" required></label>'
    : "";
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>Mock provider</title>
    <h1>${session.provider.name}</h1>
    <form action="/complete/${session.id}" method="post">
      ${input}
      <button name="outcome" value="success">${session.method === "DeeplinkToMobile" ? "Approve" : "Succeed"}</button>
      <button name="outcome" value="UserAbandoned">Fail</button>
    </form>`);
}

async function handle(request, response) {
  const url = new URL(request.url, mockOrigin);
  const { pathname, searchParams } = url;
  if (pathname === "/") return response.end("Mock Connect API is ready");
  if (request.method === "GET" && pathname === "/offline-launches") {
    return sendJson(response, 200, offlineLaunches);
  }
  if (pathname === "/logo.svg" || pathname === "/legacy-logo.svg") {
    response.writeHead(200, { "Content-Type": "image/svg+xml" });
    return response.end('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="black"/></svg>');
  }

  const id = searchParams.get("sessionId") ?? searchParams.get("deeplinkToken")?.split(".")[0] ?? pathname.split("/")[2];
  const session = sessions.get(id);
  if (request.method === "GET" && session) {
    if (pathname === `/requests/${id}`) return sendJson(response, 200, session.requests);
    if (session.method === "DeeplinkToMobile" && session.refreshable) {
      const mobile = `${mockOrigin}/integrations/${session.provider.id}/mobile-device?sessionId=${id}`;
      if (url.href === session.step.content) {
        response.writeHead(303, { Location: mobile });
        return response.end();
      }
      if (url.href === mobile) return renderProvider(response, session);
    }
    const expected = session.method === "ShowContent"
      ? `${mockOrigin}/integrations/${session.provider.id}/other?sessionId=${id}`
      : session.step.content;
    if (url.href === expected || (session.method === "LaunchBrowser" &&
        url.href === `${expected}&launchMode=redirect`)) {
      return renderProvider(response, session);
    }
  }

  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString();
  if (request.method === "POST" && pathname === `/complete-during-refresh/${id}` && session) {
    session.completeDuringRefresh = true;
    return response.end();
  }
  if (request.method === "POST" && pathname.startsWith("/complete/") && session) {
    const form = new URLSearchParams(rawBody);
    if (session.method === "ShowContent" && form.get("code") !== session.step.content) {
      return sendJson(response, 400, { message: "Incorrect or expired verification code" });
    }
    const outcome = form.get("outcome");
    if (session.pendingReturn) {
      session.pendingPolls = 2;
    } else {
      session.outcome = outcome;
    }
    if (session.collectionMethod === "PollResult") return response.end("Verification recorded");

    const redirect = new URL(session.redirectUrl);
    redirect.searchParams.set("sessionId", session.id);
    redirect.searchParams.set("resultsAccessKey", "deprecated_feature_please_ignore");
    if (outcome === "success") redirect.searchParams.set("redirectToken", session.redirectToken);
    else redirect.searchParams.set("redirectReason", "SessionFailed");
    if (session.pendingReturn) redirect.searchParams.set("postRedirectAction", "poll");
    response.writeHead(303, { Location: redirect.href });
    return response.end();
  }

  if (request.method !== "POST" || !pathname.startsWith("/api/v1/sessions/")) {
    return sendJson(response, 404, { message: "Unknown mock route" });
  }
  if (request.headers.authorization !== `Bearer ${accessToken}`) {
    return sendJson(response, 401, { message: "Expected the sample SDK's bearer token" });
  }
  if (expectedSdkVersion && request.headers["x-trinsic-sdk"] !== `${backend}/${expectedSdkVersion}`) {
    const message = `Expected SDK ${backend}/${expectedSdkVersion}, received ${request.headers["x-trinsic-sdk"] ?? "no SDK header"}`;
    console.error(message);
    return sendJson(response, 400, { message });
  }

  const body = JSON.parse(rawBody);
  if (pathname === "/api/v1/sessions/providers/recommend") {
    if (body.verificationProfileId !== profileId) {
      return sendJson(response, 400, { message: "Missing verification profile ID" });
    }
    const online = providers.filter(({ flow }) => flow !== "offline").map(({ id, name }) => ({
      id, name, health: "Online", subtext: "", countries: [], regions: [], subdivisions: [],
      logoUrl: legacyLogoUrl, appLogoUrl: logoUrl, lightLogoUrl: logoUrl, darkLogoUrl: logoUrl,
    }));
    const ips = body.recommendationInfo?.ipAddresses ?? [];
    if (!Array.isArray(ips) || (ips.length > 0 && (ips.length !== 1 || ips[0] !== recommendationIp))) {
      return sendJson(response, 400, { message: "Incorrect recommendation IP address" });
    }
    const recommendedProviders = ips.length ? online.filter(({ id }) => id === recommendedProviderId) : [];
    const remainder = online.filter(provider => !recommendedProviders.includes(provider));
    return sendJson(response, 200, { recommendedProviders, remainder });
  }

  if (pathname === "/api/v1/sessions/provider/direct" || pathname === "/api/v1/sessions/provider/hosted") {
    const provider = providers.find(({ id }) => id === body.provider);
    if (!provider || body.verificationProfileId !== profileId ||
        body.redirectUrl !== `${sampleOrigin}/redirect` || body.enableRedirectBackwardsCompatibility !== false) {
      return sendJson(response, 400, { message: "Invalid session request" });
    }
    if (provider.flow === "offline") {
      offlineLaunches.push(pathname.endsWith("/direct") ? "Direct" : "Hosted");
      return sendJson(response, 400, {
        status: 400,
        detail: `Provider '${provider.id}' is temporarily offline. Please check the Dashboard for details.`,
      });
    }

    if (pathname.endsWith("/hosted")) {
      const { id, resultsAccessKey, step } = createSession(body, provider, "LaunchBrowser", false, "CaptureRedirect", false);
      return sendJson(response, 200, { sessionId: id, resultsAccessKey, launchUrl: step.content });
    }

    const capabilities = body.capabilities ?? [];
    const canPoll = capabilities.includes("PollResult");
    const canRedirect = capabilities.includes("LaunchBrowser") && capabilities.includes("CaptureRedirect");
    const stepMethod = { deeplink: "DeeplinkToMobile", content: "ShowContent" }[provider.flow];
    const canShowStep = stepMethod && canPoll && capabilities.includes(stepMethod) &&
      (!provider.refresh || capabilities.includes("RefreshStepContent"));
    const supportsPollAfterRedirect = capabilities.includes("PollAfterRedirect");
    const requiresFallback = stepMethod || provider.flow === "fallback" ||
      (provider.flow === "delayed" && !supportsPollAfterRedirect);
    if ((body.fallbackToHostedUI && !canRedirect) ||
        (!canShowStep && (!canRedirect || (requiresFallback && !body.fallbackToHostedUI)))) {
      return sendJson(response, 400, { message: "The selected capabilities require hosted fallback" });
    }

    const collectionMethod = canShowStep ? "PollResult" : "CaptureRedirect";
    const pendingReturn = provider.flow === "delayed" && supportsPollAfterRedirect;
    const { id, resultsAccessKey, step } = createSession(
      body, provider, canShowStep ? stepMethod : "LaunchBrowser", canShowStep && provider.refresh, collectionMethod, pendingReturn,
    );
    return sendJson(response, 200, {
      sessionId: id, nextStep: step, resultCollection: { method: collectionMethod, resultsAccessKey },
    });
  }

  const operation = pathname.match(/^\/api\/v1\/sessions\/([^/]+)\/(results|step\/refresh)$/);
  const active = operation && sessions.get(operation[1]);
  if (!active) return sendJson(response, 404, { message: "Unknown session" });
  if (body.resultsAccessKey !== active.resultsAccessKey) {
    return sendJson(response, 400, { message: "Invalid results access key" });
  }
  if (operation[2] === "step/refresh") {
    active.requests.push({ operation: "refresh" });
    if (active.completeDuringRefresh) active.outcome = "success";
    if (active.refreshAt === null || active.outcome || Date.now() < active.refreshAt) {
      return sendJson(response, 400, { message: "Session cannot be refreshed now" });
    }
    active.revision++;
    active.step = makeStep(active);
    return sendJson(response, 200, { nextStep: active.step });
  }

  const needsToken = active.collectionMethod === "CaptureRedirect" && !active.tokenAccepted;
  if (needsToken ? body.redirectToken !== active.redirectToken : body.redirectToken != null) {
    return sendJson(response, 400, { message: "Invalid redirect token" });
  }
  if (needsToken) active.tokenAccepted = true;
  if (active.pendingPolls === 0) active.outcome = "success";
  else if (active.pendingPolls > 0) active.pendingPolls--;
  const payload = result(active);
  active.requests.push({ operation: "results", withToken: needsToken, done: payload.session.done });
  return sendJson(response, 200, payload);
}

const { hostname, port } = new URL(mockOrigin);
createServer((request, response) => {
  handle(request, response).catch(error => {
    console.error(error);
    sendJson(response, 500, { message: "Mock Connect server error" });
  });
}).listen(Number(port), hostname);
