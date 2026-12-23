import { expect, isKnownNoise, test } from "./helpers";

test("the known-noise filter ignores WebKit's aborted Firestore channel requests, and nothing else like them", () => {
  const channel = (kind: string) => `/127.0.0.1:8180/google.firestore.v1.Firestore/${kind}/channel?VER=8&database=projects%2Fdemo-eyelevel&t=1 due to access control checks.`;
  expect(isKnownNoise(channel("Write"))).toBe(true);
  expect(isKnownNoise(channel("Listen"))).toBe(true);
  expect(isKnownNoise("/example.com/api/movies due to access control checks.")).toBe(false);
  expect(isKnownNoise("/127.0.0.1:8180/google.firestore.v1.Firestore/Write/channel?VER=8 returned 500")).toBe(false);
});
