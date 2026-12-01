import { expect } from "@playwright/test";
import jsQR from "jsqr";

export function sessionResponse(page, path) {
  return page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === path);
}

export async function readQr(qr) {
  const { pixels, width, height } = await qr.evaluate(async element => {
    let canvas = element;
    if (element instanceof SVGSVGElement) {
      const { width, height } = element.viewBox.baseVal;
      const svg = element.cloneNode(true);
      svg.removeAttribute("style");
      svg.setAttribute("width", width);
      svg.setAttribute("height", height);
      const image = new Image();
      image.src = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      await image.decode();
      canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(image, 0, 0);
    }
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
    return { width, height, pixels: Array.from(data) };
  });
  return jsQR(Uint8ClampedArray.from(pixels), width, height)?.data;
}

export async function expectFailedReturn(page, sessionId) {
  await expect(page.getByRole("status")).toHaveText("Verification ended (SessionFailed).");
  await expect(page.locator("#result-card")).toBeHidden();
  const url = new URL(page.url());
  expect(url.pathname).toMatch(/^\/redirect(?:\.html)?$/);
  expect(url.searchParams.get("redirectReason")).toBe("SessionFailed");
  expect(url.searchParams.get("sessionId")).toBeTruthy();
  if (sessionId) expect(url.searchParams.get("sessionId")).toBe(sessionId);
  expect(url.searchParams.has("resultsAccessKey")).toBe(false);
  expect(url.searchParams.has("redirectToken")).toBe(false);
}

export async function expectOfflineLaunchRejected(request, mode, providerId, redirectUrl) {
  const direct = mode === "Direct";
  const params = {
    redirectUrl,
    ...(direct && { fallbackToTrinsicUI: "true", capabilities: "LaunchBrowser,CaptureRedirect" }),
  };
  const response = await request.post(`/create-${mode.toLowerCase()}-session/${providerId}`, { params });
  expect(response.status()).toBe(400);
  const body = await response.json();
  expect(body.message).toMatch(/^Request failed:/);
  expect(body).not.toHaveProperty("sessionId");
}
