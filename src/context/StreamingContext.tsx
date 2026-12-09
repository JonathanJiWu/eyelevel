/**
 * The viewer's streaming services and country, used by "Where to watch",
 * the On my services filter and watchlist badges.
 *
 * Signed in, they're saved on the private user document and follow the
 * account across devices. Signed out, they're kept on this device; signing in
 * to an account that has none yet carries the device's choice over.
 * Until a country is chosen, the device's locale decides (US if unknown).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { updateStreaming } from "@/src/data/profile";
import { toStreamingSettings } from "@/src/data/refs";
import { LIMITS, type StreamingSettings } from "@/src/data/types";
import { getFirebase } from "@/src/lib/firebase";
import { DEFAULT_WATCH_REGION } from "@/src/lib/filters";
import { useAuth } from "./AuthContext";

const STORAGE_KEY = "eyelevel.streaming";

interface StreamingValue {
  /** False until saved settings are known: wait for it before fetching availability. */
  ready: boolean;
  /** Country whose catalogues apply. */
  region: string;
  /** TMDB watch provider ids. */
  services: number[];
  /** True once the viewer has chosen a country or services (not just the device's guess). */
  chosen: boolean;
  /** Where changes are saved. */
  storage: "account" | "device";
  setRegion: (region: string) => Promise<void>;
  /** Add or remove one service. Throws when adding past LIMITS.streamingServices. */
  toggleService: (id: number) => Promise<void>;
  setServices: (ids: number[]) => Promise<void>;
}

const StreamingContext = createContext<StreamingValue | null>(null);

/** The country of the device's preferred locale (e.g. en-GB → GB), if it names one. */
export function deviceRegion(): string | null {
  try {
    const tags: string[] = [];
    if (typeof navigator !== "undefined" && Array.isArray(navigator.languages)) tags.push(...navigator.languages);
    tags.push(Intl.DateTimeFormat().resolvedOptions().locale);
    for (const tag of tags) {
      const region = String(tag).split(/[-_]/).slice(1).find((part) => /^[A-Za-z]{2}$/.test(part));
      if (region) return region.toUpperCase();
    }
  } catch {
    // No locale information: use the default.
  }
  return null;
}

export function StreamingProvider({ children }: { children: React.ReactNode }) {
  const { user, userDoc, accountReady, accountError, initializing } = useAuth();
  // Read after mount only, so static rendering and hydration agree.
  const [mounted, setMounted] = useState(false);
  const [guess, setGuess] = useState(DEFAULT_WATCH_REGION);
  const [device, setDevice] = useState<StreamingSettings | null>(null);
  const [deviceLoaded, setDeviceLoaded] = useState(false);

  useEffect(() => {
    setMounted(true);
    setGuess(deviceRegion() ?? DEFAULT_WATCH_REGION);
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => setDevice(raw ? toStreamingSettings(JSON.parse(raw)) : null))
      .catch(() => setDevice(null))
      .finally(() => setDeviceLoaded(true));
  }, []);

  const signedIn = Boolean(user);
  // Signed in, the account's settings apply; if the account can't load, the device's stand in.
  const settings = signedIn && accountReady ? (userDoc?.streaming ?? null) : device;
  const ready = mounted && deviceLoaded && !initializing && (!signedIn || accountReady || accountError !== null);

  // An account without settings adopts the ones chosen on this device (once per sign-in).
  const carried = useRef<string | null>(null);
  useEffect(() => {
    if (!user || !accountReady || !userDoc || userDoc.streaming || !device || carried.current === user.uid) return;
    carried.current = user.uid;
    updateStreaming(getFirebase().db, user.uid, device).catch((error) => console.warn("[streaming] couldn't carry settings over:", error));
  }, [user, accountReady, userDoc, device]);

  const region = settings?.region ?? guess;
  const services = useMemo(() => settings?.services ?? [], [settings]);

  const save = useCallback(
    async (next: StreamingSettings) => {
      if (user) {
        if (!accountReady) throw new Error("Your account is still loading. Try again in a moment.");
        // The user document subscription reflects the write immediately.
        await updateStreaming(getFirebase().db, user.uid, next);
        return;
      }
      setDevice(next);
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
    },
    [user, accountReady],
  );

  const setRegion = useCallback((next: string) => save({ region: next.toUpperCase(), services }), [save, services]);
  const setServices = useCallback(
    (ids: number[]) => save({ region, services: Array.from(new Set(ids)).slice(0, LIMITS.streamingServices) }),
    [save, region],
  );
  const toggleService = useCallback(
    async (id: number) => {
      if (services.includes(id)) return save({ region, services: services.filter((s) => s !== id) });
      if (services.length >= LIMITS.streamingServices) throw new Error(`You can pick up to ${LIMITS.streamingServices} services.`);
      return save({ region, services: [...services, id] });
    },
    [save, region, services],
  );

  const value = useMemo<StreamingValue>(
    () => ({ ready, region, services, chosen: settings !== null, storage: signedIn ? "account" : "device", setRegion, toggleService, setServices }),
    [ready, region, services, settings, signedIn, setRegion, toggleService, setServices],
  );
  return <StreamingContext.Provider value={value}>{children}</StreamingContext.Provider>;
}

export function useStreaming(): StreamingValue {
  const value = useContext(StreamingContext);
  if (!value) throw new Error("useStreaming must be used inside StreamingProvider");
  return value;
}
