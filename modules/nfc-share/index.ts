/**
 * Tap phones to join, in the Android app: while a round's invite is on
 * screen, this phone answers like an NFC tag holding the round's link, so a
 * friend's phone held to it (Android or iPhone, no app needed) opens the
 * round. The native side is in ./android (NFC host card emulation).
 *
 * null on the web, on iPhones (they can read tags but can't act as one), and
 * in builds without the native module.
 */
import { requireOptionalNativeModule } from "expo";

export interface NfcShare {
  /** Whether this phone can act as an NFC tag. */
  isSupported(): boolean;
  /** Whether NFC is switched on in the phone's settings. */
  isEnabled(): boolean;
  /** Start answering taps with this link (replacing any other). */
  start(url: string): void;
  /** Stop answering taps. */
  stop(): void;
}

export const nfcShare: NfcShare | null = requireOptionalNativeModule<NfcShare>("NfcShare");
