/**
 * The trailer player on the website: YouTube's privacy-enhanced embed in an
 * iframe. Its events come from the iframe's postMessage messages once the
 * page posts the handshake YouTube's own script would send, so no YouTube
 * script loads in our pages. The app's player is TrailerFrame.native.tsx
 * (public/trailer-embed.html does the same handshake there).
 */
import React, { useEffect, useRef } from "react";
import { embedUrl, parsePlayerMessage } from "@/src/lib/trailers";

const YOUTUBE = "https://www.youtube-nocookie.com";
const LISTENING = JSON.stringify({ event: "listening", id: 1, channel: "widget" });
/** Like YouTube's own script, the handshake repeats until the player answers: every 250 ms, for up to 10 s. */
const HANDSHAKE_EVERY_MS = 250;
const HANDSHAKE_TRIES = 40;

export interface TrailerFrameProps {
  videoKey: string;
  /** The player's error code (see ADVANCE_ERRORS). */
  onError: (code: number) => void;
  onEnded?: () => void;
}

export function TrailerFrame({ videoKey, onError, onEnded }: TrailerFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const handshake = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only this iframe's player: not another window, nor another site.
      if (event.origin !== YOUTUBE || !frame.current || event.source !== frame.current.contentWindow) return;
      // It answered, so it heard.
      clearInterval(handshake.current);
      const message = parsePlayerMessage(event.data);
      if (message?.kind === "error") onError(message.code);
      else if (message?.kind === "ended") onEnded?.();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onError, onEnded]);
  useEffect(() => () => clearInterval(handshake.current), []);

  // The player posts its events once it hears someone is listening.
  const shakeHands = () => {
    clearInterval(handshake.current);
    let tries = 0;
    const listening = () => {
      if (tries++ < HANDSHAKE_TRIES) frame.current?.contentWindow?.postMessage(LISTENING, YOUTUBE);
      else clearInterval(handshake.current);
    };
    listening();
    handshake.current = setInterval(listening, HANDSHAKE_EVERY_MS);
  };
  return (
    <iframe
      ref={frame}
      src={embedUrl(videoKey, window.location.origin)}
      title="Trailer"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      // YouTube refuses to play without a referring page (errors 152, 153).
      referrerPolicy="strict-origin-when-cross-origin"
      onLoad={shakeHands}
      style={{ width: "100%", height: "100%", border: 0 }}
    />
  );
}
