// Synthetic providers for the local sample smoke tests.
export const providers = [
  { id: "fixture-redirect", name: "Redirect", flow: "redirect" },
  { id: "fixture-delayed", name: "Delayed redirect", flow: "delayed" },
  { id: "fixture-code", name: "Verification code", flow: "content" },
  { id: "fixture-code-refresh", name: "Refreshing code", flow: "content", refresh: true },
  { id: "fixture-qr", name: "QR", flow: "deeplink" },
  { id: "fixture-qr-refresh", name: "Refreshing QR", flow: "deeplink", refresh: true },
  { id: "fixture-offline", name: "Unavailable provider", flow: "offline" },
];

export const accessToken = "local-sample-e2e";
export const profileId = "66cf841f-a01b-4bf3-b8d6-26ae87185391";
