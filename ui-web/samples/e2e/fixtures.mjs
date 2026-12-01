export const recommendationIp = "198.51.100.12";
export const recommendedProviderId = "fixture-delayed";

export function fixtureIdentity(providerId) {
  return {
    originatingProviderId: providerId,
    originatingSubProviderId: null,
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
    ...(providerId === "fixture-code" && {
      // Read-only in the generated SDK. Result endpoints must keep the server's value.
      providerOutput: {
        "india-digilocker-aadhaar-fetch": {
          localizedClaims: { language: { languageCode: "06", languageName: "Hindi" } },
        },
      },
    }),
  };
}
