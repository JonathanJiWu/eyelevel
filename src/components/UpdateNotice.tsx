/**
 * In the Android app: says when a newer version is out, with a button to
 * download it (the app isn't in a store, so nothing else would). Once a day
 * at most. Profile → About also has "Check for updates".
 */
import { useEffect } from "react";
import { Linking } from "react-native";
import { useFeedback } from "@/src/context/FeedbackContext";
import type { LatestRelease } from "@/src/lib/appVersion";
import { findUpdate, offersUpdates, shouldOffer } from "@/src/lib/updateCheck";

/** After the app has settled, so the notice isn't lost among the first screen's own. */
const START_DELAY_MS = 4000;

type Toast = ReturnType<typeof useFeedback>["toast"];

export function offerUpdate(toast: Toast, update: LatestRelease) {
  toast(`eyelevel ${update.version} is out.`, {
    actionLabel: "Download",
    onAction: () => void Linking.openURL(update.url).catch(() => undefined),
    durationMs: 12_000,
  });
}

export function UpdateNotice() {
  const { toast } = useFeedback();
  useEffect(() => {
    if (!offersUpdates) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      findUpdate()
        .then(async (update) => {
          if (update && !cancelled && (await shouldOffer(update))) offerUpdate(toast, update);
        })
        // Offline, or the website couldn't say: try again next time.
        .catch(() => undefined);
    }, START_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [toast]);
  return null;
}
