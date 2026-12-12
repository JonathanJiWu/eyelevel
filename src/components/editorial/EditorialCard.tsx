import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { useAuth } from "@/src/context/AuthContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { EditorialList } from "@/src/data/types";
import { radius, spacing } from "@/src/theme/colors";
import { ListCover, listMeta, SeenProgress, useSeenCount } from "./parts";

/** A list on the Editor's Choice shelf. */
export function EditorialCard({ list, compact }: { list: EditorialList; compact?: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const seen = useSeenCount(list);
  return (
    <LinkPressable
      testID={`editorial-card-${list.slug}`}
      href={`/editors-choice/${encodeURIComponent(list.slug)}`}
      accessibilityLabel={`${list.title}. ${listMeta(list)}`}
      onPress={() => router.push({ pathname: "/editors-choice/[slug]", params: { slug: list.slug } })}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.card,
        { backgroundColor: colors.surface, borderColor: hovered ? colors.primary : colors.border, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      <ListCover list={list} fadeTo={colors.surface} style={{ aspectRatio: compact ? 2.2 : 16 / 9 }} />
      <View style={[styles.body, compact && { paddingTop: spacing.sm }]}>
        <AppText variant="eyebrow" color={colors.primary} numberOfLines={1}>
          {list.kicker || "Editor’s Choice"}
        </AppText>
        <AppText variant={compact ? "heading" : "title"} numberOfLines={2}>
          {list.title}
        </AppText>
        {list.dek && !compact ? (
          <AppText variant="muted" numberOfLines={3}>
            {list.dek}
          </AppText>
        ) : null}
        <AppText variant="caption">{listMeta(list)}</AppText>
        {user && seen > 0 ? <SeenProgress seen={seen} total={list.filmCount} /> : null}
      </View>
    </LinkPressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, overflow: "hidden", flexGrow: 1 },
  body: { padding: spacing.lg, paddingTop: 0, gap: 6, marginTop: -spacing.sm },
});
