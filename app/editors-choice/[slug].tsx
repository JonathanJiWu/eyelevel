import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { View } from "react-native";
import { EditorialListView } from "@/src/components/editorial/EditorialListView";
import { EmptyState, ErrorState, LoadingState } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import { useEditorsChoiceList } from "@/src/hooks/useEditorial";

export default function EditorialListScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { ready, list, error } = useEditorsChoiceList(slug);
  const { colors } = useTheme();
  const router = useRouter();
  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <LoadingState label="Loading the list…" />
      </View>
    );
  }
  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ErrorState message={error} />
      </View>
    );
  }
  if (!list) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <EmptyState
          icon="workspace-premium"
          title="This list isn’t available"
          message="It may have been taken down or moved."
          actionLabel="See Editor’s Choice"
          onAction={() => router.dismissTo("/editors-choice")}
          testID="editorial-not-found"
        />
      </View>
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: list.title }} />
      <EditorialListView list={list} />
    </>
  );
}
