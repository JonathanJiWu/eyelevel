import MaterialIcons from "@/src/components/ui/icons";
import React, { forwardRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { AppText } from "./AppText";
import type { IconName } from "./Button";

export interface TextFieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  helper?: string | null;
  icon?: IconName;
  onClear?: () => void;
  /** Shows a show/hide toggle for passwords. */
  password?: boolean;
}

export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(
  { label, error, helper, icon, onClear, password, style, multiline, editable = true, ...rest },
  ref,
) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [narrow, setNarrow] = useState(false);
  // A control's edge (3:1 on the page), primary while focused.
  const borderColor = error ? colors.danger : focused ? colors.primary : colors.borderStrong;
  // A narrow field leaves out its icon and its clear button: what's typed needs the room more.
  const clearable = Boolean(onClear && rest.value) && !narrow;
  const lead = narrow ? undefined : icon;
  return (
    <View style={styles.wrapper}>
      {label ? (
        <AppText variant="label" style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <View
        onLayout={(e) => setNarrow(e.nativeEvent.layout.width < NARROW)}
        style={[
          styles.field,
          { borderColor, backgroundColor: editable ? colors.input : colors.surfaceAlt },
          multiline && { minHeight: 90, alignItems: "flex-start", paddingVertical: 8 },
        ]}
      >
        {/* Drawn over the input's padding, so a press on it reaches the field. */}
        {lead ? (
          <View style={styles.icon}>
            <MaterialIcons name={lead} size={ICON} color={colors.textMuted} />
          </View>
        ) : null}
        <TextInput
          ref={ref}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={password && !revealed}
          multiline={multiline}
          editable={editable}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            styles.input,
            // The input fills the field, so all of the field's box takes a press (the web ignores hitSlop): the edges' room is its padding.
            // The show/hide and clear buttons are 44 px squares at the right edge, their icon where the padding would end.
            { color: colors.text, paddingLeft: lead ? spacing.md + ICON + spacing.sm : spacing.md, paddingRight: password || clearable ? 0 : spacing.md },
            multiline && { textAlignVertical: "top", minHeight: 72 },
            // Remove the default browser focus ring; the border shows focus instead.
            { outlineStyle: "none" } as object,
            style,
          ]}
          {...rest}
        />
        {password ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? "Hide password" : "Show password"}
            onPress={() => setRevealed((v) => !v)}
            style={styles.fieldButton}
          >
            <MaterialIcons name={revealed ? "visibility-off" : "visibility"} size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
        {clearable ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={onClear} style={styles.fieldButton}>
            <MaterialIcons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="muted" color={colors.danger} style={styles.message} accessibilityRole="alert">
          {error}
        </AppText>
      ) : helper ? (
        <AppText variant="muted" style={styles.message}>
          {helper}
        </AppText>
      ) : null}
    </View>
  );
});

/** The icon at the start of a field. */
const ICON = 20;
/**
 * Narrower than this, a field leaves out its icon and its clear button (44
 * wide), or what's typed has no room: Discover's grid search on a 320 px
 * phone, beside the view switch and Filters (the same row as under the cards).
 */
export const NARROW = 120;

const styles = StyleSheet.create({
  wrapper: { width: "100%" },
  label: { marginBottom: spacing.sm },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: 46,
  },
  icon: { position: "absolute", left: spacing.md, top: 0, bottom: 0, justifyContent: "center", pointerEvents: "none" },
  // minWidth 0: the input shrinks with its row (it kept its default width and ran under the buttons beside it on narrow phones).
  input: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: spacing.md, fontFamily: fonts.sans },
  // 44 × 44: the box is the touch target (the web ignores hitSlop), and inside the field's edge it fills its 46.
  fieldButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  message: { marginTop: spacing.xs },
});
