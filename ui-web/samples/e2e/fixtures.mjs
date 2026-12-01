import { readFileSync } from "node:fs";

// From Connect's mock-output-untick-fields fixture at ebcd27c30.
export const spidFixture = JSON.parse(readFileSync(new URL("./fixtures/mock-spid.json", import.meta.url), "utf8"));
export const recommendationIp = "198.51.100.12";
export const recommendedProviderId = "trinsic-test-delayed-results";

export function fixtureIdentity(providerId) {
  if (providerId === "trinsic-mock-output") {
    const identity = structuredClone(spidFixture);
    const spid = identity.providerOutput["italy-spid"];
    spid.email = null;
    spid.billingInformation.isBillable = false;
    return identity;
  }

  return {
    originatingProviderId: providerId,
    originatingSubProviderId: providerId === "trinsic-test-sub-providers" ? "sub-provider-a" : null,
    person: {
      givenName: "Alex", middleName: null, familyName: "Example", dateOfBirth: "1990-06-30",
      address: { line1: "123 Street", line2: null, city: "Rome", subdivision: "RM", country: "IT" },
    },
    document: { type: "Passport", number: "123456789", issuingCountry: "IT", expirationDate: "2035-04-12" },
    match: {
      givenName: { probabilityValue: 0.95, booleanValue: null },
      dateOfBirth: { probabilityValue: null, booleanValue: false },
    },
    attachments: [{
      id: "c81dd3d4-1b1a-4e07-a2d7-1c4d46999cb1",
      type: "document_front",
      contentType: "image/png",
      sizeBytes: 128,
      hpkeEncrypted: false,
    }],
    ...(providerId === "trinsic-test-show-content" && {
      // Read-only in the generated SDK. Result endpoints must keep the server's value.
      providerOutput: {
        "india-digilocker-aadhaar-fetch": {
          localizedClaims: { language: { languageCode: "06", languageName: "Hindi" } },
        },
      },
    }),
  };
}
