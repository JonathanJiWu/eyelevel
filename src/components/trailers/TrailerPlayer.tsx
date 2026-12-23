/**
 * The trailer layer: plays a film's trailers inside eyelevel, over the whole
 * screen, best first. A trailer that can't play here gives way to the next;
 * when none is left, or none was found, it offers YouTube (or Vimeo) outside.
 * Opened by the film page's "Watch trailer" and Discover's trailer button.
 */
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Modal, Platform, StyleSheet, View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/src/components/ui/AppText";
import { Button, ExternalLinkButton, IconButton } from "@/src/components/ui/Button";
import { FrozenLook } from "@/src/components/ui/FrozenLook";
import { DarkTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useTrailers } from "@/src/hooks/useTrailers";
import { ADVANCE_ERRORS, nextTrailer, vimeoUrl, watchUrl, youtubeSearchUrl } from "@/src/lib/trailers";
import { palettes, spacing } from "@/src/theme/colors";
import { TrailerFrame } from "./TrailerFrame";

export interface TrailerFilm {
  id: number;
  title: string;
  year: number | null;
  /** TMDB's Vimeo trailer, offered (outside eyelevel) when no YouTube trailer is found. */
  vimeoKey?: string | null;
}

/** Dark whatever the theme, like a cinema. */
const dark = palettes.dark;
const MAX_PLAYER_WIDTH = 960;
/** About the height of the title bar above the player and the buttons under it. */
const CHROME_HEIGHT = 132;

