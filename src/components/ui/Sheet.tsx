import React, { useCallback } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { radius, spacing } from "@/src/theme/colors";
import { AppText } from "./AppText";
import { IconButton } from "./Button";

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testID?: string;
  maxWidth?: number;
  /** The sheet's scroll view, to scroll it (for example to a section). */
  scrollRef?: React.Ref<ScrollViewInstance>;
  /** On the web, a key pressed anywhere in the sheet (its title included), with the sheet's element as currentTarget. */
  onKeyDown?: (event: SheetKeyEvent) => void;
  /** Web and iOS only (Android never calls it): once the sheet has closed and its closing animation has finished (the Modal's onDismiss). */
  onDismiss?: () => void;
}

/** A key pressed in a sheet, on the web. */
export interface SheetKeyEvent {
  key: string;
  currentTarget: unknown;
  preventDefault: () => void;
}

/**
 * When a sheet opens, keyboard focus moves to its title (unless something in
 * it, such as a field, has taken focus already): the title is a place to start,
 * not a control, so Enter or Space can't close it by accident. A screen reader
 * follows focus.
 */
function useFocusTitle() {
  return useCallback((node: unknown) => {
    if (Platform.OS !== "web" || !node) return;
    const title = node as HTMLElement;
    requestAnimationFrame(() => {
      const panel = title.closest('[role="dialog"]');
      const inside = document.activeElement instanceof HTMLElement && panel?.contains(document.activeElement);
      if (title.isConnected && !inside) title.focus({ preventScroll: true });
    });
  }, []);
}

/** Bottom sheet on phones, centered dialog on wider screens. */
export function Sheet({ visible, onClose, title, children, footer, testID, maxWidth = 560, scrollRef, onKeyDown, onDismiss }: SheetProps) {
  const { colors } = useTheme();
  const { width, height } = useResponsive();
  const insets = useSafeAreaInsets();
  const wide = width >= 700;
  const focusTitle = useFocusTitle();
  return (
    <Modal visible={visible} transparent animationType={wide ? "fade" : "slide"} onRequestClose={onClose} onDismiss={onDismiss}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={[styles.backdrop, { backgroundColor: colors.overlay, justifyContent: wide ? "center" : "flex-end" }]}>
          {Platform.OS === "web" ? (
            // The web has Escape and the header's Close: a click outside closes it, but this isn't a control (a button here took the focus when the sheet opened).
            <View style={StyleSheet.absoluteFill} {...({ onClick: onClose } as object)} />
          ) : (
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
          )}
          <View
            testID={testID}
            accessibilityViewIsModal
            {...({ role: "dialog", "aria-label": title } as object)}
            {...(Platform.OS === "web" && onKeyDown ? ({ onKeyDown } as object) : null)}
            style={[
              styles.panel,
              {
                backgroundColor: colors.surface,
                maxWidth: wide ? maxWidth : undefined,
                width: wide ? "92%" : "100%",
                maxHeight: wide ? height * 0.85 : height * 0.9,
                borderRadius: wide ? radius.lg : 0,
                borderTopLeftRadius: radius.lg,
                borderTopRightRadius: radius.lg,
                paddingBottom: wide ? spacing.lg : Math.max(insets.bottom, spacing.lg),
              },
            ]}
          >
            <View style={styles.header}>
              <View ref={focusTitle} style={[{ flex: 1 }, Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null]} {...({ tabIndex: -1 } as object)}>
                <AppText variant="title" accessibilityRole="header">
                  {title}
                </AppText>
              </View>
              <IconButton icon="close" label="Close" onPress={onClose} />
            </View>
            <ScrollView ref={scrollRef} style={{ flexGrow: 0 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
            {footer ? <View style={[styles.footer, { borderTopColor: colors.border }]}>{footer}</View> : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: "center" },
  panel: { overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  // Centred on one line: a 44 px Cancel sits in the middle of a 48 px Save. Too wide for a narrow phone (Delete,
  // Cancel and Save changes), they wrap onto a second line, still to the right, rather than run off the left.
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
