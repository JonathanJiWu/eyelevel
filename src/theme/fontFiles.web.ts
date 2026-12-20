/**
 * Font files for the website: WOFF2 copies of the text fonts (made by
 * scripts/build-fonts.js; about a quarter smaller than the TTFs) and the
 * trimmed icon font. The server writes their @font-face rules, with these
 * font-display values, into each page.
 */
import { FontDisplay } from "expo-font";
import CourierPrime_400Regular from "@/assets/fonts/CourierPrime_400Regular.woff2";
import InstrumentSans_400Regular from "@/assets/fonts/InstrumentSans_400Regular.woff2";
import InstrumentSans_600SemiBold from "@/assets/fonts/InstrumentSans_600SemiBold.woff2";
import InstrumentSerif_400Regular from "@/assets/fonts/InstrumentSerif_400Regular.woff2";
import InstrumentSerif_400Regular_Italic from "@/assets/fonts/InstrumentSerif_400Regular_Italic.woff2";
import iconFont, { ICON_FONT_FAMILY } from "@/src/components/ui/iconFont";

/** Text shows in a similar system font (see fonts.ts) until the file arrives. */
const swap = (uri: number) => ({ uri, display: FontDisplay.SWAP });

export const FONT_ASSETS = {
  InstrumentSerif_400Regular: swap(InstrumentSerif_400Regular),
  InstrumentSerif_400Regular_Italic: swap(InstrumentSerif_400Regular_Italic),
  InstrumentSans_400Regular: swap(InstrumentSans_400Regular),
  InstrumentSans_600SemiBold: swap(InstrumentSans_600SemiBold),
  CourierPrime_400Regular: swap(CourierPrime_400Regular),
};

/** Icons wait for their font rather than flash as empty boxes; it's 7 KB. */
export const ICON_FONTS = { [ICON_FONT_FAMILY]: { uri: iconFont, display: FontDisplay.BLOCK } };
