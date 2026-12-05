import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { TextField } from "@/src/components/ui/TextField";
import { useTheme } from "@/src/context/ThemeContext";
import { radius } from "@/src/theme/colors";

/**
 * Search-as-you-type field for picking a person, theme or studio by name.
 * Results appear inline below the field (works inside scrolling sheets).
 */
export function LookupField<T extends { id: number; name: string }>({
  placeholder,
  search,
  describe,
  onPick,
  exclude = [],
  disabled,
  testID,
}: {
  placeholder: string;
  search: (query: string, signal: AbortSignal) => Promise<T[]>;
  /** Secondary line for a result, e.g. "Directing · Inception, Memento". */
  describe?: (item: T) => string | null;
  onPick: (item: T) => void;
  /** Ids already selected (hidden from results). */
  exclude?: number[];
  disabled?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  const [text, setText] = useState("");
  const [results, setResults] = useState<T[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");

  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    setStatus("loading");
    const timer = setTimeout(() => {
      search(query, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          setStatus("ready");
        })
        .catch((error) => {
          if (controller.signal.aborted || error?.name === "AbortError") return;
          setStatus("error");
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const shown = results.filter((r) => !exclude.includes(r.id));
  return (
    <View style={{ gap: 6 }}>
      <TextField
        value={text}
        onChangeText={setText}
        onClear={() => setText("")}
        placeholder={placeholder}
        icon="search"
        autoCorrect={false}
        autoCapitalize="none"
        editable={!disabled}
        accessibilityLabel={placeholder}
        testID={testID}
      />
      {status === "loading" ? <ActivityIndicator size="small" color={colors.primary} style={{ alignSelf: "flex-start" }} /> : null}
      {status === "error" ? <AppText variant="caption">Search isn&apos;t available right now.</AppText> : null}
      {status === "ready" && !shown.length ? <AppText variant="caption">No matches.</AppText> : null}
      {shown.length ? (
        <View style={[styles.results, { borderColor: colors.border }]}>
          {shown.map((item, i) => {
            const detail = describe?.(item);
            return (
              <Pressable
                key={item.id}
                testID={`${testID}-result-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Add ${item.name}`}
                onPress={() => {
                  onPick(item);
                  setText("");
                }}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.result,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  (pressed || hovered) && { backgroundColor: colors.primarySoft },
                ]}
              >
                <AppText variant="label" numberOfLines={1}>
                  {item.name}
                </AppText>
                {detail ? (
                  <AppText variant="caption" numberOfLines={1}>
                    {detail}
                  </AppText>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  results: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: "hidden" },
  result: { paddingHorizontal: 12, paddingVertical: 9, gap: 2 },
});
