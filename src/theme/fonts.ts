/**
 * Typography: an editorial serif for titles (Instrument Serif), a clean sans
 * for interface text (Instrument Sans) and a screenplay typewriter face for
 * credits and metadata (Courier Prime). Only the weights used are bundled.
 */
import { CourierPrime_400Regular } from "@expo-google-fonts/courier-prime/400Regular";
import { InstrumentSans_400Regular } from "@expo-google-fonts/instrument-sans/400Regular";
import { InstrumentSans_600SemiBold } from "@expo-google-fonts/instrument-sans/600SemiBold";
import { InstrumentSerif_400Regular } from "@expo-google-fonts/instrument-serif/400Regular";
import { InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif/400Regular_Italic";
import { Platform } from "react-native";

export const FONT_ASSETS = {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
  InstrumentSans_400Regular,
  InstrumentSans_600SemiBold,
  CourierPrime_400Regular,
};

/** On the web, fall back to similar system fonts until the font files arrive. */
const family = (name: keyof typeof FONT_ASSETS, fallback: string) => (Platform.OS === "web" ? `${name}, ${fallback}` : name);

export const fonts = {
  display: family("InstrumentSerif_400Regular", "Georgia, 'Times New Roman', serif"),
  displayItalic: family("InstrumentSerif_400Regular_Italic", "Georgia, 'Times New Roman', serif"),
  sans: family("InstrumentSans_400Regular", "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"),
  sansSemiBold: family("InstrumentSans_600SemiBold", "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"),
  mono: family("CourierPrime_400Regular", "'Courier New', Courier, monospace"),
} as const;
