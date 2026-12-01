import { expect } from "@playwright/test";
import { backend } from "./backends.mjs";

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
  if (backend === "typescript") {
    // The sample returns the decoded SDK model, which uses JS names and Date objects.
    const output = expected.providerOutput;
    if (output) {
      for (const [wireName, modelName] of [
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
