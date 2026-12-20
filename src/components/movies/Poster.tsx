import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useState } from "react";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { tmdbImage, type PosterSize } from "@/src/lib/images";
import { radius } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

export function Poster({
  path,
  title,
  size = "w342",
  style,
  rounded = true,
  fill = false,
}: {
  path: string | null | undefined;
  title: string;
  size?: PosterSize;
  style?: StyleProp<ViewStyle>;
  rounded?: boolean;
  /** Fill the parent (cropping) instead of keeping a 2:3 aspect ratio. */
  fill?: boolean;
}) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  const uri = tmdbImage(path, size);
  return (
    <View
      style={[
        fill ? styles.fill : styles.frame,
        { backgroundColor: colors.posterFallback, borderRadius: rounded ? radius.sm : 0 },
        rounded && { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
        style,
      ]}
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          accessibilityLabel={`${title} poster`}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={styles.fallback} accessibilityLabel={`${title} (no poster)`}>
          <MaterialIcons name="movie" size={26} color={colors.textMuted} />
          <AppText center numberOfLines={3} style={{ marginTop: 6, paddingHorizontal: 8, fontFamily: fonts.display, fontSize: 16, lineHeight: 19, color: colors.textMuted }}>
            {title}
          </AppText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", aspectRatio: 2 / 3, overflow: "hidden" },
  fill: { width: "100%", height: "100%", overflow: "hidden" },
  fallback: { flex: 1, alignItems: "center", justifyContent: "center" },
});
