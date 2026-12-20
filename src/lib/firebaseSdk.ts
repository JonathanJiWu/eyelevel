/**
 * The Firebase SDK, once it has loaded.
 *
 * Firebase is most of the JavaScript the website would otherwise load before a
 * page can respond. So it loads on its own, after the page starts
 * (loadFirebase in ./firebase), and the rest of the code imports Firestore and
 * Auth functions from ./firestore and ./auth instead of from the SDK. Those
 * call through to the SDK, which is always here by the time they run: they
 * need a Firestore or Auth instance, which only loadFirebase gives out.
 */
import type * as AuthSdk from "firebase/auth";
import type * as FirestoreSdk from "firebase/firestore";

export interface FirebaseSdk {
  auth: typeof AuthSdk;
  firestore: typeof FirestoreSdk;
}

let sdk: FirebaseSdk | null = null;

/** Called by the SDK's own chunk when it loads (and by the test setup). */
export function registerFirebaseSdk(modules: FirebaseSdk): void {
  sdk = modules;
}

export function firebaseSdk(): FirebaseSdk {
  if (!sdk) throw new Error("Firebase hasn't loaded yet. Please try again in a moment.");
  return sdk;
}

type Callable = (...args: unknown[]) => unknown;

/** An SDK function, to be called once the SDK has loaded. */
export function lazyFunction<M extends keyof FirebaseSdk, K extends keyof FirebaseSdk[M]>(module: M, name: K): FirebaseSdk[M][K] {
  const call: Callable = (...args) => (firebaseSdk()[module][name] as unknown as Callable)(...args);
  return call as unknown as FirebaseSdk[M][K];
}

/**
 * An SDK class: `new`, its static members and `instanceof` work once the SDK
 * has loaded. Before that nothing can be an instance, so `instanceof` is false.
 */
export function lazyClass<M extends keyof FirebaseSdk, K extends keyof FirebaseSdk[M]>(module: M, name: K): FirebaseSdk[M][K] {
  const real = () => firebaseSdk()[module][name] as unknown as Callable & object;
  const target = function () {} as unknown as Callable;
  return new Proxy(target, {
    construct: (_target, args) => Reflect.construct(real() as unknown as new (...args: unknown[]) => object, args),
    get: (_target, property) => {
      if (property === Symbol.hasInstance) {
        return (value: unknown) => sdk !== null && value instanceof (real() as unknown as new (...args: unknown[]) => unknown);
      }
      const member = Reflect.get(real(), property);
      return typeof member === "function" && property !== "prototype" ? member.bind(real()) : member;
    },
  }) as unknown as FirebaseSdk[M][K];
}
