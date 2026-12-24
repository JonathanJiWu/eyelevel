import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { TextField } from "@/src/components/ui/TextField";
import { useTheme } from "@/src/context/ThemeContext";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

/**
 * A day (YYYY-MM-DD). On the web it's the browser's date picker; in the
 * apps, a text field.
 */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  error,
  testID,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  error?: string | null;
  testID?: string;
}) {
  const { colors, isDark } = useTheme();
  if (Platform.OS !== "web") {
    return (
      <TextField
        label={label}
        value={value}
        onChangeText={onChange}
        placeholder="YYYY-MM-DD"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        error={error}
        testID={testID}
      />
    );
  }
  return (
    <View style={{ width: "100%" }}>
      <AppText variant="label" style={{ marginBottom: spacing.sm }}>
        {label}
      </AppText>
      {/* As TextField: a control's edge (3:1 on the page), and the input fills the field, so all of its box takes a press. */}
      <View style={[styles.field, { borderColor: error ? colors.danger : colors.borderStrong, backgroundColor: colors.input }]}>
        <input
          type="date"
          value={value}
          min={min}
          max={max}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          data-testid={testID}
          onChange={(e) => onChange(e.currentTarget.value)}
          style={{
            flex: 1,
            width: "100%",
            border: "none",
            outline: "none",
            background: "transparent",
            color: colors.text,
            fontFamily: fonts.sans,
            fontSize: 16,
            minHeight: 44,
            boxSizing: "border-box",
            padding: `0 ${spacing.md}px`,
            colorScheme: isDark ? "dark" : "light",
          }}
        />
      </View>
      {error ? (
        <AppText variant="muted" color={colors.danger} style={{ marginTop: spacing.xs }} accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: radius.md, minHeight: 46 },
});
