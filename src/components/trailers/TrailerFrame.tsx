/**
 * The trailer player on the website: YouTube's privacy-enhanced embed in an
 * iframe. Its events come from the iframe's postMessage messages once the
 * page posts the handshake YouTube's own script would send, so no YouTube
 * script loads in our pages. The app's player is TrailerFrame.native.tsx.
 */
import React, { useEffect, useRef } from "react";
import { embedUrl, parsePlayerMessage } from "@/src/lib/trailers";

const YOUTUBE = "https://www.youtube-nocookie.com";

export interface TrailerFrameProps {
  videoKey: string;
  /** The player's error code (see ADVANCE_ERRORS). */
  onError: (code: number) => void;
  onEnded?: () => void;
}

export function TrailerFrame({ videoKey, onError, onEnded }: TrailerFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only this iframe's player: not another window, nor another site.
      if (event.origin !== YOUTUBE || !frame.current || event.source !== frame.current.contentWindow) return;
      const message = parsePlayerMessage(event.data);
      if (message?.kind === "error") onError(message.code);
      else if (message?.kind === "ended") onEnded?.();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onError, onEnded]);
  return (
    <iframe
      ref={frame}
      src={embedUrl(videoKey, window.location.origin)}
      title="Trailer"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      // YouTube refuses to play without a referring page (errors 152, 153).
      referrerPolicy="strict-origin-when-cross-origin"
      // The player posts its events once it hears someone is listening.
      onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), YOUTUBE)}
      style={{ width: "100%", height: "100%", border: 0 }}
    />
  );
}
