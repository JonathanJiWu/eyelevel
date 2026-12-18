import { tagError } from "@/src/lib/nfc";

const domError = (name: string) => Object.assign(new Error(name), { name });

describe("tagError", () => {
  it("says what to do for each way writing a tag fails", () => {
    expect(tagError(domError("NotAllowedError"))).toMatch(/isn't allowed for this site/);
    expect(tagError(domError("NotSupportedError"))).toMatch(/Turn it on in your phone's settings/);
    expect(tagError(domError("NotReadableError"))).toMatch(/Turn it on in your phone's settings/);
    expect(tagError(domError("NetworkError"))).toMatch(/moved away/);
  });

  it("has a plain fallback for anything else", () => {
    expect(tagError(domError("SomethingNew"))).toBe("That didn't work. Try again, or use another tag.");
    expect(tagError("nope")).toBe("That didn't work. Try again, or use another tag.");
    expect(tagError(null)).toBe("That didn't work. Try again, or use another tag.");
    // DOMExceptions aren't always instances of Error.
    expect(tagError({ name: "NetworkError" })).toMatch(/moved away/);
  });
});
