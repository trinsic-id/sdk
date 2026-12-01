import { expect } from "@playwright/test";
import { backend } from "./backends.mjs";

export function connectEndpoint(path) {
  return new URL(process.env.TRINSIC_API_BASE_URL.trim().replace(/\/+$/, "") + path);
}

function omitAddedNulls(actual, expected) {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    return actual.map((item, index) => omitAddedNulls(item, expected[index]));
  }
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object" ||
      Array.isArray(actual) || Array.isArray(expected)) return actual;
  return Object.fromEntries(Object.entries(actual)
    .filter(([key, value]) => value !== null || Object.hasOwn(expected, key))
    .map(([key, value]) => [key, omitAddedNulls(value, expected[key])]));
}

export function expectSampleIdentity(actual, wireIdentity) {
  const expected = structuredClone(wireIdentity);
  if (backend !== "csharp" && backend !== "go") {
    // Connect emits these deprecated aliases but excludes them from OpenAPI.
    expect(actual.person ?? {}).not.toHaveProperty("gender");
    expect(actual.person?.address ?? {}).not.toHaveProperty("state");
    delete expected.person?.gender;
    delete expected.person?.address?.state;
  }
  if (backend === "typescript") {
    // The sample returns the decoded SDK model, which uses JS names and Date objects.
    const output = expected.providerOutput;
    if (output) {
      for (const [wireName, modelName] of [
        ["italy-spid", "italySpid"],
        ["india-digilocker-aadhaar-fetch", "indiaDigilockerAadhaarFetch"],
      ]) {
        if (Object.hasOwn(output, wireName)) {
          output[modelName] = output[wireName];
          delete output[wireName];
        }
      }
    }
    for (const [model, fields] of [
      [expected.person, ["dateOfBirth"]],
      [expected.document, ["issueDate", "expirationDate"]],
      [output?.italySpid, ["dateOfBirth", "spidCredentialExpirationDate"]],
    ]) {
      for (const field of fields) {
        if (typeof model?.[field] === "string") {
          model[field] = new Date(model[field]).toISOString();
        }
      }
    }
  }
  // C# and Python can serialize unset optional properties as null. All wire
  // fields and non-null values still participate in the comparison.
  const received = ["csharp", "python"].includes(backend) ? omitAddedNulls(actual, expected) : actual;
  expect(received).toStrictEqual(expected);
}

function orderAttachments(identity) {
  return {
    ...identity,
    attachments: [...identity.attachments].sort((a, b) => String(a.id).localeCompare(String(b.id))),
  };
}

export async function expectIdentityMatchesWire(page, result) {
  const id = result.session.id;
  const resultsAccessKey = await page.evaluate(id => sessionStorage.getItem(`resultsAccessKey:${id}`), id);
  expect(Boolean(resultsAccessKey)).toBe(true);

  // Read the same completed session without the SDK. Keep the token and key out of the browser request log.
  const endpoint = connectEndpoint(`/api/v1/sessions/${id}/results`);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TRINSIC_ACCESS_TOKEN}` },
    body: JSON.stringify({ resultsAccessKey }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  expect(response.status).toBe(200);
  const wire = await response.json();
  expect(wire.session).toMatchObject({ id, done: true, success: true });
  expect(wire.identityData).toBeTruthy();
  expectSampleIdentity(orderAttachments(result.identityData), orderAttachments(wire.identityData));
}
