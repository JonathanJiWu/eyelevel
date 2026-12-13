/**
 * Sheets used by the programme editor: naming a new lens, and choosing the
 * Editor's Choice lists featured on Discover. Each form only exists while
 * open, so it starts from its props every time it opens.
 */
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Sheet } from "@/src/components/ui/Sheet";
import { TextField } from "@/src/components/ui/TextField";
import { useTheme } from "@/src/context/ThemeContext";
import { PROGRAMME_LIMITS as P, type EditorialList } from "@/src/data/types";
import { radius, spacing } from "@/src/theme/colors";
import { ListCover, listMeta } from "./parts";

// ---------------------------------------------------------------------------
// New lens
// ---------------------------------------------------------------------------

export interface NewLensInput {
  title: string;
  blurb: string;
}

interface NewLensProps {
  visible: boolean;
  onClose: () => void;
  onCreate: (input: NewLensInput) => void;
}

export function NewLensSheet(props: NewLensProps) {
  return props.visible ? <NewLensForm {...props} /> : null;
}

function NewLensForm({ onClose, onCreate }: NewLensProps) {
  const [title, setTitle] = useState("");
  const [blurb, setBlurb] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!title.trim()) return setError("Give the lens a title.");
    onCreate({ title, blurb });
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title="New lens"
      testID="new-lens-sheet"
      footer={
        <>
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button title="Next: choose filters" icon="tune" onPress={submit} testID="new-lens-submit" />
        </>
      }
    >
      <AppText variant="muted">A lens is a set of filters with a name, one tap away on Discover.</AppText>
      <TextField
        label="Title"
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setError(null);
        }}
        placeholder="e.g. Cold War thrillers"
        maxLength={P.lensTitle}
        error={error}
        autoFocus
        onSubmitEditing={submit}
        testID="new-lens-title"
      />
      <TextField
        label="Line under the title (optional)"
        value={blurb}
        onChangeText={setBlurb}
        placeholder="e.g. Spies in from the cold"
        maxLength={P.lensBlurb}
        helper="Discover shows two short lines of it."
        testID="new-lens-blurb"
      />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Featured lists
// ---------------------------------------------------------------------------

interface FeatureProps {
  visible: boolean;
  /** Every list on the shelf, in shelf order. */
  shelf: readonly EditorialList[];
  picks: readonly string[];
  onToggle: (slug: string) => void;
  onClose: () => void;
}

export function FeatureListSheet({ visible, shelf, picks, onToggle, onClose }: FeatureProps) {
  const { colors } = useTheme();
  if (!visible) return null;
  const full = picks.length >= P.picks;
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Feature lists on Discover"
      testID="feature-list-sheet"
      footer={<Button title="Done" onPress={onClose} testID="feature-list-done" />}
    >
      <AppText variant="muted">
        {full ? `${P.picks} of ${P.picks} featured. Remove one to feature another.` : `Choose up to ${P.picks} lists, in the order they should appear.`}
      </AppText>
      <View style={{ gap: spacing.sm }}>
        {shelf.map((list) => {
          const position = picks.indexOf(list.slug);
          const featured = position >= 0;
          return (
            <View key={list.slug} style={[styles.row, { borderColor: featured ? colors.primary : colors.border }]} testID={`feature-option-${list.slug}`}>
              <ListCover list={list} size="w300" fade="none" fadeTo={colors.surface} style={styles.thumb} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText variant="label" numberOfLines={2}>
                  {list.title}
                </AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {listMeta(list)}
                </AppText>
              </View>
              <Button
                title={featured ? `Featured · ${position + 1}` : "Feature"}
                icon={featured ? "check" : "add"}
                size="sm"
                variant={featured ? "primary" : "secondary"}
                disabled={!featured && full}
                accessibilityLabel={featured ? `Stop featuring ${list.title}` : `Feature ${list.title}`}
                onPress={() => onToggle(list.slug)}
                testID={`feature-${list.slug}`}
              />
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md },
  thumb: { width: 72, height: 44, borderRadius: radius.sm },
});