/** Shown while `film` is set. Close, Escape (web) and Android's back button call `onClose`; the video stops at once. */
export function TrailerPlayer({ film, onClose }: { film: TrailerFilm | null; onClose: () => void }) {
  return (
    // Under the system bars, with their safe area as padding, as when the app is edge to edge.
    <Modal visible={film !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* The current look wherever it opens, Discover's cards included (they keep their pre-declutter look, and it opens from inside them), and in the dark theme, as the layer is dark. */}
      <FrozenLook off>
        <DarkTheme>
          {/* Keyed by film, so each starts at its best trailer. Without a film the player unmounts at once, while the layer fades. */}
          {film ? <Layer key={film.id} film={film} onClose={onClose} /> : null}
        </DarkTheme>
      </FrozenLook>
    </Modal>
  );
}

function Layer({ film, onClose }: { film: TrailerFilm; onClose: () => void }) {
  const { status, trailers, retry } = useTrailers(film.id);
  /** Trailers that wouldn't play here. */
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const { width, height } = useResponsive();
  const insets = useSafeAreaInsets();
  const player = useRef<ViewInstance>(null);
  const current = status === "ready" ? nextTrailer(trailers, failed) : null;

  // In the app the web view plays on in the background (react-native-webview
  // doesn't pause it), so leaving the app closes the layer. On the web a
  // trailer stays open in a tab you switch away from, as any video does.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") onClose();
    });
    return () => subscription.remove();
  }, [onClose]);

  const skip = (key: string, code: number) => {
    if (!ADVANCE_ERRORS.includes(code)) return;
    setFailed((before) => (before.has(key) ? before : new Set(before).add(key)));
  };
  // 16:9 across the width, up to 960 px, and low enough to leave room for the title bar and the buttons.
  const playerWidth = Math.max(0, Math.floor(Math.min(width - insets.left - insets.right, MAX_PLAYER_WIDTH, ((height - insets.top - insets.bottom - CHROME_HEIGHT) * 16) / 9)));
  // In the app, the player's own fullscreen button does it (allowsFullscreenVideo).
  const canFullscreen = Platform.OS === "web" && typeof document !== "undefined" && document.fullscreenEnabled;
  // On the web a View is its element.
  const fullscreen = () => void (player.current as unknown as HTMLElement | null)?.requestFullscreen().catch(() => undefined);

  let panel: React.ReactNode = null;
  if (status === "error") {
    panel = (
      <Panel testID="trailer-error" alert title="Couldn't load the trailer" message="Check your connection and try again.">
        <Button title="Try again" icon="refresh" size="sm" onPress={retry} testID="trailer-retry" />
      </Panel>
    );
  } else if (status !== "ready") {
    panel = (
      <View style={styles.panel} accessibilityRole="progressbar" accessibilityLabel="Finding the trailer…">
        <ActivityIndicator size="large" color={dark.primary} />
        <AppText variant="muted" color={dark.textMuted}>
          Finding the trailer…
        </AppText>
      </View>
    );
  } else if (!trailers.length) {
    panel = (
      <Panel testID="trailer-empty" title="No trailer found">
        <ExternalLinkButton url={youtubeSearchUrl(film.title, film.year)} title="Search YouTube" icon="search" size="sm" testID="trailer-search-youtube" />
        {film.vimeoKey ? (
          <ExternalLinkButton url={vimeoUrl(film.vimeoKey)} title="Watch on Vimeo" icon="open-in-new" variant="secondary" size="sm" testID="trailer-watch-vimeo" />
        ) : null}
      </Panel>
    );
  } else if (!current) {
    panel = (
      <Panel testID="trailer-failed" alert title="This trailer can't play in eyelevel">
        <ExternalLinkButton url={watchUrl(trailers[0].key)} onOpen={onClose} title="Watch on YouTube" icon="open-in-new" size="sm" testID="trailer-watch-youtube" />
      </Panel>
    );
  }

  return (
    <View
      testID="trailer-layer"
      accessibilityViewIsModal
      {...({ role: "dialog", "aria-label": `${film.title} trailer` } as object)}
      style={[styles.layer, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}
    >
      {/* Close comes before the player: the web's Modal focuses the first control, and from inside YouTube's iframe Escape wouldn't reach the layer. */}
      <View style={styles.header}>
        <View style={styles.title}>
          <AppText variant="eyebrow" color={dark.textMuted}>
            Trailer
          </AppText>
          <AppText variant="heading" color={dark.textStrong} numberOfLines={1} accessibilityRole="header">
            {film.title}
          </AppText>
        </View>
        <IconButton icon="close" label="Close" color={dark.textStrong} onPress={onClose} testID="trailer-close" />
      </View>
      <View style={styles.body}>
        <View style={[styles.stage, { width: playerWidth, height: Math.round((playerWidth * 9) / 16) }]}>
          {current ? (
            <View ref={player} testID="trailer-frame" style={StyleSheet.absoluteFill}>
              {/* A new player for each video, so a late message from the last one can't count. */}
              <TrailerFrame key={current.key} videoKey={current.key} onError={(code) => skip(current.key, code)} />
            </View>
          ) : (
            panel
          )}
        </View>
        {/* There in every state, so the player doesn't move when its buttons appear. */}
        <View style={styles.actions}>
          {current ? (
            <>
              {/* Leaving for YouTube closes the layer, or the trailer would play on behind it. */}
              <ExternalLinkButton url={watchUrl(current.key)} onOpen={onClose} title="Watch on YouTube" icon="open-in-new" variant="secondary" size="sm" testID="trailer-watch-youtube" />
              {canFullscreen ? <Button title="Fullscreen" icon="fullscreen" variant="secondary" size="sm" onPress={fullscreen} testID="trailer-fullscreen" /> : null}
            </>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function Panel({ title, message, alert, testID, children }: { title: string; message?: string; alert?: boolean; testID: string; children: React.ReactNode }) {
  return (
    <View style={styles.panel} testID={testID} accessibilityRole={alert ? "alert" : undefined}>
      <AppText variant="subtitle" color={dark.textStrong} center>
        {title}
      </AppText>
      {message ? (
        <AppText variant="muted" color={dark.textMuted} center>
          {message}
        </AppText>
      ) : null}
      <View style={styles.buttons}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1, backgroundColor: dark.background },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  title: { flex: 1, minWidth: 0 },
  body: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: spacing.lg },
  stage: { justifyContent: "center", backgroundColor: "#000" },
  panel: { alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.lg },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing.sm, marginTop: spacing.xs },
  // At least a small button's height.
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing.sm, minHeight: 34, marginTop: spacing.md, paddingHorizontal: spacing.lg },
});
