import React from "react";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { offersOn } from "@/src/hooks/useWatch";
import type { WatchAvailability } from "@/src/types/movies";

/** "On Netflix" for the viewer's services, otherwise where else it streams. */
export function StreamingBadge({ offers, services, testID }: { offers: WatchAvailability | null | undefined; services: number[]; testID?: string }) {
  const { colors } = useTheme();
  const mine = offersOn(offers, services);
  if (mine.length) {
    return (
      <AppText variant="caption" color={colors.primary} numberOfLines={1} testID={testID}>
        ▶ On {mine.map((p) => p.name).join(", ")}
      </AppText>
    );
  }
  const elsewhere = offers ? [...offers.stream, ...offers.free] : [];
  if (!elsewhere.length) return null;
  return (
    <AppText variant="caption" numberOfLines={1} testID={testID}>
      Streaming on {elsewhere[0].name}
      {elsewhere.length > 1 ? ` +${elsewhere.length - 1}` : ""}
    </AppText>
  );
}
