/**
 * People nearby: you and a friend both open it, see each other, and add each
 * other. While you look, people looking right there can see you're near
 * (which map cell of about 150 m you're in, never exactly where: see
 * src/data/nearby.ts). It stops when you tap Stop, close it, leave the tab,
 * put the app or the browser tab away, or after five minutes.
 */
import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from "react-native";
import { UserRow } from "@/src/components/social/UserRow";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Notice, Skeleton } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { NearbyPerson } from "@/src/data/nearby";
import { getProfileCached } from "@/src/data/profile";
import type { Profile } from "@/src/data/types";
import { useNearby } from "@/src/hooks/useNearby";
import { withoutBlocked } from "@/src/lib/blocking";
import { getFirebase } from "@/src/lib/firebase";
import { openLocationSettings } from "@/src/lib/location";
import { radius, spacing } from "@/src/theme/colors";

/** A position less precise than this may put someone next to you out of reach: say so. */
const ROUGH_METRES = 250;

export function Nearby({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const { colors } = useTheme();
  const { status, people: everyone, start, stop } = useNearby(user?.uid ?? null);
  const { blocked } = useSocial();
  const people = useMemo(() => withoutBlocked(everyone, (p) => p.uid, blocked), [everyone, blocked]);

  // Away from the Friends tab, or with the app or browser tab put away, stop looking.
  useFocusEffect(useCallback(() => () => stop(), [stop]));
  const step = useRef(status.step);
  useEffect(() => {
    step.current = status.step;
  }, [status.step]);
  useEffect(() => {
    if (Platform.OS === "web") {
      if (typeof document === "undefined") return;
      const onVisibility = () => {
        if (document.visibilityState === "hidden") stop();
      };
      document.addEventListener("visibilitychange", onVisibility);
      return () => document.removeEventListener("visibilitychange", onVisibility);
    }
    // Only once looking: Android's location permission dialog sends the app
    // to the background for a moment while it's finding where you are.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" && step.current === "looking") stop();
    });
    return () => subscription.remove();
  }, [stop]);
  // Put away while it was finding where you are (not just the permission
  // dialog): stop as soon as it starts looking.
  useEffect(() => {
    if (Platform.OS !== "web" && status.step === "looking" && AppState.currentState === "background") stop();
  }, [status.step, stop]);

  return (
    <View style={[styles.panel, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} testID="nearby">
      {status.step === "idle" ? (
        <>
          <AppText variant="muted">
            You and your friend both open People nearby, and you see each other here to add. While you look, people looking right there can see
            you&apos;re near: eyelevel shares which area of about 150 m you&apos;re in, never exactly where. It stops when you tap Stop or leave, and
            after 5 minutes.
          </AppText>
          {status.timedOut ? <Notice testID="nearby-timed-out">Stopped looking after 5 minutes.</Notice> : null}
          <View style={styles.buttons}>
            <Button title={status.timedOut ? "Look again" : "Look for people nearby"} icon="near-me" onPress={start} testID="nearby-start" />
            <Button title="Close" variant="ghost" onPress={onClose} />
          </View>
        </>
      ) : status.step === "locating" ? (
        <View style={styles.row} testID="nearby-locating">
          <ActivityIndicator color={colors.primary} />
          <AppText variant="muted">Finding where you are…</AppText>
        </View>
      ) : status.step === "failed" ? (
        <>
          <Notice tone="danger" testID="nearby-error">
            {status.message}
          </Notice>
          <View style={styles.buttons}>
            <Button title="Try again" icon="refresh" variant="secondary" onPress={start} testID="nearby-retry" />
            {status.problem === "blocked" && openLocationSettings ? <Button title="Open settings" variant="ghost" onPress={openLocationSettings} /> : null}
          </View>
        </>
      ) : (
        <>
          <View style={styles.row}>
            <ActivityIndicator color={colors.primary} />
            <AppText variant="subtitle" testID="nearby-looking">
              Looking for people nearby
            </AppText>
          </View>
          {status.accuracy > ROUGH_METRES ? (
            <Notice tone="warning" testID="nearby-rough">
              {`Your location is only accurate to about ${Math.round(status.accuracy / 50) * 50} m, so someone right next to you might not show up.${Platform.OS === "web" ? "" : " Allowing precise location helps."}`}
            </Notice>
          ) : null}
          {people.length ? (
            <View style={{ gap: spacing.sm }} testID="nearby-people">
              {people.map((person) => (
                <NearbyRow key={person.uid} person={person} here={status.cell} />
              ))}
            </View>
          ) : (
            <AppText variant="muted" testID="nearby-empty">
              No one yet. Ask your friend to open People nearby too, on their Friends tab.
            </AppText>
          )}
          <View style={styles.buttons}>
            <Button title="Stop looking" icon="stop" variant="outline" size="sm" onPress={stop} testID="nearby-stop" />
          </View>
          <AppText variant="caption">Stops by itself after 5 minutes.</AppText>
        </>
      )}
    </View>
  );
}

/** Someone looking nearby: their profile, to add them. */
function NearbyRow({ person, here }: { person: NearbyPerson; here: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    let live = true;
    void getProfileCached(getFirebase().db, person.uid)
      .then((found) => {
        if (live) setProfile(found);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [person.uid]);
  if (!profile) return <Skeleton height={64} style={{ borderRadius: radius.lg }} />;
  return <UserRow profile={profile} subtitle={person.cell === here ? "right here" : "close by"} />;
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
