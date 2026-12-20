/**
 * Font files for the apps: the TTFs from @expo-google-fonts and the trimmed
 * icon font. The website loads WOFF2 copies instead (fontFiles.web.ts).
 */
import { CourierPrime_400Regular } from "@expo-google-fonts/courier-prime/400Regular";
import { InstrumentSans_400Regular } from "@expo-google-fonts/instrument-sans/400Regular";
import { InstrumentSans_600SemiBold } from "@expo-google-fonts/instrument-sans/600SemiBold";
import { InstrumentSerif_400Regular } from "@expo-google-fonts/instrument-serif/400Regular";
import { InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif/400Regular_Italic";
import iconFont, { ICON_FONT_FAMILY } from "@/src/components/ui/iconFont";

export const FONT_ASSETS = {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
  InstrumentSans_400Regular,
  InstrumentSans_600SemiBold,
  CourierPrime_400Regular,
};

export const ICON_FONTS = { [ICON_FONT_FAMILY]: iconFont };
