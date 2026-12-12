/**
 * Editor's Choice at the top of Discover: the first list on the shelf as a
 * large feature, the next ones beside it (wide screens) or below it.
 */
import { MaterialIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { Skeleton } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { EditorialList } from "@/src/data/types";
import { usePublishedLists } from "@/src/hooks/useEditorial";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useTabNavigation } from "@/src/lib/navigation";
import { shelfHadLists } from "@/src/lib/shelfHint";
import { radius, spacing } from "@/src/theme/colors";
import { EditorialCard } from "./EditorialCard";
import { ListCover, listMeta, SeenProgress, useSeenCount } from "./parts";

export function EditorialHero() {
  const { ready, lists } = usePublishedLists();
  const { isWide, isPhone } = useResponsive();
  const { hydrated, colors } = useTheme();
  const { showTab } = useTabNavigation();
  if (!ready) {
    // Hold the space while the shelf loads only if it had lists the last time
    // this device saw it, so the films below don't jump when it turns out to be
    // empty. Never in the static HTML, which can't know.
    return hydrated && shelfHadLists() ? (
      <Skeleton height={isPhone ? 420 : 320} style={{ marginTop: spacing.sm, borderRadius: radius.lg }} testID="editors-choice-loading" />
    ) : null;
  }
  if (!lists.length) return null;
  const [lead, ...rest] = lists;
  const others = rest.slice(0, isWide ? 2 : 6);
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.sm }} testID="editors-choice-hero">
      <View style={styles.headRow}>
        <View style={styles.headLabel}>
          <MaterialIcons name="workspace-premium" size={16} color={colors.primary} />
          <AppText variant="eyebrow" color={colors.primary}>
            Editor’s Choice
          </AppText>
        </View>
        <LinkPressable
          href="/editors-choice"
          onPress={() => showTab("/editors-choice")}
          hitSlop={8}
          testID="editors-choice-all"
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.allLink, hovered && { opacity: 0.75 }]}
        >
          <AppText variant="label" color={colors.primary}>
            {lists.length > 1 ? `All ${lists.length} lists` : "Editor’s Choice"}
          </AppText>
          <MaterialIcons name="arrow-forward" size={16} color={colors.primary} />
        </LinkPressable>
      </View>
      <View style={[styles.layout, isWide && others.length ? { flexDirection: "row" } : null]}>
        <View style={isWide && others.length ? { flex: 1.7 } : undefined}>
          <Feature list={lead} />
        </View>
        {others.length ? (
          isWide ? (
            <View style={{ flex: 1, gap: spacing.md }}>
              {others.map((list) => (
                <EditorialCard key={list.slug} list={list} compact />
              ))}
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.md }}>
              {others.map((list) => (
                <View key={list.slug} style={{ width: 260 }}>
                  <EditorialCard list={list} compact />
                </View>
              ))}
            </ScrollView>
          )
        ) : null}
      </View>
    </View>
  );
}

function Feature({ list }: { list: EditorialList }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const { isPhone } = useResponsive();
  const seen = useSeenCount(list);
  const open = () => router.push({ pathname: "/editors-choice/[slug]", params: { slug: list.slug } });
  const text = (
    <View style={[styles.featureText, !isPhone && { maxWidth: 520 }]}>
      <AppText variant="eyebrow" color={colors.primary} numberOfLines={1}>
        {list.kicker || "Editor’s Choice"}
      </AppText>
      <AppText variant="display" accessibilityRole="header" style={{ fontSize: isPhone ? 34 : 46, lineHeight: isPhone ? 38 : 50 }} numberOfLines={3}>
        {list.title}
      </AppText>
      {list.dek ? (
        <AppText style={{ color: colors.text }} numberOfLines={isPhone ? 4 : 3}>
          {list.dek}
        </AppText>
      ) : null}
      <AppText variant="caption">{listMeta(list)}</AppText>
      {user && seen > 0 ? <SeenProgress seen={seen} total={list.filmCount} /> : null}
      <Button
        title={user && seen > 0 ? "Continue the list" : "Explore the list"}
        icon="arrow-forward"
        onPress={open}
        style={{ alignSelf: "flex-start", marginTop: spacing.xs }}
        testID="editors-choice-open"
      />
    </View>
  );
  return (
    <Pressable
      onPress={open}
      accessibilityRole="link"
      accessibilityLabel={`${list.title}. ${listMeta(list)}`}
      testID={`editorial-feature-${list.slug}`}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.feature,
        { backgroundColor: colors.surface, borderColor: hovered ? colors.primary : colors.border },
      ]}
    >
      {isPhone ? (
        <>
          <ListCover list={list} size="w780" fadeTo={colors.surface} style={{ aspectRatio: 16 / 9 }} />
          <View style={{ marginTop: -spacing.xl }}>{text}</View>
        </>
      ) : (
        <>
          <ListCover list={list} size="w1280" fade="left" fadeTo={colors.surface} style={styles.featureImage} />
          {text}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  allLink: { flexDirection: "row", alignItems: "center", gap: 4 },
  layout: { gap: spacing.md },
  feature: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, overflow: "hidden", minHeight: 300 },
  featureImage: { position: "absolute", top: 0, bottom: 0, right: 0, width: "68%" },
  featureText: { padding: spacing.xl, gap: spacing.sm },
});
