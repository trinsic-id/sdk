// Connect mock providers exposed to a Test verification profile.
// Test Offline is intentionally excluded from the default recommendations.
export const providers = [
  { id: "trinsic-test-redirect", name: "Test Redirect", flow: "redirect" },
  { id: "trinsic-test-delayed-results", name: "Test Delayed Results", flow: "delayed" },
  { id: "trinsic-test-deeplink", name: "Test Deeplink", flow: "deeplink" },
  { id: "trinsic-test-deeplink-refresh", name: "Test Deeplink Refresh", flow: "deeplink", refresh: true },
  { id: "trinsic-test-show-content", name: "Test Show Content", flow: "content" },
  { id: "trinsic-test-show-content-refresh", name: "Test Show Content Refresh", flow: "content", refresh: true },
  { id: "trinsic-test-handoff", name: "Test Handoff", flow: "fallback" },
  { id: "trinsic-test-idv", name: "Test IDV", flow: "hosted" },
  { id: "trinsic-test-database-lookup", name: "Test Database Lookup", flow: "hosted" },
  { id: "trinsic-test-native-challenge", name: "Test Native Challenge", flow: "fallback" },
  { id: "trinsic-test-sub-providers", name: "Test Sub Providers", flow: "hosted" },
  { id: "trinsic-internal-tester", name: "Trinsic Internal Tester", flow: "hosted" },
  { id: "trinsic-mock-output", name: "Mock Output", flow: "hosted" },
  { id: "trinsic-test-offline", name: "Test Offline", flow: "offline" },
];

export const accessToken = "local-sample-e2e";
export const profileId = "66cf841f-a01b-4bf3-b8d6-26ae87185391";
