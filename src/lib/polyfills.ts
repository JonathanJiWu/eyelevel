/**
 * Newer JavaScript built-ins that browsers still in use lack, filled in before
 * anything else runs (index.ts). The router calls the array methods as you
 * move between tabs and pages: without them, iPhones on iOS 15 (where the
 * iPhone 6s and 7 stop) and Firefox before 115 couldn't switch tabs. Each is
 * added only where it's missing, following the standard's behaviour.
 */

type Fn = (...args: never[]) => unknown;
type Predicate = (value: unknown, index: number, array: unknown[]) => unknown;

function define(target: object, name: string, value: Fn) {
  if (typeof (target as Record<string, unknown>)[name] === "function") return;
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

// Safari 15.4, Firefox 104.
define(Array.prototype, "findLast", function findLast(this: unknown[], predicate: Predicate, thisArg?: unknown) {
  for (let i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i], i, this)) return this[i];
  return undefined;
});
define(Array.prototype, "findLastIndex", function findLastIndex(this: unknown[], predicate: Predicate, thisArg?: unknown) {
  for (let i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i], i, this)) return i;
  return -1;
});

// Safari 16, Firefox 115: copies instead of changing the array.
define(Array.prototype, "toSpliced", function toSpliced(this: unknown[], ...args: unknown[]) {
  const copy = Array.prototype.slice.call(this);
  if (args.length) (copy.splice as (...splice: unknown[]) => unknown[]).apply(copy, args);
  return copy;
});
define(Array.prototype, "toSorted", function toSorted(this: unknown[], compare?: (a: unknown, b: unknown) => number) {
  return Array.prototype.slice.call(this).sort(compare);
});
define(Array.prototype, "toReversed", function toReversed(this: unknown[]) {
  return Array.prototype.slice.call(this).reverse();
});
define(Array.prototype, "with", function withValue(this: unknown[], index: number, value: unknown) {
  const copy = Array.prototype.slice.call(this);
  const at = index < 0 ? copy.length + Math.trunc(index) : Math.trunc(index);
  if (!(at >= 0 && at < copy.length)) throw new RangeError("Invalid index");
  copy[at] = value;
  return copy;
});

// Safari 15.4 (and pages opened over plain http, where browsers leave it out).
if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
  define(crypto, "randomUUID", function randomUUID() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  });
}

// Page translation (Google Translate in Chrome) moves the page's text into
// elements of its own. React may then try to remove, or insert next to, text
// that's no longer where it put it, which throws and takes the page down.
// When that happens, leave the translated text be instead. (The React team's
// suggested workaround; nothing changes when the page isn't translated.)
if (typeof Node === "function" && Node.prototype) {
  const proto = Node.prototype as Node & { eyelevelTranslationSafe?: boolean };
  if (!proto.eyelevelTranslationSafe) {
    Object.defineProperty(proto, "eyelevelTranslationSafe", { value: true });
    const removeChild = proto.removeChild;
    proto.removeChild = function <T extends Node>(this: Node, child: T): T {
      if (child.parentNode !== this) return child;
      return removeChild.call(this, child) as T;
    };
    const insertBefore = proto.insertBefore;
    proto.insertBefore = function <T extends Node>(this: Node, node: T, reference: Node | null): T {
      // The node it should go before was moved: add it at the end, so it still shows.
      if (reference && reference.parentNode !== this) return insertBefore.call(this, node, null) as T;
      return insertBefore.call(this, node, reference) as T;
    };
  }
}

export {};
