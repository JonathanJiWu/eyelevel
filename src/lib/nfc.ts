/**
 * Words for NFC: what went wrong writing a round's link to a tag with Web NFC
 * (Chrome on Android), from the DOMException's name.
 */
export function tagError(error: unknown): string {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  switch (name) {
    case "NotAllowedError":
      return "NFC isn't allowed for this site, or that tag can't be written. Check the site's settings in Chrome, or try another tag.";
    case "NotSupportedError":
    case "NotReadableError":
      return "NFC isn't available. Turn it on in your phone's settings, then try again.";
    case "NetworkError":
      return "The tag moved away before it was written. Hold it still against your phone and try again.";
    default:
      return "That didn't work. Try again, or use another tag.";
  }
}
