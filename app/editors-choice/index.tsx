import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View } from "react-native";
import { EditorialCard } from "@/src/components/editorial/EditorialCard";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { ScrollScreen } from "@/src/components/ui/Layout";
import { Skeleton } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import { useEditorsChoice, useEditorStatus } from "@/src/hooks/useEditorial";
import { useResponsive } from "@/src/hooks/useResponsive";
import { radius, spacing } from "@/src/theme/colors";

export default function EditorsChoiceScreen() {
  // Published lists first, then the built-in ones; if the published lists
  // can't be loaded, the built-in ones still show.
  const { ready, lists } = useEditorsChoice();
  const { status } = useEditorStatus();
  const { colors } = useTheme();
  const { isPhone, isWide } = useResponsive();
  const router = useRouter();
  const columns = isPhone ? 1 : isWide ? 3 : 2;
  const gap = spacing.lg;
  return (
    <ScrollScreen testID="editors-choice-screen">
      <View style={{ gap: spacing.xl }}>
        <View style={styles.header}>
          <View style={{ flex: 1, minWidth: 260, gap: 6 }}>
            <View style={styles.eyebrowRow}>
              <MaterialIcons name="workspace-premium" size={16} color={colors.primary} />
              <AppText variant="eyebrow" color={colors.primary}>
                Editor’s Choice
              </AppText>
            </View>
            <AppText variant="display" accessibilityRole="header" style={{ fontSize: isPhone ? 36 : 48, lineHeight: isPhone ? 40 : 52 }}>
              Programmed, not recommended
            </AppText>
            <AppText style={{ maxWidth: 720, fontSize: 16, lineHeight: 24, color: colors.text }}>
              Histories, canons, cult favorites and deep dives, picked by hand. Every list has an order and a reason.
            </AppText>
          </View>
          {status === "editor" ? (
            <Button title="Editor’s desk" icon="edit-note" variant="secondary" onPress={() => router.push("/editor")} testID="open-editor-desk" />
          ) : null}
        </View>

        {!ready ? (
          <View style={[styles.grid, { gap }]}>
            {Array.from({ length: columns }, (_, i) => (
              <View key={i} style={{ flexBasis: `${100 / columns - 3}%`, flexGrow: 1, gap: 8 }}>
                <Skeleton height={200} style={{ borderRadius: radius.lg }} />
                <Skeleton height={16} width="60%" />
                <Skeleton height={12} width="90%" />
              </View>
            ))}
          </View>
        ) : (
          <View style={[styles.grid, { gap }]} testID="editors-choice-shelf">
            {lists.map((list) => (
              <View key={list.slug} style={{ flexBasis: columns === 1 ? "100%" : `${100 / columns - 3}%`, flexGrow: 1, maxWidth: columns === 1 ? undefined : `${100 / columns}%` }}>
                <EditorialCard list={list} />
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: spacing.md },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
});
