import { expect, isKnownNoise, test } from "./helpers";

test("the known-noise filter ignores WebKit's aborted Firestore channel requests, and nothing else like them", () => {
  const channel = (kind: string) => `/127.0.0.1:8180/google.firestore.v1.Firestore/${kind}/channel?VER=8&database=projects%2Fdemo-eyelevel&t=1 due to access control checks.`;
  expect(isKnownNoise(channel("Write"))).toBe(true);
  expect(isKnownNoise(channel("Listen"))).toBe(true);
  expect(isKnownNoise("/example.com/api/movies due to access control checks.")).toBe(false);
  expect(isKnownNoise("/127.0.0.1:8180/google.firestore.v1.Firestore/Write/channel?VER=8 returned 500")).toBe(false);
});

test("a page error is ignored only for the Firestore channel abort: an uncaught exception that mentions a failed load still counts", () => {
  const channel = "/127.0.0.1:8180/google.firestore.v1.Firestore/Write/channel?VER=8 due to access control checks.";
  expect(isKnownNoise("TypeError: Failed to load resource config", "page")).toBe(false);
  expect(isKnownNoise("net::ERR_ABORTED while starting", "page")).toBe(false);
  expect(isKnownNoise(channel, "page")).toBe(true);
  // Console errors keep both lists.
  expect(isKnownNoise("Failed to load resource: the server responded with a status of 404", "console")).toBe(true);
  expect(isKnownNoise(channel, "console")).toBe(true);
});
