/**
 * "Where to watch": a movie's streaming, free, rental and purchase offers in
 * the viewer's country, with their own services first. The data is
 * JustWatch's (via TMDB) and is always credited; offers open TMDB's watch
 * page, which links on to each service.
 */
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Card, SectionHeader } from "@/src/components/ui/Layout";
import { Skeleton } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { offersOn, useAvailability, useWatchRegions } from "@/src/hooks/useWatch";
import { tmdbImage } from "@/src/lib/images";
import { requestDiscoverFilters, useTabNavigation } from "@/src/lib/navigation";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import type { WatchAvailability, WatchProvider } from "@/src/types/movies";

const OFFER_KINDS: { key: keyof Pick<WatchAvailability, "stream" | "free" | "rent" | "buy">; label: string }[] = [
  { key: "stream", label: "Stream" },
  { key: "free", label: "Free" },
  { key: "rent", label: "Rent" },
  { key: "buy", label: "Buy" },
];

/** JustWatch must be credited wherever its availability data is shown. */
export function JustWatchCredit({ style }: { style?: object }) {
  return (
    <AppText variant="muted" style={style} testID="justwatch-credit">
      Where-to-watch data from JustWatch
    </AppText>
  );
}

/** A service's logo, or its initials when there is no logo. */
export function ProviderLogo({ provider, size = 28 }: { provider: Pick<WatchProvider, "name" | "logoPath">; size?: number }) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  const uri = tmdbImage(provider.logoPath, "w92");
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.22) };
  if (uri && !failed) {
    return <Image source={{ uri }} style={[box, { backgroundColor: colors.posterFallback }]} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />;
  }
  const initials = provider.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <View style={[box, styles.initials, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <AppText style={{ fontFamily: fonts.sansSemiBold, fontSize: Math.round(size * 0.38) }}>{initials}</AppText>
    </View>
  );
}

function ProviderPill({ provider, mine, onPress, testID }: { provider: WatchProvider; mine: boolean; onPress?: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? "link" : undefined}
      accessibilityLabel={`${provider.name}${mine ? ", one of your services" : ""}`}
      onPress={onPress}
      disabled={!onPress}
      testID={testID}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.pill,
        {
          // A control's edge: 3:1 on the card.
          borderColor: mine ? colors.primary : colors.borderStrong,
          backgroundColor: mine ? colors.primarySoft : hovered ? colors.surfaceAlt : "transparent",
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <ProviderLogo provider={provider} />
      <AppText variant="label" color={mine ? colors.textStrong : colors.text} numberOfLines={1}>
        {provider.name}
      </AppText>
    </Pressable>
  );
}

/** The movie page section. */
export function WhereToWatch({ movieId, title }: { movieId: number; title: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const { showTab } = useTabNavigation();
  const streaming = useStreaming();
  // Below 600 px the button goes under the country: beside it, the country wraps to three lines on the smallest phones.
  const { isPhone } = useResponsive();
  const regions = useWatchRegions(streaming.ready);
  const { availability, loading, error, retry } = useAvailability([movieId], streaming.region, streaming.ready);
  const offers = availability[movieId];
  const regionName = regions.find((r) => r.code === streaming.region)?.name ?? streaming.region;
  const mine = offersOn(offers, streaming.services);
  const open = offers?.link ? () => Linking.openURL(offers.link!) : undefined;
  const any = offers ? OFFER_KINDS.some(({ key }) => offers[key].length) : false;
  // Your services are chosen on your profile, or signed out in Discover's Filters (saved on this device).
  const editServices = () => {
    if (user) {
      router.push("/profile");
      return;
    }
    showTab("/");
    requestDiscoverFilters("streaming");
  };

  const servicesButton = (
    <Button title={streaming.services.length ? "My services" : "Add my services"} icon="tune" variant="quiet" onPress={editServices} testID="edit-services" />
  );

  return (
    <Card testID="where-to-watch">
      <SectionHeader
        title="Where to watch"
        subtitle={regionName}
        subtitleTestID="watch-region"
        action={isPhone ? undefined : servicesButton}
      />
      {isPhone ? <View style={styles.under}>{servicesButton}</View> : null}

      {!streaming.ready || loading ? (
        <View style={{ gap: 8, marginTop: spacing.sm }} testID="watch-loading">
          <Skeleton height={36} width="70%" />
          <Skeleton height={36} width="50%" />
        </View>
      ) : error && offers === undefined ? (
        <View style={styles.empty}>
          <AppText variant="muted" style={{ flex: 1 }}>
            {error}
          </AppText>
          <Button title="Try again" variant="secondary" onPress={retry} />
        </View>
      ) : !any ? (
        <AppText variant="muted" style={{ marginTop: spacing.sm }} testID="watch-none">
          {offers === null ? "No availability information for this film." : `${title} isn't streaming, rentable or for sale in ${regionName} right now.`}
        </AppText>
      ) : (
        <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
          {mine.length ? (
            <AppText variant="label" color={colors.primary} testID="watch-on-mine">
              On your services: {mine.map((p) => p.name).join(", ")}
            </AppText>
          ) : streaming.services.length && offers?.stream.length ? (
            <AppText variant="muted" testID="watch-not-mine">
              Not on your services.
            </AppText>
          ) : null}
          {OFFER_KINDS.map(({ key, label }) => {
            const list = offers![key];
            if (!list.length) return null;
            // Your services first, otherwise in JustWatch's order.
            const ordered = [...list].sort((a, b) => Number(streaming.services.includes(b.id)) - Number(streaming.services.includes(a.id)));
            return (
              <View key={key} style={styles.row} testID={`watch-${key}`}>
                <AppText variant="eyebrow" style={styles.kind}>
                  {label}
                </AppText>
                <View style={styles.pills}>
                  {ordered.map((p) => (
                    <ProviderPill
                      key={p.id}
                      provider={p}
                      mine={(key === "stream" || key === "free") && streaming.services.includes(p.id)}
                      onPress={open}
                      testID={`watch-${key}-${p.id}`}
                    />
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.footer}>
        <JustWatchCredit />
        {open ? (
          <Pressable accessibilityRole="link" onPress={open} style={styles.allOptions} testID="watch-all-options">
            <AppText variant="label" color={colors.primary}>
              All options on TMDB ↗
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  // Under the country, level with its left edge; the SectionHeader above leaves a gap, so pull up into it.
  under: { alignItems: "flex-start", marginTop: -spacing.md },
  empty: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  // Level with the middle of the first row of 44 px pills.
  kind: { width: 52, paddingTop: spacing.lg },
  pills: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  // 44 high: the box is the target (the web ignores hitSlop).
  pill: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingVertical: 4, paddingLeft: 4, paddingRight: 12, borderRadius: radius.pill, borderWidth: 1, maxWidth: 260 },
  initials: { alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
  footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
  allOptions: { minHeight: 44, justifyContent: "center" },
});
