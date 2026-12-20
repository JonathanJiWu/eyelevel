/**
 * Typography: an editorial serif for titles (Instrument Serif), a clean sans
 * for interface text (Instrument Sans) and a screenplay typewriter face for
 * credits and metadata (Courier Prime). Only the weights used are bundled
 * (the files: fontFiles.ts, and fontFiles.web.ts for the website).
 */
import { Platform } from "react-native";
import { FONT_ASSETS } from "./fontFiles";

export { FONT_ASSETS, ICON_FONTS } from "./fontFiles";

/** On the web, fall back to similar system fonts until the font files arrive. */
const family = (name: keyof typeof FONT_ASSETS, fallback: string) => (Platform.OS === "web" ? `${name}, ${fallback}` : name);

export const fonts = {
  display: family("InstrumentSerif_400Regular", "Georgia, 'Times New Roman', serif"),
  displayItalic: family("InstrumentSerif_400Regular_Italic", "Georgia, 'Times New Roman', serif"),
  sans: family("InstrumentSans_400Regular", "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"),
  sansSemiBold: family("InstrumentSans_600SemiBold", "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"),
  mono: family("CourierPrime_400Regular", "'Courier New', Courier, monospace"),
} as const;
