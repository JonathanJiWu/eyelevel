/**
 * The trailer player in the app: a web view of the site's embed page
 * (public/trailer-embed.html). YouTube refuses to play without a referring
 * page, so the player can't be inline HTML. The page relays the player's
 * events as JSON, already read: {"kind":"error","code":150}, {"kind":"ended"}.
 */
import React, { useEffect } from "react";
import { StyleSheet } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { siteUrl } from "@/src/lib/api";
import type { TrailerFrameProps } from "./TrailerFrame";

/**
 * Reported when the page can't load: YouTube's error for a player with no
 * page around it (an ADVANCE_ERRORS code), since none can play here then.
 */
const NO_PAGE = 153;

export function TrailerFrame({ videoKey, onError, onEnded }: TrailerFrameProps) {
  const uri = siteUrl(`/trailer-embed.html?v=${encodeURIComponent(videoKey)}`);
  // Without the site's address (no origin configured) it's a bare path, which a web view can't load.
  const loadable = /^https?:\/\//.test(uri);
  useEffect(() => {
    if (!loadable) onError(NO_PAGE);
  }, [loadable, onError]);
  if (!loadable) return null;

  const onMessage = (event: WebViewMessageEvent) => {
    let message: unknown;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (!message || typeof message !== "object") return;
    const { kind, code } = message as { kind?: unknown; code?: unknown };
    if (kind === "error" && typeof code === "number") onError(code);
    else if (kind === "ended") onEnded?.();
  };
  return (
    <WebView
      source={{ uri }}
      style={styles.player}
      allowsFullscreenVideo
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      onMessage={onMessage}
      onError={() => onError(NO_PAGE)}
      onHttpError={() => onError(NO_PAGE)}
    />
  );
}

const styles = StyleSheet.create({
  player: { flex: 1, backgroundColor: "#000" },
});
