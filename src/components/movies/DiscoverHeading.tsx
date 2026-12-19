/**
 * The heading over Discover's films: a small line above, the title (with
 * anything that sits beside it, such as the result count) and a line under
 * it. Also shown in the programme editor's preview.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useResponsive } from "@/src/hooks/useResponsive";
import { spacing } from "@/src/theme/colors";

export function DiscoverHeading({
  eyebrow,
  title,
  note,
  aside,
  pending = false,
  compact = false,
}: {
  eyebrow: string;
  title: string;
  note?: string | null;
  aside?: React.ReactNode;
  /** Holds the heading's place, unseen, until the programme has loaded. */
  pending?: boolean;
  /** Smaller, on one line, over Discover's cards. */
  compact?: boolean;
}) {
  const { isPhone } = useResponsive();
  const size = compact ? { fontSize: 26, lineHeight: 30 } : { fontSize: isPhone ? 32 : 40, lineHeight: isPhone ? 36 : 44 };
  return (
    <View style={[styles.heading, pending && styles.pending]} aria-hidden={pending || undefined} testID="discover-heading">
      {eyebrow ? (
        <AppText variant="eyebrow" testID="discover-eyebrow">
          {eyebrow}
        </AppText>
      ) : null}
      <View style={styles.titleRow}>
        <AppText
          variant="display"
          accessibilityRole="header"
          style={{ flex: 1, ...size }}
          numberOfLines={compact ? 1 : 2}
          testID="discover-title"
        >
          {title}
        </AppText>
        {aside}
      </View>
      {note && !compact ? (
        <AppText variant="muted" testID="discover-note">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 2, marginTop: spacing.sm },
  pending: { opacity: 0 },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: 12 },
});
