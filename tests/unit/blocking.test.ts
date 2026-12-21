import { withoutBlocked } from "@/src/lib/blocking";

const items = [{ uid: "a" }, { uid: "b" }, { uid: "c" }];
const uidOf = (i: { uid: string }) => i.uid;

describe("withoutBlocked", () => {
  it("drops blocked uids and keeps the order", () => {
    expect(withoutBlocked(items, uidOf, new Set(["b"]))).toEqual([{ uid: "a" }, { uid: "c" }]);
  });
  it("returns the same items when nobody is blocked", () => {
    expect(withoutBlocked(items, uidOf, new Set())).toEqual(items);
  });
  it("ignores blocked uids that aren't in the list", () => {
    expect(withoutBlocked(items, uidOf, new Set(["z"]))).toEqual(items);
  });
});
